//! End-to-end test van fase 2 (COLMAP) zonder Tauri:
//! genereert 24 synthetische frames met ffmpeg, draait feature_extractor →
//! sequential_matcher → global_mapper, checkt het sparse model.
//!
//! Run: cargo run --example test_colmap

use rayscape_lib::binary_resolver::BinaryResolver;
use rayscape_lib::pipeline::colmap;
use rayscape_lib::pipeline::PipelineJob;
use rayscape_lib::projects::ColmapParams;
use std::path::Path;
use std::process::Command;
use std::sync::Arc;

fn main() -> anyhow::Result<()> {
    let resolver = BinaryResolver::new();
    let tmp = std::env::temp_dir().join(format!("rayscape-colmap-e2e-{}", uuid::Uuid::new_v4()));
    let frames_dir = tmp.join("frames");
    std::fs::create_dir_all(&frames_dir)?;

    // 1. Genereer 24 frames met testsrc2 (beweegt → parallax voor SfM)
    let ffmpeg = resolver.resolve("ffmpeg").expect("ffmpeg nodig");
    let pattern = frames_dir.join("f_%04d.jpg");
    let status = Command::new(&ffmpeg)
        .args([
            "-y",
            "-f", "lavfi",
            "-i", "testsrc2=size=640x360:rate=10",
            "-q:v", "3",
            "-t", "4",
        ])
        .arg(&pattern)
        .status()?;
    assert!(status.success(), "frame-generatie faalde");
    let n = colmap::count_frames(&frames_dir)?;
    println!("✓ {} frames gegenereerd", n);
    assert!(n >= 30);

    // 2. Draai COLMAP (exhaustive matcher + global mapper — robuuster voor synthetische data)
    let job = PipelineJob::new();
    let params = ColmapParams {
        matcher: "exhaustive_matcher",
        mapper: "global_mapper",
    };
    let stats = colmap::run_colmap(
        &resolver,
        &tmp,
        params,
        |l| {
            if l.len() < 200 {
                println!("  {}", l);
            }
        },
        &job,
    )?;

    println!(
        "✓ COLMAP stats: {} images, {} cameras, {} points",
        stats.images_registered, stats.cameras, stats.points3d
    );
    assert!(
        stats.images_registered >= 10,
        "te weinig images geregistreerd: {}",
        stats.images_registered
    );
    assert!(stats.points3d > 100, "te weinig 3D points: {}", stats.points3d);

    // 3. Check dat de images-symlink bestaat (Brush input)
    assert!(Path::new(&tmp).join("colmap/images").symlink_metadata().is_ok());
    println!("✓ colmap/images symlink aanwezig (Brush kan de dataset laden)");

    let _ = std::fs::remove_dir_all(&tmp);
    println!("\n🎉 Fase 2 (COLMAP) end-to-end test geslaagd!");
    Ok(())
}
