use std::env;
use std::path::PathBuf;

#[derive(Clone, Debug)]
pub struct AppConfig {
    pub port: u16,
    pub api_token: String,
    pub data_dir: PathBuf,
    pub workspace_dir: PathBuf,
    pub dist_dir: PathBuf,
    pub mcp_servers_path: PathBuf,
    pub ollama_url: String,
    pub ollama_model: String,
}

impl AppConfig {
    pub fn from_env() -> Self {
        let _ = dotenvy::dotenv();

        let port = env::var("SATHI_PORT")
            .ok()
            .and_then(|v| v.parse::<u16>().ok())
            .unwrap_or(3001);

        let api_token = env::var("SATHI_API_TOKEN")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| uuid::Uuid::new_v4().to_string().replace('-', ""));

        let data_dir = env::var("SATHI_DATA_DIR")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| {
                if let Ok(appdata) = env::var("APPDATA") {
                    PathBuf::from(appdata).join("SathiAI")
                } else {
                    PathBuf::from(".data")
                }
            });

        let workspace_dir = env::var("SATHI_WORKSPACE_DIR")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("workspace"));

        let _ = std::fs::create_dir_all(&data_dir);
        let _ = std::fs::create_dir_all(&workspace_dir);

        let ollama_url = env::var("SATHI_OLLAMA_URL")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "http://127.0.0.1:11434".to_string());

        let ollama_model = env::var("SATHI_OLLAMA_MODEL")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "llama3.2".to_string());

        let dist_dir = [
            PathBuf::from("dist"),
            env::current_exe()
                .ok()
                .and_then(|p| p.parent().and_then(|p| p.parent()).and_then(|p| p.parent()).map(|r| r.join("dist")))
                .unwrap_or_else(|| PathBuf::from("dist")),
        ]
        .into_iter()
        .find(|p| p.join("index.html").exists())
        .unwrap_or_else(|| PathBuf::from("dist"));

        let mcp_servers_path = [
            PathBuf::from("mcp_servers.json"),
            env::current_exe()
                .ok()
                .and_then(|p| p.parent().and_then(|p| p.parent()).and_then(|p| p.parent()).map(|r| r.join("mcp_servers.json")))
                .unwrap_or_else(|| PathBuf::from("mcp_servers.json")),
        ]
        .into_iter()
        .find(|p| p.exists())
        .unwrap_or_else(|| PathBuf::from("mcp_servers.json"));

        Self {
            port,
            api_token,
            data_dir,
            workspace_dir,
            dist_dir,
            mcp_servers_path,
            ollama_url,
            ollama_model,
        }
    }
}
