//! End-to-end test van fase 3 (Brush) zonder Tauri:
//! genereert frames → COLMAP → Brush (korte run) → checkt exports + checkpoint events.
//!
//! Run: cargo run --example test_brush
//! Duurt even: SIFT extractie + matching + mapping + ~200 training steps op Metal.

use rayscape_lib::binary_resolver::BinaryResolver;
use rayscape_lib::pipeline::{brush, colmap, PipelineJob};
use rayscape_lib::projects::ColmapParams;
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

fn main() -> anyhow::Result<()> {
    let resolver = BinaryResolver::new();
    let tmp = std::env::temp_dir().join(format!("rayscape-brush-e2e-{}", uuid::Uuid::new_v4()));
    let frames_dir = tmp.join("frames");
    std::fs::create_dir_all(&frames_dir)?;

    // 1. 30 frames testsrc2 (e2e colmap proved: exhaustive matcher werkt hiermee)
    let ffmpeg = resolver.resolve("ffmpeg").expect("ffmpeg nodig");
    let status = Command::new(&ffmpeg)
        .args(["-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=10", "-q:v", "3", "-t", "3.0"])
        .arg(frames_dir.join("f_%04d.jpg"))
        .status()?;
    assert!(status.success());
    let n = colmap::count_frames(&frames_dir)?;
    println!("✓ {} frames", n);

    // 2. COLMAP
    let job = PipelineJob::new();
    let params = ColmapParams { matcher: "exhaustive_matcher", mapper: "global_mapper" };
    let stats = colmap::run_colmap(&resolver, &tmp, params, |l| {
        if l.len() < 150 { println!("  {}", l); }
    }, &job)?;
    println!("✓ COLMAP: {} images, {} points", stats.images_registered, stats.points3d);
    assert!(stats.images_registered >= 10);

    // 3. Brush — korte run: 200 steps, export elke 100
    let checkpoints = Arc::new(AtomicUsize::new(0));
    let cp_count = checkpoints.clone();
    let stats = brush::run_brush(
        &resolver,
        &tmp,
        200,  // total steps
        100,  // export every
        |l| { if l.len() < 200 { println!("  {}", l); } },
        move |path: PathBuf| {
            cp_count.fetch_add(1, Ordering::SeqCst);
            println!("  ⚡ checkpoint: {}", path.display());
        },
        &job,
    )?;

    println!(
        "✓ Brush: {} steps, {} exports, final={:?}",
        stats.steps, stats.exports, stats.final_ply
    );
    assert!(stats.exports >= 1, "brush leverde geen exports op");
    assert_eq!(checkpoints.load(Ordering::SeqCst), stats.exports, "watcher miste checkpoints");

    // 4. Valideer final.ply: binary PLY met vertices
    let final_ply = tmp.join("exports/final.ply");
    assert!(final_ply.exists(), "final.ply ontbreekt");
    let count = brush::ply_vertex_count(&final_ply)?;
    println!("✓ final.ply: {} splats (vertices)", count);
    assert!(count > 0, "final.ply heeft 0 vertices");

    let _ = std::fs::remove_dir_all(&tmp);
    println!("\n🎉 Fase 3 (Brush) end-to-end test geslaagd!");
    Ok(())
}
