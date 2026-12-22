use crate::db::Database;
use crate::tools::open_local_app;
use chrono::Local;
use serde_json::{json, Value};

pub fn handle_direct_sathi_intent(db: &Database, text: &str, memory_paused: bool) -> Value {
    let trimmed = text.trim();
    let lower = trimmed.to_lowercase();

    if lower.contains("time kya")
        || lower.contains("what time")
        || lower == "time"
        || lower.contains("samay")
    {
        let now = Local::now().format("%I:%M %p, %d %b %Y").to_string();
        return json!({
            "handled": true,
            "tool": "clock",
            "reply": format!("Abhi ka time hai: {now}.")
        });
    }

    if let Some(rest) = lower.strip_prefix("remember ") {
        if memory_paused {
            return json!({
                "handled": true,
                "tool": "memory",
                "reply": "Memory abhi paused hai, isliye maine kuch save nahi kiya."
            });
        }
        let orig_fact = &trimmed[trimmed.len() - rest.len()..];
        let mem = db.add_memory(orig_fact);
        return json!({
            "handled": true,
            "tool": "memory",
            "memory": mem,
            "reply": format!("Theek hai, maine yaad rakh liya: \"{}\"", orig_fact.trim())
        });
    }

    if let Some(rest) = lower.strip_prefix("remind me to ") {
        let orig_rem = &trimmed[trimmed.len() - rest.len()..];
        let rem = db.add_reminder(orig_rem);
        return json!({
            "handled": true,
            "tool": "reminder",
            "reminder": rem,
            "reply": format!("Reminder set kar diya: \"{}\"", orig_rem.trim())
        });
    }

    if let Some(app_name) = lower.strip_prefix("open ") {
        let app = app_name.trim();
        let res = open_local_app(app);
        if res["ok"] == true {
            return json!({
                "handled": true,
                "tool": "open_app",
                "reply": format!("{} open kar diya hai.", app)
            });
        }
    }

    json!({ "handled": false })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn test_sathi_intent_clock_and_memory() {
        let dir = tempdir().unwrap();
        let db = Database::open(dir.path().join("test.db")).unwrap();

        let clock = handle_direct_sathi_intent(&db, "what time is it?", false);
        assert_eq!(clock["handled"], true);
        assert_eq!(clock["tool"], "clock");

        let paused = handle_direct_sathi_intent(&db, "remember my coffee is black", true);
        assert_eq!(paused["handled"], true);
        assert_eq!(db.list_memories().len(), 0);

        let saved = handle_direct_sathi_intent(&db, "remember my coffee is black", false);
        assert_eq!(saved["handled"], true);
        assert_eq!(db.list_memories().len(), 1);
    }
}
