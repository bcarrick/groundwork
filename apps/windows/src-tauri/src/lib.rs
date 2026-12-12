use base64::Engine as _;
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{Emitter, Manager};

mod oauth;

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

/// The image that best shows a Property Capture folder (Windows and Landscape Logics for Mac layouts).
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
    timeout_secs: Option<u64>,
) -> Result<HttpFetchResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let read_secs = timeout_secs.unwrap_or(45).clamp(5, 180);
        let agent = ureq::AgentBuilder::new()
            .timeout_connect(std::time::Duration::from_secs(15))
            .timeout_read(std::time::Duration::from_secs(read_secs))
            .user_agent("GroundworkWindows/0.2 (3D landscape design app)")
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
    let folder = docs.join("Landscape Logics Property Captures");
    Ok(folder.to_string_lossy().to_string())
}

#[tauri::command]
fn create_unique_folder(base_dir: String, name: String, suffix: Option<String>) -> Result<String, String> {
    let base = PathBuf::from(&base_dir);
    fs::create_dir_all(&base).map_err(|e| format!("Failed to create {base_dir}: {e}"))?;
    let safe = sanitize_folder_name(&name);
    // Landscape Logics for Mac names capture folders "<address>.groundwork"; the suffix follows any " 2", " 3".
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
        let captures = docs.join("Landscape Logics Property Captures");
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
    let helper = dir.join("landscapelogics-mcp.exe");
    #[cfg(not(target_os = "windows"))]
    let helper = dir.join("landscapelogics-mcp");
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

// ---------------------------------------------------------------- USGS 3DEP LiDAR helper

const LIDAR_ANALYZE_PY: &str = include_str!("../resources/lidar_analyze.py");

#[derive(Clone, Serialize)]
struct LidarProgressEvent {
    job_id: String,
    message: String,
}

struct LidarJobEntry {
    cancelled: Arc<AtomicBool>,
    child: Option<Arc<Mutex<Child>>>,
}

static LIDAR_JOBS: OnceLock<Mutex<HashMap<String, LidarJobEntry>>> = OnceLock::new();

fn lidar_jobs() -> &'static Mutex<HashMap<String, LidarJobEntry>> {
    LIDAR_JOBS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn configure_background_command(cmd: &mut Command) {
    cmd.env("PYTHONUTF8", "1")
        .env("PYTHONIOENCODING", "utf-8")
        .env("PIP_DISABLE_PIP_VERSION_CHECK", "1");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
}

fn kill_child_tree(child_arc: &Arc<Mutex<Child>>) {
    if let Ok(mut child) = child_arc.lock() {
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            let pid = child.id();
            let _ = Command::new("taskkill")
                .args(["/F", "/T", "/PID", &pid.to_string()])
                .creation_flags(CREATE_NO_WINDOW)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
        }
        let _ = child.kill();
    }
}

fn set_job_child(job_id: &str, child_arc: Option<Arc<Mutex<Child>>>) -> Result<(), String> {
    let mut map = lidar_jobs().lock().map_err(|_| "Lidar job lock poisoned".to_string())?;
    if let Some(entry) = map.get_mut(job_id) {
        if entry.cancelled.load(Ordering::SeqCst) {
            if let Some(ref c) = child_arc {
                kill_child_tree(c);
            }
            return Err("Lidar cancelled".to_string());
        }
        entry.child = child_arc;
    }
    Ok(())
}

fn is_job_cancelled(job_id: &str) -> bool {
    lidar_jobs()
        .lock()
        .ok()
        .and_then(|m| m.get(job_id).map(|e| e.cancelled.load(Ordering::SeqCst)))
        .unwrap_or(false)
}

#[tauri::command]
fn cancel_lidar_analysis(job_id: String) -> Result<(), String> {
    let child_to_kill = {
        let mut map = lidar_jobs().lock().map_err(|_| "Lidar job lock poisoned".to_string())?;
        if let Some(entry) = map.get_mut(&job_id) {
            entry.cancelled.store(true, Ordering::SeqCst);
            entry.child.clone()
        } else {
            None
        }
    };
    if let Some(c) = child_to_kill {
        kill_child_tree(&c);
    }
    Ok(())
}

