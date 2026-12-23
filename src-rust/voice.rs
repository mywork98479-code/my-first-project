use serde_json::{json, Value};
use std::path::{Path, PathBuf};

pub const MAX_VOICE_BYTES: usize = 10 * 1024 * 1024;

pub fn voice_presets() -> Value {
    json!({
        "swara-sweet": { "voice": "hi-IN-SwaraNeural", "rate": "+2%", "pitch": "+4Hz", "label": "Swara — Sweet Hinglish Female" },
        "neerja-warm": { "voice": "en-IN-NeerjaNeural", "rate": "+0%", "pitch": "+2Hz", "label": "Neerja — Warm Indian English Female" },
        "jenny-energetic": { "voice": "en-US-JennyNeural", "rate": "+4%", "pitch": "+2Hz", "label": "Jenny — Energetic Female" },
        "aria-calm": { "voice": "en-US-AriaNeural", "rate": "-2%", "pitch": "+0Hz", "label": "Aria — Calm Sathi AI Female" },
        "madhur-warm": { "voice": "hi-IN-MadhurNeural", "rate": "+0%", "pitch": "+0Hz", "label": "Madhur — Warm Hinglish Male" },
        "prabhat-calm": { "voice": "en-IN-PrabhatNeural", "rate": "+0%", "pitch": "-2Hz", "label": "Prabhat — Calm Indian English Male" },
        "guy-energetic": { "voice": "en-US-GuyNeural", "rate": "+3%", "pitch": "+0Hz", "label": "Guy — Energetic Male" },
        "ryan-sathi": { "voice": "en-GB-RyanNeural", "rate": "-2%", "pitch": "-4Hz", "label": "Ryan — Sathi AI British Male" }
    })
}

pub fn save_voice_sample(data_dir: &Path, raw: &[u8], ext: &str) -> Result<PathBuf, String> {
    if raw.is_empty() {
        return Err("Empty voice sample".to_string());
    }
    if raw.len() > MAX_VOICE_BYTES {
        return Err("Voice sample exceeds 10 MB limit".to_string());
    }
    let clean_ext = match ext.to_lowercase().as_str() {
        ".wav" | ".mp3" | ".webm" | ".ogg" | ".m4a" => ext.to_lowercase(),
        _ => ".wav".to_string(),
    };
    let _ = delete_voice_sample(data_dir);
    let dest = data_dir.join(format!("voice_sample{clean_ext}"));
    std::fs::write(&dest, raw).map_err(|e| e.to_string())?;
    Ok(dest)
}

pub fn delete_voice_sample(data_dir: &Path) -> bool {
    let mut removed = false;
    if let Ok(entries) = std::fs::read_dir(data_dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with("voice_sample") {
                if std::fs::remove_file(entry.path()).is_ok() {
                    removed = true;
                }
            }
        }
    }
    removed
}

pub fn has_voice_sample(data_dir: &Path) -> bool {
    if let Ok(entries) = std::fs::read_dir(data_dir) {
        for entry in entries.flatten() {
            if entry.file_name().to_string_lossy().starts_with("voice_sample") {
                return true;
            }
        }
    }
    false
}

pub async fn synthesize_openai_tts(
    text: &str,
    api_key: &str,
    base_url: &str,
    voice: &str,
) -> Result<Vec<u8>, String> {
    let ep = if base_url.trim().is_empty() {
        "https://api.openai.com/v1"
    } else {
        base_url.trim().trim_end_matches('/')
    };
    let client = reqwest::Client::new();
    let resp = client
        .post(format!("{ep}/audio/speech"))
        .bearer_auth(api_key.trim())
        .json(&json!({
            "model": "gpt-4o-mini-tts",
            "input": text,
            "voice": voice
        }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("OpenAI TTS error: {}", resp.status()));
    }
    resp.bytes().await.map(|b| b.to_vec()).map_err(|e| e.to_string())
}

pub async fn check_voicestudio_health(voicestudio_url: &str) -> Value {
    let root = if voicestudio_url.trim().is_empty() {
        "http://127.0.0.1:3900"
    } else {
        voicestudio_url.trim().trim_end_matches('/')
    };
    let client = reqwest::Client::new();
    let discovery = client.get(format!("{root}/.well-known/voicestudio-speech")).send().await;
    match discovery {
        Ok(res) => json!({ "ok": res.status().is_success(), "url": root }),
        Err(e) => json!({ "ok": false, "url": root, "error": e.to_string() }),
    }
}

pub async fn synthesize_voicestudio_tts(
    text: &str,
    voicestudio_url: &str,
    voice_profile: &str,
) -> Result<Vec<u8>, String> {
    let root = if voicestudio_url.trim().is_empty() {
        "http://127.0.0.1:3900"
    } else {
        voicestudio_url.trim().trim_end_matches('/')
    };
    let client = reqwest::Client::new();
    let response = client
        .post(format!("{root}/v1/audio/speech"))
        .json(&json!({
            "model": "omnivoice",
            "voice": if voice_profile.trim().is_empty() { "default" } else { voice_profile.trim() },
            "input": text,
            "response_format": "mp3"
        }))
        .send()
        .await
        .map_err(|e| format!("VoiceStudio connection failed at {root}: {e}"))?;
    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        return Err(format!("VoiceStudio TTS error ({status}): {}", body.chars().take(400).collect::<String>()));
    }
    response.bytes().await.map(|b| b.to_vec()).map_err(|e| e.to_string())
}
