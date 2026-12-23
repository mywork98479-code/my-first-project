mod automation;
mod avatar;
mod config;
mod db;
mod excel;
mod mcp_guard;
mod providers;
mod sathi_router;
mod tools;
mod vault;
mod voice;

use axum::{
    body::Body,
    extract::{Multipart, Path as AxumPath, Request, State},
    http::{header, HeaderValue, Method, StatusCode},
    middleware::{self, Next},
    response::{
        sse::{Event, KeepAlive, Sse},
        Response,
    },
    routing::{delete, get, post, put},
    Json, Router,
};
use futures_util::stream;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{convert::Infallible, net::SocketAddr, sync::Arc};
use tower_http::{
    cors::{Any, CorsLayer},
    services::{ServeDir, ServeFile},
};
use tracing::info;

use config::AppConfig;
use db::Database;
use mcp_guard::McpGuard;
use vault::{redact_secrets, ApiKeyVault};

#[derive(Clone)]
struct AppState {
    cfg: AppConfig,
    db: Arc<Database>,
    vault: Arc<ApiKeyVault>,
    guard: Arc<McpGuard>,
}

#[derive(Deserialize)]
struct ChatMsg {
    role: String,
    content: String,
}

#[derive(Deserialize)]
struct ChatReq {
    config: Value,
    messages: Vec<ChatMsg>,
    #[serde(default, rename = "systemPrompt")]
    system_prompt: String,
}

#[derive(Deserialize)]
struct TestConnReq {
    config: Value,
}

#[derive(Deserialize)]
struct TextBody {
    text: String,
}

#[derive(Deserialize)]
struct ToolRunReq {
    tool: String,
    #[serde(default)]
    arg: String,
}

#[derive(Deserialize)]
struct TtsReq {
    text: String,
    #[serde(default = "default_tts_mode")]
    mode: String,
    #[serde(default = "default_tts_preset")]
    preset: String,
    #[serde(default, rename = "apiKey")]
    api_key: String,
    #[serde(default = "default_openai_url", rename = "baseUrl")]
    base_url: String,
    #[serde(default = "default_openai_voice", rename = "openaiVoice")]
    openai_voice: String,
    #[serde(default = "default_voicestudio_url", rename = "voicestudioUrl")]
    voicestudio_url: String,
}

fn default_tts_mode() -> String {
    "browser".to_string()
}
fn default_tts_preset() -> String {
    "swara-sweet".to_string()
}
fn default_voicestudio_url() -> String {
    "http://127.0.0.1:3900".to_string()
}
fn default_openai_url() -> String {
    "https://api.openai.com/v1".to_string()
}
fn default_openai_voice() -> String {
    "nova".to_string()
}

fn resolve_provider_config(vault: &ApiKeyVault, cfg: &Value) -> Value {
    let mut out = cfg.clone();
    let provider = out
        .get("provider")
        .and_then(Value::as_str)
        .unwrap_or("gemini")
        .to_string();
    let has_key = out
        .get("apiKey")
        .and_then(Value::as_str)
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    if !has_key {
        if let Some(sec) = vault.get_secret(&provider) {
            if let Some(obj) = out.as_object_mut() {
                obj.insert("apiKey".to_string(), json!(sec.api_key));
                if !sec.base_url.is_empty() {
                    obj.insert("baseUrl".to_string(), json!(sec.base_url));
                }
                if !sec.model.is_empty() {
                    obj.insert("model".to_string(), json!(sec.model));
                }
            }
        }
    }
    out
}

async fn auth_middleware(
    State(state): State<AppState>,
    req: Request,
    next: Next,
) -> Result<Response, StatusCode> {
    if req.method() == Method::OPTIONS {
        return Ok(next.run(req).await);
    }
    let path = req.uri().path();
    if path.starts_with("/api/") && path != "/api/health" && path != "/api/avatar/current" {
        let token = req
            .headers()
            .get("x-sathi-token")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        if token != state.cfg.api_token {
            return Err(StatusCode::UNAUTHORIZED);
        }
    }
    Ok(next.run(req).await)
}

fn require_approval(
    state: &AppState,
    server: &str,
    tool: &str,
    args: &Value,
    body: &Value,
) -> Result<(), (StatusCode, Json<Value>)> {
    let tok = body
        .get("approval_token")
        .and_then(Value::as_str)
        .unwrap_or("");
    let res = state.guard.verify_action(server, tool, args, tok);
    if res.get("ok").and_then(Value::as_bool) != Some(true) {
        return Err((StatusCode::FORBIDDEN, Json(json!({ "detail": res }))));
    }
    Ok(())
}

