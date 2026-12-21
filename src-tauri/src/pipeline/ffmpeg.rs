//! Fase 1: Video → scherpe frames.
//! 1. ffprobe leest duur/FPS/resolutie
//! 2. ffmpeg extraheert kandidaat-frames naar een tmp-map
//! 3. Rust kiest per tijdvenster het scherpste frame (Laplacian-variantie) → frames/

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;

use crate::binary_resolver::BinaryResolver;
use crate::sharpness;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VideoInfo {
    pub duration: f64,
    pub fps: f64,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Copy)]
pub struct FramePreset {
    pub target_frames: usize,
    pub max_width: u32,
}

/// Lees video-metagegevens via ffprobe (JSON output).
pub fn probe_video(resolver: &BinaryResolver, video_path: &Path) -> anyhow::Result<VideoInfo> {
    let ffprobe = resolver
        .resolve("ffprobe")
        .ok_or_else(|| anyhow::anyhow!("ffprobe not found in PATH"))?;

    let output = Command::new(&ffprobe)
        .args([
            "-v", "error",
            "-print_format", "json",
            "-show_format",
            "-show_streams",
        ])
        .arg(video_path)
        .output()?;

    if !output.status.success() {
        anyhow::bail!(
            "ffprobe faalde: {}",
            String::from_utf8_lossy(&output.stderr)
        );
    }

    #[derive(Deserialize)]
    struct ProbeOutput {
        format: Option<FormatInfo>,
        streams: Vec<StreamInfo>,
    }
    #[derive(Deserialize)]
    struct FormatInfo {
        duration: Option<String>,
    }
    #[derive(Deserialize)]
    struct StreamInfo {
        codec_type: Option<String>,
        width: Option<u32>,
        height: Option<u32>,
        r_frame_rate: Option<String>,
    }

    let probe: ProbeOutput = serde_json::from_slice(&output.stdout)?;
    let video_stream = probe
        .streams
        .iter()
        .find(|s| s.codec_type.as_deref() == Some("video"))
        .ok_or_else(|| anyhow::anyhow!("no video stream found"))?;

    let duration = probe
        .format
        .and_then(|f| f.duration)
        .and_then(|d| d.parse::<f64>().ok())
        .unwrap_or(0.0);

    let fps = video_stream
        .r_frame_rate
        .as_deref()
        .and_then(|r| {
            let parts: Vec<&str> = r.split('/').collect();
            if parts.len() == 2 {
                let num: f64 = parts[0].parse().ok()?;
                let den: f64 = parts[1].parse().ok()?;
                if den != 0.0 {
                    Some(num / den)
                } else {
                    None
                }
            } else {
                r.parse().ok()
            }
        })
        .unwrap_or(30.0);

    Ok(VideoInfo {
        duration,
        fps,
        width: video_stream.width.unwrap_or(0),
        height: video_stream.height.unwrap_or(0),
    })
}

/// Bouw het ffmpeg frame-extractie commando (zonder het te draaien).
pub fn build_extract_command(
    ffmpeg_path: &Path,
    video_path: &Path,
    tmp_dir: &Path,
    preset: FramePreset,
    video: &VideoInfo,
) -> Command {
    // Sample-rate: genoeg kandidaten om per bucket te kunnen kiezen (~3x target)
    let candidates_wanted = preset.target_frames * 3;
    let sample_rate = if video.duration > 0.0 {
        (candidates_wanted as f64 / video.duration).max(0.1)
    } else {
        1.0
    };

    let scale = format!("scale={}:-2:flags=lanczos", preset.max_width);
    let out_pattern = tmp_dir.join("cand_%06d.jpg");

    let mut cmd = Command::new(ffmpeg_path);
    cmd.arg("-y")
        .arg("-i")
        .arg(video_path)
        .arg("-vf")
        .arg(format!("fps={:.6},{}", sample_rate, scale))
        .arg("-q:v")
        .arg("2")
        .arg("-an")
        .arg(&out_pattern);
    cmd
}

/// Genereer een vierkante thumbnail (128×128 jpg, 2× retina voor 32px weergave)
/// uit één frame op ~10% van de videoduur. Schrijft naar `dest`.
pub fn generate_thumbnail(
    resolver: &BinaryResolver,
    video_path: &Path,
    dest: &Path,
) -> anyhow::Result<()> {
    let ffmpeg = resolver
        .resolve("ffmpeg")
        .ok_or_else(|| anyhow::anyhow!("ffmpeg not found in PATH"))?;
    let info = probe_video(resolver, video_path)?;
    let seek = (info.duration * 0.1).max(0.0);

    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent)?;
    }

    let status = Command::new(&ffmpeg)
        .arg("-y")
        .arg("-ss")
        .arg(format!("{:.3}", seek))
        .arg("-i")
        .arg(video_path)
        .arg("-frames:v")
        .arg("1")
        .arg("-vf")
        .arg("scale=128:128:force_original_aspect_ratio=increase,crop=128:128")
        .arg("-q:v")
        .arg("3")
        .arg("-an")
        .arg(dest)
        .status()?;
    if !status.success() {
        anyhow::bail!("ffmpeg thumbnail extraction exit code {:?}", status.code());
    }
    Ok(())
}

/// Verzamel geëxtraheerde kandidaat-frames in volgorder.
pub fn collect_candidates(tmp_dir: &Path) -> anyhow::Result<Vec<PathBuf>> {
    let mut candidates: Vec<PathBuf> = std::fs::read_dir(tmp_dir)?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.extension().map_or(false, |e| e == "jpg"))
        .collect();
    candidates.sort();
    Ok(candidates)
}

