use std::path::{Path, PathBuf};

pub const MAX_AVATAR_BYTES: usize = 8 * 1024 * 1024;

pub fn save_uploaded_avatar(data_dir: &Path, raw: &[u8]) -> Result<PathBuf, String> {
    if raw.is_empty() {
        return Err("Empty avatar file".to_string());
    }
    if raw.len() > MAX_AVATAR_BYTES {
        return Err("Avatar exceeds 8 MB limit".to_string());
    }
    let ext = if raw.starts_with(&[0x89, b'P', b'N', b'G']) {
        "png"
    } else if raw.starts_with(&[0xFF, 0xD8, 0xFF]) {
        "jpg"
    } else if raw.len() >= 12 && &raw[..4] == b"RIFF" && &raw[8..12] == b"WEBP" {
        "webp"
    } else {
        return Err("Unsupported image format (PNG, JPEG, or WebP required)".to_string());
    };
    let _ = delete_saved_avatar(data_dir);
    let dest = data_dir.join(format!("avatar_current.{ext}"));
    std::fs::write(&dest, raw).map_err(|e| e.to_string())?;
    Ok(dest)
}

pub fn get_saved_avatar_path(data_dir: &Path) -> Option<PathBuf> {
    for ext in ["png", "jpg", "webp"] {
        let p = data_dir.join(format!("avatar_current.{ext}"));
        if p.exists() {
            return Some(p);
        }
    }
    None
}

pub fn delete_saved_avatar(data_dir: &Path) -> bool {
    let mut removed = false;
    for ext in ["png", "jpg", "webp"] {
        let p = data_dir.join(format!("avatar_current.{ext}"));
        if p.exists() && std::fs::remove_file(p).is_ok() {
            removed = true;
        }
    }
    removed
}
