use chrono::Utc;
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::Mutex;

pub struct Database {
    conn: Mutex<Connection>,
}

impl Database {
    pub fn open(db_path: PathBuf) -> Result<Self, String> {
        if let Some(parent) = db_path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let conn = Connection::open(db_path).map_err(|e| e.to_string())?;
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS memories (
                id TEXT PRIMARY KEY,
                fact TEXT NOT NULL,
                include_in_prompt INTEGER NOT NULL DEFAULT 1,
                created_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS reminders (
                id TEXT PRIMARY KEY,
                text TEXT NOT NULL,
                done INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS activity_log (
                id TEXT PRIMARY KEY,
                tool TEXT NOT NULL,
                summary TEXT NOT NULL,
                status TEXT NOT NULL,
                result TEXT NOT NULL,
                rollback_type TEXT NOT NULL DEFAULT '',
                rollback_target TEXT NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS workflows (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                steps_json TEXT NOT NULL,
                created_at INTEGER NOT NULL
            );
            ",
        )
        .map_err(|e| e.to_string())?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn list_memories(&self) -> Vec<Value> {
        let Ok(conn) = self.conn.lock() else { return vec![]; };
        let Ok(mut stmt) = conn.prepare(
            "SELECT id, fact, include_in_prompt, created_at FROM memories ORDER BY created_at DESC",
        ) else {
            return vec![];
        };
        let Ok(rows) = stmt.query_map([], |row| {
            Ok(json!({
                "id": row.get::<_, String>(0)?,
                "fact": row.get::<_, String>(1)?,
                "includeInPrompt": row.get::<_, i64>(2)? != 0,
                "createdAt": row.get::<_, i64>(3)?,
            }))
        }) else {
            return vec![];
        };
        rows.filter_map(Result::ok).collect()
    }

    pub fn add_memory(&self, fact: &str) -> Value {
        let id = format!("mem_{}", uuid::Uuid::new_v4().simple());
        let now = Utc::now().timestamp_millis();
        if let Ok(conn) = self.conn.lock() {
            let _ = conn.execute(
                "INSERT INTO memories (id, fact, include_in_prompt, created_at) VALUES (?1, ?2, 1, ?3)",
                params![id, fact.trim(), now],
            );
        }
        json!({ "id": id, "fact": fact.trim(), "includeInPrompt": true, "createdAt": now })
    }

    pub fn update_memory(&self, id: &str, fact: &str) -> bool {
        let Ok(conn) = self.conn.lock() else { return false; };
        conn.execute(
            "UPDATE memories SET fact = ?1 WHERE id = ?2",
            params![fact.trim(), id],
        )
        .map(|n| n > 0)
        .unwrap_or(false)
    }

    pub fn toggle_memory_prompt(&self, id: &str) -> bool {
        let Ok(conn) = self.conn.lock() else { return false; };
        conn.execute(
            "UPDATE memories SET include_in_prompt = CASE WHEN include_in_prompt = 1 THEN 0 ELSE 1 END WHERE id = ?1",
            params![id],
        )
        .map(|n| n > 0)
        .unwrap_or(false)
    }

    pub fn delete_memory(&self, id: &str) -> bool {
        let Ok(conn) = self.conn.lock() else { return false; };
        conn.execute("DELETE FROM memories WHERE id = ?1", params![id])
            .map(|n| n > 0)
            .unwrap_or(false)
    }

    pub fn wipe_all_memories(&self) -> usize {
        let Ok(conn) = self.conn.lock() else { return 0; };
        conn.execute("DELETE FROM memories", []).unwrap_or(0)
    }

    pub fn list_reminders(&self) -> Vec<Value> {
        let Ok(conn) = self.conn.lock() else { return vec![]; };
        let Ok(mut stmt) = conn.prepare(
            "SELECT id, text, done, created_at FROM reminders ORDER BY created_at DESC",
        ) else {
            return vec![];
        };
        let Ok(rows) = stmt.query_map([], |row| {
            Ok(json!({
                "id": row.get::<_, String>(0)?,
                "text": row.get::<_, String>(1)?,
                "done": row.get::<_, i64>(2)? != 0,
                "createdAt": row.get::<_, i64>(3)?,
            }))
        }) else {
            return vec![];
        };
        rows.filter_map(Result::ok).collect()
    }

    pub fn add_reminder(&self, text: &str) -> Value {
        let id = format!("rem_{}", uuid::Uuid::new_v4().simple());
        let now = Utc::now().timestamp_millis();
        if let Ok(conn) = self.conn.lock() {
            let _ = conn.execute(
                "INSERT INTO reminders (id, text, done, created_at) VALUES (?1, ?2, 0, ?3)",
                params![id, text.trim(), now],
            );
        }
        json!({ "id": id, "text": text.trim(), "done": false, "createdAt": now })
    }

    pub fn toggle_reminder(&self, id: &str) -> bool {
        let Ok(conn) = self.conn.lock() else { return false; };
        conn.execute(
            "UPDATE reminders SET done = CASE WHEN done = 1 THEN 0 ELSE 1 END WHERE id = ?1",
            params![id],
        )
        .map(|n| n > 0)
        .unwrap_or(false)
    }

    pub fn delete_reminder(&self, id: &str) -> bool {
        let Ok(conn) = self.conn.lock() else { return false; };
        conn.execute("DELETE FROM reminders WHERE id = ?1", params![id])
            .map(|n| n > 0)
            .unwrap_or(false)
    }

    pub fn load_settings(&self) -> Value {
        let Ok(conn) = self.conn.lock() else { return json!({}); };
        conn.query_row(
            "SELECT value FROM settings WHERE key = 'app_config'",
            [],
            |row| row.get::<_, String>(0),
        )
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .unwrap_or_else(|| json!({}))
    }

    pub fn save_settings(&self, payload: &Value) -> Value {
        let serialized = serde_json::to_string(payload).unwrap_or_else(|_| "{}".to_string());
        if let Ok(conn) = self.conn.lock() {
            let _ = conn.execute(
                "INSERT INTO settings (key, value) VALUES ('app_config', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![serialized],
            );
        }
        payload.clone()
    }

    pub fn log_activity(
        &self,
        tool: &str,
        summary: &str,
        status: &str,
        result: &str,
        rollback_type: &str,
        rollback_target: &str,
    ) -> Value {
        let id = format!("act_{}", uuid::Uuid::new_v4().simple());
        let now = Utc::now().timestamp_millis();
        if let Ok(conn) = self.conn.lock() {
            let _ = conn.execute(
                "INSERT INTO activity_log (id, tool, summary, status, result, rollback_type, rollback_target, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![id, tool, summary, status, result, rollback_type, rollback_target, now],
            );
        }
        json!({
            "id": id,
            "tool": tool,
            "summary": summary,
            "status": status,
            "result": result,
            "rollbackType": rollback_type,
            "rollbackTarget": rollback_target,
            "createdAt": now
        })
    }

    pub fn list_activity(&self) -> Vec<Value> {
        let Ok(conn) = self.conn.lock() else { return vec![]; };
        let Ok(mut stmt) = conn.prepare(
            "SELECT id, tool, summary, status, result, rollback_type, rollback_target, created_at FROM activity_log ORDER BY created_at DESC LIMIT 100",
        ) else {
            return vec![];
        };
        let Ok(rows) = stmt.query_map([], |row| {
            Ok(json!({
                "id": row.get::<_, String>(0)?,
                "tool": row.get::<_, String>(1)?,
                "summary": row.get::<_, String>(2)?,
                "status": row.get::<_, String>(3)?,
                "result": row.get::<_, String>(4)?,
                "rollbackType": row.get::<_, String>(5)?,
                "rollbackTarget": row.get::<_, String>(6)?,
                "createdAt": row.get::<_, i64>(7)?,
            }))
        }) else {
            return vec![];
        };
        rows.filter_map(Result::ok).collect()
    }

    pub fn save_workflow(&self, name: &str, steps: &Value) -> Value {
        let id = format!("wf_{}", uuid::Uuid::new_v4().simple());
        let now = Utc::now().timestamp_millis();
        let steps_json = serde_json::to_string(steps).unwrap_or_else(|_| "[]".to_string());
        if let Ok(conn) = self.conn.lock() {
            let _ = conn.execute(
                "INSERT INTO workflows (id, name, steps_json, created_at) VALUES (?1, ?2, ?3, ?4)",
                params![id, name, steps_json, now],
            );
        }
        json!({ "id": id, "name": name, "steps": steps, "createdAt": now })
    }

    pub fn list_workflows(&self) -> Vec<Value> {
        let Ok(conn) = self.conn.lock() else { return vec![]; };
        let Ok(mut stmt) = conn.prepare(
            "SELECT id, name, steps_json, created_at FROM workflows ORDER BY created_at DESC",
        ) else {
            return vec![];
        };
        let Ok(rows) = stmt.query_map([], |row| {
            let steps_str = row.get::<_, String>(2)?;
            let steps: Value = serde_json::from_str(&steps_str).unwrap_or_else(|_| json!([]));
            Ok(json!({
                "id": row.get::<_, String>(0)?,
                "name": row.get::<_, String>(1)?,
                "steps": steps,
                "createdAt": row.get::<_, i64>(3)?,
            }))
        }) else {
            return vec![];
        };
        rows.filter_map(Result::ok).collect()
    }

    pub fn get_workflow(&self, id: &str) -> Option<Value> {
        let conn = self.conn.lock().ok()?;
        conn.query_row(
            "SELECT id, name, steps_json, created_at FROM workflows WHERE id = ?1",
            params![id],
            |row| {
                let steps_str = row.get::<_, String>(2)?;
                let steps: Value = serde_json::from_str(&steps_str).unwrap_or_else(|_| json!([]));
                Ok(json!({
                    "id": row.get::<_, String>(0)?,
                    "name": row.get::<_, String>(1)?,
                    "steps": steps,
                    "createdAt": row.get::<_, i64>(3)?,
                }))
            },
        )
        .ok()
    }

    pub fn delete_workflow(&self, id: &str) -> bool {
        let Ok(conn) = self.conn.lock() else { return false; };
        conn.execute("DELETE FROM workflows WHERE id = ?1", params![id])
            .map(|n| n > 0)
            .unwrap_or(false)
    }
}