fn python_candidate_works(program: &str, prefix_args: &[&str]) -> bool {
    let mut cmd = Command::new(program);
    configure_background_command(&mut cmd);
    cmd.args(prefix_args)
        .args([
            "-c",
            "import sys; raise SystemExit(0 if sys.version_info >= (3, 9) else 1)",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    matches!(cmd.status(), Ok(s) if s.success())
}

fn find_system_python() -> Option<(String, Vec<String>)> {
    #[cfg(target_os = "windows")]
    {
        if python_candidate_works("py", &["-3"]) {
            return Some(("py".to_string(), vec!["-3".to_string()]));
        }
        for cand in ["python", "python3"] {
            if python_candidate_works(cand, &[]) {
                return Some((cand.to_string(), Vec::new()));
            }
        }
        let mut roots: Vec<PathBuf> = Vec::new();
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            roots.push(PathBuf::from(local).join("Programs").join("Python"));
        }
        if let Ok(pf) = std::env::var("ProgramFiles") {
            roots.push(PathBuf::from(pf));
        }
        roots.push(PathBuf::from("C:\\"));
        for root in roots {
            if let Ok(rd) = fs::read_dir(&root) {
                let mut dirs: Vec<PathBuf> = rd
                    .flatten()
                    .map(|e| e.path())
                    .filter(|p| {
                        p.is_dir()
                            && p.file_name()
                                .and_then(|n| n.to_str())
                                .map(|s| s.to_ascii_lowercase().starts_with("python3"))
                                .unwrap_or(false)
                    })
                    .collect();
                dirs.sort();
                dirs.reverse();
                for d in dirs {
                    let exe = d.join("python.exe");
                    if exe.is_file() {
                        let s = exe.to_string_lossy().to_string();
                        if python_candidate_works(&s, &[]) {
                            return Some((s, Vec::new()));
                        }
                    }
                }
            }
        }
        None
    }
    #[cfg(not(target_os = "windows"))]
    {
        for cand in [
            "/opt/homebrew/bin/python3",
            "/usr/local/bin/python3",
            "/usr/bin/python3",
            "python3",
        ] {
            if python_candidate_works(cand, &[]) {
                return Some((cand.to_string(), Vec::new()));
            }
        }
        None
    }
}

fn run_cancellable_command(
    job_id: &str,
    program: &str,
    args: &[String],
    stdin_bytes: Option<&[u8]>,
    mut on_stdout_line: Option<&mut dyn FnMut(&str)>,
) -> Result<(i32, String), String> {
    if is_job_cancelled(job_id) {
        return Err("Lidar cancelled".to_string());
    }
    let mut cmd = Command::new(program);
    configure_background_command(&mut cmd);
    cmd.args(args)
        .stdin(if stdin_bytes.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start {program}: {e}"))?;
    let stdin_pipe = child.stdin.take();
    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();

    let child_arc = Arc::new(Mutex::new(child));
    if let Err(e) = set_job_child(job_id, Some(child_arc.clone())) {
        let _ = child_arc.lock().map(|mut c| c.wait());
        return Err(e);
    }

    if let (Some(mut pipe), Some(bytes)) = (stdin_pipe, stdin_bytes) {
        let _ = pipe.write_all(bytes);
        drop(pipe);
    }

    let stderr_handle = std::thread::spawn(move || {
        let mut s = String::new();
        if let Some(mut err) = stderr_pipe {
            let _ = err.read_to_string(&mut s);
        }
        s
    });

    let mut combined = String::new();
    if let Some(out) = stdout_pipe {
        let reader = BufReader::new(out);
        for line in reader.lines().map_while(Result::ok) {
            if let Some(cb) = on_stdout_line.as_mut() {
                cb(&line);
            }
            combined.push_str(&line);
            combined.push('\n');
        }
    }

    let err_text = stderr_handle.join().unwrap_or_default();
    if !err_text.is_empty() {
        combined.push_str(&err_text);
    }

    let code = child_arc
        .lock()
        .map_err(|_| "Lidar process lock poisoned".to_string())?
        .wait()
        .map(|s| s.code().unwrap_or(-1))
        .unwrap_or(-1);
    let _ = set_job_child(job_id, None);

    if is_job_cancelled(job_id) {
        return Err("Lidar cancelled".to_string());
    }
    Ok((code, combined))
}

fn tail_chars(s: &str, max_chars: usize) -> String {
    let count = s.chars().count();
    if count <= max_chars {
        s.trim().to_string()
    } else {
        s.chars().skip(count - max_chars).collect::<String>().trim().to_string()
    }
}

fn ensure_lidar_environment(
    app: &tauri::AppHandle,
    job_id: &str,
    support_dir: &Path,
) -> Result<(PathBuf, PathBuf), String> {
    fs::create_dir_all(support_dir)
        .map_err(|e| format!("Failed to create lidar support folder: {e}"))?;

    let script_path = support_dir.join("lidar_analyze.py");
    let need_write = fs::read_to_string(&script_path)
        .map(|cur| cur != LIDAR_ANALYZE_PY)
        .unwrap_or(true);
    if need_write {
        fs::write(&script_path, LIDAR_ANALYZE_PY)
            .map_err(|e| format!("Failed to write lidar script: {e}"))?;
    }

    let venv_dir = support_dir.join("lidar-venv");
    #[cfg(target_os = "windows")]
    let venv_py = venv_dir.join("Scripts").join("python.exe");
    #[cfg(not(target_os = "windows"))]
    let venv_py = venv_dir.join("bin").join("python");

    let venv_py_str = venv_py.to_string_lossy().to_string();
    if venv_py.is_file() {
        let check_args = vec![
            "-c".to_string(),
            "import laspy, lazrs, numpy, pyproj".to_string(),
        ];
        if let Ok((0, _)) = run_cancellable_command(job_id, &venv_py_str, &check_args, None, None) {
            return Ok((venv_py, script_path));
        }
    }

    let (sys_py, prefix) = find_system_python().ok_or_else(|| {
        "Lidar needs Python 3 (3.9 or newer). Install Python 3 from python.org or the Microsoft Store and try again.".to_string()
    })?;

    let _ = app.emit(
        "lidar-progress",
        LidarProgressEvent {
            job_id: job_id.to_string(),
            message: "Setting up Python for lidar (one time, about a minute)…".to_string(),
        },
    );

    let mut venv_args = prefix;
    venv_args.extend([
        "-m".to_string(),
        "venv".to_string(),
        venv_dir.to_string_lossy().to_string(),
    ]);
    let (status, out) = run_cancellable_command(job_id, &sys_py, &venv_args, None, None)?;
    if status != 0 {
        return Err(format!(
            "Couldn't create the Python environment: {}",
            tail_chars(&out, 300)
        ));
    }

    let _ = app.emit(
        "lidar-progress",
        LidarProgressEvent {
            job_id: job_id.to_string(),
            message: "Installing lidar packages (laspy, numpy, pyproj)…".to_string(),
        },
    );

    let pip_args = vec![
        "-m".to_string(),
        "pip".to_string(),
        "install".to_string(),
        "-q".to_string(),
        "--disable-pip-version-check".to_string(),
        "laspy[lazrs]".to_string(),
        "numpy".to_string(),
        "pyproj".to_string(),
    ];
    let (pip_status, pip_out) =
        run_cancellable_command(job_id, &venv_py_str, &pip_args, None, None)?;
    if pip_status != 0 {
        return Err(format!(
            "Couldn't install the lidar packages: {}",
            tail_chars(&pip_out, 300)
        ));
    }

    Ok((venv_py, script_path))
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
async fn run_lidar_analysis(
    app: tauri::AppHandle,
    job_id: String,
    lat: f64,
    lon: f64,
    radius_m: f64,
    footprint: Option<Vec<[f64; 2]>>,
    buildings: Vec<Vec<[f64; 2]>>,
    lot: Option<Vec<[f64; 2]>>,
    folder: String,
) -> Result<serde_json::Value, String> {
    {
        let mut map = lidar_jobs().lock().map_err(|_| "Lidar job lock poisoned".to_string())?;
        map.insert(
            job_id.clone(),
            LidarJobEntry {
                cancelled: Arc::new(AtomicBool::new(false)),
                child: None,
            },
        );
    }

    let job_for_cleanup = job_id.clone();
    let res = tauri::async_runtime::spawn_blocking(move || {
        let support_dir = app
            .path()
            .app_local_data_dir()
            .or_else(|_| app.path().app_data_dir())
            .map_err(|e| format!("Could not resolve app data directory: {e}"))?;
        let cache_dir = app
            .path()
            .app_cache_dir()
            .unwrap_or_else(|_| support_dir.join("cache"))
            .join("lidar");

        let (venv_py, script_path) = ensure_lidar_environment(&app, &job_id, &support_dir)?;
        let input = serde_json::json!({
            "lat": lat,
            "lon": lon,
            "radius": radius_m,
            "footprint": footprint.unwrap_or_default(),
            "buildings": buildings,
            "lot": lot.unwrap_or_default(),
            "out": folder,
            "cache": cache_dir.to_string_lossy().to_string(),
            "user_agent": "GroundworkWindows/0.2 (landscape design app)",
        });
        let input_bytes =
            serde_json::to_vec(&input).map_err(|e| format!("Failed encoding lidar input: {e}"))?;

        let mut script_err: Option<String> = None;
        let mut script_res: Option<serde_json::Value> = None;
        let args = vec!["-I".to_string(), script_path.to_string_lossy().to_string()];
        let py_str = venv_py.to_string_lossy().to_string();

        let mut handle_line = |line: &str| {
            if let Ok(obj) = serde_json::from_str::<serde_json::Value>(line) {
                if let Some(p) = obj.get("progress").and_then(|v| v.as_str()) {
                    let _ = app.emit(
                        "lidar-progress",
                        LidarProgressEvent {
                            job_id: job_id.clone(),
                            message: p.to_string(),
                        },
                    );
                }
                if let Some(e) = obj.get("error").and_then(|v| v.as_str()) {
                    script_err = Some(e.to_string());
                }
                if let Some(r) = obj.get("result") {
                    script_res = Some(r.clone());
                }
            }
        };

        let (status, out) = run_cancellable_command(
            &job_id,
            &py_str,
            &args,
            Some(&input_bytes),
            Some(&mut handle_line),
        )?;

        if let Some(err) = script_err {
            return Err(err);
        }
        if status != 0 {
            return Err(format!(
                "The lidar analysis stopped: {}",
                tail_chars(&out, 400)
            ));
        }
        script_res.ok_or_else(|| {
            format!(
                "The lidar analysis returned no summary: {}",
                tail_chars(&out, 400)
            )
        })
    })
    .await
    .map_err(|e| format!("Lidar task failed: {e}"));

    if let Ok(mut map) = lidar_jobs().lock() {
        map.remove(&job_for_cleanup);
    }
    res?
}

#[cfg(target_os = "windows")]
fn stamp_windows_capture_folder_icon(folder: &Path) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let Ok(exe) = std::env::current_exe() else { return };
    let ini_path = folder.join("desktop.ini");
    let ini = format!(
        "[.ShellClassInfo]\r\nIconResource={},0\r\nInfoTip=Landscape Logics Property Capture\r\n",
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
        let _ = prog_key.set_value("", &"Landscape Logics Design");
        if let Ok((ico_key, _)) = prog_key.create_subkey("DefaultIcon") {
            let _ = ico_key.set_value("", &icon_val);
        }
        if let Ok((cmd_key, _)) = prog_key.create_subkey("shell\\open\\command") {
            let _ = cmd_key.set_value("", &open_cmd);
        }
    }
    // Register in .json OpenWithProgids so right-click -> Open With -> Landscape Logics works on .groundwork.json files without hijacking .json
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
            take_startup_project_path,
            run_lidar_analysis,
            cancel_lidar_analysis,
            oauth::oauth_loopback,
            oauth::cancel_oauth_loopback
        ])
        .run(tauri::generate_context!())
        .expect("error while running Landscape Logics");
}
