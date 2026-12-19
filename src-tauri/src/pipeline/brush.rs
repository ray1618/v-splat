//! Fase 3: Brush splat training (headless) + live checkpoint watcher.
//! `brush <colmap_dir> --total-steps N --export-every M --export-path <exports>/`
//! Nieuwe export_*.ply files triggeren een checkpoint-callback (live preview).

use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;

use crate::binary_resolver::BinaryResolver;
use crate::pipeline::{run_process, PipelineJob};

#[derive(Debug, Clone, Serialize)]
pub struct BrushStats {
    pub steps: u32,
    pub exports: usize,
    pub final_ply: Option<String>,
}

/// Alle .ply files in een dir, gesorteerd op bestandsnaam.
pub fn ply_files(dir: &Path) -> Vec<PathBuf> {
    let mut files: Vec<PathBuf> = std::fs::read_dir(dir)
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .map(|e| e.path())
                .filter(|p| p.extension().map_or(false, |x| x == "ply"))
                .collect()
        })
        .unwrap_or_default();
    files.sort();
    files
}

/// Parse het aantal vertices uit een PLY header ("element vertex N").
pub fn ply_vertex_count(path: &Path) -> anyhow::Result<usize> {
    let mut file = std::fs::File::open(path)?;
    let mut header = Vec::new();
    // lees tot "end_header" (max 64KB header)
    use std::io::Read;
    let mut buf = [0u8; 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        header.extend_from_slice(&buf[..n]);
        if let Some(pos) = find_subslice(&header, b"end_header") {
            header.truncate(pos);
            break;
        }
        if header.len() > 65536 {
            anyhow::bail!("PLY header te groot");
        }
    }
    let text = String::from_utf8_lossy(&header);
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix("element vertex ") {
            return Ok(rest.trim().parse()?);
        }
    }
    anyhow::bail!("geen 'element vertex' in PLY header van {}", path.display())
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack
        .windows(needle.len())
        .position(|w| w == needle)
}

/// Start een watcher-thread die elke 500ms de exports-dir scant en `on_checkpoint`
/// aanroept voor elk nieuw .ply bestand. Retourneert (stop-flag, join handle, seen-set).
pub fn spawn_checkpoint_watcher<C>(
    exports_dir: PathBuf,
    on_checkpoint: C,
) -> (Arc<AtomicBool>, JoinHandle<()>, Arc<Mutex<HashSet<PathBuf>>>)
where
    C: Fn(PathBuf) + Send + Sync + 'static,
{
    let stop = Arc::new(AtomicBool::new(false));
    let seen: Arc<Mutex<HashSet<PathBuf>>> = Arc::new(Mutex::new(HashSet::new()));
    let on_cp = Arc::new(on_checkpoint);

    let handle = {
        let stop = stop.clone();
        let seen = seen.clone();
        let dir = exports_dir.clone();
        std::thread::spawn(move || {
            while !stop.load(Ordering::SeqCst) {
                for f in ply_files(&dir) {
                    if seen.lock().unwrap().insert(f.clone()) {
                        on_cp(f);
                    }
                }
                std::thread::sleep(Duration::from_millis(500));
            }
            // finales scan na stop
            for f in ply_files(&dir) {
                if seen.lock().unwrap().insert(f.clone()) {
                    on_cp(f);
                }
            }
        })
    };
    (stop, handle, seen)
}

/// `~/Library/Caches/com.vsplat.app/brush`
fn brush_cache_dir() -> Option<PathBuf> {
    let home = std::env::var_os("HOME")?;
    Some(PathBuf::from(home).join("Library/Caches/com.vsplat.app/brush"))
}

