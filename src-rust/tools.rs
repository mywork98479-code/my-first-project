use serde_json::{json, Value};
use std::process::Command;

pub fn open_local_app(app: &str) -> Value {
    let target = app.trim().to_lowercase();
    let allowed = [
        ("notepad", "notepad.exe"),
        ("calculator", "calc.exe"),
        ("calc", "calc.exe"),
        ("paint", "mspaint.exe"),
        ("explorer", "explorer.exe"),
        ("chrome", "chrome.exe"),
        ("edge", "msedge.exe"),
        ("vscode", "code"),
    ];
    let Some((_, exe)) = allowed.iter().find(|(k, _)| *k == target) else {
        return json!({
            "ok": false,
            "error": format!("App '{}' is not in safe allowlist", app)
        });
    };

    let launched = if cfg!(target_os = "windows") {
        Command::new("cmd").args(["/C", "start", "", exe]).spawn()
    } else {
        Command::new(exe).spawn()
    };

    match launched {
        Ok(_) => json!({ "ok": true, "app": target }),
        Err(e) => json!({ "ok": false, "error": e.to_string() }),
    }
}

pub fn search_local_files(query: &str) -> Value {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return json!({ "ok": false, "results": [] });
    }
    let home = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .unwrap_or_else(|_| ".".to_string());
    let roots = ["Desktop", "Documents", "Downloads"];
    let mut matches = Vec::new();
    for r in roots {
        let dir = std::path::Path::new(&home).join(r);
        if let Ok(entries) = std::fs::read_dir(dir) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if name.to_lowercase().contains(&q) {
                    matches.push(entry.path().to_string_lossy().to_string());
                    if matches.len() >= 25 {
                        break;
                    }
                }
            }
        }
    }
    json!({ "ok": true, "results": matches })
}

pub async fn web_search(query: &str) -> Value {
    let q = query.trim();
    if q.is_empty() {
        return json!({ "ok": false, "results": [] });
    }
    let client = reqwest::Client::new();
    let url = format!(
        "https://api.duckduckgo.com/?q={}&format=json&no_html=1",
        q.replace(' ', "+")
    );
    match client.get(&url).send().await {
        Ok(resp) => {
            let body: Value = resp.json().await.unwrap_or_else(|_| json!({}));
            json!({
                "ok": true,
                "abstract": body.get("AbstractText").cloned().unwrap_or(json!("")),
                "heading": body.get("Heading").cloned().unwrap_or(json!("")),
                "url": body.get("AbstractURL").cloned().unwrap_or(json!("")),
            })
        }
        Err(e) => json!({ "ok": false, "error": e.to_string() }),
    }
}

pub fn check_video_prerequisites() -> Value {
    let ffmpeg = Command::new("ffmpeg").arg("-version").output().is_ok();
    let node = Command::new("node").arg("--version").output().is_ok();
    json!({ "ffmpeg": ffmpeg, "node": node })
}
