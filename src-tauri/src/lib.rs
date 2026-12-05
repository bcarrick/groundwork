use base64::Engine as _;
use serde::Serialize;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::Manager;

static STARTUP_PROJECT_TAKEN: AtomicBool = AtomicBool::new(false);

#[derive(Serialize)]
struct HttpFetchResponse {
    status: u16,
    content_type: String,
    base64: String,
}

#[derive(Serialize)]
struct QuickFolder {
    id: String,
    name: String,
    path: String,
}

#[derive(Serialize)]
struct DirEntryInfo {
    name: String,
    path: String,
    is_dir: bool,
    size: u64,
    modified_ms: u64,
    is_project: bool,
    is_capture: bool,
    /// jpg / png / webp / gif / bmp: shown as thumbnails in the folder browser
    is_image: bool,
    /// for capture folders: an image to preview the property (aerial, else a contact sheet)
    preview: Option<String>,
}

const IMAGE_EXTS: [&str; 7] = [".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".avif"];

fn image_mime(lower: &str) -> Option<&'static str> {
    if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        Some("image/jpeg")
    } else if lower.ends_with(".png") {
        Some("image/png")
    } else if lower.ends_with(".webp") {
        Some("image/webp")
    } else if lower.ends_with(".gif") {
        Some("image/gif")
    } else if lower.ends_with(".bmp") {
        Some("image/bmp")
    } else if lower.ends_with(".avif") {
        Some("image/avif")
    } else {
        None
    }
}

/// An image file as a data URL, for thumbnails and the image viewer in the folder browser.
#[tauri::command]
fn read_image_data_url(path: String) -> Result<String, String> {
    let lower = path.to_ascii_lowercase();
    let mime = image_mime(&lower).ok_or_else(|| format!("Not an image: {path}"))?;
    let meta = fs::metadata(&path).map_err(|e| format!("Failed to read {path}: {e}"))?;
    if meta.len() > 60 * 1024 * 1024 {
        return Err(format!("{path} is too large to preview"));
    }
    let bytes = fs::read(&path).map_err(|e| format!("Failed to read {path}: {e}"))?;
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

/// The image that best shows a Property Capture folder (Windows and Groundwork Native layouts).
fn capture_preview(dir: &Path) -> Option<String> {
    for rel in [
        "aerial/esri_top_down.jpg",
        "aerial/apple_satellite_top_down.jpg",
        "aerial/esri_closeup.jpg",
        "contact_sheet_aerial.jpg",
        "contact_sheet_3d_orbit.jpg",
        "contact_sheet_street_level.jpg",
    ] {
        let p = dir.join(rel);
        if p.is_file() {
            return Some(p.to_string_lossy().to_string());
        }
    }
    None
}

#[tauri::command]
fn read_project_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("Failed to read {path}: {e}"))
}

#[tauri::command]
fn write_text_file(path: String, content: String) -> Result<(), String> {
    fs::write(&path, content).map_err(|e| format!("Failed to write {path}: {e}"))
}

#[tauri::command]
fn write_binary_file(path: String, bytes: Vec<u8>) -> Result<(), String> {
    fs::write(&path, bytes).map_err(|e| format!("Failed to write {path}: {e}"))
}

#[tauri::command]
async fn http_fetch_base64(
    url: String,
    method: Option<String>,
    body: Option<String>,
    content_type: Option<String>,
) -> Result<HttpFetchResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let agent = ureq::AgentBuilder::new()
            .timeout_connect(std::time::Duration::from_secs(15))
            .timeout_read(std::time::Duration::from_secs(30))
            .user_agent("GroundworkWindows/0.1 (3D landscape design app)")
            .build();
        let m = method.unwrap_or_else(|| "GET".to_string());
        let req = agent.request(&m, &url);
        let req = if let Some(ct) = content_type {
            req.set("Content-Type", &ct)
        } else {
            req
        };
        let resp = match body {
            Some(b) => req.send_string(&b),
            None => req.call(),
        };
        let response = match resp {
            Ok(r) => r,
            Err(ureq::Error::Status(code, r)) => {
                let ct = r.content_type().to_string();
                let mut buf = Vec::new();
                let _ = r.into_reader().take(2 * 1024 * 1024).read_to_end(&mut buf);
                return Ok(HttpFetchResponse {
                    status: code,
                    content_type: ct,
                    base64: base64::engine::general_purpose::STANDARD.encode(&buf),
                });
            }
            Err(e) => return Err(format!("Network error for {url}: {e}")),
        };
        let status = response.status();
        let ct = response.content_type().to_string();
        let mut buf = Vec::new();
        response
            .into_reader()
            .take(32 * 1024 * 1024)
            .read_to_end(&mut buf)
            .map_err(|e| format!("Failed reading response from {url}: {e}"))?;
        Ok(HttpFetchResponse {
            status,
            content_type: ct,
            base64: base64::engine::general_purpose::STANDARD.encode(&buf),
        })
    })
    .await
    .map_err(|e| format!("HTTP task failed: {e}"))?
}

