# Security Policy

## Local-First Architecture

- **Encrypted API Key Vault:** Optional cloud API keys are encrypted on Windows using **Windows DPAPI** (`backend/vault.py`) and stored locally in `.data/vault.json` (gitignored, masked in UI, never logged).
- **MCP & Tool Approval Guard:** High-risk actions (`shell`, `delete_file`, `move_file`, `send_email`, `scaffold_app`, `create_video`, `screen_capture`, `gui_click`) require explicit user approval (`Allow Once`, `Allow for Session`, or `Deny`) enforced in both the UI and `backend/mcp_guard.py`.
- **Audit & Rollback:** All tool executions are logged in SQLite (`backend/activity_log.py`) with undo support for reversible actions.
- **Media Consent:** Uploaded photos and voice samples stay locally in `.data/` and can be deleted anytime from Settings.
