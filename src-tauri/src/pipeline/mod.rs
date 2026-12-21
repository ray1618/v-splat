//! Pipeline orchestratie: event-streaming, proces-annulering, fase-runners.

pub mod brush;
pub mod colmap;
pub mod ffmpeg;
pub mod horizon;

use serde::Serialize;
use std::io::{BufRead, BufReader};
use std::path::Path;
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Runtime};

use crate::binary_resolver::BinaryResolver;
use crate::projects::{PhaseState, Project};

#[derive(Clone, Serialize)]
pub struct LogEvent {
    pub project_id: String,
    pub phase: String,
    pub line: String,
}

#[derive(Clone, Serialize)]
pub struct PhaseEvent {
    pub project_id: String,
    pub phase: String,
    pub state: String,
    pub detail: Option<String>,
}

#[derive(Clone, Serialize)]
pub struct CheckpointEvent {
    pub project_id: String,
    pub path: String,
}

pub fn emit_log<R: Runtime>(app: &AppHandle<R>, project_id: &str, phase: &str, line: &str) {
    let _ = app.emit(
        "pipeline-log",
        LogEvent {
            project_id: project_id.to_string(),
            phase: phase.to_string(),
            line: line.to_string(),
        },
    );
}

pub fn emit_phase<R: Runtime>(app: &AppHandle<R>, project_id: &str, phase: &str, state: &str, detail: Option<String>) {
    let res = app.emit(
        "pipeline-phase",
        PhaseEvent {
            project_id: project_id.to_string(),
            phase: phase.to_string(),
            state: state.to_string(),
            detail,
        },
    );
    eprintln!("[v-splat] emit pipeline-phase {}={} project={} → {:?}", phase, state, project_id, res);
}

/// Gedeelde state van een lopende pipeline-job (annulering + kindproces).
pub struct PipelineJob {
    cancel: Arc<AtomicBool>,
    child: Arc<Mutex<Option<Child>>>,
}

impl PipelineJob {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            cancel: Arc::new(AtomicBool::new(false)),
            child: Arc::new(Mutex::new(None)),
        })
    }

    pub fn cancel(&self) {
        self.cancel.store(true, Ordering::SeqCst);
        if let Some(mut c) = self.child.lock().unwrap().take() {
            let _ = c.kill();
            let _ = c.wait();
        }
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancel.load(Ordering::SeqCst)
    }
}

/// Generieke proces-runner: spawn, stream stdout+stderr regel-voor-regel naar `log`,
/// poll de cancel-flag (bij true wordt het kindproces gekilld).
pub fn run_process<L>(cmd: &mut Command, job: &PipelineJob, log: L) -> anyhow::Result<ExitStatus>
where
    L: Fn(&str) + Send + Sync + 'static,
{
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd.spawn()?;

    let stdout = child.stdout.take().expect("stdout piped");
    let stderr = child.stderr.take().expect("stderr piped");

    let log = Arc::new(log);
    let log_out = log.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().flatten() {
            log_out(&line);
        }
    });
    let log_err = log.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines().flatten() {
            log_err(&line);
        }
    });

    loop {
        if job.is_cancelled() {
            let _ = child.kill();
            let _ = child.wait();
            anyhow::bail!("process cancelled by user");
        }
        match child.try_wait()? {
            Some(status) => return Ok(status),
            None => std::thread::sleep(Duration::from_millis(100)),
        }
    }
}

/// Spawn een extern proces en stream stdout+stderr naar pipeline-log events.
pub fn run_streaming<R: Runtime>(
    app: &AppHandle<R>,
    project_id: &str,
    phase: &str,
    cmd: &mut Command,
    job: &PipelineJob,
) -> anyhow::Result<ExitStatus> {
    let app = app.clone();
    let project_id = project_id.to_string();
    let phase = phase.to_string();
    run_process(cmd, job, move |line| {
        emit_log(&app, &project_id, &phase, line);
    })
}

/// Leeg een output-map vóór een herrun (oude resultaten worden vervangen, geen mix oud/nieuw).
pub fn clear_dir(dir: &Path) -> anyhow::Result<()> {
    if dir.exists() {
        for entry in std::fs::read_dir(dir)? {
            let p = entry?.path();
            if p.is_dir() {
                std::fs::remove_dir_all(&p)?;
            } else {
                std::fs::remove_file(&p)?;
            }
        }
    }
    Ok(())
}