fn sanitize_folder_name(raw: &str) -> String {
    let mut cleaned = String::with_capacity(raw.len());
    for ch in raw.chars() {
        match ch {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' | '\n' | '\r' => cleaned.push('-'),
            c if c.is_control() => {}
            c => cleaned.push(c),
        }
    }
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed = collapsed.trim_matches(|c| c == '.' || c == ',' || c == ' ');
    let limited: String = trimmed.chars().take(120).collect();
    let final_name = limited.trim_matches(|c| c == '.' || c == ',' || c == ' ');
    if final_name.is_empty() {
        "Property".to_string()
    } else {
        final_name.to_string()
    }
}

#[tauri::command]
fn default_capture_folder(app: tauri::AppHandle) -> Result<String, String> {
    let docs = app
        .path()
        .document_dir()
        .map_err(|e| format!("Could not resolve Documents directory: {e}"))?;
    let folder = docs.join("Groundwork Property Captures");
    Ok(folder.to_string_lossy().to_string())
}

#[tauri::command]
fn create_unique_folder(base_dir: String, name: String, suffix: Option<String>) -> Result<String, String> {
    let base = PathBuf::from(&base_dir);
    fs::create_dir_all(&base).map_err(|e| format!("Failed to create {base_dir}: {e}"))?;
    let safe = sanitize_folder_name(&name);
    // Groundwork Native names capture folders "<address>.groundwork"; the suffix follows any " 2", " 3".
    let ext: String = suffix
        .as_deref()
        .unwrap_or("")
        .trim()
        .trim_start_matches('.')
        .chars()
        .filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    let suffix = if ext.is_empty() { String::new() } else { format!(".{ext}") };
    let mut candidate = base.join(format!("{safe}{suffix}"));
    let mut n = 2usize;
    while candidate.exists() {
        candidate = base.join(format!("{safe} {n}{suffix}"));
        n += 1;
    }
    fs::create_dir_all(&candidate)
        .map_err(|e| format!("Failed to create capture folder: {e}"))?;
    #[cfg(target_os = "windows")]
    if ext.eq_ignore_ascii_case("groundwork") {
        stamp_windows_capture_folder_icon(&candidate);
    }
    Ok(candidate.to_string_lossy().to_string())
}

#[tauri::command]
fn write_capture_file(
    folder: String,
    relative_path: String,
    base64_data: Option<String>,
    text_data: Option<String>,
) -> Result<String, String> {
    let base = PathBuf::from(&folder);
    let mut target = base.clone();
    for part in relative_path.split(['/', '\\']) {
        if part.is_empty() || part == "." || part == ".." {
            continue;
        }
        target.push(part);
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create directory: {e}"))?;
    }
    if let Some(b64) = base64_data {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(b64.as_bytes())
            .map_err(|e| format!("Invalid base64 data: {e}"))?;
        fs::write(&target, bytes).map_err(|e| format!("Failed writing file: {e}"))?;
    } else if let Some(txt) = text_data {
        fs::write(&target, txt).map_err(|e| format!("Failed writing text file: {e}"))?;
    } else {
        return Err("Either base64_data or text_data is required".to_string());
    }
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn open_in_explorer(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    #[cfg(target_os = "windows")]
    {
        let mut cmd = std::process::Command::new("explorer");
        if p.is_file() {
            cmd.arg(format!("/select,{}", p.display()));
        } else {
            cmd.arg(p);
        }
        cmd.spawn().map_err(|e| format!("Failed to open Explorer: {e}"))?;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        let mut cmd = std::process::Command::new("open");
        if p.is_file() {
            cmd.arg("-R").arg(p);
        } else {
            cmd.arg(p);
        }
        cmd.spawn().map_err(|e| format!("Failed to open Finder: {e}"))?;
        return Ok(());
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let _ = p;
        Err("Opening file manager is not supported on this platform".to_string())
    }
}

#[tauri::command]
fn open_path_default(path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &path])
            .spawn()
            .map_err(|e| format!("Failed to open file: {e}"))?;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("Failed to open file: {e}"))?;
        return Ok(());
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let _ = path;
        Err("Opening file is not supported on this platform".to_string())
    }
}

