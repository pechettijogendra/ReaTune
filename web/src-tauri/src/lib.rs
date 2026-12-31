use serde::Serialize;
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};

#[derive(Serialize)]
struct MediaEntry {
    path: String,
    rel: String,
    kind: String, // "audio" | "image"
}

const AUDIO_EXT: &[&str] = &["mp3", "flac", "wav", "ogg", "m4a", "aac", "aif", "aiff", "opus", "wma"];
const IMAGE_EXT: &[&str] = &["png", "jpg", "jpeg", "webp", "gif", "bmp"];
const SKIP_DIRS: &[&str] = &["node_modules", ".git", "$recycle.bin", "system volume information"];
const MAX_DEPTH: usize = 10;

fn ext_of(name: &str) -> String {
    Path::new(name)
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

fn walk(dir: &Path, prefix: &str, depth: usize, out: &mut Vec<MediaEntry>) {
    if depth > MAX_DEPTH {
        return;
    }
    let entries = match std::fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let lower = name.to_lowercase();
        let p: PathBuf = entry.path();
        if p.is_dir() {
            if name.starts_with('.') || SKIP_DIRS.contains(&lower.as_str()) {
                continue;
            }
            walk(&p, &format!("{}{}/", prefix, name), depth + 1, out);
        } else {
            let ext = ext_of(&name);
            let kind = if AUDIO_EXT.contains(&ext.as_str()) {
                "audio"
            } else if IMAGE_EXT.contains(&ext.as_str()) {
                "image"
            } else {
                continue;
            };
            out.push(MediaEntry {
                path: p.to_string_lossy().to_string(),
                rel: format!("{}{}", prefix, name),
                kind: kind.to_string(),
            });
        }
    }
}

#[tauri::command]
fn list_media(dir: String) -> Result<Vec<MediaEntry>, String> {
    let mut out = Vec::new();
    walk(Path::new(&dir), "", 0, &mut out);
    out.sort_by(|a, b| a.rel.cmp(&b.rel));
    Ok(out)
}

#[tauri::command]
fn read_head(path: String, len: u64) -> Result<Vec<u8>, String> {
    let mut f = File::open(&path).map_err(|e| e.to_string())?;
    let mut buf = Vec::new();
    f.by_ref()
        .take(len)
        .read_to_end(&mut buf)
        .map_err(|e| e.to_string())?;
    Ok(buf)
}

#[tauri::command]
fn read_bytes(path: String) -> Result<Vec<u8>, String> {
    std::fs::read(&path).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![list_media, read_head, read_bytes])
        .run(tauri::generate_context!())
        .expect("error while running ReaTune");
}