/// Fase 1: video → scherpe frames in <project>/frames/.
pub fn run_frames_phase<R: Runtime>(
    app: &AppHandle<R>,
    resolver: &BinaryResolver,
    project: &Project,
    job: &Arc<PipelineJob>,
) -> anyhow::Result<usize> {
    let phase = "frames";
    let project_dir = Path::new(&project.dir);
    let frames_dir = project_dir.join("frames");
    let tmp_dir = project_dir.join("frames_tmp");

    let video_path = project
        .source_video
        .as_ref()
        .ok_or_else(|| anyhow::anyhow!("project has no source video"))?;

    let preset = project.preset.frame_params();

    // Oude frames opruimen (herrun → geen mix van oude en nieuwe frames)
    clear_dir(&frames_dir)?;
    let _ = std::fs::remove_dir_all(&tmp_dir);
    emit_log(app, &project.id, phase, "cleared frames/ before new run");

    // 1. Probe
    let info = ffmpeg::probe_video(resolver, Path::new(video_path))?;
    emit_log(
        app,
        &project.id,
        phase,
        &format!(
            "Video: {:.1}s @ {:.1} fps, {}x{} — preset: {} frames max {}px",
            info.duration, info.fps, info.width, info.height, preset.target_frames, preset.max_width
        ),
    );

    // 2. Extract candidates via ffmpeg (streaming)
    std::fs::create_dir_all(&tmp_dir)?;
    let ffmpeg = resolver
        .resolve("ffmpeg")
        .ok_or_else(|| anyhow::anyhow!("ffmpeg not found"))?;
    let mut cmd = ffmpeg::build_extract_command(
        &ffmpeg,
        Path::new(video_path),
        &tmp_dir,
        preset,
        &info,
    );
    let status = run_streaming(app, &project.id, phase, &mut cmd, job)?;
    if !status.success() {
        anyhow::bail!("ffmpeg extraction exit code {:?}", status.code());
    }
    if job.is_cancelled() {
        anyhow::bail!("cancelled during extraction");
    }

    // 3. Sharpness-selectie
    let candidates = ffmpeg::collect_candidates(&tmp_dir)?;
    emit_log(
        app,
        &project.id,
        phase,
        &format!("{} candidate frames, selecting sharpest…", candidates.len()),
    );

    let job_clone = job.clone();
    let count = ffmpeg::select_sharp_frames(
        &candidates,
        &frames_dir,
        preset.target_frames,
        &|line| emit_log(app, &project.id, phase, line),
        &|| job_clone.is_cancelled(),
    )?;

    // Thumbnail fallback: als bij create_project geen thumbnail is gelukt, kopieer de eerste frame.
    let thumb = project_dir.join("thumbnail.jpg");
    if !thumb.exists() {
        let first = frames_dir.join("frame_0000.jpg");
        if first.exists() {
            if let Err(e) = std::fs::copy(&first, &thumb) {
                emit_log(app, &project.id, phase, &format!("⚠ thumbnail kopiëren faalde: {}", e));
            } else {
                emit_log(app, &project.id, phase, "thumbnail.jpg gekopieerd van frame_0000.jpg");
            }
        }
    }

    let _ = std::fs::remove_dir_all(&tmp_dir);
    Ok(count)
}

/// Fase 2: COLMAP camera poses (met Tauri event-streaming).
pub fn run_colmap_phase<R: Runtime>(
    app: &AppHandle<R>,
    resolver: &BinaryResolver,
    project: &Project,
    job: &Arc<PipelineJob>,
) -> anyhow::Result<colmap::ColmapStats> {
    let params = project.preset.colmap_params();
    let app = app.clone();
    let project_id = project.id.clone();
    let dir = project.dir.clone();

    // Oude COLMAP-output opruimen (herrun → geen stale sparse models)
    let colmap_dir = Path::new(&dir).join("colmap");
    clear_dir(&colmap_dir)?;
    emit_log(&app, &project_id, "colmap", "cleared colmap/ before new run");

    colmap::run_colmap(resolver, Path::new(&dir), params, move |line| {
        emit_log(&app, &project_id, "colmap", line);
    }, job)
}

