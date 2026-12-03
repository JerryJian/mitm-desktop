use crate::config::{self, Result, Settings};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};
use tauri::{AppHandle, Emitter};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::{ChildStdin, Command},
    sync::{Mutex, oneshot, watch},
};

pub struct Capture {
    pub state: Value,
    pub flows: Vec<Value>,
    pub indices: HashMap<String, usize>,
    pub logs: Vec<Value>,
    pub stop: Option<oneshot::Sender<()>>,
    pub completed: Option<watch::Receiver<bool>>,
    pub stdin: Option<Arc<Mutex<ChildStdin>>>,
    pub pending: HashMap<String, oneshot::Sender<Result<Value>>>,
    pub jobs: HashMap<String, Value>,
    pub command_id: u64,
}
impl Default for Capture {
    fn default() -> Self {
        Self {
            state: config::state("stopped", &Settings::default(), None),
            flows: vec![],
            indices: HashMap::new(),
            logs: vec![],
            stop: None,
            completed: None,
            stdin: None,
            pending: HashMap::new(),
            jobs: HashMap::new(),
            command_id: 0,
        }
    }
}
#[derive(Clone)]
pub struct Engine {
    pub inner: Arc<Mutex<Capture>>,
    pub resources: PathBuf,
    pub confdir: PathBuf,
    pub replay_only: bool,
    pub job_changed: Arc<tokio::sync::Notify>,
}
pub fn command(path: PathBuf) -> Command {
    let mut cmd = Command::new(path);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    cmd
}
impl Engine {
    pub fn new(resources: PathBuf, confdir: PathBuf) -> Self {
        Self {
            inner: Arc::new(Mutex::new(Capture::default())),
            resources,
            confdir,
            replay_only: false,
            job_changed: Arc::new(tokio::sync::Notify::new()),
        }
    }
    pub async fn update(&self, app: &AppHandle, state: Value) {
        self.inner.lock().await.state = state.clone();
        if !self.replay_only {
            let _ = app.emit("proxy:state", state);
        }
    }
    pub async fn log(&self, app: &AppHandle, text: String) {
        let entry = json!({"time":chrono::Utc::now().timestamp_millis(),"text":text.chars().take(2000).collect::<String>()});
        let mut inner = self.inner.lock().await;
        inner.logs.push(entry.clone());
        if inner.logs.len() > 100 {
            inner.logs.remove(0);
        }
        drop(inner);
        let _ = app.emit("proxy:log", entry);
    }
    pub async fn accept(&self, app: &AppHandle, flow: Value) {
        let Some(id) = flow["id"].as_str().map(str::to_string) else {
            return;
        };
        let mut inner = self.inner.lock().await;
        if let Some(index) = inner.indices.get(&id).copied() {
            inner.flows[index] = flow.clone();
        } else {
            let index = inner.flows.len();
            inner.indices.insert(id, index);
            inner.flows.push(flow.clone());
        }
        drop(inner);
        let _ = app.emit("proxy:flow", flow);
    }
    pub async fn start(&self, app: AppHandle, settings: Settings) -> Result<Value> {
        let settings = settings.validate()?;
        let args = if self.replay_only {
            vec!["-n".into()]
        } else {
            settings.mode_args()?
        };
        let executable = config::executable(&settings.executable, &self.resources)?;
        {
            let mut inner = self.inner.lock().await;
            if inner.completed.as_ref().is_some_and(|done| !*done.borrow())
                || inner.state["status"] == "starting"
            {
                return Err("抓包正在运行或启动中。".into());
            }
            inner.state = config::state("starting", &settings, None);
        }
        if !self.replay_only {
            let _ = app.emit("proxy:state", config::state("starting", &settings, None));
        }
        let result = self
            .spawn(app.clone(), settings.clone(), executable, args)
            .await;
        if let Err(error) = &result {
            self.update(&app, config::state("error", &settings, Some(error)))
                .await;
        }
        result
    }
    async fn spawn(
        &self,
        app: AppHandle,
        settings: Settings,
        executable: PathBuf,
        args: Vec<String>,
    ) -> Result<Value> {
        std::fs::create_dir_all(&self.confdir).map_err(|e| e.to_string())?;
        let runtime = tempfile::Builder::new()
            .prefix("desktop-runtime-")
            .tempdir_in(&self.confdir)
            .map_err(|e| e.to_string())?;
        let mut native = settings.native_options.clone();
        if self.replay_only {
            for name in [
                "client_replay",
                "server_replay",
                "rfile",
                "readfile",
                "save_stream_file",
                "hardump",
            ] {
                native.remove(name);
            }
        }
        let scripts = native.remove("scripts").unwrap_or(json!([]));
        if !scripts
            .as_array()
            .is_some_and(|a| a.iter().all(Value::is_string))
        {
            return Err("scripts 必须是路径列表。".into());
        }
        if settings.upstream_enabled {
            native.remove("connection_strategy");
            native.remove("upstream_cert");
        }
        let options_file = runtime.path().join("options.json");
        let options_data = serde_json::to_vec(&native).map_err(|e| e.to_string())?;
        std::fs::write(&options_file, options_data).map_err(|e| e.to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&options_file, std::fs::Permissions::from_mode(0o600))
                .map_err(|e| e.to_string())?;
        }
        let mut cmd = command(executable);
        if !settings.tls_key_log.is_empty() {
            cmd.env("MITMPROXY_SSLKEYLOGFILE", &settings.tls_key_log);
        }
        cmd.arg("-q").args(args).args([
            "--set",
            &format!("confdir={}", self.confdir.display()),
            "--set",
            "termlog_verbosity=error",
            "--set",
            "flow_detail=0",
        ]);
        if !native.contains_key("stream_large_bodies") {
            cmd.args(["--set", "stream_large_bodies=2m"]);
        }
        if !native.contains_key("store_streamed_bodies") {
            cmd.args(["--set", "store_streamed_bodies=true"]);
        }
        if settings.upstream_enabled {
            cmd.args([
                "--set",
                "connection_strategy=lazy",
                "--set",
                "upstream_cert=false",
            ]);
        }
        for script in scripts.as_array().unwrap() {
            cmd.args(["-s", script.as_str().unwrap()]);
        }
        cmd.arg("-s")
            .arg(self.resources.join("proxy/desktop_addon.py"))
            .env("PYTHONIOENCODING", "utf-8")
            .env("MITM_DESKTOP_NATIVE_OPTIONS_FILE", &options_file)
            .env(
                "MITM_DESKTOP_UPSTREAM_PROXY",
                if settings.upstream_enabled {
                    &settings.upstream_url
                } else {
                    ""
                },
            )
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .kill_on_drop(true);
        let mut child = cmd
            .spawn()
            .map_err(|e| format!("无法启动 mitmdump，请检查引擎路径：{e}"))?;
        let stdout = child.stdout.take().ok_or("无 stdout")?;
        let stderr = child.stderr.take().ok_or("无 stderr")?;
        let stdin = Arc::new(Mutex::new(child.stdin.take().ok_or("无 stdin")?));
        let (stop_tx, stop_rx) = oneshot::channel();
        let (done_tx, done_rx) = watch::channel(false);
        let (ready_tx, ready_rx) = oneshot::channel::<Result<()>>();
        {
            let mut inner = self.inner.lock().await;
            inner.stop = Some(stop_tx);
            inner.completed = Some(done_rx);
            inner.stdin = Some(stdin.clone());
        }
        let has_ready = Arc::new(AtomicBool::new(false));
        let (reader, reader_app, reader_settings, ready_flag) = (
            self.clone(),
            app.clone(),
            settings.clone(),
            has_ready.clone(),
        );
        let stdout_task = tokio::spawn(async move {
            let mut lines = BufReader::new(stdout).lines();
            let mut ready_tx = Some(ready_tx);
            let mut system_proxy = None;
            while let Ok(Some(line)) = lines.next_line().await {
                if let Some(data) = line.strip_prefix("@mitm-desktop:") {
                    match serde_json::from_str::<Value>(data) {
                        Ok(event) if event["type"] == "ready" => {
                            if ready_tx.is_none() {
                                continue;
                            }
                            match crate::system_proxy::SystemProxy::start(
                                &reader_settings,
                                &reader.resources,
                                &reader.confdir,
                            )
                            .await
                            {
                                Ok(helper) => system_proxy = helper,
                                Err(error) => {
                                    if let Some(tx) = ready_tx.take() {
                                        let _ = tx.send(Err(error));
                                    }
                                    continue;
                                }
                            }
                            ready_flag.store(true, Ordering::SeqCst);
                            reader
                                .update(
                                    &reader_app,
                                    config::state("running", &reader_settings, None),
                                )
                                .await;
                            if let Some(tx) = ready_tx.take() {
                                let _ = tx.send(Ok(()));
                            }
                        }
                        Ok(event) if event["type"] == "flow" => {
                            reader.accept(&reader_app, event["flow"].clone()).await
                        }
                        Ok(event) if event["type"] == "command" => {
                            let id = event["id"].as_str().unwrap_or("");
                            if let Some(sender) = reader.inner.lock().await.pending.remove(id) {
                                let result = if let Some(error) = event["error"].as_str() {
                                    Err(error.to_string())
                                } else {
                                    Ok(event["result"].clone())
                                };
                                let _ = sender.send(result);
                            }
                        }
                        Ok(event) if event["type"] == "job" => {
                            if let Some(id) = event["job"]["id"].as_str() {
                                reader
                                    .inner
                                    .lock()
                                    .await
                                    .jobs
                                    .insert(id.to_string(), event["job"].clone());
                                let _ = reader_app.emit("proxy:job", event["job"].clone());
                                reader.job_changed.notify_one();
                            }
                        }
                        Ok(event) if event["type"] == "diagnostic" => {
                            reader
                                .log(&reader_app, event["message"].as_str().unwrap_or("").into())
                                .await
                        }
                        Err(error) => {
                            reader
                                .log(&reader_app, format!("桥接数据错误：{error}"))
                                .await
                        }
                        _ => {}
                    }
                } else if !line.trim().is_empty() {
                    reader.log(&reader_app, line).await;
                }
            }
            if let Some(helper) = system_proxy {
                if let Err(error) = helper.stop().await {
                    reader.log(&reader_app, error.clone()).await;
                    return Err(error);
                }
            }
            Ok::<(), String>(())
        });
        let (reader, reader_app) = (self.clone(), app.clone());
        let stderr_task = tokio::spawn(async move {
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                reader.log(&reader_app, line).await;
            }
        });
        let engine = self.clone();
        tokio::spawn(async move {
            let (result, stopped) = tokio::select! {
                result = child.wait() => (result, false),
                _ = stop_rx => {
                    let mut stdin = stdin.lock().await;
                    let _ = stdin.write_all(b"@mitm-desktop:shutdown\n").await;
                    let _ = stdin.shutdown().await;
                    drop(stdin);
                    let result = match tokio::time::timeout(std::time::Duration::from_secs(5), child.wait()).await {
                        Ok(result) => result,
                        Err(_) => { let _ = child.kill().await; child.wait().await }
                    };
                    (result, true)
                }
            };
            let proxy_error = match stdout_task.await {
                Ok(Err(error)) => Some(error),
                Err(error) => Some(error.to_string()),
                _ => None,
            };
            let _ = stderr_task.await;
            let success = result.is_ok_and(|status| status.success());
            let next = if let Some(error) = proxy_error {
                config::state("error", &settings, Some(&error))
            } else if stopped || (success && has_ready.load(Ordering::SeqCst)) {
                config::state("stopped", &settings, None)
            } else {
                let message = engine
                    .inner
                    .lock()
                    .await
                    .logs
                    .last()
                    .and_then(|v| v["text"].as_str())
                    .unwrap_or("mitmdump 意外退出。")
                    .to_string();
                config::state("error", &settings, Some(&message))
            };
            {
                let mut inner = engine.inner.lock().await;
                inner.stop = None;
                inner.stdin = None;
                for flow in &mut inner.flows {
                    if !flow["breakpoint"].is_null() || flow["sse"]["closed"] == false {
                        flow["breakpoint"] = Value::Null;
                        if !flow["sse"].is_null() {
                            flow["sse"]["closed"] = json!(true);
                        }
                        let _ = app.emit("proxy:flow", flow.clone());
                    }
                }
                for job in inner.jobs.values_mut() {
                    if matches!(job["status"].as_str(), Some("running" | "stopping")) {
                        job["status"] = json!("cancelled");
                        job["finishedAt"] =
                            json!(chrono::Utc::now().timestamp_millis() as f64 / 1000.0);
                        let _ = app.emit("proxy:job", job.clone());
                    }
                }
                for (_, sender) in inner.pending.drain() {
                    let _ = sender.send(Err("引擎已退出。".into()));
                }
            }
            engine.update(&app, next).await;
            engine.job_changed.notify_one();
            drop(runtime);
            let _ = done_tx.send(true);
        });
        match tokio::time::timeout(std::time::Duration::from_secs(30), ready_rx).await {
            Ok(Ok(Ok(()))) => Ok(self.inner.lock().await.state.clone()),
            Ok(Ok(Err(error))) => {
                self.stop().await?;
                Err(error)
            }
            _ => {
                self.stop().await?;
                let inner = self.inner.lock().await;
                Err(inner.state["error"]
                    .as_str()
                    .unwrap_or("引擎启动超时或退出，请查看日志。")
                    .to_string())
            }
        }
    }
    pub async fn stop(&self) -> Result<Value> {
        let (sender, completed) = {
            let mut inner = self.inner.lock().await;
            (inner.stop.take(), inner.completed.clone())
        };
        if let Some(sender) = sender {
            let _ = sender.send(());
        }
        if let Some(mut done) = completed {
            if !*done.borrow() {
                let _ = done.wait_for(|value| *value).await;
            }
        }
        Ok(self.inner.lock().await.state.clone())
    }
    pub async fn clear(&self) {
        let mut inner = self.inner.lock().await;
        inner.flows.clear();
        inner.indices.clear();
    }
    pub async fn control(&self, mut command: Value) -> Result<Value> {
        if !matches!(
            command["action"].as_str(),
            Some(
                "status"
                    | "configure"
                    | "replay"
                    | "cancelReplay"
                    | "resolve"
                    | "serverReplay"
                    | "websocket"
            )
        ) {
            return Err("无效的引擎操作。".into());
        }
        let (id, stdin, receiver) = {
            let mut inner = self.inner.lock().await;
            if inner.state["status"] != "running" {
                return Err("请先开始抓包，调试操作需要运行中的引擎。".into());
            }
            let stdin = inner.stdin.clone().ok_or("引擎未就绪。")?;
            inner.command_id += 1;
            let id = inner.command_id.to_string();
            let (sender, receiver) = oneshot::channel();
            inner.pending.insert(id.clone(), sender);
            (id, stdin, receiver)
        };
        command["id"] = json!(id);
        let mut bytes = serde_json::to_vec(&command).map_err(|e| e.to_string())?;
        bytes.push(b'\n');
        if let Err(error) = stdin.lock().await.write_all(&bytes).await {
            self.inner.lock().await.pending.remove(&id);
            return Err(error.to_string());
        }
        let result = tokio::time::timeout(std::time::Duration::from_secs(15), receiver).await;
        self.inner.lock().await.pending.remove(&id);
        match result {
            Ok(Ok(value)) => value,
            Ok(Err(_)) => Err("引擎操作通道已关闭。".into()),
            Err(_) => Err("引擎操作超时，请查看日志。".into()),
        }
    }
    pub async fn selected(&self, ids: Vec<String>) -> Result<Vec<Value>> {
        let mut seen = std::collections::HashSet::new();
        let inner = self.inner.lock().await;
        ids.into_iter()
            .map(|id| {
                if !seen.insert(id.clone()) {
                    return Err("请求 ID 不能重复。".into());
                }
                inner
                    .indices
                    .get(&id)
                    .map(|i| inner.flows[*i].clone())
                    .ok_or_else(|| "请求已不存在，请刷新列表。".into())
            })
            .collect()
    }
    pub async fn options(&self, custom: &str) -> Result<Value> {
        let executable = config::executable(custom, &self.resources)?;
        let mut cmd = command(executable);
        cmd.args([
            "--options",
            "--set",
            &format!("confdir={}", self.confdir.display()),
            "-s",
        ])
        .arg(self.resources.join("proxy/options_schema.py"))
        .env("PYTHONIOENCODING", "utf-8")
        .kill_on_drop(true);
        let output = tokio::time::timeout(std::time::Duration::from_secs(20), cmd.output())
            .await
            .map_err(|_| "读取选项超时。")?
            .map_err(|e| e.to_string())?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).into());
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        let line = stdout
            .lines()
            .find_map(|line| line.strip_prefix("@mitm-options:"))
            .ok_or("引擎未返回选项列表。")?;
        let mut schema: Value = serde_json::from_str(line).map_err(|e| e.to_string())?;
        if let Some(options) = schema["options"].as_object_mut() {
            for (name, option) in options {
                option["managed"] = if config::MANAGED.contains(&name.as_str()) {
                    json!("由桌面抓包设置管理。")
                } else {
                    Value::Null
                };
            }
        }
        Ok(schema)
    }
    pub async fn data_task(&self, task: Value, executable: &str) -> Result<Value> {
        let mut cmd = command(config::executable(executable, &self.resources)?);
        let mut child = cmd
            .args(["-n", "-q", "--set"])
            .arg(format!("confdir={}", self.confdir.display()))
            .arg("-s")
            .arg(self.resources.join("proxy/desktop_worker.py"))
            .env("PYTHONIOENCODING", "utf-8")
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| e.to_string())?;
        if let Some(mut stdin) = child.stdin.take() {
            let bytes = serde_json::to_vec(&task).map_err(|e| e.to_string())?;
            stdin.write_all(&bytes).await.map_err(|e| e.to_string())?;
            stdin.write_all(b"\n").await.map_err(|e| e.to_string())?;
        }
        let output =
            tokio::time::timeout(std::time::Duration::from_secs(30), child.wait_with_output())
                .await
                .map_err(|_| "离线操作超时。")?
                .map_err(|e| e.to_string())?;
        let stdout = String::from_utf8_lossy(&output.stdout);
        let line = stdout
            .lines()
            .find_map(|line| line.strip_prefix("@mitm-worker:"))
            .ok_or_else(|| format!("离线操作失败：{}", String::from_utf8_lossy(&output.stderr)))?;
        let value: Value = serde_json::from_str(line).map_err(|e| e.to_string())?;
        if let Some(error) = value["error"].as_str() {
            return Err(error.into());
        }
        Ok(value["result"].clone())
    }
}
