use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::path::PathBuf;

pub type Result<T> = std::result::Result<T, String>;
pub const MANAGED: &[&str] = &[
    "mode",
    "listen_host",
    "listen_port",
    "confdir",
    "server",
    "termlog_verbosity",
    "flow_detail",
];

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub port: u16,
    pub executable: String,
    pub capture_proxy: bool,
    pub system_proxy: bool,
    pub tls_key_log: String,
    pub capture_local: bool,
    pub local_targets: String,
    pub upstream_enabled: bool,
    pub upstream_url: String,
    pub listen_host: String,
    pub extra_modes: Vec<String>,
    pub native_options: Map<String, Value>,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            port: 8080,
            executable: String::new(),
            capture_proxy: false,
            system_proxy: false,
            tls_key_log: String::new(),
            capture_local: true,
            local_targets: String::new(),
            upstream_enabled: false,
            upstream_url: "http://127.0.0.1:7890".into(),
            listen_host: "127.0.0.1".into(),
            extra_modes: vec![],
            native_options: Map::new(),
        }
    }
}
impl Settings {
    pub fn validate(mut self) -> Result<Self> {
        if self.tls_key_log.len() > 4096
            || self.tls_key_log.contains(['\r', '\n', '\0'])
            || (!self.tls_key_log.is_empty()
                && !std::path::Path::new(&self.tls_key_log).is_absolute())
        {
            return Err("TLS 密钥日志必须使用绝对路径。".into());
        }
        if self.system_proxy
            && self.capture_proxy
            && ![
                "127.0.0.1",
                "localhost",
                "0.0.0.0",
                "::1",
                "::",
                "[::1]",
                "[::]",
            ]
            .contains(&self.listen_host.as_str())
        {
            return Err("自动系统代理需要监听本机地址或所有接口。".into());
        }
        if self.port < 1024 {
            return Err("端口必须在 1024–65535 之间。".into());
        }
        if self.executable.len() > 4096
            || self.listen_host.is_empty()
            || self.listen_host.len() > 255
            || self
                .listen_host
                .chars()
                .any(|c| c.is_whitespace() || c == '\0')
        {
            return Err("监听地址或引擎路径无效。".into());
        }
        if self.local_targets.len() > 2048
            || self.local_targets.contains([':', '@', '\r', '\n', '\0'])
        {
            return Err("无效的应用筛选条件。".into());
        }
        self.local_targets = if self.local_targets.trim().is_empty() {
            String::new()
        } else {
            let targets: Vec<_> = self.local_targets.split(',').map(str::trim).collect();
            if targets.iter().any(|t| t.is_empty() || *t == "!") {
                return Err("进程筛选不能包含空项。".into());
            }
            targets.join(",")
        };
        if self.extra_modes.len() > 16
            || self
                .extra_modes
                .iter()
                .any(|m| m.trim().is_empty() || m.len() > 2048 || m.contains(['\r', '\n', '\0']))
        {
            return Err("附加抓包模式格式不正确。".into());
        }
        if self.upstream_enabled {
            let parsed =
                url::Url::parse(self.upstream_url.trim()).map_err(|_| "无效的上游代理地址。")?;
            if !["http", "https"].contains(&parsed.scheme())
                || parsed.host_str().is_none()
                || !parsed.username().is_empty()
                || parsed.password().is_some()
                || parsed.path() != "/"
                || parsed.query().is_some()
                || parsed.fragment().is_some()
            {
                return Err("上游代理只支持不带路径、账号密码的 HTTP/HTTPS 地址。".into());
            }
            let host = parsed.host_str().unwrap_or("");
            if self.capture_proxy
                && parsed.port_or_known_default() == Some(self.port)
                && (host == "localhost" || host == "[::1]" || host.starts_with("127."))
            {
                return Err("上游代理不能指向自身监听端口。".into());
            }
            self.upstream_url = parsed.origin().ascii_serialization();
        }
        if self.native_options.len() > 512 {
            return Err("原生选项数量过多。".into());
        }
        for (name, value) in &self.native_options {
            if MANAGED.contains(&name.as_str())
                || !name
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
            {
                return Err(format!("选项 {name} 由桌面管理或名称无效。"));
            }
            if !(value.is_null()
                || value.is_boolean()
                || value.is_string()
                || value.is_i64()
                || value
                    .as_array()
                    .is_some_and(|a| a.iter().all(Value::is_string)))
            {
                return Err(format!("选项 {name} 类型无效。"));
            }
        }
        Ok(self)
    }
    pub fn mode_args(&self) -> Result<Vec<String>> {
        if !self.capture_proxy && !self.capture_local && self.extra_modes.is_empty() {
            return Err("请至少启用一种抓包模式。".into());
        }
        let mut args = vec![];
        if self.capture_proxy {
            args.extend([
                "--mode".into(),
                if self.upstream_enabled {
                    format!(
                        "upstream:{}@{}:{}",
                        self.upstream_url, self.listen_host, self.port
                    )
                } else {
                    format!("regular@{}:{}", self.listen_host, self.port)
                },
            ]);
        }
        if self.capture_local {
            args.extend([
                "--mode".into(),
                if self.local_targets.is_empty() {
                    "local".into()
                } else {
                    format!("local:{}", self.local_targets)
                },
            ]);
        }
        for mode in &self.extra_modes {
            args.extend(["--mode".into(), mode.trim().into()]);
        }
        if !self.extra_modes.is_empty() {
            args.extend(["--listen-host".into(), self.listen_host.clone()]);
        }
        Ok(args)
    }
}
pub fn executable(custom: &str, resources: &std::path::Path) -> Result<PathBuf> {
    if !custom.is_empty() {
        let path = PathBuf::from(custom);
        if !path.is_absolute() || !path.is_file() {
            return Err("mitmdump 路径必须是存在的可执行文件的绝对路径。".into());
        }
        return Ok(path);
    }
    let name = if cfg!(windows) {
        "mitmdump.exe"
    } else {
        "mitmdump"
    };
    let mut candidates = vec![resources.join("vendor").join(name)];
    if let Some(programs) = std::env::var_os("ProgramFiles") {
        candidates.push(PathBuf::from(programs).join("mitmproxy/bin").join(name));
    }
    if let Some(home) = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")) {
        candidates.push(PathBuf::from(home).join(".local/bin").join(name));
    }
    if let Some(paths) = std::env::var_os("PATH") {
        candidates.extend(std::env::split_paths(&paths).map(|path| path.join(name)));
    }
    Ok(candidates
        .into_iter()
        .find(|path| path.is_file())
        .unwrap_or_else(|| name.into()))
}
pub fn state(status: &str, settings: &Settings, error: Option<&str>) -> Value {
    json!({"status":status,"port":settings.port,"executable":settings.executable,"error":error})
}
pub fn validate_options(values: &Map<String, Value>, schema: &Value) -> Result<()> {
    for (name, value) in values {
        let option = schema["options"]
            .get(name)
            .ok_or_else(|| format!("当前引擎不支持选项 {name}。"))?;
        let kind = option["type"].as_str().unwrap_or("");
        let valid = if value.is_null() {
            kind.starts_with("optional ")
        } else {
            match kind.trim_start_matches("optional ") {
                "str" => value.is_string(),
                "bool" => value.is_boolean(),
                "int" => value.is_i64(),
                "sequence of str" => value
                    .as_array()
                    .is_some_and(|a| a.iter().all(Value::is_string)),
                _ => false,
            }
        };
        if !valid {
            return Err(format!("选项 {name} 不符合类型 {kind}。"));
        }
        if let Some(choices) = option["choices"].as_array().filter(|a| !a.is_empty()) {
            let matches = value.is_null()
                || value.as_array().map_or_else(
                    || choices.contains(value),
                    |a| a.iter().all(|v| choices.contains(v)),
                );
            if !matches {
                return Err(format!("选项 {name} 不符合可选值。"));
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn system_proxy_defaults_off_and_requires_a_local_listener() {
        assert!(!Settings::default().system_proxy);
        let settings: Settings = serde_json::from_value(json!({"captureProxy":true})).unwrap();
        assert!(!settings.system_proxy);
        assert!(
            Settings {
                system_proxy: true,
                capture_proxy: true,
                listen_host: "192.0.2.1".into(),
                ..Default::default()
            }
            .validate()
            .is_err()
        );
        assert!(
            Settings {
                system_proxy: true,
                capture_proxy: true,
                listen_host: "0.0.0.0".into(),
                ..Default::default()
            }
            .validate()
            .is_ok()
        );
    }
    #[test]
    fn modes_validate_and_match_desktop_contract() {
        let mut settings = Settings::default();
        assert_eq!(settings.mode_args().unwrap(), vec!["--mode", "local"]);
        settings.capture_local = false;
        assert!(settings.mode_args().is_err());
        settings.capture_proxy = true;
        settings.upstream_enabled = true;
        settings.upstream_url = "http://127.0.0.1:7890".into();
        let settings = settings.validate().unwrap();
        assert_eq!(
            settings.mode_args().unwrap(),
            vec!["--mode", "upstream:http://127.0.0.1:7890@127.0.0.1:8080"]
        );
        assert!(
            Settings {
                upstream_enabled: true,
                upstream_url: "socks5://localhost:1080".into(),
                ..Default::default()
            }
            .validate()
            .is_err()
        );
        assert!(
            Settings {
                capture_proxy: true,
                upstream_enabled: true,
                upstream_url: "http://localhost:8080".into(),
                ..Default::default()
            }
            .validate()
            .is_err()
        );
        assert!(
            Settings {
                local_targets: "chrome.exe,,123".into(),
                ..Default::default()
            }
            .validate()
            .is_err()
        );
        assert!(
            Settings {
                native_options: serde_json::from_value(json!({"confdir":"elsewhere"})).unwrap(),
                ..Default::default()
            }
            .validate()
            .is_err()
        );
    }
    #[test]
    fn native_types_and_choices_are_checked() {
        let schema = json!({"options":{"http2":{"type":"bool"},"connection_strategy":{"type":"str","choices":["eager","lazy"]},"ignore_hosts":{"type":"sequence of str"}}});
        let good = serde_json::from_value(
            json!({"http2":false,"connection_strategy":"lazy","ignore_hosts":["example.com"]}),
        )
        .unwrap();
        validate_options(&good, &schema).unwrap();
        let bad = serde_json::from_value(json!({"http2":"false"})).unwrap();
        assert!(validate_options(&bad, &schema).is_err());
        let bad = serde_json::from_value(json!({"connection_strategy":"invalid"})).unwrap();
        assert!(validate_options(&bad, &schema).is_err());
    }
    #[test]
    fn combined_modes_bind_only_the_explicit_proxy() {
        let settings = Settings {
            capture_proxy: true,
            capture_local: true,
            ..Default::default()
        };
        assert_eq!(
            settings.mode_args().unwrap(),
            vec!["--mode", "regular@127.0.0.1:8080", "--mode", "local"]
        );
        let settings = Settings {
            extra_modes: vec!["socks5".into()],
            ..settings
        };
        assert_eq!(
            settings.mode_args().unwrap(),
            vec![
                "--mode",
                "regular@127.0.0.1:8080",
                "--mode",
                "local",
                "--mode",
                "socks5",
                "--listen-host",
                "127.0.0.1"
            ]
        );
    }
}