/// Fase 3: Brush training + live checkpoints (met Tauri events).
pub fn run_brush_phase<R: Runtime>(
    app: &AppHandle<R>,
    resolver: &BinaryResolver,
    project: &Project,
    job: &Arc<PipelineJob>,
) -> anyhow::Result<brush::BrushStats> {
    let steps = project.preset.brush_steps();
    let export_every = project.preset.brush_export_every();
    let app_log = app.clone();
    let pid_log = project.id.clone();
    let app_cp = app.clone();
    let pid_cp = project.id.clone();
    let dir = project.dir.clone();

    // Oude exports opruimen (herrun → final.ply/checkpoints zijn van de nieuwe run)
    let exports_dir = Path::new(&dir).join("exports");
    clear_dir(&exports_dir)?;
    emit_log(&app_log, &pid_log, "brush", "cleared exports/ before new run");

    brush::run_brush(
        resolver,
        Path::new(&dir),
        steps,
        export_every,
        move |line| emit_log(&app_log, &pid_log, "brush", line),
        move |path| {
            let _ = app_cp.emit(
                "checkpoint",
                CheckpointEvent {
                    project_id: pid_cp.clone(),
                    path: path.display().to_string(),
                },
            );
        },
        job,
    )
}

/// Zet phase-status in project.
pub fn set_phase(project: &mut Project, phase: &str, state: PhaseState) {
    match phase {
        "frames" => project.phase_status.frames = state,
        "colmap" => project.phase_status.colmap = state,
        "brush" => project.phase_status.brush = state,
        _ => {}
    }
}

/// Markeer het begin van een fase-run (started_at; duration blijft None tot finish).
pub fn phase_started(project: &mut Project, phase: &str) {
    let now = chrono::Utc::now().to_rfc3339();
    let slot = match phase {
        "frames" => &mut project.phase_timing.frames,
        "colmap" => &mut project.phase_timing.colmap,
        "brush" => &mut project.phase_timing.brush,
        _ => return,
    };
    *slot = Some(crate::projects::PhaseTiming {
        started_at: now,
        duration_ms: None,
    });
}

/// Zet duration_ms op basis van started_at (alleen als nog niet gezet).
pub fn phase_finished(project: &mut Project, phase: &str) {
    let slot = match phase {
        "frames" => &mut project.phase_timing.frames,
        "colmap" => &mut project.phase_timing.colmap,
        "brush" => &mut project.phase_timing.brush,
        _ => return,
    };
    if let Some(t) = slot {
        if t.duration_ms.is_none() {
            if let Ok(start) = chrono::DateTime::parse_from_rfc3339(&t.started_at) {
                let ms = (chrono::Utc::now() - start.with_timezone(&chrono::Utc))
                    .num_milliseconds();
                t.duration_ms = Some(ms.max(0) as u64);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clear_dir_maakt_map_leeg_maar_behoudt_map() {
        let tmp = std::env::temp_dir().join(format!("v-splat-clear-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(tmp.join("sub")).unwrap();
        std::fs::write(tmp.join("a.jpg"), b"x").unwrap();
        std::fs::write(tmp.join("sub/b.bin"), b"y").unwrap();

        clear_dir(&tmp).unwrap();
        assert!(tmp.exists());
        assert_eq!(std::fs::read_dir(&tmp).unwrap().count(), 0);

        // lege/niet-bestaande map mag geen error geven
        clear_dir(&tmp).unwrap();
        clear_dir(&tmp.join("bestaat-niet")).unwrap();

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn phase_timing_started_en_finished() {
        use crate::projects::{PhaseState, PhaseStatus, PhaseTimingMap, Preset, Project};
        let mut p = Project {
            id: "t".into(),
            name: "t".into(),
            source_video: None,
            created_at: String::new(),
            preset: Preset::Snel,
            phase_status: PhaseStatus {
                frames: PhaseState::Todo,
                colmap: PhaseState::Todo,
                brush: PhaseState::Todo,
            },
            orientation: Default::default(),
            camera: None,
            used_preset: None,
            phase_timing: PhaseTimingMap::default(),
            size_bytes: 0,
            frame_count: 0,
            thumbnail: None,
            dir: String::new(),
        };
        phase_started(&mut p, "brush");
        let t = p.phase_timing.brush.as_ref().unwrap();
        assert!(t.duration_ms.is_none());
        assert!(!t.started_at.is_empty());

        std::thread::sleep(std::time::Duration::from_millis(20));
        phase_finished(&mut p, "brush");
        let t = p.phase_timing.brush.as_ref().unwrap();
        let ms = t.duration_ms.expect("duration moet gezet zijn");
        assert!(ms >= 15, "duration {}ms te klein", ms);

        // finish nogmaals → duration niet overschreven
        std::thread::sleep(std::time::Duration::from_millis(20));
        phase_finished(&mut p, "brush");
        assert_eq!(p.phase_timing.brush.as_ref().unwrap().duration_ms, Some(ms));
    }
}
