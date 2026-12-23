use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};
use zip::ZipArchive;

pub const MAX_AVATAR_BYTES: usize = 30 * 1024 * 1024;

pub fn save_uploaded_avatar(data_dir: &Path, raw: &[u8], filename: &str) -> Result<PathBuf, String> {
    if raw.is_empty() {
        return Err("Empty avatar file".to_string());
    }
    if raw.len() > MAX_AVATAR_BYTES {
        return Err("Avatar exceeds 30 MB limit".to_string());
    }

    let lower = filename.to_lowercase();

    // If ZIP archive, extract the first supported avatar asset (.vrm, .mp4, .webm, .png, .jpg, .webp)
    if lower.ends_with(".zip") || (raw.len() >= 4 && &raw[..2] == b"PK") {
        let reader = Cursor::new(raw);
        let mut archive = ZipArchive::new(reader).map_err(|e| format!("Invalid ZIP archive: {e}"))?;
        for i in 0..archive.len() {
            let file = archive.by_index(i).map_err(|e| e.to_string())?;
            if file.is_dir() {
                continue;
            }
            let entry_name = file.name().map(|s| s.to_lowercase()).unwrap_or_default();
            let ext = if entry_name.ends_with(".png") {
                Some("png")
            } else if entry_name.ends_with(".jpg") || entry_name.ends_with(".jpeg") {
                Some("jpg")
            } else if entry_name.ends_with(".webp") {
                Some("webp")
            } else if entry_name.ends_with(".mp4") {
                Some("mp4")
            } else if entry_name.ends_with(".webm") {
                Some("webm")
            } else if entry_name.ends_with(".vrm") {
                Some("vrm")
            } else if entry_name.ends_with(".glb") {
                Some("glb")
            } else {
                None
            };
            if let Some(chosen_ext) = ext {
                let mut extracted = Vec::new();
                file.take((MAX_AVATAR_BYTES + 1) as u64)
                    .read_to_end(&mut extracted)
                    .map_err(|e| e.to_string())?;
                if extracted.len() > MAX_AVATAR_BYTES {
                    return Err("Extracted avatar exceeds 30 MB limit".to_string());
                }
                let _ = delete_saved_avatar(data_dir);
                let dest = data_dir.join(format!("avatar_current.{chosen_ext}"));
                std::fs::write(&dest, &extracted).map_err(|e| e.to_string())?;
                return Ok(dest);
            }
        }
        return Err("ZIP contains no supported avatar (.png, .jpg, .webp, .mp4, .webm, .vrm)".to_string());
    }

    let ext = if raw.starts_with(&[0x89, b'P', b'N', b'G']) {
        "png"
    } else if raw.starts_with(&[0xFF, 0xD8, 0xFF]) {
        "jpg"
    } else if raw.len() >= 12 && &raw[..4] == b"RIFF" && &raw[8..12] == b"WEBP" {
        "webp"
    } else if (raw.len() >= 8 && &raw[4..8] == b"ftyp") || lower.ends_with(".mp4") {
        "mp4"
    } else if raw.starts_with(&[0x1A, 0x45, 0xDF, 0xA3]) || lower.ends_with(".webm") {
        "webm"
    } else if lower.ends_with(".vrm") {
        "vrm"
    } else if lower.ends_with(".glb") || (raw.len() >= 4 && &raw[..4] == b"glTF") {
        "glb"
    } else {
        return Err("Unsupported format (PNG, JPEG, WebP, MP4, WebM, VRM, GLB, or ZIP required)".to_string());
    };

    let _ = delete_saved_avatar(data_dir);
    let dest = data_dir.join(format!("avatar_current.{ext}"));
    std::fs::write(&dest, raw).map_err(|e| e.to_string())?;
    Ok(dest)
}

pub fn get_saved_avatar_path(data_dir: &Path) -> Option<PathBuf> {
    for ext in ["png", "jpg", "webp", "mp4", "webm", "vrm", "glb"] {
        let p = data_dir.join(format!("avatar_current.{ext}"));
        if p.exists() {
            return Some(p);
        }
    }
    None
}

pub fn delete_saved_avatar(data_dir: &Path) -> bool {
    let mut removed = false;
    for ext in ["png", "jpg", "webp", "mp4", "webm", "vrm", "glb"] {
        let p = data_dir.join(format!("avatar_current.{ext}"));
        if p.exists() && std::fs::remove_file(p).is_ok() {
            removed = true;
        }
    }
    removed
}
