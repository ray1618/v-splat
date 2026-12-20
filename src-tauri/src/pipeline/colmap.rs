//! Fase 2: COLMAP camera poses.
//! feature_extractor → matcher (sequential/exhaustive) → global_mapper/mapper
//! → model_orientation_aligner (horizon) → model_converter (TXT)
//! Output: <project>/colmap/sparse/0/ + images-symlink voor Brush input.

use serde::Serialize;
use std::path::Path;
use std::process::Command;

use crate::binary_resolver::BinaryResolver;
use crate::pipeline::{run_process, PipelineJob};
use crate::projects::ColmapParams;

#[derive(Debug, Clone, Serialize)]
pub struct ColmapStats {
    pub images_registered: usize,
    pub cameras: usize,
    pub points3d: usize,
}

/// Tel non-comment, non-lege regels in een COLMAP txt bestand.
fn count_data_lines(p: &Path) -> anyhow::Result<usize> {
    let content = std::fs::read_to_string(p)?;
    Ok(content
        .lines()
        .filter(|l| !l.trim_start().starts_with('#') && !l.trim().is_empty())
        .count())
}

/// Lees stats uit een COLMAP sparse model (sparse/0).
pub fn parse_model_stats(model_dir: &Path) -> anyhow::Result<ColmapStats> {
    // COLMAP 4.x: images.txt = 2 regels per image, cameras.txt = 1 per camera, points3D.txt = 1 per point
    let images_registered = count_data_lines(&model_dir.join("images.txt"))? / 2;
    let cameras = count_data_lines(&model_dir.join("cameras.txt"))?;
    let points3d = count_data_lines(&model_dir.join("points3D.txt"))?;
    Ok(ColmapStats {
        images_registered,
        cameras,
        points3d,
    })
}

/// Maak/refresh de `images` symlink in de colmap dir → frames dir (Brush verwacht colmap/images).
pub fn ensure_images_link(colmap_dir: &Path, frames_dir: &Path) -> anyhow::Result<()> {
    let link = colmap_dir.join("images");
    if link.symlink_metadata().is_ok() {
        std::fs::remove_file(&link)?;
    }
    std::os::unix::fs::symlink(frames_dir, &link)?;
    Ok(())
}

/// Telt jpg frames in een directory.
pub fn count_frames(frames_dir: &Path) -> anyhow::Result<usize> {
    Ok(std::fs::read_dir(frames_dir)?
        .filter_map(|e| e.ok())
        .filter(|e| e.path().extension().map_or(false, |x| x == "jpg"))
        .count())
}

