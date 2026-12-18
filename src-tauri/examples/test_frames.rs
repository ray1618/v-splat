//! End-to-end test van fase 1 (frames) zonder Tauri:
//! genereert een testvideo met ffmpeg, draait probe → extract → sharpness-selectie.
//!
//! Run: cargo run --example test_frames

use rayscape_lib::binary_resolver::BinaryResolver;
use rayscape_lib::pipeline::ffmpeg;
use std::path::{Path, PathBuf};
use std::process::Command;

fn main() -> anyhow::Result<()> {
    let resolver = BinaryResolver::new();
    let tmp = std::env::temp_dir().join(format!("rayscape-e2e-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&tmp)?;

    // 1. Genereer een 8s testvideo met beweging + ruis (zodat niet alles even scherp is)
    let video = tmp.join("test.mp4");
    let ffmpeg = resolver.resolve("ffmpeg").expect("ffmpeg nodig");
    let status = Command::new(&ffmpeg)
        .args([
            "-y",
            "-f", "lavfi",
            "-i", "testsrc2=size=1280x720:rate=30:duration=8",
            "-f", "lavfi",
            "-i", "anoisesrc=d=8:c=pink:r=44100",
            "-c:v", "libx264",
            "-pix_fmt", "yuv420p",
            "-c:a", "aac",
            "-shortest",
        ])
        .arg(&video)
        .status()?;
    assert!(status.success(), "testvideo genereren faalde");
    println!("✓ testvideo: {}", video.display());

    // 2. Probe
    let info = ffmpeg::probe_video(&resolver, &video)?;
    println!(
        "✓ probe: {:.1}s @ {:.1}fps {}x{}",
        info.duration, info.fps, info.width, info.height
    );
    assert!(info.duration > 5.0 && info.fps > 20.0);

    // 3. Extract candidates (zoals preset "snel": 70 frames, max 1080px)
    let preset = ffmpeg::FramePreset { target_frames: 70, max_width: 1080 };
    let cand_dir = tmp.join("cand");
    std::fs::create_dir_all(&cand_dir)?;
    let mut cmd = ffmpeg::build_extract_command(&ffmpeg, &video, &cand_dir, preset, &info);
    let out = cmd.output()?;
    assert!(out.status.success(), "extract faalde: {}", String::from_utf8_lossy(&out.stderr));

    let candidates = ffmpeg::collect_candidates(&cand_dir)?;
    println!("✓ {} kandidaat-frames geëxtraheerd", candidates.len());
    assert!(candidates.len() >= 100, "te weinig kandidaten: {}", candidates.len());

    // 4. Sharpness selectie
    let frames_dir = tmp.join("frames");
    let count = ffmpeg::select_sharp_frames(&candidates, &frames_dir, preset.target_frames, &|l| println!("  {}", l), &|| false)?;
    println!("✓ {} scherpe frames in {}", count, frames_dir.display());
    assert_eq!(count, 70);

    // 5. Controleer dat frames Bestaan en non-triviaal zijn
    let first = frames_dir.join("frame_0000.jpg");
    assert!(first.exists());
    let size = std::fs::metadata(&first)?.len();
    println!("✓ frame_0000.jpg = {} bytes", size);
    assert!(size > 5000, "frame te klein — extractie probleem?");

    let _ = std::fs::remove_dir_all(&tmp);
    println!("\n🎉 Fase 1 end-to-end test geslaagd!");
    Ok(())
}
