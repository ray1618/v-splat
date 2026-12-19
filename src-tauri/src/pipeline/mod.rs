//! Pipeline orchestratie: event-streaming, proces-annulering, fase-runners.

pub mod brush;
pub mod colmap;
pub mod ffmpeg;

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
            anyhow::bail!("proces geannuleerd door gebruiker");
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
        .ok_or_else(|| anyhow::anyhow!("project heeft geen bronvideo"))?;

    let preset = project.preset.frame_params();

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
        .ok_or_else(|| anyhow::anyhow!("ffmpeg niet gevonden"))?;
    let mut cmd = ffmpeg::build_extract_command(
        &ffmpeg,
        Path::new(video_path),
        &tmp_dir,
        preset,
        &info,
    );
    let status = run_streaming(app, &project.id, phase, &mut cmd, job)?;
    if !status.success() {
        anyhow::bail!("ffmpeg extractie exit code {:?}", status.code());
    }
    if job.is_cancelled() {
        anyhow::bail!("geannuleerd tijdens extractie");
    }

    // 3. Sharpness-selectie
    let candidates = ffmpeg::collect_candidates(&tmp_dir)?;
    emit_log(
        app,
        &project.id,
        phase,
        &format!("{} kandidaat-frames, selecteer scherpste…", candidates.len()),
    );

    let job_clone = job.clone();
    let count = ffmpeg::select_sharp_frames(
        &candidates,
        &frames_dir,
        preset.target_frames,
        &|line| emit_log(app, &project.id, phase, line),
        &|| job_clone.is_cancelled(),
    )?;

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
