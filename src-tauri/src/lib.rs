mod config;
mod engine;
mod files;
mod session;
mod system_proxy;
mod tools;

use config::{Result, Settings};
use engine::Engine;
use serde_json::{Value, json};
use std::{
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use tokio::sync::Mutex;

pub struct Desktop {
    engine: Engine,
    replay_engine: Engine,
    settings: Mutex<Settings>,
    settings_path: PathBuf,
    operation: Mutex<()>,
    exiting: AtomicBool,
}
#[tauri::command]
fn platform() -> &'static str {
    if cfg!(windows) {
        "win32"
    } else if cfg!(target_os = "macos") {
        "darwin"
    } else {
        "linux"
    }
}
#[tauri::command]
async fn snapshot(state: State<'_, Arc<Desktop>>) -> Result<Value> {
    let capture = state.engine.inner.lock().await;
    Ok(
        json!({"state":capture.state,"flows":capture.flows,"logs":capture.logs,"jobs":capture.jobs.values().collect::<Vec<_>>()}),
    )
}
#[tauri::command]
async fn control(state: State<'_, Arc<Desktop>>, command: Value) -> Result<Value> {
    if command["action"] == "cancelReplay"
        && state.replay_engine.inner.lock().await.state["status"] == "running"
    {
        return state.replay_engine.control(command).await;
    }
    state.engine.control(command).await
}
#[tauri::command]
async fn replay(app: AppHandle, state: State<'_, Arc<Desktop>>, command: Value) -> Result<Value> {
    if command["action"] != "replay" {
        return Err("无效的重发操作。".into());
    }
    let _guard = state.operation.lock().await;
    let status = state.engine.inner.lock().await.state["status"]
        .as_str()
        .unwrap_or("")
        .to_string();
    if status == "running" {
        return state.engine.control(command).await;
    }
    if matches!(status.as_str(), "starting" | "stopping") {
        return Err("引擎正在切换状态，请稍后发送。".into());
    }
    let mut settings = state.settings.lock().await.clone();
    settings.capture_proxy = false;
    settings.capture_local = false;
    settings.system_proxy = false;
    settings.extra_modes.clear();
    state.replay_engine.clear().await;
    {
        let mut capture = state.replay_engine.inner.lock().await;
        capture.jobs.clear();
        capture.logs.clear();
    }
    let result = async {
        state.replay_engine.start(app.clone(), settings).await?;
        let result = state.replay_engine.control(command).await?;
        let id = result["job"]["id"]
            .as_str()
            .ok_or("无效的重发任务。")?
            .to_string();
        loop {
            let changed = state.replay_engine.job_changed.notified();
            let capture = state.replay_engine.inner.lock().await;
            if let Some(job) = capture.jobs.get(&id) {
                if job["status"] == "completed" {
                    return Ok(json!({"job": job}));
                }
                if matches!(job["status"].as_str(), Some("failed" | "cancelled")) {
                    return Err(job["error"]
                        .as_str()
                        .unwrap_or("独立重发任务失败或取消。")
                        .to_string());
                }
            }
            if matches!(capture.state["status"].as_str(), Some("error" | "stopped")) {
                return Err("独立重发引擎已退出。".into());
            }
            drop(capture);
            changed.await;
        }
    }
    .await;
    let stopped = state.replay_engine.stop().await;
    {
        let runner = state.replay_engine.inner.lock().await;
        let mut capture = state.engine.inner.lock().await;
        for flow in &runner.flows {
            let id = flow["id"].as_str().ok_or("无效请求 ID")?.to_string();
            if let Some(index) = capture.indices.get(&id).copied() {
                capture.flows[index] = flow.clone();
            } else {
                let index = capture.flows.len();
                capture.indices.insert(id, index);
                capture.flows.push(flow.clone());
            }
        }
        capture.jobs.extend(runner.jobs.clone());
        capture.logs.extend(runner.logs.clone());
        let excess = capture.logs.len().saturating_sub(100);
        capture.logs.drain(..excess);
    }
    stopped?;
    result
}
#[tauri::command]
async fn data_task(state: State<'_, Arc<Desktop>>, task: Value) -> Result<Value> {
    let executable = state.settings.lock().await.executable.clone();
    state.engine.data_task(task, &executable).await
}
#[tauri::command]
async fn tools(state: State<'_, Arc<Desktop>>) -> Result<Value> {
    let file = state.engine.confdir.join("desktop-tools.json");
    if !file.exists() {
        return Ok(tools::defaults());
    }
    tools::validate(
        serde_json::from_slice(&std::fs::read(file).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?,
    )
}
#[tauri::command]
async fn save_tools(state: State<'_, Arc<Desktop>>, value: Value) -> Result<Value> {
    let _guard = state.operation.lock().await;
    let value = tools::validate(value)?;
    let status = state.engine.inner.lock().await.state["status"]
        .as_str()
        .unwrap_or("")
        .to_string();
    if status == "starting" || status == "stopping" {
        return Err("引擎正在切换状态，请稍后保存规则。".into());
    }
    if status == "running" {
        state
            .engine
            .control(json!({"action":"configure","tools":value}))
            .await?;
    }
    let file = state.engine.confdir.join("desktop-tools.json");
    std::fs::write(file, serde_json::to_vec(&value).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    Ok(value)
}
#[tauri::command]
async fn pick_local_file(app: AppHandle) -> Result<Option<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("选择本地映射文件")
            .blocking_pick_file()
            .map(|file| {
                file.into_path()
                    .map(|p| p.to_string_lossy().into_owned())
                    .map_err(|e| e.to_string())
            })
            .transpose()
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn settings(state: State<'_, Arc<Desktop>>) -> Result<Settings> {
    Ok(state.settings.lock().await.clone())
}
#[tauri::command]
async fn engine_options(
    state: State<'_, Arc<Desktop>>,
    executable: Option<String>,
) -> Result<Value> {
    let custom = executable.unwrap_or(state.settings.lock().await.executable.clone());
    state.engine.options(&custom).await
}
#[tauri::command]
async fn save_settings(state: State<'_, Arc<Desktop>>, value: Settings) -> Result<Settings> {
    let _guard = state.operation.lock().await;
    if state
        .engine
        .inner
        .lock()
        .await
        .completed
        .as_ref()
        .is_some_and(|done| !*done.borrow())
    {
        return Err("请先停止抓包，再修改配置。".into());
    }
    let settings = value.validate()?;
    if !settings.native_options.is_empty() {
        let schema = state.engine.options(&settings.executable).await?;
        config::validate_options(&settings.native_options, &schema)?;
    }
    let bytes = serde_json::to_vec_pretty(&settings).map_err(|e| e.to_string())?;
    std::fs::write(&state.settings_path, bytes).map_err(|e| e.to_string())?;
    *state.settings.lock().await = settings.clone();
    Ok(settings)
}
#[tauri::command]
async fn start(app: AppHandle, state: State<'_, Arc<Desktop>>) -> Result<Value> {
    let _guard = state.operation.lock().await;
    let settings = state.settings.lock().await.clone();
    state.engine.start(app, settings).await
}
#[tauri::command]
async fn stop(app: AppHandle, state: State<'_, Arc<Desktop>>) -> Result<Value> {
    state.replay_engine.stop().await?;
    let active = state
        .engine
        .inner
        .lock()
        .await
        .completed
        .as_ref()
        .is_some_and(|done| !*done.borrow());
    if active {
        let settings = state.settings.lock().await.clone();
        state
            .engine
            .update(&app, config::state("stopping", &settings, None))
            .await;
    }
    state.engine.stop().await
}
#[tauri::command]
async fn clear(state: State<'_, Arc<Desktop>>) -> Result<()> {
    if state
        .engine
        .inner
        .lock()
        .await
        .flows
        .iter()
        .any(|flow| !flow["breakpoint"].is_null())
    {
        return Err("请先处理暂停中的请求，再清空列表。".into());
    }
    state.engine.clear().await;
    Ok(())
}

async fn save_file(app: AppHandle, flows: Vec<Value>, har: bool) -> Result<Option<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        let extension = if har { "har" } else { "mitm-session" };
        let file = app
            .dialog()
            .file()
            .set_file_name(format!(
                "session-{}.{}",
                chrono::Local::now().format("%Y-%m-%d"),
                extension
            ))
            .add_filter(
                if har {
                    "HTTP Archive"
                } else {
                    "MITM Desktop 会话"
                },
                &[extension],
            )
            .blocking_save_file();
        let Some(file) = file else { return Ok(None) };
        let path = file.into_path().map_err(|e| e.to_string())?;
        session::write_session(&path, &flows, har)?;
        Ok(Some(path.to_string_lossy().into()))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn save_session(
    app: AppHandle,
    state: State<'_, Arc<Desktop>>,
    ids: Vec<String>,
) -> Result<Option<String>> {
    save_file(app, state.engine.selected(ids).await?, false).await
}
#[tauri::command]
async fn export_har(
    app: AppHandle,
    state: State<'_, Arc<Desktop>>,
    ids: Vec<String>,
) -> Result<Option<String>> {
    save_file(app, state.engine.selected(ids).await?, true).await
}
#[tauri::command]
async fn open_session(app: AppHandle, state: State<'_, Arc<Desktop>>) -> Result<Option<Value>> {
    let _guard = state.operation.lock().await;
    if state
        .engine
        .inner
        .lock()
        .await
        .completed
        .as_ref()
        .is_some_and(|done| !*done.borrow())
    {
        return Err("请先停止抓包，再打开会话。".into());
    }
    let result =
        tauri::async_runtime::spawn_blocking(move || -> Result<Option<(PathBuf, Vec<Value>)>> {
            let Some(file) = app
                .dialog()
                .file()
                .add_filter("MITM Desktop 会话", &["mitm-session"])
                .blocking_pick_file()
            else {
                return Ok(None);
            };
            let path = file.into_path().map_err(|e| e.to_string())?;
            let file = std::fs::File::open(&path).map_err(|e| e.to_string())?;
            let data: Value = serde_json::from_reader(std::io::BufReader::new(file))
                .map_err(|e| e.to_string())?;
            Ok(Some((path, session::validate(&data)?)))
        })
        .await
        .map_err(|e| e.to_string())??;
    let Some((path, flows)) = result else {
        return Ok(None);
    };
    state.engine.clear().await;
    // A single open-session response avoids thousands of redundant IPC events.
    {
        let mut capture = state.engine.inner.lock().await;
        for flow in &flows {
            let id = flow["id"].as_str().ok_or("无效 ID")?.to_string();
            if let Some(index) = capture.indices.get(&id).copied() {
                capture.flows[index] = flow.clone();
            } else {
                let index = capture.flows.len();
                capture.indices.insert(id, index);
                capture.flows.push(flow.clone());
            }
        }
    }
    Ok(Some(
        json!({"flows":flows,"name":path.file_name().unwrap_or_default().to_string_lossy()}),
    ))
}
#[tauri::command]
async fn import_flows(state: State<'_, Arc<Desktop>>, flows: Value) -> Result<()> {
    let _guard = state.operation.lock().await;
    let mut capture = state.engine.inner.lock().await;
    if capture
        .completed
        .as_ref()
        .is_some_and(|done| !*done.borrow())
    {
        return Err("请先停止抓包，再导入会话。".into());
    }
    let flows =
        session::validate(&json!({"format":"mitm-desktop-session","version":1,"flows":flows}))?;
    capture.indices.clear();
    for (index, flow) in flows.iter().enumerate() {
        capture
            .indices
            .insert(flow["id"].as_str().ok_or("无效 ID")?.to_string(), index);
    }
    capture.flows = flows;
    Ok(())
}
#[tauri::command]
async fn pick_executable(app: AppHandle) -> Result<Option<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("选择 mitmdump 可执行文件")
            .blocking_pick_file()
            .map(|file| {
                file.into_path()
                    .map(|p| p.to_string_lossy().into_owned())
                    .map_err(|e| e.to_string())
            })
            .transpose()
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
fn certificates(app: AppHandle, state: State<'_, Arc<Desktop>>) -> Result<()> {
    app.opener()
        .open_path(
            state.engine.confdir.to_string_lossy().as_ref(),
            None::<&str>,
        )
        .map_err(|e| e.to_string())
}
#[tauri::command]
fn open_docs(app: AppHandle) -> Result<()> {
    app.opener()
        .open_url(
            "https://docs.mitmproxy.org/stable/concepts/certificates/",
            None::<&str>,
        )
        .map_err(|e| e.to_string())
}
#[tauri::command]
fn write_clipboard(app: AppHandle, text: String) -> Result<()> {
    app.clipboard().write_text(text).map_err(|e| e.to_string())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            let data = if cfg!(debug_assertions) {
                std::env::var_os("MITM_DESKTOP_TEST_DATA")
                    .map(PathBuf::from)
                    .unwrap_or(app.path().app_data_dir()?)
            } else {
                app.path().app_data_dir()?
            };
            std::fs::create_dir_all(data.join("mitmproxy"))?;
            let resources = if cfg!(debug_assertions) {
                PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                    .parent()
                    .unwrap()
                    .to_path_buf()
            } else {
                app.path().resource_dir()?
            };
            let settings_path = data.join("settings.json");
            let saved = std::fs::read(&settings_path)
                .ok()
                .and_then(|data| serde_json::from_slice::<Settings>(&data).ok())
                .and_then(|value| value.validate().ok())
                .unwrap_or_default();
            let engine = Engine::new(resources, data.join("mitmproxy"));
            let mut replay_engine = Engine::new(engine.resources.clone(), engine.confdir.clone());
            replay_engine.replay_only = true;
            app.manage(Arc::new(Desktop {
                engine,
                replay_engine,
                settings: Mutex::new(saved),
                settings_path,
                operation: Mutex::new(()),
                exiting: AtomicBool::new(false),
            }));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            platform,
            snapshot,
            control,
            replay,
            data_task,
            tools,
            save_tools,
            pick_local_file,
            files::read_data_file,
            files::save_data_file,
            settings,
            engine_options,
            save_settings,
            start,
            stop,
            clear,
            save_session,
            export_har,
            open_session,
            import_flows,
            pick_executable,
            certificates,
            open_docs,
            write_clipboard
        ])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let state = window.state::<Arc<Desktop>>().inner().clone();
                if !state.exiting.swap(true, Ordering::SeqCst) {
                    let app = window.app_handle().clone();
                    tauri::async_runtime::spawn(async move {
                        let _ = state.replay_engine.stop().await;
                        let _ = state.engine.stop().await;
                        app.exit(0);
                    });
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("无法初始化 Tauri 桌面应用")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { api, .. } = event {
                let state = app.state::<Arc<Desktop>>().inner().clone();
                if !state.exiting.swap(true, Ordering::SeqCst) {
                    api.prevent_exit();
                    let app = app.clone();
                    tauri::async_runtime::spawn(async move {
                        let _ = state.replay_engine.stop().await;
                        let _ = state.engine.stop().await;
                        app.exit(0);
                    });
                }
            }
        });
}
