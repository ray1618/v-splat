//! Project CRUD & project.json persistentie.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Project {
    pub id: String,
    pub name: String,
    pub source_video: Option<String>,
    pub created_at: String,
    pub preset: Preset,
    pub phase_status: PhaseStatus,
    pub orientation: Orientation,
    /// Opgeslagen camera-startpositie (modus + positie + target). Oude project.json's missen dit veld.
    #[serde(default)]
    pub camera: Option<CameraState>,
    /// Preset waarmee de splat laatst succesvol is getraind (brush Klaar).
    #[serde(default)]
    pub used_preset: Option<Preset>,
    /// Timing per fase van de laatste run. Ontbreekt in oude project.json's.
    #[serde(default)]
    pub phase_timing: PhaseTimingMap,
    /// Schijfgebruik van de projectmap in bytes (berekend bij load/list, niet betrouwbaar in json).
    #[serde(default)]
    pub size_bytes: u64,
    /// Aantal geëxtraheerde frames (jpg) — 0 als fase 1 nog niet draaide.
    #[serde(default)]
    pub frame_count: usize,
    /// Relatief pad van de thumbnail binnen de projectmap ("thumbnail.jpg"), None als die niet bestaat.
    #[serde(default)]
    pub thumbnail: Option<String>,
    pub dir: String,
}

/// Opgeslagen camera-startpositie van een project (wordt bij selecteren toegepast).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CameraState {
    pub mode: CameraMode,
    pub position: [f32; 3],
    pub target: [f32; 3],
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum CameraMode {
    Orbit,
    Fly,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Preset {
    Snel,
    Gebalanceerd,
    Detail,
}

impl Preset {
    /// Frame-extractie parameters per preset (fase 1).
    pub fn frame_params(&self) -> crate::pipeline::ffmpeg::FramePreset {
        use crate::pipeline::ffmpeg::FramePreset;
        match self {
            Preset::Snel => FramePreset { target_frames: 70, max_width: 1080 },
            Preset::Gebalanceerd => FramePreset { target_frames: 140, max_width: 1600 },
            Preset::Detail => FramePreset { target_frames: 240, max_width: 2160 },
        }
    }

    /// Brush training steps per preset (fase 3).
    pub fn brush_steps(&self) -> u32 {
        match self {
            Preset::Snel => 5_000,
            Preset::Gebalanceerd => 15_000,
            Preset::Detail => 30_000,
        }
    }

    /// Export-frequentie (elke N steps) per preset voor Brush checkpoints.
    pub fn brush_export_every(&self) -> u32 {
        match self {
            Preset::Snel => 1_000,
            Preset::Gebalanceerd => 2_500,
            Preset::Detail => 5_000,
        }
    }

    /// COLMAP matcher/mapper keuze per preset (fase 2).
    pub fn colmap_params(&self) -> ColmapParams {
        match self {
            Preset::Snel | Preset::Gebalanceerd => ColmapParams {
                matcher: "sequential_matcher",
                mapper: "global_mapper",
            },
            Preset::Detail => ColmapParams {
                matcher: "exhaustive_matcher",
                mapper: "mapper",
            },
        }
    }
}

/// COLMAP fase-2 parameters.
#[derive(Debug, Clone, Copy)]
pub struct ColmapParams {
    pub matcher: &'static str,
    pub mapper: &'static str,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PhaseStatus {
    pub frames: PhaseState,
    pub colmap: PhaseState,
    pub brush: PhaseState,
}

/// Timing van de laatste run van een fase.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PhaseTiming {
    pub started_at: String,
    /// None zolang de fase loopt; Some(ms) zodra hij klaar/gefaild is.
    #[serde(default)]
    pub duration_ms: Option<u64>,
}

/// Timing per fase (fehlt in oude project.json's → default).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PhaseTimingMap {
    #[serde(default)]
    pub frames: Option<PhaseTiming>,
    #[serde(default)]
    pub colmap: Option<PhaseTiming>,
    #[serde(default)]
    pub brush: Option<PhaseTiming>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum PhaseState {
    Todo,
    Running,
    Done,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Orientation {
    pub x: f32,
    pub y: f32,
    pub z: f32,
}

impl Default for Orientation {
    fn default() -> Self {
        Self { x: 0.0, y: 0.0, z: 0.0 }
    }
}

/// Pad van de project-thumbnail als die bestaat ("thumbnail.jpg"), anders None.
pub fn detect_thumbnail(project_dir: &Path) -> Option<String> {
    let thumb = project_dir.join("thumbnail.jpg");
    if thumb.is_file() {
        Some("thumbnail.jpg".to_string())
    } else {
        None
    }
}

/// Aantal .jpg bestanden in een directory (0 als de map niet bestaat).
pub fn count_jpg(dir: &Path) -> usize {
    std::fs::read_dir(dir)
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .filter(|e| e.path().extension().map_or(false, |x| x == "jpg"))
                .count()
        })
        .unwrap_or(0)
}