async fn health() -> Json<Value> {
    Json(json!({ "ok": true, "service": "sathi-ai-rust", "version": "2.0.0" }))
}

async fn diagnostics(State(state): State<AppState>) -> Json<Value> {
    let vid = tools::check_video_prerequisites();
    Json(json!({
        "ok": true,
        "backend": "sathi-ai-rust",
        "data_dir": state.cfg.data_dir.to_string_lossy(),
        "ffmpeg": vid["ffmpeg"],
        "node": vid["node"],
        "has_custom_avatar": avatar::get_saved_avatar_path(&state.cfg.data_dir).is_some(),
        "has_voice_sample": voice::has_voice_sample(&state.cfg.data_dir),
    }))
}

async fn get_settings(State(state): State<AppState>) -> Json<Value> {
    Json(state.db.load_settings())
}

async fn post_settings(State(state): State<AppState>, Json(payload): Json<Value>) -> Json<Value> {
    Json(state.db.save_settings(&payload))
}

async fn chat_stream(
    State(state): State<AppState>,
    Json(req): Json<ChatReq>,
) -> Sse<impl futures_util::Stream<Item = Result<Event, Infallible>>> {
    let resolved_cfg = resolve_provider_config(&state.vault, &req.config);
    let capped_msgs: Vec<Value> = req
        .messages
        .iter()
        .rev()
        .take(16)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .map(|m| {
            json!({
                "role": m.role,
                "content": m.content.chars().take(8000).collect::<String>()
            })
        })
        .collect();
    let sys_prompt: String = req.system_prompt.chars().take(8000).collect();

    let events = match providers::complete_chat(
        &resolved_cfg,
        &capped_msgs,
        &sys_prompt,
        &state.cfg.ollama_url,
        &state.cfg.ollama_model,
    )
    .await
    {
        Ok(text) => vec![
            Ok(Event::default().data(json!({ "type": "token", "text": text }).to_string())),
            Ok(Event::default().data(json!({ "type": "done" }).to_string())),
        ],
        Err(err) => vec![Ok(Event::default().data(
            json!({ "type": "error", "message": redact_secrets(&err) }).to_string(),
        ))],
    };

    Sse::new(stream::iter(events)).keep_alive(KeepAlive::default())
}

async fn test_connection(
    State(state): State<AppState>,
    Json(req): Json<TestConnReq>,
) -> Json<Value> {
    let resolved_cfg = resolve_provider_config(&state.vault, &req.config);
    let msgs = vec![json!({ "role": "user", "content": "Say \"ok\" in one word." })];
    match providers::complete_chat(
        &resolved_cfg,
        &msgs,
        "Reply concisely.",
        &state.cfg.ollama_url,
        &state.cfg.ollama_model,
    )
    .await
    {
        Ok(sample) => Json(json!({ "ok": true, "sample": sample.trim().chars().take(60).collect::<String>() })),
        Err(err) => Json(json!({ "ok": false, "error": redact_secrets(&err) })),
    }
}

async fn get_voice_presets() -> Json<Value> {
    Json(voice::voice_presets())
}

async fn voicestudio_status() -> Json<Value> {
    Json(voice::check_voicestudio_health("http://127.0.0.1:3900").await)
}

async fn post_tts(Json(req): Json<TtsReq>) -> Result<Response, (StatusCode, String)> {
    if req.text.trim().is_empty() {
        return Err((StatusCode::BAD_REQUEST, "Missing text".to_string()));
    }
    if req.mode == "openai" && !req.api_key.trim().is_empty() {
        let audio = voice::synthesize_openai_tts(
            &req.text,
            &req.api_key,
            &req.base_url,
            &req.openai_voice,
        )
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;
        let mut resp = Response::new(Body::from(audio));
        resp.headers_mut().insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("audio/mpeg"),
        );
        return Ok(resp);
    }
    if req.mode == "voicestudio" {
        let audio = voice::synthesize_voicestudio_tts(
            &req.text,
            &req.voicestudio_url,
            &req.preset,
        )
        .await
        .map_err(|e| (StatusCode::BAD_GATEWAY, e))?;
        let mut resp = Response::new(Body::from(audio));
        resp.headers_mut().insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("audio/wav"),
        );
        return Ok(resp);
    }
    Err((
        StatusCode::NOT_IMPLEMENTED,
        "Server TTS requires VoiceStudio or OpenAI mode; use browser speechSynthesis fallback.".to_string(),
    ))
}