#[tauri::command]
fn list_quick_folders(app: tauri::AppHandle) -> Result<Vec<QuickFolder>, String> {
    let mut out = Vec::new();
    if let Ok(docs) = app.path().document_dir() {
        let captures = docs.join("Groundwork Property Captures");
        out.push(QuickFolder {
            id: "captures".to_string(),
            name: "Property Captures".to_string(),
            path: captures.to_string_lossy().to_string(),
        });
        out.push(QuickFolder {
            id: "documents".to_string(),
            name: "Documents".to_string(),
            path: docs.to_string_lossy().to_string(),
        });
    }
    if let Ok(desktop) = app.path().desktop_dir() {
        out.push(QuickFolder {
            id: "desktop".to_string(),
            name: "Desktop".to_string(),
            path: desktop.to_string_lossy().to_string(),
        });
    }
    if let Ok(dl) = app.path().download_dir() {
        out.push(QuickFolder {
            id: "downloads".to_string(),
            name: "Downloads".to_string(),
            path: dl.to_string_lossy().to_string(),
        });
    }
    Ok(out)
}

fn is_groundwork_project_file(path: &Path, lower_name: &str, size: u64) -> bool {
    if lower_name.ends_with(".gwnative") || lower_name.ends_with(".groundwork.json") {
        return true;
    }
    if lower_name.ends_with(".json")
        && lower_name != "metadata.json"
        && size > 12
        && size < 50 * 1024 * 1024
    {
        if let Ok(mut f) = fs::File::open(path) {
            let mut head = [0u8; 512];
            if let Ok(n) = f.read(&mut head) {
                let s = String::from_utf8_lossy(&head[..n]);
                if s.contains("\"format\"") && s.contains("\"groundwork\"") {
                    return true;
                }
            }
        }
    }
    false
}

#[tauri::command]
fn list_directory_entries(path: String) -> Result<Vec<DirEntryInfo>, String> {
    let dir = Path::new(&path);
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let rd = fs::read_dir(dir).map_err(|e| format!("Failed to read {path}: {e}"))?;
    let mut entries = Vec::new();
    for item in rd.flatten() {
        let name = item.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || name.eq_ignore_ascii_case("desktop.ini") {
            continue;
        }
        let p = item.path();
        let meta = match item.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let is_dir = meta.is_dir();
        let lower = name.to_ascii_lowercase();
        let is_project = !is_dir && is_groundwork_project_file(&p, &lower, meta.len());
        let is_capture = is_dir
            && (p.join("context.md").exists() || p.join("metadata.json").exists());
        let is_image = !is_dir && IMAGE_EXTS.iter().any(|ext| lower.ends_with(ext));
        if !is_dir && !is_project && !is_image {
            continue;
        }
        let preview = if is_capture { capture_preview(&p) } else { None };
        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        entries.push(DirEntryInfo {
            name,
            path: p.to_string_lossy().to_string(),
            is_dir,
            size: meta.len(),
            modified_ms,
            is_project,
            is_capture,
            is_image,
            preview,
        });
    }
    entries.sort_by(|a, b| {
        b.is_project
            .cmp(&a.is_project)
            .then_with(|| b.is_capture.cmp(&a.is_capture))
            .then_with(|| b.is_dir.cmp(&a.is_dir))
            .then_with(|| a.is_image.cmp(&b.is_image))
            .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
    });
    Ok(entries)
}

#[tauri::command]
fn get_mcp_helper_path() -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|e| format!("Failed to locate executable: {e}"))?;
    let dir = exe
        .parent()
        .ok_or_else(|| "Could not determine application directory".to_string())?;
    #[cfg(target_os = "windows")]
    let helper = dir.join("groundwork-mcp.exe");
    #[cfg(not(target_os = "windows"))]
    let helper = dir.join("groundwork-mcp");
    Ok(helper.to_string_lossy().to_string())
}

