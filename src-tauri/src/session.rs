use crate::config::Result;
use base64::{Engine, prelude::BASE64_STANDARD};
use serde_json::{Value, json};
use std::io::Write;

fn message(value: &Value) -> bool {
    value["headers"].as_array().is_some_and(|rows| {
        rows.iter().all(|row| {
            row.as_array()
                .is_some_and(|p| p.len() == 2 && p.iter().all(Value::is_string))
        })
    }) && value["body"].is_string()
        && value["contentType"].is_string()
        && value["httpVersion"].is_string()
        && value["bodySize"].as_u64().is_some()
        && value["timestampStart"].is_number()
        && (value["timestampEnd"].is_null() || value["timestampEnd"].is_number())
        && value["truncated"].is_boolean()
}
pub fn validate(data: &Value) -> Result<Vec<Value>> {
    if data["format"] != "mitm-desktop-session" || data["version"] != 1 {
        return Err("不支持的会话格式。".into());
    }
    let flows = data["flows"].as_array().ok_or("会话请求列表无效。")?;
    for flow in flows {
        if !flow["id"].is_string()
            || !message(&flow["request"])
            || !["method", "url", "host", "path", "scheme"]
                .iter()
                .all(|key| flow["request"][key].is_string())
            || !(flow["error"].is_null() || flow["error"].is_string())
            || !(flow["response"].is_null()
                || (message(&flow["response"])
                    && flow["response"]["statusCode"].is_i64()
                    && flow["response"]["reason"].is_string()))
        {
            return Err("会话文件包含无效的请求数据。".into());
        }
    }
    let mut result = flows.clone();
    for flow in &mut result {
        if !flow["websocket"].is_null() {
            let messages = flow["websocket"]["messages"]
                .as_array()
                .ok_or("WebSocket 消息格式无效。")?;
            if messages.iter().any(|message| {
                !message["index"].is_u64()
                    || !message["fromClient"].is_boolean()
                    || !message["isText"].is_boolean()
                    || !message["content"].is_string()
                    || !message["timestamp"].is_number()
            }) {
                return Err("WebSocket 消息格式无效。".into());
            }
        }
        flow["breakpoint"] = Value::Null;
        if !flow["sse"].is_null() {
            if !flow["sse"]["closed"].is_boolean()
                || (!flow["sse"]["error"].is_null() && !flow["sse"]["error"].is_string())
                || (!flow["sse"]["buffered"].is_null() && !flow["sse"]["buffered"].is_boolean())
            {
                return Err("会话文件包含无效的 SSE 状态。".into());
            }
            flow["sse"]["closed"] = json!(true);
        }
        if !flow["websocket"].is_null() {
            flow["websocket"]["holding"] = json!(false);
            flow["websocket"]["pending"] = json!([]);
            flow["websocket"]["closed"] = json!(true);
        }
    }
    Ok(result)
}
fn num(value: &Value) -> f64 {
    value.as_f64().unwrap_or(0.0)
}
fn text(value: &Value) -> &str {
    value.as_str().unwrap_or("")
}
fn har_url(request: &Value) -> url::Url {
    if let Ok(url) = url::Url::parse(text(&request["url"])) {
        if ["http", "https", "ws", "wss"].contains(&url.scheme()) && url.host_str().is_some() {
            return url;
        }
    }
    let scheme =
        if ["https", "wss"].contains(&text(&request["scheme"])) || request["method"] == "CONNECT" {
            "https"
        } else {
            "http"
        };
    let host = text(&request["host"]);
    let host = if host.contains(':') && !host.starts_with('[') {
        format!("[{host}]")
    } else {
        host.to_string()
    };
    let port = request["port"]
        .as_u64()
        .filter(|p| *p > 0)
        .map(|p| format!(":{p}"))
        .unwrap_or_default();
    let path = if request["method"] == "CONNECT" {
        "/"
    } else {
        let path = text(&request["path"]);
        if path.starts_with('/') { path } else { "/" }
    };
    url::Url::parse(&format!("{scheme}://{host}{port}{path}"))
        .unwrap_or_else(|_| url::Url::parse(&format!("{scheme}://unknown.invalid/")).unwrap())
}
fn headers(value: &Value) -> Value {
    json!(
        value
            .as_array()
            .map(|rows| rows
                .iter()
                .map(|row| json!({"name":row[0], "value":row[1]}))
                .collect::<Vec<_>>())
            .unwrap_or_default()
    )
}
pub fn har_entry(flow: &Value) -> Value {
    let q = &flow["request"];
    let r = &flow["response"];
    let url = har_url(q);
    let send = (num(&q["timestampEnd"]) - num(&q["timestampStart"])).max(0.0) * 1000.0;
    let wait = if r.is_null() {
        0.0
    } else {
        (num(&r["timestampStart"])
            - q["timestampEnd"]
                .as_f64()
                .unwrap_or(num(&q["timestampStart"])))
        .max(0.0)
            * 1000.0
    };
    let receive = if r.is_null() {
        0.0
    } else {
        (num(&r["timestampEnd"]) - num(&r["timestampStart"])).max(0.0) * 1000.0
    };
    let started =
        chrono::DateTime::from_timestamp_millis((num(&q["timestampStart"]) * 1000.0) as i64)
            .map(|t| t.to_rfc3339_opts(chrono::SecondsFormat::Millis, true))
            .unwrap_or_else(|| "1970-01-01T00:00:00.000Z".into());
    let mut request = json!({
        "method":q["method"], "url":url.as_str(), "httpVersion":q["httpVersion"], "cookies":[],
        "headers":headers(&q["headers"]), "queryString":url.query_pairs().map(|(name,value)| json!({"name":name,"value":value})).collect::<Vec<_>>(),
        "headersSize":-1, "bodySize":q["bodySize"]
    });
    if url.as_str() != text(&q["url"]) {
        request["_originalUrl"] = q["url"].clone();
    }
    if num(&q["bodySize"]) > 0.0 {
        let data = BASE64_STANDARD.decode(text(&q["body"])).unwrap_or_default();
        request["postData"] = json!({"mimeType":q["contentType"],"text":String::from_utf8_lossy(&data),
            "comment":"Decoded UTF-8 request body; binary data may be lossy."});
    }
    if q["truncated"] == true {
        request["comment"] = json!("Request body was truncated in the source session.");
    }
    let redirect = r["headers"]
        .as_array()
        .and_then(|a| {
            a.iter()
                .find(|pair| text(&pair[0]).eq_ignore_ascii_case("location"))
        })
        .map(|pair| pair[1].clone())
        .unwrap_or(json!(""));
    let mut content = json!({"size":r["bodySize"].as_u64().unwrap_or(0),"mimeType":text(&r["contentType"]),
        "text":text(&r["body"]),"encoding":"base64"});
    if r["truncated"] == true {
        content["comment"] = json!("Response body was truncated in the source session.");
    }
    let mut entry = json!({"startedDateTime":started,"time":send+wait+receive,"request":request,
        "response":{"status":r["statusCode"].as_u64().unwrap_or(0),"statusText":r["reason"].as_str().or(flow["error"].as_str()).unwrap_or(""),
            "httpVersion":r["httpVersion"].as_str().unwrap_or(text(&q["httpVersion"])),"cookies":[],"headers":headers(&r["headers"]),
            "content":content,"redirectURL":redirect,"headersSize":-1,"bodySize":-1},
        "cache":{},"timings":{"send":send,"wait":wait,"receive":receive}});
    if !flow["error"].is_null() {
        entry["comment"] = flow["error"].clone();
    }
    entry
}
pub fn write_session(path: &std::path::Path, flows: &[Value], har: bool) -> Result<()> {
    let file = std::fs::File::create(path).map_err(|e| e.to_string())?;
    let mut file = std::io::BufWriter::new(file);
    let prefix = if har {
        concat!(
            r#"{"log":{"version":"1.2","creator":{"name":"MITM Desktop","version":""#,
            env!("CARGO_PKG_VERSION"),
            r#""},"entries":["#
        )
    } else {
        r#"{"format":"mitm-desktop-session","version":1,"flows":["#
    };
    file.write_all(prefix.as_bytes())
        .map_err(|e| e.to_string())?;
    for (i, flow) in flows.iter().enumerate() {
        if i > 0 {
            file.write_all(b",\n").map_err(|e| e.to_string())?;
        }
        serde_json::to_writer(&mut file, &if har { har_entry(flow) } else { flow.clone() })
            .map_err(|e| e.to_string())?;
    }
    file.write_all(if har { b"]}}" } else { b"]}" })
        .map_err(|e| e.to_string())?;
    file.flush().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn connect_and_binary_response_export() {
        let message = json!({"headers":[],"body":"","bodySize":0,"contentType":"","httpVersion":"HTTP/1.1","timestampStart":1000.0,"timestampEnd":1000.01,"truncated":false});
        let mut q = message.clone();
        q["method"] = json!("CONNECT");
        q["url"] = json!("example.com:443");
        q["host"] = json!("example.com");
        q["port"] = json!(443);
        q["scheme"] = json!("");
        q["path"] = json!("");
        let mut r = message;
        r["statusCode"] = json!(200);
        r["reason"] = json!("OK");
        r["body"] = json!("AAEC/w==");
        r["bodySize"] = json!(4);
        let flow = json!({"id":"a","request":q,"response":r,"error":null});
        let doc = json!({"format":"mitm-desktop-session","version":1,"flows":[flow]});
        let flows = validate(&doc).unwrap();
        let entry = har_entry(&flows[0]);
        assert_eq!(entry["request"]["url"], "https://example.com/");
        assert_eq!(entry["request"]["_originalUrl"], "example.com:443");
        assert_eq!(entry["response"]["content"]["text"], "AAEC/w==");
        let file = tempfile::NamedTempFile::new().unwrap();
        let many: Vec<_> = (0..3005)
            .map(|i| {
                let mut flow = flows[0].clone();
                flow["id"] = json!(format!("flow-{i}"));
                flow
            })
            .collect();
        write_session(file.path(), &many, false).unwrap();
        let data: Value =
            serde_json::from_reader(std::fs::File::open(file.path()).unwrap()).unwrap();
        assert_eq!(validate(&data).unwrap().len(), 3005);
        write_session(file.path(), &many[3003..], true).unwrap();
        let data: Value =
            serde_json::from_reader(std::fs::File::open(file.path()).unwrap()).unwrap();
        assert_eq!(data["log"]["entries"].as_array().unwrap().len(), 2);
        assert_eq!(
            data["log"]["entries"][0]["request"]["_originalUrl"],
            "example.com:443"
        );
    }
}