/// Draai de volledige COLMAP fase op een project directory.
/// `log` ontvangt alle output; `job` regelt annulering.
pub fn run_colmap<L>(
    resolver: &BinaryResolver,
    project_dir: &Path,
    params: ColmapParams,
    log: L,
    job: &std::sync::Arc<PipelineJob>,
) -> anyhow::Result<ColmapStats>
where
    L: Fn(&str) + Send + Sync + 'static,
{
    let frames_dir = project_dir.join("frames");
    let colmap_dir = project_dir.join("colmap");
    let db = colmap_dir.join("database.db");
    let sparse_dir = colmap_dir.join("sparse");

    let log_arc = std::sync::Arc::new(log);
    let log = |line: &str| log_arc(line);

    let n_frames = count_frames(&frames_dir)?;
    if n_frames == 0 {
        anyhow::bail!("geen frames in {} — draai eerst fase 'frames'", frames_dir.display());
    }
    log(&format!("{} frames gevonden in {}", n_frames, frames_dir.display()));

    std::fs::create_dir_all(&colmap_dir)?;
    std::fs::create_dir_all(&sparse_dir)?;
    ensure_images_link(&colmap_dir, &frames_dir)?;
    log("images symlink → frames/ aangemaakt");

    let colmap = resolver
        .resolve("colmap")
        .ok_or_else(|| anyhow::anyhow!("colmap niet gevonden in PATH"))?;

    log(&format!(
        "COLMAP params: matcher={}, mapper={}",
        params.matcher, params.mapper
    ));

    // 1. Feature extraction
    log("=== feature_extractor ===");
    let mut cmd = Command::new(&colmap);
    cmd.arg("feature_extractor")
        .arg("--database_path").arg(&db)
        .arg("--image_path").arg(&frames_dir)
        .arg("--ImageReader.single_camera").arg("1");
    let status = run_process(&mut cmd, job, { let l = log_arc.clone(); move |line: &str| l(line) })?;
    if !status.success() || job.is_cancelled() {
        anyhow::bail!("feature_extractor faalde (exit {:?})", status.code());
    }

    // 2. Matching
    log(&format!("=== {} ===", params.matcher));
    let mut cmd = Command::new(&colmap);
    cmd.arg(params.matcher)
        .arg("--database_path").arg(&db);
    let status = run_process(&mut cmd, job, { let l = log_arc.clone(); move |line: &str| l(line) })?;
    if !status.success() || job.is_cancelled() {
        anyhow::bail!("{} faalde (exit {:?})", params.matcher, status.code());
    }

    // 3. Mapping
    log(&format!("=== {} ===", params.mapper));
    let mut cmd = Command::new(&colmap);
    cmd.arg(params.mapper)
        .arg("--database_path").arg(&db)
        .arg("--image_path").arg(&frames_dir)
        .arg("--output_path").arg(&sparse_dir);
    let status = run_process(&mut cmd, job, { let l = log_arc.clone(); move |line: &str| l(line) })?;
    if !status.success() || job.is_cancelled() {
        anyhow::bail!("{} faalde (exit {:?})", params.mapper, status.code());
    }

    // 3b. Horizon: richt het model rechtop (camera's gefilmd in staande stand → zwaartekracht = −up).
    //     Mislukt dit, dan gaat de pipeline gewoon door (alleen een waarschuwing).
    let model_dir = sparse_dir.join("0");
    if model_dir.exists() {
        log("=== model_orientation_aligner (horizon) ===");
        let mut cmd = Command::new(&colmap);
        cmd.arg("model_orientation_aligner")
            .arg("--image_path").arg(&frames_dir)
            .arg("--input_path").arg(&model_dir)
            .arg("--output_path").arg(&model_dir)
            .arg("--method").arg("IMAGE-ORIENTATION");
        match run_process(&mut cmd, job, { let l = log_arc.clone(); move |line: &str| l(line) }) {
            Ok(s) if s.success() => {
                // Oude TXT is nu verouderd → opnieuw converteren
                for f in ["cameras.txt", "images.txt", "points3D.txt", "frames.txt", "rigs.txt"] {
                    let _ = std::fs::remove_file(model_dir.join(f));
                }
                log("model rechtop gezet (IMAGE-ORIENTATION)");
            }
            Ok(s) => log(&format!("⚠ orientation_aligner faalde (exit {:?}) — model blijft zoals het is", s.code())),
            Err(e) => log(&format!("⚠ orientation_aligner niet uitgevoerd: {}", e)),
        }
        if job.is_cancelled() {
            anyhow::bail!("geannuleerd tijdens orientation_aligner");
        }
    }

    // 3c. COLMAP 4.x schrijft binair (.bin) — converteer naar TXT voor stats + Brush
    if model_dir.join("images.bin").exists() && !model_dir.join("images.txt").exists() {
        log("=== model_converter (bin → txt) ===");
        let mut cmd = Command::new(&colmap);
        cmd.arg("model_converter")
            .arg("--input_path").arg(&model_dir)
            .arg("--output_path").arg(&model_dir)
            .arg("--output_type").arg("TXT");
        let status = run_process(&mut cmd, job, { let l = log_arc.clone(); move |line: &str| l(line) })?;
        if !status.success() || job.is_cancelled() {
            anyhow::bail!("model_converter faalde (exit {:?})", status.code());
        }
    }

    // 4. Check model + stats
    let images_txt = model_dir.join("images.txt");
    if !images_txt.exists() {
        anyhow::bail!(
            "mapping leverde geen model op in {} — controleer of er genoeg overlap is tussen frames",
            model_dir.display()
        );
    }
    let stats = parse_model_stats(&model_dir)?;
    log(&format!(
        "COLMAP klaar: {} images geregistreerd, {} camera(s), {} 3D points → {}",
        stats.images_registered, stats.cameras, stats.points3d, model_dir.display()
    ));

    if stats.images_registered < 2 {
        anyhow::bail!(
            "slechts {} image(s) geregistreerd — niet genoeg voor een 3D reconstructie",
            stats.images_registered
        );
    }

    Ok(stats)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write_colmap_txt(path: &Path, lines: &[&str]) {
        let mut content = String::from("# comment header\n\n");
        for l in lines {
            content.push_str(l);
            content.push('\n');
        }
        std::fs::write(path, content).unwrap();
    }

    #[test]
    fn parse_stats_counts_correctly() {
        let tmp = std::env::temp_dir().join(format!("v-splat-colmap-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        // 3 images = 6 data lines in images.txt
        write_colmap_txt(&tmp.join("images.txt"), &["1 a", "1 b", "2 a", "2 b", "3 a", "3 b"]);
        write_colmap_txt(&tmp.join("cameras.txt"), &["1 SIMPLE_RADIAL"]);
        write_colmap_txt(&tmp.join("points3D.txt"), &["1 x", "2 x", "3 x", "4 x", "5 x"]);

        let stats = parse_model_stats(&tmp).unwrap();
        assert_eq!(stats.images_registered, 3);
        assert_eq!(stats.cameras, 1);
        assert_eq!(stats.points3d, 5);

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn count_frames_only_jpg() {
        let tmp = std::env::temp_dir().join(format!("v-splat-cf-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        std::fs::write(tmp.join("a.jpg"), b"x").unwrap();
        std::fs::write(tmp.join("b.jpg"), b"x").unwrap();
        std::fs::write(tmp.join("c.png"), b"x").unwrap();
        assert_eq!(count_frames(&tmp).unwrap(), 2);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn images_symlink_created() {
        let tmp = std::env::temp_dir().join(format!("v-splat-link-test-{}", uuid::Uuid::new_v4()));
        let frames = tmp.join("frames");
        let colmap = tmp.join("colmap");
        std::fs::create_dir_all(&frames).unwrap();
        std::fs::create_dir_all(&colmap).unwrap();
        ensure_images_link(&colmap, &frames).unwrap();
        assert!(colmap.join("images").symlink_metadata().is_ok());
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
