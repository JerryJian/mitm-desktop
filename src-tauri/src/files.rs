use crate::config::Result;
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

#[tauri::command]
pub async fn read_data_file(app: AppHandle) -> Result<Option<Value>> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(file) = app.dialog().file().blocking_pick_file() else { return Ok(None) };
        let path = file.into_path().map_err(|e| e.to_string())?;
        let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
        Ok(Some(json!({"name":path.file_name().unwrap_or_default().to_string_lossy(),"content":STANDARD.encode(bytes)})))
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn save_data_file(
    app: AppHandle,
    name: String,
    content: String,
) -> Result<Option<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = STANDARD.decode(content).map_err(|e| e.to_string())?;
        let name = std::path::Path::new(&name)
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned();
        let Some(file) = app.dialog().file().set_file_name(name).blocking_save_file() else {
            return Ok(None);
        };
        let path = file.into_path().map_err(|e| e.to_string())?;
        std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|e| e.to_string())?
}
