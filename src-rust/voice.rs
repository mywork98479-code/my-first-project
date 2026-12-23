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


pub async fn transcribe_audio(
    audio_bytes: &[u8],
    mime_type: &str,
    provider: &str,
    api_key: &str,
    base_url: &str,
    language: &str,
) -> Value {
    if audio_bytes.is_empty() {
        return json!({ "ok": false, "error": "Empty audio" });
    }
    let key = api_key.trim();
    if key.is_empty() {
        return transcribe_local_windows_sapi(audio_bytes);
    }
    let client = reqwest::Client::new();
    let prov = provider.trim().to_lowercase();

    if prov == "gemini" {
        use base64::engine::general_purpose::STANDARD as B64;
        use base64::Engine;
        let b64 = B64.encode(audio_bytes);
        let url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";
        let body = json!({
            "contents": [{
                "parts": [
                    { "text": "Transcribe this audio accurately in Hinglish or English. Return only the spoken text." },
                    { "inlineData": { "mimeType": mime_type, "data": b64 } }
                ]
            }]
        });
        match client.post(url).header("x-goog-api-key", key).json(&body).send().await {
            Ok(resp) => {
                let data: Value = resp.json().await.unwrap_or_else(|_| json!({}));
                let text = data["candidates"][0]["content"]["parts"][0]["text"]
                    .as_str()
                    .unwrap_or("")
                    .trim()
                    .to_string();
                if !text.is_empty() {
                    return json!({ "ok": true, "text": text });
                }
                return json!({ "ok": false, "error": format!("Gemini STT failed: {data}") });
            }
            Err(e) => return json!({ "ok": false, "error": e.to_string() }),
        }
    }

    // OpenAI / Groq Whisper transcription
    let ep = if !base_url.trim().is_empty() {
        base_url.trim().trim_end_matches('/')
    } else if prov == "groq" {
        "https://api.groq.com/openai/v1"
    } else {
        "https://api.openai.com/v1"
    };
    let model = if prov == "groq" { "whisper-large-v3-turbo" } else { "whisper-1" };
    let part = reqwest::multipart::Part::bytes(audio_bytes.to_vec())
        .file_name("speech.webm")
        .mime_str(mime_type)
        .unwrap_or_else(|_| reqwest::multipart::Part::bytes(audio_bytes.to_vec()));
    let mut form = reqwest::multipart::Form::new()
        .text("model", model.to_string())
        .part("file", part);
    if !language.trim().is_empty() {
        form = form.text("language", language.trim().to_string());
    }
    match client
        .post(format!("{ep}/audio/transcriptions"))
        .bearer_auth(key)
        .multipart(form)
        .send()
        .await
    {
        Ok(resp) => {
            let data: Value = resp.json().await.unwrap_or_else(|_| json!({}));
            let text = data["text"].as_str().unwrap_or("").trim().to_string();
            if !text.is_empty() {
                json!({ "ok": true, "text": text })
            } else {
                json!({ "ok": false, "error": format!("STT failed: {data}") })
            }
        }
        Err(e) => json!({ "ok": false, "error": e.to_string() }),
    }
}


fn find_ffmpeg_exe() -> Option<String> {
    if std::process::Command::new("ffmpeg").arg("-version").output().is_ok() {
        return Some("ffmpeg".to_string());
    }
    let venv_glob = Path::new(r"C:\Users\king\.gemini\antigravity\scratch\sathi-ai\.venv\Lib\site-packages\imageio_ffmpeg\binaries");
    if let Ok(entries) = std::fs::read_dir(venv_glob) {
        for e in entries.flatten() {
            let p = e.path();
            if p.extension().and_then(|s| s.to_str()) == Some("exe") {
                return Some(p.to_string_lossy().to_string());
            }
        }
    }
    None
}

fn transcribe_local_windows_sapi(audio_bytes: &[u8]) -> Value {
    let Some(ffmpeg) = find_ffmpeg_exe() else {
        return json!({ "ok": false, "error": "No cloud STT key or local ffmpeg found for offline STT." });
    };
    let tmp = std::env::temp_dir();
    let id = uuid::Uuid::new_v4().simple().to_string();
    let in_path = tmp.join(format!("sathi_in_{id}.webm"));
    let wav_path = tmp.join(format!("sathi_out_{id}.wav"));

    if std::fs::write(&in_path, audio_bytes).is_err() {
        return json!({ "ok": false, "error": "Failed to write temp audio" });
    }

    let conv = std::process::Command::new(ffmpeg)
        .args(["-y", "-i"])
        .arg(&in_path)
        .args(["-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le"])
        .arg(&wav_path)
        .output();
    let _ = std::fs::remove_file(&in_path);

    if !conv.map(|o| o.status.success()).unwrap_or(false) || !wav_path.exists() {
        let _ = std::fs::remove_file(&wav_path);
        return json!({ "ok": false, "error": "Audio conversion failed for local STT" });
    }

    let ps_cmd = format!(
        "Add-Type -AssemblyName System.Speech; $r = New-Object System.Speech.Recognition.SpeechRecognitionEngine; $r.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar)); $r.SetInputToWaveFile('{}'); $res = $r.Recognize(); $r.Dispose(); if ($res) {{ $res.Text }}",
        wav_path.to_string_lossy().replace('\'', "''")
    );
    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-Command", &ps_cmd])
        .output();
    let _ = std::fs::remove_file(&wav_path);

    match out {
        Ok(o) => {
            let text = String::from_utf8_lossy(&o.stdout).trim().to_string();
            if !text.is_empty() {
                json!({ "ok": true, "text": text, "engine": "windows-sapi-offline" })
            } else {
                json!({ "ok": false, "error": "Awaaz samajh nahi aayi — thoda clear ya loud boliye (ya Groq/Gemini key add karein)." })
            }
        }
        Err(e) => json!({ "ok": false, "error": e.to_string() }),
    }
}
