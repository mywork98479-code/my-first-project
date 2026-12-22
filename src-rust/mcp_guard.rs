use chrono::Utc;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Mutex;

pub fn high_risk_tools() -> HashSet<&'static str> {
    HashSet::from([
        "shell",
        "delete_file",
        "send_email",
        "write_file",
        "scaffold_app",
        "create_video",
        "screen_capture",
        "gui_click",
        "gui_type",
        "gui_move",
        "gui_scroll",
        "replay_workflow",
    ])
}

#[derive(Clone, Debug)]
struct ApprovalTicket {
    tool: String,
    args_json: String,
    scope: String,
    expires_at: i64,
}

pub struct McpGuard {
    servers_path: PathBuf,
    tickets: Mutex<HashMap<String, ApprovalTicket>>,
}

impl McpGuard {
    pub fn new(servers_path: PathBuf) -> Self {
        Self {
            servers_path,
            tickets: Mutex::new(HashMap::new()),
        }
    }

    pub fn load_servers(&self) -> Value {
        if self.servers_path.exists() {
            if let Ok(raw) = std::fs::read_to_string(&self.servers_path) {
                if let Ok(parsed) = serde_json::from_str::<Value>(&raw) {
                    return parsed;
                }
            }
        }
        json!({ "mcpServers": {} })
    }

    pub fn issue_approval(&self, tool: &str, args: &Value, scope: &str) -> Value {
        let token = format!("appr_{}", uuid::Uuid::new_v4().to_string().replace('-', ""));
        let ttl_secs = if scope == "session" { 3600 } else { 120 };
        let expires_at = Utc::now().timestamp() + ttl_secs;
        let ticket = ApprovalTicket {
            tool: tool.to_string(),
            args_json: serde_json::to_string(args).unwrap_or_else(|_| "{}".to_string()),
            scope: scope.to_string(),
            expires_at,
        };
        if let Ok(mut map) = self.tickets.lock() {
            map.insert(token.clone(), ticket);
        }
        json!({
            "ok": true,
            "approval_token": token,
            "tool": tool,
            "scope": scope,
            "expires_at": expires_at
        })
    }

    pub fn verify_action(
        &self,
        server: &str,
        tool: &str,
        args: &Value,
        approval_token: &str,
    ) -> Value {
        let high_risk = high_risk_tools();
        if !high_risk.contains(tool) {
            return json!({
                "ok": true,
                "server": server,
                "tool": tool,
                "requires_approval": false
            });
        }

        if approval_token.trim().is_empty() {
            return json!({
                "ok": false,
                "requires_approval": true,
                "server": server,
                "tool": tool,
                "args": args,
                "reason": format!("Action '{}' requires explicit user approval token", tool)
            });
        }

        let now = Utc::now().timestamp();
        let req_args_json = serde_json::to_string(args).unwrap_or_else(|_| "{}".to_string());

        let mut map = match self.tickets.lock() {
            Ok(m) => m,
            Err(_) => return json!({"ok": false, "reason": "Guard lock error"}),
        };

        let Some(ticket) = map.get(approval_token).cloned() else {
            return json!({
                "ok": false,
                "requires_approval": true,
                "reason": "Invalid or already consumed approval token"
            });
        };

        if now > ticket.expires_at {
            map.remove(approval_token);
            return json!({
                "ok": false,
                "requires_approval": true,
                "reason": "Approval token expired"
            });
        }

        if ticket.tool != tool || (ticket.scope == "once" && ticket.args_json != req_args_json) {
            return json!({
                "ok": false,
                "requires_approval": true,
                "reason": "Approval token does not match requested tool or arguments"
            });
        }

        if ticket.scope == "once" {
            map.remove(approval_token);
        }

        json!({
            "ok": true,
            "server": server,
            "tool": tool,
            "scope": ticket.scope
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_replay_workflow_requires_approval_token() {
        let guard = McpGuard::new(PathBuf::from("nonexistent.json"));
        let denied = guard.verify_action("workflows", "replay_workflow", &json!({"id": "wf1"}), "");
        assert_eq!(denied["ok"], false);
        assert_eq!(denied["requires_approval"], true);

        let issued = guard.issue_approval("replay_workflow", &json!({"id": "wf1"}), "once");
        let tok = issued["approval_token"].as_str().unwrap();

        let allowed = guard.verify_action("workflows", "replay_workflow", &json!({"id": "wf1"}), tok);
        assert_eq!(allowed["ok"], true);

        // One-time token cannot be reused
        let reused = guard.verify_action("workflows", "replay_workflow", &json!({"id": "wf1"}), tok);
        assert_eq!(reused["ok"], false);
    }
}
