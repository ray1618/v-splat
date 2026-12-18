//! VOLLEDIGE end-to-end test: video → frames → COLMAP → Brush → final.ply
//!
//! Simuleert een project-dir in /tmp en draait alle 3 fases achter elkaar.
//!
//! Run: cargo run --example test_pipeline
//! Duurt een paar minuten (SIFT + matching + mapping + training op Metal).

use rayscape_lib::binary_resolver::BinaryResolver;
use rayscape_lib::pipeline::{brush, colmap, ffmpeg, run_process, PipelineJob};
use rayscape_lib::projects::ColmapParams;
use std::path::Path;
use std::process::Command;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

fn main() -> anyhow::Result<()> {
    let resolver = BinaryResolver::new();
    let tmp = std::env::temp_dir().join(format!("rayscape-pipeline-e2e-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&tmp)?;
    let job = PipelineJob::new();

    // ── 0. Genereer testvideo (8s, 1280x720, 30fps) ──
    let video = tmp.join("test.mp4");
    let ffmpeg = resolver.resolve("ffmpeg").expect("ffmpeg nodig");
    let status = Command::new(&ffmpeg)
        .args([
            "-y", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=15:duration=4",
            "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "fast",
        ])
        .arg(&video)
        .status()?;
    assert!(status.success());
    println!("✓ testvideo: {} ({:.0} MB)", video.display(), std::fs::metadata(&video)?.len() as f64 / 1e6);

    // ── Fase 1: frames ──
    println!("\n── Fase 1: frames ──");
    let info = ffmpeg::probe_video(&resolver, &video)?;
    println!("✓ probe: {:.1}s @ {:.0}fps {}x{}", info.duration, info.fps, info.width, info.height);

    let preset = ffmpeg::FramePreset { target_frames: 40, max_width: 640 };
    let cand_dir = tmp.join("frames_tmp");
    std::fs::create_dir_all(&cand_dir)?;
    let mut cmd = ffmpeg::build_extract_command(&ffmpeg, &video, &cand_dir, preset, &info);
    let status = run_process(&mut cmd, &job, |l| { if l.len() < 150 { println!("  {}", l); } })?;
    assert!(status.success());
    let candidates = ffmpeg::collect_candidates(&cand_dir)?;
    println!("✓ {} kandidaten", candidates.len());

    let frames_dir = tmp.join("frames");
    let n = ffmpeg::select_sharp_frames(&candidates, &frames_dir, preset.target_frames, &|l| println!("  {}", l), &|| job.is_cancelled())?;
    println!("✓ {} scherpe frames", n);
    assert_eq!(n, 40);
    let _ = std::fs::remove_dir_all(&cand_dir);

    // ── Fase 2: COLMAP ──
    println!("\n── Fase 2: COLMAP ──");
    let params = ColmapParams { matcher: "exhaustive_matcher", mapper: "global_mapper" };
    let cs = colmap::run_colmap(&resolver, &tmp, params, |l| { if l.len() < 150 { println!("  {}", l); } }, &job)?;
    println!("✓ COLMAP: {} images, {} cameras, {} points", cs.images_registered, cs.cameras, cs.points3d);
    assert!(cs.images_registered >= 10);

    // ── Fase 3: Brush ──
    println!("\n── Fase 3: Brush (300 steps, export elke 150) ──");
    let cp = Arc::new(AtomicUsize::new(0));
    let cp2 = cp.clone();
    let bs = brush::run_brush(
        &resolver,
        &tmp,
        300,
        150,
        |l| { if l.len() < 200 { println!("  {}", l); } },
        move |p| { cp2.fetch_add(1, Ordering::SeqCst); println!("  ⚡ checkpoint: {}", p.display()); },
        &job,
    )?;
    println!("✓ Brush: {} exports, final={:?}, checkpoints gezien={}", bs.exports, bs.final_ply, cp.load(Ordering::SeqCst));
    assert!(bs.exports >= 1);

    // ── Valideer final.ply ──
    let final_ply = tmp.join("exports/final.ply");
    let verts = brush::ply_vertex_count(&final_ply)?;
    let size = std::fs::metadata(&final_ply)?.len();
    println!("✓ final.ply: {} vertices, {:.1} MB", verts, size as f64 / 1e6);
    assert!(verts > 0);

    // ── Check project layout ──
    for p in ["frames", "colmap/sparse/0/images.txt", "colmap/images", "exports/final.ply"] {
        assert!(Path::new(&tmp).join(p).exists(), "ontbreekt: {}", p);
    }
    println!("✓ project layout compleet: frames/ colmap/ (images symlink + sparse/0) exports/final.ply");

    let _ = std::fs::remove_dir_all(&tmp);
    println!("\n🎉🎉 VOLLEDIGE PIPELINE E2E GESLAAGD: video → {} frames → {} images → {} splats in final.ply", n, cs.images_registered, verts);
    Ok(())
}
