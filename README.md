# Sathi AI (Rust Edition)

A local-first, voice-first Hinglish/English AI companion and PC automation assistant built with a **Rust (`axum` + `tokio` + `rusqlite` + `calamine`)** backend and a **React + TypeScript + Electron** desktop widget.

## Features

- **Rust Backend (`src-rust/`)**: Fast, memory-safe `axum` server with per-session `x-sathi-token` local API auth, SQLite memory/reminders/activity/workflows storage (`rusqlite`), and secret redaction.
- **Sathi AI Persona & Voice**: Customizable Hinglish/English companion (`Caring AI GF + Sathi AI`, `Sathi AI Productivity`, `Funny Bestie`), photo-to-avatar upload, and browser/OpenAI TTS presets.
- **Approval Guard (`mcp_guard.rs`)**: High-risk actions (`shell`, `write_file`, `scaffold_app`, `replay_workflow`, GUI actions) require a short-TTL server-issued approval token.
- **Excel & CSV Summarizer (`excel.rs`)**: Upload `.xlsx` / `.xls` / `.csv` (15 MB cap, `.xlsx` magic-byte check, 50,000 row cap), select sheets, and generate natural-language summaries via `calamine`.
- **Workspace Sandbox (`automation.rs`)**: Path-traversal and symlink-escape protection inside `workspace/`, plus destructive shell command denylist.

## Quickstart

### Prerequisites
- **Rust** (`rustup` stable toolchain: `rustc` + `cargo`)
- **Node.js** 20+ and `npm`
- Optional: **Ollama** (`llama3.2`) for zero-key local chat

### Run Locally
```bash
# 1. Install frontend dependencies & build UI
npm install
npm run build

# 2. Run Rust backend tests & start server
cargo test
cargo run --release --bin sathi-ai-server
```

Or launch the Electron desktop widget:
```bash
npm run desktop
```

## License
MIT

## Demo Video
- [Watch Sathi AI Promo Video (MP4)](docs/demo/sathi-ai-promo.mp4)