#[tauri::command]
fn take_startup_project_path() -> Option<String> {
    if STARTUP_PROJECT_TAKEN.swap(true, Ordering::SeqCst) {
        return None;
    }
    for arg in std::env::args().skip(1) {
        if arg.starts_with('-') {
            continue;
        }
        let p = Path::new(&arg);
        if !p.is_file() {
            continue;
        }
        let lower = arg.to_ascii_lowercase();
        if lower.ends_with(".gwnative") || lower.ends_with(".json") {
            return Some(arg);
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn stamp_windows_capture_folder_icon(folder: &Path) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let Ok(exe) = std::env::current_exe() else { return };
    let ini_path = folder.join("desktop.ini");
    let ini = format!(
        "[.ShellClassInfo]\r\nIconResource={},0\r\nInfoTip=Groundwork Property Capture\r\n",
        exe.display()
    );
    if fs::write(&ini_path, ini).is_ok() {
        let _ = std::process::Command::new("attrib")
            .args(["+s", "+h", &ini_path.to_string_lossy()])
            .creation_flags(CREATE_NO_WINDOW)
            .status();
        let _ = std::process::Command::new("attrib")
            .args(["+r", &folder.to_string_lossy()])
            .creation_flags(CREATE_NO_WINDOW)
            .status();
    }
}

#[cfg(target_os = "windows")]
fn ensure_windows_file_associations(app: &tauri::AppHandle) {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    #[link(name = "shell32")]
    extern "system" {
        fn SHChangeNotify(
            wEventId: i32,
            uFlags: u32,
            dwItem1: *const core::ffi::c_void,
            dwItem2: *const core::ffi::c_void,
        );
    }

    let Ok(exe) = std::env::current_exe() else { return };
    let exe_dir = exe.parent().unwrap_or_else(|| Path::new("."));
    let cand1 = exe_dir.join("document.ico");
    let cand2 = app
        .path()
        .resource_dir()
        .map(|r| r.join("document.ico"))
        .unwrap_or_else(|_| cand1.clone());
    let icon_val = if cand1.is_file() {
        format!("{},0", cand1.display())
    } else if cand2.is_file() {
        format!("{},0", cand2.display())
    } else {
        format!("{},0", exe.display())
    };
    let open_cmd = format!("\"{}\" \"%1\"", exe.display());

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let Ok((classes, _)) = hkcu.create_subkey("Software\\Classes") else { return };

    let prev_icon: String = classes
        .open_subkey("Groundwork.gwnative\\DefaultIcon")
        .and_then(|k| k.get_value(""))
        .unwrap_or_default();

    if let Ok((ext_key, _)) = classes.create_subkey(".gwnative") {
        let _ = ext_key.set_value("", &"Groundwork.gwnative");
        let _ = ext_key.set_value("Content Type", &"application/x-groundwork");
    }
    if let Ok((prog_key, _)) = classes.create_subkey("Groundwork.gwnative") {
        let _ = prog_key.set_value("", &"Groundwork Landscape Design");
        if let Ok((ico_key, _)) = prog_key.create_subkey("DefaultIcon") {
            let _ = ico_key.set_value("", &icon_val);
        }
        if let Ok((cmd_key, _)) = prog_key.create_subkey("shell\\open\\command") {
            let _ = cmd_key.set_value("", &open_cmd);
        }
    }
    // Register in .json OpenWithProgids so right-click -> Open With -> Groundwork works on .groundwork.json files without hijacking .json
    if let Ok((json_ow, _)) = classes.create_subkey(".json\\OpenWithProgids") {
        let _ = json_ow.set_value("Groundwork.gwnative", &"");
    }

    if prev_icon != icon_val {
        unsafe {
            // SHCNE_ASSOCCHANGED = 0x08000000, SHCNF_IDLIST = 0x0000
            SHChangeNotify(0x08000000, 0, std::ptr::null(), std::ptr::null());
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            #[cfg(target_os = "windows")]
            ensure_windows_file_associations(app.handle());
            #[cfg(not(target_os = "windows"))]
            let _ = app;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            read_project_file,
            write_text_file,
            write_binary_file,
            http_fetch_base64,
            default_capture_folder,
            create_unique_folder,
            write_capture_file,
            open_in_explorer,
            open_path_default,
            list_quick_folders,
            list_directory_entries,
            read_image_data_url,
            get_mcp_helper_path,
            take_startup_project_path
        ])
        .run(tauri::generate_context!())
        .expect("error while running Groundwork");
}