async fn voice_stt(
    State(state): State<AppState>,
    mut multipart: Multipart,
) -> Json<Value> {
    let mut audio_bytes: Vec<u8> = Vec::new();
    let mut mime = "audio/webm".to_string();
    let mut language = "en".to_string();
    let mut provider = String::new();
    let mut api_key = String::new();
    let mut base_url = String::new();

    while let Ok(Some(field)) = multipart.next_field().await {
        let name = field.name().unwrap_or("").to_string();
        if name == "file" {
            if let Some(ct) = field.content_type() {
                mime = ct.to_string();
            }
            if let Ok(b) = field.bytes().await {
                audio_bytes = b.to_vec();
            }
        } else if let Ok(txt) = field.text().await {
            match name.as_str() {
                "language" => language = txt,
                "provider" => provider = txt,
                "apiKey" => api_key = txt,
                "baseUrl" => base_url = txt,
                _ => {}
            }
        }
    }

    if api_key.trim().is_empty() {
        let candidates = [
            provider.clone(),
            "groq".to_string(),
            "openai".to_string(),
            "gemini".to_string(),
        ];
        for cand in candidates {
            if !cand.trim().is_empty() {
                if let Some(sec) = state.vault.get_secret(&cand) {
                    provider = cand;
                    api_key = sec.api_key;
                    if base_url.trim().is_empty() {
                        base_url = sec.base_url;
                    }
                    break;
                }
            }
        }
    }

    let res = voice::transcribe_audio(&audio_bytes, &mime, &provider, &api_key, &base_url, &language).await;
    Json(res)
}

async fn upload_voice_sample(
    State(state): State<AppState>,
    mut multipart: Multipart,
) -> Result<Json<Value>, (StatusCode, String)> {
    while let Some(field) = multipart.next_field().await.map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))? {
        if field.name() == Some("file") {
            let fname = field.file_name().unwrap_or("sample.wav").to_string();
            let ext = std::path::Path::new(&fname)
                .extension()
                .and_then(|s| s.to_str())
                .map(|s| format!(".{s}"))
                .unwrap_or_else(|| ".wav".to_string());
            let data = field.bytes().await.map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
            let saved = voice::save_voice_sample(&state.cfg.data_dir, &data, &ext)
                .map_err(|e| (StatusCode::BAD_REQUEST, e))?;
            return Ok(Json(json!({
                "ok": true,
                "path": saved.to_string_lossy(),
                "bytes": data.len()
            })));
        }
    }
    Err((StatusCode::BAD_REQUEST, "Missing file field".to_string()))
}

async fn delete_voice_sample_handler(State(state): State<AppState>) -> Json<Value> {
    Json(json!({ "ok": voice::delete_voice_sample(&state.cfg.data_dir) }))
}

async fn upload_avatar(
    State(state): State<AppState>,
    mut multipart: Multipart,
) -> Result<Json<Value>, (StatusCode, String)> {
    while let Some(field) = multipart.next_field().await.map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))? {
        if field.name() == Some("file") {
            let fname = field.file_name().unwrap_or("avatar.png").to_string();
            let data = field.bytes().await.map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
            let saved = avatar::save_uploaded_avatar(&state.cfg.data_dir, &data, &fname)
                .map_err(|e| (StatusCode::BAD_REQUEST, e))?;
            let ext = saved.extension().and_then(|s| s.to_str()).unwrap_or("png").to_string();
            let kind = match ext.as_str() {
                "mp4" | "webm" => "video",
                "vrm" | "glb" => "vrm",
                _ => "image",
            };
            return Ok(Json(json!({
                "ok": true,
                "url": format!("/api/avatar/current?ext={ext}&t={}", chrono::Utc::now().timestamp_millis()),
                "kind": kind,
                "filename": saved.file_name().and_then(|s| s.to_str()).unwrap_or("avatar.png")
            })));
        }
    }
    Err((StatusCode::BAD_REQUEST, "Missing file field".to_string()))
}