/// Draai Brush headless op een COLMAP dataset.
#[allow(clippy::too_many_arguments)]
pub fn run_brush<L, C>(
    resolver: &BinaryResolver,
    project_dir: &Path,
    total_steps: u32,
    export_every: u32,
    log: L,
    on_checkpoint: C,
    job: &Arc<PipelineJob>,
) -> anyhow::Result<BrushStats>
where
    L: Fn(&str) + Send + Sync + 'static,
    C: Fn(PathBuf) + Send + Sync + 'static,
{
    let colmap_dir = project_dir.join("colmap");
    let exports_dir = project_dir.join("exports");
    let model_dir = colmap_dir.join("sparse/0");

    if !model_dir.join("images.txt").exists() && !model_dir.join("images.bin").exists() {
        anyhow::bail!(
            "geen COLMAP model in {} — draai eerst fase 'colmap'",
            model_dir.display()
        );
    }
    std::fs::create_dir_all(&exports_dir)?;

    let brush = resolver
        .resolve("brush")
        .ok_or_else(|| anyhow::anyhow!("brush niet gevonden in PATH (~/.local/bin/brush)"))?;

    log(&format!(
        "brush: {} steps, export elke {} steps → {}",
        total_steps,
        export_every,
        exports_dir.display()
    ));

    // Brush (burn/cubecl) schrijft een autotune-cache naar `<cwd>/target/autotune`;
    // gedeelde cache-dir houdt projectmappen schoon en hergebruikt de tuning.
    let work_dir = brush_cache_dir().unwrap_or_else(|| project_dir.to_path_buf());
    let _ = std::fs::create_dir_all(&work_dir);

    let mut cmd = Command::new(&brush);
    cmd.arg(&colmap_dir)
        .arg("--total-steps").arg(total_steps.to_string())
        .arg("--export-every").arg(export_every.to_string())
        .arg("--export-path").arg(&exports_dir)
        .arg("--export-name").arg("export_{iter}.ply")
        .current_dir(&work_dir);

    // Checkpoint watcher
    let (stop, watcher, _seen) = spawn_checkpoint_watcher(exports_dir.clone(), on_checkpoint);

    let log_arc = Arc::new(log);
    let log = |line: &str| log_arc(line);
    let status = run_process(&mut cmd, job, {
        let l = log_arc.clone();
        move |line: &str| l(line)
    });

    stop.store(true, Ordering::SeqCst);
    let _ = watcher.join();

    let status = status?;
    if !status.success() || job.is_cancelled() {
        anyhow::bail!("brush faalde (exit {:?})", status.code());
    }

    // Final.ply = kopie van recentste export
    let files = ply_files(&exports_dir);
    let exports = files.len();
    let mut final_ply = None;
    if let Some(last) = files.last() {
        let dest = exports_dir.join("final.ply");
        std::fs::copy(last, &dest)?;
        final_ply = Some(dest.display().to_string());
        log(&format!("final.ply aangemaakt ({} exports totaal)", exports));
    } else {
        log("waarschuwing: brush leverde geen .ply exports op");
    }

    Ok(BrushStats {
        steps: total_steps,
        exports,
        final_ply,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ply_vertex_count_parses_header() {
        let tmp = std::env::temp_dir().join(format!("v-splat-ply-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let p = tmp.join("t.ply");
        std::fs::write(&p, b"ply\nformat binary_little_endian 1.0\nelement vertex 42\nend_header\n\x00\x00").unwrap();
        assert_eq!(ply_vertex_count(&p).unwrap(), 42);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn ply_files_filters_and_sorts() {
        let tmp = std::env::temp_dir().join(format!("v-splat-plyf-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        std::fs::write(tmp.join("export_0002.ply"), b"").unwrap();
        std::fs::write(tmp.join("export_0001.ply"), b"").unwrap();
        std::fs::write(tmp.join("anders.txt"), b"").unwrap();
        let files = ply_files(&tmp);
        assert_eq!(files.len(), 2);
        assert!(files[0].ends_with("export_0001.ply"));
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn watcher_detects_new_files() {
        let tmp = std::env::temp_dir().join(format!("v-splat-watch-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let (stop, handle, seen) = spawn_checkpoint_watcher(tmp.clone(), |_| {});
        std::fs::write(tmp.join("a.ply"), b"").unwrap();
        std::thread::sleep(Duration::from_millis(700));
        stop.store(true, Ordering::SeqCst);
        handle.join().unwrap();
        assert!(seen.lock().unwrap().contains(&tmp.join("a.ply")));
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
