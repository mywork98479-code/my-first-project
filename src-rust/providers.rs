use crate::vault::redact_secrets;
use serde_json::{json, Value};

pub async fn complete_chat(
    cfg: &Value,
    messages: &[Value],
    system_prompt: &str,
    default_ollama_url: &str,
    default_ollama_model: &str,
) -> Result<String, String> {
    let provider = cfg
        .get("provider")
        .and_then(Value::as_str)
        .unwrap_or("ollama")
        .to_lowercase();
    let api_key = cfg
        .get("apiKey")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();
    let model = cfg
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();
    let base_url = cfg
        .get("baseUrl")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .trim_end_matches('/')
        .to_string();

    let client = reqwest::Client::new();

    if provider == "gemini" && !api_key.is_empty() {
        let m = if model.is_empty() {
            "gemini-2.5-flash"
        } else {
            &model
        };
        let url = format!(
            "https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent"
        );
        let mut contents = Vec::new();
        for msg in messages {
            let role = if msg.get("role").and_then(Value::as_str) == Some("assistant") {
                "model"
            } else {
                "user"
            };
            let text = msg.get("content").and_then(Value::as_str).unwrap_or("");
            contents.push(json!({ "role": role, "parts": [{ "text": text }] }));
        }
        let body = json!({
            "systemInstruction": { "parts": [{ "text": system_prompt }] },
            "contents": contents
        });
        let resp = match client
            .post(&url)
            .header("x-goog-api-key", &api_key)
            .json(&body)
            .send()
            .await
        {
            Ok(r) => r,
            Err(_) => {
                return complete_local_ollama(
                    &client,
                    messages,
                    system_prompt,
                    default_ollama_url,
                    default_ollama_model,
                )
                .await;
            }
        };
        let status = resp.status();
        let data: Value = resp
            .json()
            .await
            .map_err(|e| redact_secrets(&e.to_string()))?;
        if !status.is_success() {
            return Err(redact_secrets(&format!("Gemini error ({status}): {data}")));
        }
        let text = data["candidates"][0]["content"]["parts"][0]["text"]
            .as_str()
            .unwrap_or("")
            .to_string();
        return Ok(text);
    }

    if (provider == "openai" || provider == "groq") && !api_key.is_empty() {
        let ep = if base_url.is_empty() {
            if provider == "groq" {
                "https://api.groq.com/openai/v1"
            } else {
                "https://api.openai.com/v1"
            }
        } else {
            &base_url
        };
        let m = if model.is_empty() {
            if provider == "groq" {
                "llama-3.3-70b-versatile"
            } else {
                "gpt-4o-mini"
            }
        } else {
            &model
        };
        let mut msgs = vec![json!({ "role": "system", "content": system_prompt })];
        msgs.extend_from_slice(messages);
        let resp = match client
            .post(format!("{ep}/chat/completions"))
            .bearer_auth(&api_key)
            .json(&json!({ "model": m, "messages": msgs }))
            .send()
            .await
        {
            Ok(r) => r,
            Err(_) => {
                return complete_local_ollama(
                    &client,
                    messages,
                    system_prompt,
                    default_ollama_url,
                    default_ollama_model,
                )
                .await;
            }
        };
        let status = resp.status();
        let data: Value = resp
            .json()
            .await
            .map_err(|e| redact_secrets(&e.to_string()))?;
        if !status.is_success() {
            return Err(redact_secrets(&format!("OpenAI error ({status}): {data}")));
        }
        let text = data["choices"][0]["message"]["content"]
            .as_str()
            .unwrap_or("")
            .to_string();
        return Ok(text);
    }

    // Default: Local Ollama
    let ep = if base_url.is_empty() {
        default_ollama_url
    } else {
        &base_url
    };
    let m = if model.is_empty() {
        default_ollama_model
    } else {
        &model
    };
    complete_local_ollama(&client, messages, system_prompt, ep, m).await
}

async fn complete_local_ollama(
    client: &reqwest::Client,
    messages: &[Value],
    system_prompt: &str,
    ep: &str,
    m: &str,
) -> Result<String, String> {
    let mut msgs = vec![json!({ "role": "system", "content": system_prompt })];
    msgs.extend_from_slice(messages);

    let resp = client
        .post(format!("{}/api/chat", ep.trim_end_matches('/')))
        .json(&json!({ "model": m, "messages": msgs, "stream": false }))
        .send()
        .await
        .map_err(|e| format!("Offline local Ollama unreachable ({ep}): {e}"))?;
    let status = resp.status();
    let data: Value = resp.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(format!("Ollama error ({status}): {data}"));
    }
    Ok(data["message"]["content"]
        .as_str()
        .unwrap_or("")
        .to_string())
}
