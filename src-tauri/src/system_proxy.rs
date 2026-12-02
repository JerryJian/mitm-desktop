use crate::config::{Result, Settings};
use std::path::Path;

pub struct SystemProxy {
    #[cfg(windows)]
    child: tokio::process::Child,
}

impl SystemProxy {
    pub async fn start(
        settings: &Settings,
        resources: &Path,
        confdir: &Path,
    ) -> Result<Option<Self>> {
        if !settings.system_proxy || !settings.capture_proxy {
            return Ok(None);
        }
        #[cfg(not(windows))]
        {
            let _ = (resources, confdir);
            Err("自动设置系统代理仅支持 Windows。".into())
        }
        #[cfg(windows)]
        {
            use tokio::io::{AsyncBufReadExt, BufReader};
            let root = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
            let mut command = crate::engine::command(
                std::path::PathBuf::from(root)
                    .join("System32/WindowsPowerShell/v1.0/powershell.exe"),
            );
            let mut child = command
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-File",
                ])
                .arg(resources.join("proxy/system_proxy.ps1"))
                .arg("-BackupPath")
                .arg(confdir.join("system-proxy-backup.json"))
                .arg("-Port")
                .arg(settings.port.to_string())
                .arg("-OwnerPid")
                .arg(std::process::id().to_string())
                .arg("-HostName")
                .arg(&settings.listen_host)
                .stdin(std::process::Stdio::piped())
                .stdout(std::process::Stdio::piped())
                .stderr(std::process::Stdio::piped())
                .spawn()
                .map_err(|e| format!("无法设置系统代理：{e}"))?;
            let mut lines = BufReader::new(child.stdout.take().ok_or("无系统代理 stdout")?).lines();
            let ready =
                tokio::time::timeout(std::time::Duration::from_secs(15), lines.next_line()).await;
            if matches!(ready, Ok(Ok(Some(ref line))) if line == "READY") {
                Ok(Some(Self { child }))
            } else {
                let helper = Self { child };
                helper.stop().await?;
                Err("设置 Windows 系统代理失败或超时。".into())
            }
        }
    }

    pub async fn stop(self) -> Result<()> {
        #[cfg(windows)]
        {
            use tokio::io::AsyncWriteExt;
            let mut child = self.child;
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(b"\n").await;
            }
            let output = child.wait_with_output().await.map_err(|e| e.to_string())?;
            if !output.status.success() || !output.stderr.is_empty() {
                return Err(format!(
                    "系统代理恢复失败：{}",
                    String::from_utf8_lossy(&output.stderr)
                ));
            }
        }
        Ok(())
    }
}