/// Totale grootte (bytes) van een directory, recursief.
pub fn dir_size_bytes(dir: &Path) -> u64 {
    let mut total = 0u64;
    if let Ok(rd) = std::fs::read_dir(dir) {
        for e in rd.flatten() {
            let p = e.path();
            if let Ok(md) = e.metadata() {
                if md.is_dir() {
                    total += dir_size_bytes(&p);
                } else {
                    total += md.len();
                }
            }
        }
    }
    total
}

pub struct ProjectStore {
    pub root: PathBuf,
}

impl ProjectStore {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    pub fn default_root() -> PathBuf {
        let home = std::env::var("HOME").unwrap_or_else(|_| ".".to_string());
        Path::new(&home).join("Movies").join("V-Splat")
    }

    fn project_path(&self, id: &str) -> PathBuf {
        self.root.join(id)
    }

    fn json_path(&self, id: &str) -> PathBuf {
        self.project_path(id).join("project.json")
    }

    pub fn create(&self, name: &str, source_video: Option<String>, preset: Preset) -> anyhow::Result<Project> {
        let id = uuid::Uuid::new_v4().to_string();
        let dir = self.project_path(&id);
        std::fs::create_dir_all(dir.join("frames"))?;
        std::fs::create_dir_all(dir.join("colmap"))?;
        std::fs::create_dir_all(dir.join("exports"))?;

        let project = Project {
            id: id.clone(),
            name: name.to_string(),
            source_video,
            created_at: chrono::Utc::now().to_rfc3339(),
            preset,
            phase_status: PhaseStatus {
                frames: PhaseState::Todo,
                colmap: PhaseState::Todo,
                brush: PhaseState::Todo,
            },
            orientation: Orientation::default(),
            camera: None,
            used_preset: None,
            phase_timing: PhaseTimingMap::default(),
            size_bytes: 0,
            frame_count: 0,
            thumbnail: detect_thumbnail(&dir),
            dir: dir.display().to_string(),
        };
        self.save(&project)?;
        Ok(project)
    }

    pub fn save(&self, project: &Project) -> anyhow::Result<()> {
        let json = serde_json::to_string_pretty(project)?;
        std::fs::write(self.json_path(&project.id), json)?;
        Ok(())
    }

    pub fn load(&self, id: &str) -> anyhow::Result<Project> {
        let data = std::fs::read_to_string(self.json_path(id))?;
        let mut p: Project = serde_json::from_str(&data)?;
        p.size_bytes = dir_size_bytes(Path::new(&p.dir));
        p.frame_count = count_jpg(&Path::new(&p.dir).join("frames"));
        p.thumbnail = detect_thumbnail(Path::new(&p.dir));
        Ok(p)
    }

    pub fn list(&self) -> anyhow::Result<Vec<Project>> {
        let mut projects = Vec::new();
        if !self.root.exists() {
            return Ok(projects);
        }
        for entry in std::fs::read_dir(&self.root)? {
            let entry = entry?;
            let json = entry.path().join("project.json");
            if json.exists() {
                if let Ok(data) = std::fs::read_to_string(&json) {
                    if let Ok(mut p) = serde_json::from_str::<Project>(&data) {
                        p.size_bytes = dir_size_bytes(Path::new(&p.dir));
                        p.frame_count = count_jpg(&Path::new(&p.dir).join("frames"));
                        p.thumbnail = detect_thumbnail(Path::new(&p.dir));
                        projects.push(p);
                    }
                }
            }
        }
        projects.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        Ok(projects)
    }

    pub fn delete(&self, id: &str) -> anyhow::Result<()> {
        let dir = self.project_path(id);
        if dir.exists() {
            std::fs::remove_dir_all(dir)?;
        }
        Ok(())
    }

    /// Hernoem een project (project.json wordt bijgewerkt).
    pub fn rename(&self, id: &str, new_name: &str) -> anyhow::Result<Project> {
        let mut p = self.load(id)?;
        p.name = new_name.to_string();
        self.save(&p)?;
        Ok(p)
    }