async fn current_avatar(State(state): State<AppState>) -> Result<Response, StatusCode> {
    let path = avatar::get_saved_avatar_path(&state.cfg.data_dir).ok_or(StatusCode::NOT_FOUND)?;
    let bytes = std::fs::read(&path).map_err(|_| StatusCode::NOT_FOUND)?;
    let mime = match path.extension().and_then(|s| s.to_str()) {
        Some("jpg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("mp4") => "video/mp4",
        Some("webm") => "video/webm",
        Some("vrm") | Some("glb") => "model/gltf-binary",
        _ => "image/png",
    };
    let mut resp = Response::new(Body::from(bytes));
    resp.headers_mut()
        .insert(header::CONTENT_TYPE, HeaderValue::from_static(mime));
    Ok(resp)
}

async fn delete_avatar(State(state): State<AppState>) -> Json<Value> {
    Json(json!({ "ok": avatar::delete_saved_avatar(&state.cfg.data_dir) }))
}

async fn list_memories(State(state): State<AppState>) -> Json<Vec<Value>> {
    Json(state.db.list_memories())
}

async fn add_memory(State(state): State<AppState>, Json(body): Json<TextBody>) -> Json<Value> {
    Json(state.db.add_memory(&body.text))
}

async fn update_memory(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<String>,
    Json(body): Json<TextBody>,
) -> Json<Value> {
    Json(json!({ "ok": state.db.update_memory(&id, &body.text) }))
}

async fn toggle_memory_prompt(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<String>,
) -> Json<Value> {
    Json(json!({ "ok": state.db.toggle_memory_prompt(&id) }))
}

async fn delete_memory(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<String>,
) -> Json<Value> {
    Json(json!({ "ok": state.db.delete_memory(&id) }))
}

async fn wipe_memories(State(state): State<AppState>) -> Json<Value> {
    let count = state.db.wipe_all_memories();
    state.db.log_activity(
        "memory_wipe",
        &format!("Wiped {count} memories"),
        "done",
        "All memories cleared",
        "",
        "",
    );
    Json(json!({ "ok": true, "deleted": count }))
}

async fn list_reminders(State(state): State<AppState>) -> Json<Vec<Value>> {
    Json(state.db.list_reminders())
}

async fn add_reminder(State(state): State<AppState>, Json(body): Json<TextBody>) -> Json<Value> {
    Json(state.db.add_reminder(&body.text))
}

async fn toggle_reminder(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<String>,
) -> Json<Value> {
    Json(json!({ "ok": state.db.toggle_reminder(&id) }))
}

async fn delete_reminder(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<String>,
) -> Json<Value> {
    Json(json!({ "ok": state.db.delete_reminder(&id) }))
}

async fn sathi_intent(State(state): State<AppState>, Json(body): Json<Value>) -> Json<Value> {
    let text = body.get("text").and_then(Value::as_str).unwrap_or("");
    let paused = body
        .get("memoryPaused")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let res = sathi_router::handle_direct_sathi_intent(&state.db, text, paused);
    if res.get("handled").and_then(Value::as_bool) == Some(true) {
        let tool = res.get("tool").and_then(Value::as_str).unwrap_or("sathi");
        let reply = res.get("reply").and_then(Value::as_str).unwrap_or("");
        state
            .db
            .log_activity(tool, &text.chars().take(80).collect::<String>(), "done", reply, "", "");
    }
    Json(res)
}

async fn run_tool(Json(req): Json<ToolRunReq>) -> Json<Value> {
    match req.tool.as_str() {
        "open_app" => Json(tools::open_local_app(&req.arg)),
        "search_files" => Json(tools::search_local_files(&req.arg)),
        "web_search" => Json(tools::web_search(&req.arg).await),
        _ => Json(json!({ "ok": false, "error": format!("Unknown tool: {}", req.tool) })),
    }
}

async fn web_search_handler(Json(body): Json<Value>) -> Json<Value> {
    let q = body.get("query").and_then(Value::as_str).unwrap_or("");
    Json(tools::web_search(q).await)
}

async fn get_vault_keys(State(state): State<AppState>) -> Json<Value> {
    Json(state.vault.get_masked_summary())
}

async fn set_vault_key(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, (StatusCode, String)> {
    let provider = body.get("provider").and_then(Value::as_str).unwrap_or("");
    let api_key = body.get("api_key").and_then(Value::as_str).unwrap_or("");
    let enabled = body.get("enabled").and_then(Value::as_bool).unwrap_or(true);
    let base_url = body.get("base_url").and_then(Value::as_str).unwrap_or("");
    let model = body.get("model").and_then(Value::as_str).unwrap_or("");
    state
        .vault
        .set_key(provider, api_key, enabled, base_url, model)
        .map(Json)
        .map_err(|e| (StatusCode::BAD_REQUEST, e))
}

async fn delete_vault_key(
    State(state): State<AppState>,
    AxumPath(provider): AxumPath<String>,
) -> Json<Value> {
    Json(json!({ "ok": state.vault.delete_key(&provider) }))
}

async fn mcp_servers(State(state): State<AppState>) -> Json<Value> {
    Json(state.guard.load_servers())
}

async fn mcp_evaluate(State(state): State<AppState>, Json(body): Json<Value>) -> Json<Value> {
    let server = body.get("server").and_then(Value::as_str).unwrap_or("");
    let tool = body.get("tool").and_then(Value::as_str).unwrap_or("");
    let args = body.get("args").cloned().unwrap_or_else(|| json!({}));
    let tok = body
        .get("approval_token")
        .and_then(Value::as_str)
        .unwrap_or("");
    let mut res = state.guard.verify_action(server, tool, &args, tok);
    if res.get("ok").and_then(Value::as_bool) == Some(true) {
        if let Some(obj) = res.as_object_mut() {
            obj.insert("status".to_string(), json!("policy_evaluated"));
            obj.insert("executed".to_string(), json!(false));
        }
    }
    Json(res)
}

async fn issue_approval(State(state): State<AppState>, Json(body): Json<Value>) -> Json<Value> {
    let tool = body.get("tool").and_then(Value::as_str).unwrap_or("");
    let args = body.get("args").cloned().unwrap_or_else(|| json!({}));
    let scope = body.get("scope").and_then(Value::as_str).unwrap_or("once");
    Json(state.guard.issue_approval(tool, &args, scope))
}

async fn list_activity(State(state): State<AppState>) -> Json<Vec<Value>> {
    Json(state.db.list_activity())
}

async fn post_activity(State(state): State<AppState>, Json(body): Json<Value>) -> Json<Value> {
    Json(state.db.log_activity(
        body.get("tool").and_then(Value::as_str).unwrap_or("unknown"),
        body.get("summary").and_then(Value::as_str).unwrap_or(""),
        body.get("status").and_then(Value::as_str).unwrap_or("done"),
        body.get("result").and_then(Value::as_str).unwrap_or(""),
        body.get("rollback_type").and_then(Value::as_str).unwrap_or(""),
        body.get("rollback_target").and_then(Value::as_str).unwrap_or(""),
    ))
}

async fn list_workflows(State(state): State<AppState>) -> Json<Vec<Value>> {
    Json(state.db.list_workflows())
}

async fn record_workflow(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, (StatusCode, String)> {
    let name = body
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();
    if name.is_empty() {
        return Err((StatusCode::BAD_REQUEST, "Missing workflow name".to_string()));
    }
    let steps = body.get("steps").cloned().unwrap_or_else(|| json!([]));
    let wf = state.db.save_workflow(name, &steps);
    state.db.log_activity(
        "workflow_record",
        &format!("Saved workflow '{name}'"),
        "done",
        wf.get("id").and_then(Value::as_str).unwrap_or(""),
        "",
        "",
    );
    Ok(Json(wf))
}

async fn replay_workflow(
    State(state): State<AppState>,
    AxumPath(wf_id): AxumPath<String>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_approval(&state, "workflows", "replay_workflow", &json!({ "id": wf_id }), &body)?;
    let wf = state.db.get_workflow(&wf_id).ok_or_else(|| {
        (
            StatusCode::NOT_FOUND,
            Json(json!({ "detail": "Workflow not found" })),
        )
    })?;
    let dry_run = body.get("dry_run").and_then(Value::as_bool).unwrap_or(true);
    let steps = wf["steps"].as_array().cloned().unwrap_or_default();
    state.db.log_activity(
        "workflow_replay",
        &format!("Replayed '{}' (dry_run={dry_run})", wf["name"].as_str().unwrap_or("")),
        "done",
        &format!("{} steps", steps.len()),
        "",
        "",
    );
    Ok(Json(json!({
        "ok": true,
        "workflow": wf["name"],
        "steps_executed": steps.len(),
        "dry_run": dry_run
    })))
}

async fn delete_workflow(
    State(state): State<AppState>,
    AxumPath(wf_id): AxumPath<String>,
) -> Json<Value> {
    Json(json!({ "ok": state.db.delete_workflow(&wf_id) }))
}

async fn excel_upload(
    State(state): State<AppState>,
    mut multipart: Multipart,
) -> Result<Json<Value>, (StatusCode, String)> {
    while let Some(field) = multipart.next_field().await.map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))? {
        if field.name() == Some("file") {
            let fname = field.file_name().unwrap_or("sheet.xlsx").to_string();
            let data = field.bytes().await.map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
            let res = excel::save_uploaded_excel(&state.cfg.workspace_dir, &data, &fname)
                .map_err(|e| (StatusCode::BAD_REQUEST, e))?;
            return Ok(Json(res));
        }
    }
    Err((StatusCode::BAD_REQUEST, "Missing file field".to_string()))
}

async fn excel_summarize(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, (StatusCode, String)> {
    let rel_path = body.get("path").and_then(Value::as_str).unwrap_or("");
    let sheet_name = body.get("sheet_name").and_then(Value::as_str).unwrap_or("");
    if rel_path.is_empty() {
        return Err((StatusCode::BAD_REQUEST, "Missing path".to_string()));
    }
    excel::summarize_excel(&state.cfg.workspace_dir, rel_path, sheet_name)
        .map(Json)
        .map_err(|e| (StatusCode::BAD_REQUEST, e))
}

async fn coding_scaffold(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let name = body.get("name").and_then(Value::as_str).unwrap_or("sathi-app");
    let template = body.get("template").and_then(Value::as_str).unwrap_or("html-tailwind");
    require_approval(
        &state,
        "coding",
        "scaffold_app",
        &json!({ "name": name, "template": template }),
        &body,
    )?;
    let res = automation::scaffold_app(&state.cfg.workspace_dir, name, template)
        .map_err(|e| (StatusCode::BAD_REQUEST, Json(json!({ "detail": e }))))?;
    state.db.log_activity(
        "scaffold_app",
        &format!("Built {template} app '{name}'"),
        "done",
        res.get("app_dir").and_then(Value::as_str).unwrap_or(""),
        "dir",
        res.get("app_dir").and_then(Value::as_str).unwrap_or(""),
    );
    Ok(Json(res))
}

async fn coding_write(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let rel_path = body.get("path").and_then(Value::as_str).unwrap_or("");
    let content = body.get("content").and_then(Value::as_str).unwrap_or("");
    if rel_path.is_empty() {
        return Err((StatusCode::BAD_REQUEST, Json(json!({ "detail": "Missing path" }))));
    }
    require_approval(
        &state,
        "coding",
        "write_file",
        &json!({ "path": rel_path }),
        &body,
    )?;
    let res = automation::write_project_file(&state.cfg.workspace_dir, rel_path, content)
        .map_err(|e| (StatusCode::BAD_REQUEST, Json(json!({ "detail": e }))))?;
    state.db.log_activity(
        "write_file",
        &format!("Wrote {rel_path}"),
        "done",
        res.get("path").and_then(Value::as_str).unwrap_or(""),
        "file",
        res.get("path").and_then(Value::as_str).unwrap_or(""),
    );
    Ok(Json(res))
}

async fn automation_shell(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let cmd = body.get("command").and_then(Value::as_str).unwrap_or("").trim();
    let cwd = body.get("cwd").and_then(Value::as_str).unwrap_or("");
    require_approval(&state, "pc-automation", "shell", &json!({ "command": cmd }), &body)?;
    Ok(Json(automation::run_approved_shell(
        &state.cfg.workspace_dir,
        cmd,
        cwd,
    )))
}

async fn video_engines() -> Json<Value> {
    Json(tools::check_video_prerequisites())
}

async fn wake_support() -> Json<Value> {
    Json(json!({ "supported": true, "mode": "browser-speechrecognition-opt-in", "note": "Browser recognition support and microphone permission are required." }))
}

fn build_router(state: AppState) -> Router {
    let spa_fallback = ServeFile::new(state.cfg.dist_dir.join("index.html"));
    let assets_dir = state.cfg.dist_dir.join("assets");

    Router::new()
        .route("/api/health", get(health))
        .route("/api/diagnostics", get(diagnostics))
        .route("/api/settings", get(get_settings).post(post_settings))
        .route("/api/chat", post(chat_stream))
        .route("/api/test-connection", post(test_connection))
        .route("/api/voice/presets", get(get_voice_presets))
        .route("/api/voicestudio/status", get(voicestudio_status))
        .route("/api/tts", post(post_tts))
        .route("/api/voice/stt", post(voice_stt))
        .route(
            "/api/voice/sample",
            post(upload_voice_sample).delete(delete_voice_sample_handler),
        )
        .route("/api/voice/wake-support", get(wake_support))
        .route("/api/avatar/upload", post(upload_avatar))
        .route("/api/avatar/current", get(current_avatar).delete(delete_avatar))
        .route("/api/memories", get(list_memories).post(add_memory).delete(wipe_memories))
        .route("/api/memories/:id", put(update_memory).delete(delete_memory))
        .route("/api/memories/:id/toggle-prompt", post(toggle_memory_prompt))
        .route("/api/reminders", get(list_reminders).post(add_reminder))
        .route("/api/reminders/:id/toggle", post(toggle_reminder))
        .route("/api/reminders/:id", delete(delete_reminder))
        .route("/api/sathi/intent", post(sathi_intent))
        .route("/api/tools/run", post(run_tool))
        .route("/api/web-search", post(web_search_handler))
        .route("/api/vault/keys", get(get_vault_keys).post(set_vault_key))
        .route("/api/vault/keys/:provider", delete(delete_vault_key))
        .route("/api/mcp/servers", get(mcp_servers))
        .route("/api/mcp/evaluate", post(mcp_evaluate))
        .route("/api/approvals/issue", post(issue_approval))
        .route("/api/activity", get(list_activity).post(post_activity))
        .route("/api/workflows", get(list_workflows))
        .route("/api/workflows/record", post(record_workflow))
        .route("/api/workflows/:id/replay", post(replay_workflow))
        .route("/api/workflows/:id", delete(delete_workflow))
        .route("/api/excel/upload", post(excel_upload))
        .route("/api/excel/summarize", post(excel_summarize))
        .route("/api/coding/scaffold", post(coding_scaffold))
        .route("/api/coding/write", post(coding_write))
        .route("/api/automation/shell", post(automation_shell))
        .route("/api/video/engines", get(video_engines))
        .layer(middleware::from_fn_with_state(state.clone(), auth_middleware))
        .nest_service("/assets", ServeDir::new(assets_dir))
        .fallback_service(spa_fallback)
        .layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods(Any)
                .allow_headers(Any),
        )
        .with_state(state)
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt::init();
    let cfg = AppConfig::from_env();
    let db_path = cfg.data_dir.join("sathi.db");
    let vault_path = cfg.data_dir.join("vault.json");

    let db = Arc::new(Database::open(db_path).expect("Failed to open SQLite database"));
    let vault = Arc::new(ApiKeyVault::new(vault_path));
    let guard = Arc::new(McpGuard::new(cfg.mcp_servers_path.clone()));

    let port = cfg.port;
    let state = AppState {
        cfg,
        db,
        vault,
        guard,
    };

    let app = build_router(state);
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    info!("Sathi AI Rust backend listening on http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}

#[cfg(test)]
mod tests {
    use super::*;
    use tower::ServiceExt;

    #[tokio::test]
    async fn test_health_and_auth_guard() {
        let dir = tempfile::tempdir().unwrap();
        let cfg = AppConfig {
            port: 3001,
            api_token: "test-token".to_string(),
            data_dir: dir.path().to_path_buf(),
            workspace_dir: dir.path().join("workspace"),
            dist_dir: dir.path().join("dist"),
            mcp_servers_path: dir.path().join("mcp.json"),
            ollama_url: "http://127.0.0.1:11434".to_string(),
            ollama_model: "llama3.2".to_string(),
        };
        let db = Arc::new(Database::open(dir.path().join("sathi.db")).unwrap());
        let vault = Arc::new(ApiKeyVault::new(dir.path().join("vault.json")));
        let guard = Arc::new(McpGuard::new(cfg.mcp_servers_path.clone()));
        let app = build_router(AppState { cfg, db, vault, guard });

        let health_resp = app
            .clone()
            .oneshot(Request::builder().uri("/api/health").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(health_resp.status(), StatusCode::OK);

        let unauth_resp = app
            .oneshot(Request::builder().uri("/api/memories").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(unauth_resp.status(), StatusCode::UNAUTHORIZED);
    }
}
