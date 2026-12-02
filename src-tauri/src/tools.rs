use crate::config::Result;
use serde_json::{Value, json};
pub fn defaults() -> Value {
    json!({"breakpoints":[],"mapLocal":[],"mapRemote":[]})
}
pub fn validate(value: Value) -> Result<Value> {
    if !value.is_object() {
        return Err("调试规则必须是对象。".into());
    }
    let mut result = defaults();
    for group in ["breakpoints", "mapLocal", "mapRemote"] {
        let rules = value[group].as_array().ok_or("规则列表无效。")?;
        if rules.len() > 200 {
            return Err("每类规则最多 200 项。".into());
        }
        let mut ids = std::collections::HashSet::new();
        for rule in rules {
            let id = rule["id"].as_str().ok_or("规则 ID 无效。")?;
            if !ids.insert(id)
                || !rule["enabled"].is_boolean()
                || !rule["filter"]
                    .as_str()
                    .is_some_and(|s| !s.trim().is_empty())
            {
                return Err("规则格式无效。".into());
            }
            match group {
                "breakpoints" => {
                    if !matches!(rule["stage"].as_str(), Some("request" | "response")) {
                        return Err("断点阶段无效。".into());
                    }
                }
                "mapLocal" => {
                    if !rule["file"]
                        .as_str()
                        .is_some_and(|s| std::path::Path::new(s).is_absolute())
                        || !rule["statusCode"]
                            .as_u64()
                            .is_some_and(|n| (200..=599).contains(&n))
                        || !rule["contentType"]
                            .as_str()
                            .is_some_and(|s| !s.contains(['\r', '\n']))
                    {
                        return Err("本地映射配置无效。".into());
                    }
                }
                _ => {
                    let url = url::Url::parse(rule["url"].as_str().ok_or("远程映射地址无效。")?)
                        .map_err(|e| e.to_string())?;
                    if !["http", "https"].contains(&url.scheme())
                        || url.host_str().is_none()
                        || !url.username().is_empty()
                        || url.password().is_some()
                    {
                        return Err("远程映射需要 HTTP/HTTPS 完整地址。".into());
                    }
                }
            }
        }
        result[group] = json!(rules);
    }
    Ok(result)
}