    /// Dupliceer een project: kopieer de hele map naar een nieuw id, naam + " (copy)".
    pub fn duplicate(&self, id: &str) -> anyhow::Result<Project> {
        let src = self.load(id)?;
        let new_id = uuid::Uuid::new_v4().to_string();
        let dest = self.project_path(&new_id);
        copy_dir_all(Path::new(&src.dir), &dest)?;
        let mut p = src.clone();
        p.id = new_id;
        p.name = format!("{} (copy)", src.name);
        p.created_at = chrono::Utc::now().to_rfc3339();
        p.dir = dest.display().to_string();
        p.size_bytes = dir_size_bytes(&dest);
        p.frame_count = count_jpg(&dest.join("frames"));
        self.save(&p)?;
        Ok(p)
    }
}

/// Recursieve directory-kopie.
fn copy_dir_all(src: &Path, dest: &Path) -> anyhow::Result<()> {
    std::fs::create_dir_all(dest)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let from = entry.path();
        let to = dest.join(entry.file_name());
        if from.is_dir() {
            copy_dir_all(&from, &to)?;
        } else {
            std::fs::copy(&from, &to)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn create_and_load() {
        let tmp = std::env::temp_dir().join(format!("v-splat-test-{}", uuid::Uuid::new_v4()));
        let store = ProjectStore::new(tmp.clone());
        let p = store.create("Test", None, Preset::Gebalanceerd).unwrap();
        let loaded = store.load(&p.id).unwrap();
        assert_eq!(loaded.name, "Test");
        assert_eq!(loaded.preset, Preset::Gebalanceerd);
        assert!(loaded.camera.is_none());
        store.delete(&p.id).unwrap();
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn count_jpg_telt_alleen_jpg() {
        let tmp = std::env::temp_dir().join(format!("v-splat-cjpg-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        std::fs::write(tmp.join("a.jpg"), b"x").unwrap();
        std::fs::write(tmp.join("b.JPG"), b"x").unwrap();
        std::fs::write(tmp.join("c.png"), b"x").unwrap();
        assert_eq!(count_jpg(&tmp), 1); // extensie is case-sensitive "jpg"
        assert_eq!(count_jpg(&tmp.join("nee")), 0);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn dir_size_bytes_telt_recursief() {
        let tmp = std::env::temp_dir().join(format!("v-splat-size-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(tmp.join("sub")).unwrap();
        std::fs::write(tmp.join("a.bin"), vec![0u8; 100]).unwrap();
        std::fs::write(tmp.join("sub/b.bin"), vec![0u8; 23]).unwrap();
        assert_eq!(dir_size_bytes(&tmp), 123);
        assert_eq!(dir_size_bytes(&tmp.join("bestaat-niet")), 0);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn delete_verwijdert_map_maar_niet_bronvideo() {
        let tmp = std::env::temp_dir().join(format!("v-splat-del-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let store = ProjectStore::new(tmp.join("projects"));
        // nep-bronvideo buiten de projectmap (zoals ~/Downloads/...)
        let video = tmp.join("mijn-video.mp4");
        std::fs::write(&video, b"fake video").unwrap();

        let p = store
            .create("Te-wissen", Some(video.display().to_string()), Preset::Snel)
            .unwrap();
        // wat output erin
        std::fs::write(Path::new(&p.dir).join("exports/final.ply"), b"ply").unwrap();
        assert!(Path::new(&p.dir).exists());

        store.delete(&p.id).unwrap();
        assert!(!Path::new(&p.dir).exists(), "projectmap moet weg");
        assert!(video.exists(), "bronvideo moet blijven staan");
        assert_eq!(std::fs::read(&video).unwrap(), b"fake video");

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn rename_persisteert() {
        let tmp = std::env::temp_dir().join(format!("v-splat-ren-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let store = ProjectStore::new(tmp.clone());
        let p = store.create("oud", None, Preset::Snel).unwrap();
        let r = store.rename(&p.id, "nieuw").unwrap();
        assert_eq!(r.name, "nieuw");
        assert_eq!(store.load(&p.id).unwrap().name, "nieuw");
        store.delete(&p.id).unwrap();
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn duplicate_kopieert_map_en_krijgt_nieuw_id() {
        let tmp = std::env::temp_dir().join(format!("v-splat-dup-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let store = ProjectStore::new(tmp.join("projects"));
        let video = tmp.join("video.mp4");
        std::fs::write(&video, b"v").unwrap();
        let p = store
            .create("orig", Some(video.display().to_string()), Preset::Gebalanceerd)
            .unwrap();
        std::fs::write(Path::new(&p.dir).join("exports/final.ply"), b"ply").unwrap();

        let d = store.duplicate(&p.id).unwrap();
        assert_ne!(d.id, p.id);
        assert_eq!(d.name, "orig (copy)");
        assert_eq!(d.source_video, p.source_video);
        assert!(Path::new(&d.dir).join("exports/final.ply").exists());
        assert!(Path::new(&d.dir).join("project.json").exists());
        // origineel blijft onaangeroerd
        assert!(Path::new(&p.dir).exists());

        store.delete(&p.id).unwrap();
        store.delete(&d.id).unwrap();
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn camera_state_roundtrip_en_oude_json_zonder_camera() {
        let tmp = std::env::temp_dir().join(format!("v-splat-test-{}", uuid::Uuid::new_v4()));
        let store = ProjectStore::new(tmp.clone());
        let mut p = store.create("Cam", None, Preset::Snel).unwrap();

        // camera opslaan en teruglezen
        p.camera = Some(CameraState {
            mode: CameraMode::Orbit,
            position: [1.0, 2.0, 5.0],
            target: [0.0, 0.0, 0.0],
        });
        store.save(&p).unwrap();
        let loaded = store.load(&p.id).unwrap();
        let cam = loaded.camera.expect("camera moet bewaard zijn");
        assert_eq!(cam.mode, CameraMode::Orbit);
        assert_eq!(cam.position, [1.0, 2.0, 5.0]);

        // oude project.json zonder "camera"/"thumbnail" veld moet deserializen als None
        let old_json = r#"{
            "id": "x", "name": "oud", "source_video": null, "created_at": "2026-01-01T00:00:00Z",
            "preset": "snel",
            "phase_status": {"frames": "done", "colmap": "todo", "brush": "todo"},
            "orientation": {"x": 0.0, "y": 0.0, "z": 0.0},
            "dir": "/tmp/x"
        }"#;
        let old: Project = serde_json::from_str(old_json).unwrap();
        assert!(old.camera.is_none());
        assert!(old.used_preset.is_none());
        assert!(old.thumbnail.is_none());

        store.delete(&p.id).unwrap();
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn thumbnail_detectie_bij_load_en_list() {
        let tmp = std::env::temp_dir().join(format!("v-splat-thumb-{}", uuid::Uuid::new_v4()));
        let store = ProjectStore::new(tmp.clone());

        // Zonder thumbnail.jpg → None
        let p = store.create("GeenThumb", None, Preset::Snel).unwrap();
        assert_eq!(store.load(&p.id).unwrap().thumbnail, None);
        assert_eq!(store.list().unwrap().iter().find(|x| x.id == p.id).unwrap().thumbnail, None);

        // Met thumbnail.jpg → Some("thumbnail.jpg") bij zowel load als list
        std::fs::write(Path::new(&p.dir).join("thumbnail.jpg"), b"jpg").unwrap();
        assert_eq!(store.load(&p.id).unwrap().thumbnail, Some("thumbnail.jpg".to_string()));
        assert_eq!(
            store.list().unwrap().iter().find(|x| x.id == p.id).unwrap().thumbnail,
            Some("thumbnail.jpg".to_string())
        );

        // create() detecteert een bestaande thumbnail ook meteen
        std::fs::write(Path::new(&p.dir).join("thumbnail.jpg"), b"jpg").unwrap();
        let p2 = store.create("MetThumb", None, Preset::Snel).unwrap();
        std::fs::write(Path::new(&p2.dir).join("thumbnail.jpg"), b"jpg").unwrap();
        // create() checkt op het moment van aanmaken; hier apart via load:
        assert_eq!(store.load(&p2.id).unwrap().thumbnail, Some("thumbnail.jpg".to_string()));

        store.delete(&p.id).unwrap();
        store.delete(&p2.id).unwrap();
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn detect_thumbnail_alleen_bij_bestaand_bestand() {
        let tmp = std::env::temp_dir().join(format!("v-splat-detect-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        assert_eq!(detect_thumbnail(&tmp), None);
        std::fs::write(tmp.join("thumbnail.png"), b"x").unwrap();
        assert_eq!(detect_thumbnail(&tmp), None);
        std::fs::write(tmp.join("thumbnail.jpg"), b"x").unwrap();
        assert_eq!(detect_thumbnail(&tmp), Some("thumbnail.jpg".to_string()));
        assert_eq!(detect_thumbnail(&tmp.join("bestaat-niet")), None);
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