/// Kies per tijdvenster (bucket) het scherpste frame en kopieer naar frames/ genummerd.
/// `cancel` wordt PocketGeprüft tussen buckets; bij true stopt de selectie vervroegd.
pub fn select_sharp_frames(
    candidates: &[PathBuf],
    frames_dir: &Path,
    target_frames: usize,
    log: &dyn Fn(&str),
    cancel: &dyn Fn() -> bool,
) -> anyhow::Result<usize> {
    if candidates.is_empty() {
        anyhow::bail!("no candidate frames to choose from");
    }
    std::fs::create_dir_all(frames_dir)?;

    // Verdeel kandidaten in `target_frames` buckets op index
    let n = candidates.len();
    let bucket_size = (n as f64 / target_frames as f64).ceil().max(1.0) as usize;

    let mut selected = 0usize;
    for bucket in 0..target_frames {
        if cancel() {
            log("selection cancelled");
            break;
        }
        let start = bucket * bucket_size;
        if start >= n {
            break;
        }
        let end = ((bucket + 1) * bucket_size).min(n);
        let slice = &candidates[start..end];

        let best = sharpness::sharpest(slice)?;
        let Some((best_path, score)) = best else { continue };

        let dest = frames_dir.join(format!("frame_{:04}.jpg", selected));
        std::fs::copy(&best_path, &dest)?;
        selected += 1;
        if selected % 10 == 0 || selected == target_frames {
            log(&format!(
                "frame {:04} selected (bucket {}-{}, sharpness {:.1})",
                selected, start, end - 1, score
            ));
        }
    }

    log(&format!("{} sharp frames selected → {}", selected, frames_dir.display()));
    Ok(selected)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn probe_missing_file_fails() {
        let r = BinaryResolver::new();
        let result = probe_video(&r, Path::new("/nonexistent/video.mp4"));
        assert!(result.is_err());
    }

    #[test]
    fn select_sharp_picks_best_per_bucket() {
        // Maak 6 nep-afbeeldingen: bucket 0 = [zwart, ruis], bucket 1 = [ruis, zwart]
        let tmp = std::env::temp_dir().join(format!("v-splat-ffmpeg-test-{}", uuid::Uuid::new_v4()));
        let cand_dir = tmp.join("cand");
        let frames_dir = tmp.join("frames");
        std::fs::create_dir_all(&cand_dir).unwrap();

        let black = image::GrayImage::from_pixel(32, 32, image::Luma([10u8]));
        let mut noise = image::GrayImage::new(32, 32);
        for (i, p) in noise.pixels_mut().enumerate() {
            p[0] = ((i * 97) % 256) as u8;
        }

        // bucket 0: zwart dan ruis → ruis wint (index 1)
        black.save(cand_dir.join("cand_000001.jpg")).unwrap();
        noise.save(cand_dir.join("cand_000002.jpg")).unwrap();
        // bucket 1: ruis dan zwart → ruis wint (index 3)
        noise.save(cand_dir.join("cand_000003.jpg")).unwrap();
        black.save(cand_dir.join("cand_000004.jpg")).unwrap();

        let candidates: Vec<PathBuf> = (1..=4)
            .map(|i| cand_dir.join(format!("cand_{:06}.jpg", i)))
            .collect();

        let count = select_sharp_frames(&candidates, &frames_dir, 2, &|_| {}, &|| false).unwrap();
        assert_eq!(count, 2);
        assert!(frames_dir.join("frame_0000.jpg").exists());
        assert!(frames_dir.join("frame_0001.jpg").exists());

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn select_sharp_empty_fails() {
        let tmp = std::env::temp_dir().join(format!("v-splat-ffmpeg-test2-{}", uuid::Uuid::new_v4()));
        let result = select_sharp_frames(&[], &tmp, 10, &|_| {}, &|| false);
        assert!(result.is_err());
    }

    #[test]
    fn generate_thumbnail_maakt_128x128_jpg() {
        // Vereist ffmpeg in PATH (zelfde aanname als de commands.rs integration test)
        if BinaryResolver::new().resolve("ffmpeg").is_none() {
            eprintln!("SKIP generate_thumbnail test: geen ffmpeg in PATH");
            return;
        }
        let tmp = std::env::temp_dir().join(format!("v-splat-thumb-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();

        // 2s testvideo genereren
        let video = tmp.join("test.mp4");
        let status = Command::new("ffmpeg")
            .args([
                "-y", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=10:duration=2",
                "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast",
            ])
            .arg(&video)
            .status()
            .expect("ffmpeg moet draaien");
        assert!(status.success());

        let resolver = BinaryResolver::new();
        let dest = tmp.join("sub").join("thumbnail.jpg"); // parent-map moet auto-aangemaakt worden
        generate_thumbnail(&resolver, &video, &dest).unwrap();

        assert!(dest.is_file());
        assert!(std::fs::metadata(&dest).unwrap().len() > 0);
        let img = image::open(&dest).unwrap();
        assert_eq!(img.width(), 128);
        assert_eq!(img.height(), 128);

        // Ontbrekende video → error, geen bestand
        let missing = tmp.join("geen.mp4");
        assert!(generate_thumbnail(&resolver, &missing, &tmp.join("t2.jpg")).is_err());

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
