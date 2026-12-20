//! Automatische horizon: bepaal "omhoog" uit de COLMAP camera-poses en bereken de
//! oriëntatie (PlayCanvas euler-graden) die dat omhoog naar +Y (viewer-up) draait.
//!
//! - Gemiddelde camera-up: COLMAP-camera's hebben y omlaag, dus up_world = −(rij 1 van R).
//!   Werkt omdat video's bijna altijd rechtop gefilmd worden.
//! - Turntable/rondje lopen: camera-centra liggen in een vlak → de normaal van dat vlak is
//!   een nauwkeuriger up-as (teken volgt uit de gemiddelde up).

use serde::Serialize;
use std::path::Path;

type V3 = [f64; 3];

#[derive(Debug, Clone, Serialize)]
pub struct HorizonEstimate {
    /// Oriëntatie in graden (PlayCanvas setEulerAngles-conventie) die de scène waterpas zet.
    pub x: f64,
    pub y: f64,
    pub z: f64,
    /// Geschatte up-richting in COLMAP/splat-coördinaten.
    pub up: V3,
    /// "camera-cirkel" (vlak-fit) of "camera-up" (gemiddelde).
    pub method: String,
    pub images: usize,
}

#[derive(Debug, Clone)]
pub struct CameraPose {
    pub up: V3,
    pub center: V3,
}

fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn cross(a: V3, b: V3) -> V3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn normalize(v: V3) -> Option<V3> {
    let l = dot(v, v).sqrt();
    if l < 1e-12 {
        None
    } else {
        Some([v[0] / l, v[1] / l, v[2] / l])
    }
}

/// Rotatiematrix (world→camera) uit een COLMAP quaternion (qw, qx, qy, qz).
fn quat_to_mat(qw: f64, qx: f64, qy: f64, qz: f64) -> [[f64; 3]; 3] {
    [
        [1.0 - 2.0 * (qy * qy + qz * qz), 2.0 * (qx * qy - qz * qw), 2.0 * (qx * qz + qy * qw)],
        [2.0 * (qx * qy + qz * qw), 1.0 - 2.0 * (qx * qx + qz * qz), 2.0 * (qy * qz - qx * qw)],
        [2.0 * (qx * qz - qy * qw), 2.0 * (qy * qz + qx * qw), 1.0 - 2.0 * (qx * qx + qy * qy)],
    ]
}

/// Lees camera-poses uit COLMAP images.txt (regels met 10 velden; de punten-regels hebben 3k velden).
pub fn parse_poses(images_txt: &Path) -> anyhow::Result<Vec<CameraPose>> {
    let content = std::fs::read_to_string(images_txt)?;
    let mut poses = Vec::new();
    for line in content.lines() {
        if line.trim_start().starts_with('#') {
            continue;
        }
        let t: Vec<&str> = line.split_whitespace().collect();
        if t.len() != 10 {
            continue;
        }
        let v: Vec<f64> = match t[1..8].iter().map(|s| s.parse::<f64>()).collect() {
            Ok(v) => v,
            Err(_) => continue,
        };
        let r = quat_to_mat(v[0], v[1], v[2], v[3]);
        let tvec = [v[4], v[5], v[6]];
        // camera-up in wereld = −Rᵀ·e_y = −(rij 1 van R)
        let up = [-r[1][0], -r[1][1], -r[1][2]];
        // camera-centrum C = −Rᵀ·t
        let center = [
            -(r[0][0] * tvec[0] + r[1][0] * tvec[1] + r[2][0] * tvec[2]),
            -(r[0][1] * tvec[0] + r[1][1] * tvec[1] + r[2][1] * tvec[2]),
            -(r[0][2] * tvec[0] + r[1][2] * tvec[1] + r[2][2] * tvec[2]),
        ];
        poses.push(CameraPose { up, center });
    }
    Ok(poses)
}

/// Eigenwaarden/-vectoren van een symmetrische 3×3 matrix (Jacobi). Oplopend gesorteerd;
/// eigenvectoren zijn de kolommen (`vecs[i]` hoort bij `vals[i]`).
fn eigen_sym3(mut a: [[f64; 3]; 3]) -> ([f64; 3], [V3; 3]) {
    let mut v = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];
    for _ in 0..50 {
        let off = a[0][1].abs() + a[0][2].abs() + a[1][2].abs();
        if off < 1e-15 {
            break;
        }
        for (p, q) in [(0usize, 1usize), (0, 2), (1, 2)] {
            if a[p][q].abs() < 1e-18 {
                continue;
            }
            let theta = (a[q][q] - a[p][p]) / (2.0 * a[p][q]);
            let t = theta.signum() / (theta.abs() + (theta * theta + 1.0).sqrt());
            let t = if theta == 0.0 { 1.0 } else { t };
            let c = 1.0 / (t * t + 1.0).sqrt();
            let s = t * c;
            for k in 0..3 {
                let akp = a[k][p];
                let akq = a[k][q];
                a[k][p] = c * akp - s * akq;
                a[k][q] = s * akp + c * akq;
            }
            for k in 0..3 {
                let apk = a[p][k];
                let aqk = a[q][k];
                a[p][k] = c * apk - s * aqk;
                a[q][k] = s * apk + c * aqk;
            }
            for k in 0..3 {
                let vkp = v[k][p];
                let vkq = v[k][q];
                v[k][p] = c * vkp - s * vkq;
                v[k][q] = s * vkp + c * vkq;
            }
        }
    }
    let mut idx = [0usize, 1, 2];
    idx.sort_by(|&i, &j| a[i][i].partial_cmp(&a[j][j]).unwrap());
    let vals = [a[idx[0]][idx[0]], a[idx[1]][idx[1]], a[idx[2]][idx[2]]];
    let vecs = [
        [v[0][idx[0]], v[1][idx[0]], v[2][idx[0]]],
        [v[0][idx[1]], v[1][idx[1]], v[2][idx[1]]],
        [v[0][idx[2]], v[1][idx[2]], v[2][idx[2]]],
    ];
    (vals, vecs)
}

/// Schat de up-richting. Geeft (up, methode) of None bij te weinig/ongeldige poses.
pub fn estimate_up(poses: &[CameraPose]) -> Option<(V3, &'static str)> {
    if poses.len() < 2 {
        return None;
    }
    let mut sum = [0.0; 3];
    for p in poses {
        for i in 0..3 {
            sum[i] += p.up[i];
        }
    }
    let avg = normalize(sum)?;

    // Vlak-fit door de camera-centra (turntable / rondje om het object)
    if poses.len() >= 8 {
        let n = poses.len() as f64;
        let mut c = [0.0; 3];
        for p in poses {
            for i in 0..3 {
                c[i] += p.center[i] / n;
            }
        }
        let mut cov = [[0.0; 3]; 3];
        for p in poses {
            let d = [p.center[0] - c[0], p.center[1] - c[1], p.center[2] - c[2]];
            for i in 0..3 {
                for j in 0..3 {
                    cov[i][j] += d[i] * d[j] / n;
                }
            }
        }
        let (vals, vecs) = eigen_sym3(cov);
        // Camera's in een plat vlak (turntable, rondje lopen, zijwaarts pannen): de normaal
        // is de echte verticaal — los van hoe ver de camera voorover/achterover kantelt.
        // Een rechte lijn zonder zijwaartse spreiding (vals[1] ≈ 0) geeft geen bruikbaar vlak.
        let plane_defined = vals[1] > 1e-12 && vals[2] > 1e-12 && vals[1] / vals[2] > 1e-4;
        let flat = vals[1] > 1e-12 && vals[0] / vals[1] < 0.15;
        if plane_defined && flat {
            if let Some(mut normal) = normalize(vecs[0]) {
                if dot(normal, avg) < 0.0 {
                    normal = [-normal[0], -normal[1], -normal[2]];
                }
                // Alleen gebruiken als het vlak klopt met hoe de camera's rechtop stonden (< ~37°)
                if dot(normal, avg) > 0.8 {
                    return Some((normal, "camera-cirkel"));
                }
            }
        }
    }
    Some((avg, "camera-up"))
}

/// Kortste-boog quaternion [x, y, z, w] die `up` naar +Y draait.
pub fn quat_up_to_y(up: V3) -> [f64; 4] {
    let y = [0.0, 1.0, 0.0];
    let d = dot(up, y).clamp(-1.0, 1.0);
    if d > 1.0 - 1e-9 {
        return [0.0, 0.0, 0.0, 1.0];
    }
    if d < -1.0 + 1e-9 {
        // ondersteboven: 180° om X
        return [1.0, 0.0, 0.0, 0.0];
    }
    let axis = normalize(cross(up, y)).unwrap_or([1.0, 0.0, 0.0]);
    let half = d.acos() / 2.0;
    let s = half.sin();
    [axis[0] * s, axis[1] * s, axis[2] * s, half.cos()]
}

/// Quaternion → euler-graden, identiek aan PlayCanvas `Quat.getEulerAngles`.
pub fn quat_to_euler_deg(q: [f64; 4]) -> V3 {
    let [qx, qy, qz, qw] = q;
    let a2 = 2.0 * (qw * qy - qx * qz);
    let (x, y, z) = if a2 <= -0.99999 {
        (2.0 * qx.atan2(qw), -std::f64::consts::FRAC_PI_2, 0.0)
    } else if a2 >= 0.99999 {
        (2.0 * qx.atan2(qw), std::f64::consts::FRAC_PI_2, 0.0)
    } else {
        (
            (2.0 * (qw * qx + qy * qz)).atan2(1.0 - 2.0 * (qx * qx + qy * qy)),
            a2.asin(),
            (2.0 * (qw * qz + qx * qy)).atan2(1.0 - 2.0 * (qy * qy + qz * qz)),
        )
    };
    [x.to_degrees(), y.to_degrees(), z.to_degrees()]
}

/// Volledige schatting vanuit een COLMAP model-dir (sparse/0 met images.txt).
pub fn estimate_horizon(model_dir: &Path) -> anyhow::Result<HorizonEstimate> {
    let images_txt = model_dir.join("images.txt");
    if !images_txt.exists() {
        anyhow::bail!("geen camera-poses gevonden ({}) — draai eerst fase 'colmap'", images_txt.display());
    }
    let poses = parse_poses(&images_txt)?;
    let (up, method) = estimate_up(&poses)
        .ok_or_else(|| anyhow::anyhow!("te weinig camera-poses ({}) om de horizon te bepalen", poses.len()))?;
    let e = quat_to_euler_deg(quat_up_to_y(up));
    let round1 = |v: f64| {
        let r = (v * 10.0).round() / 10.0;
        if r == 0.0 { 0.0 } else { r } // geen -0.0
    };
    Ok(HorizonEstimate {
        x: round1(e[0]),
        y: round1(e[1]),
        z: round1(e[2]),
        up,
        method: method.to_string(),
        images: poses.len(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// PlayCanvas `Quat.setFromEulerAngles` (graden) — om de round-trip te checken.
    fn quat_from_euler_deg(ex: f64, ey: f64, ez: f64) -> [f64; 4] {
        let h = 0.5f64.to_radians();
        let (sx, cx) = (ex * h).sin_cos();
        let (sy, cy) = (ey * h).sin_cos();
        let (sz, cz) = (ez * h).sin_cos();
        [
            sx * cy * cz - cx * sy * sz,
            cx * sy * cz + sx * cy * sz,
            cx * cy * sz - sx * sy * cz,
            cx * cy * cz + sx * sy * sz,
        ]
    }

    fn rotate(q: [f64; 4], v: V3) -> V3 {
        let [x, y, z, w] = q;
        let u = [x, y, z];
        let t = cross(u, v);
        let t = [2.0 * t[0], 2.0 * t[1], 2.0 * t[2]];
        let c = cross(u, t);
        [v[0] + w * t[0] + c[0], v[1] + w * t[1] + c[1], v[2] + w * t[2] + c[2]]
    }

    fn assert_up_after(up: V3, e: V3) {
        let q = quat_from_euler_deg(e[0], e[1], e[2]);
        let r = rotate(q, up);
        assert!(
            r[1] > 0.999,
            "up {:?} met euler {:?} → {:?} (moet ≈ +Y zijn)",
            up,
            e,
            r
        );
    }

    #[test]
    fn euler_draait_up_naar_plus_y() {
        for up in [
            [0.082, 0.94, -0.33],
            [-0.004, 0.269, 0.963],
            [0.0, -1.0, 0.0],
            [1.0, 0.0, 0.0],
            [0.0, 1.0, 0.0],
            [0.3, -0.2, -0.93],
        ] {
            let up = normalize(up).unwrap();
            let e = quat_to_euler_deg(quat_up_to_y(up));
            assert_up_after(up, e);
        }
    }

    /// Bouw COLMAP-poses voor camera's op een cirkel rond de oorsprong, die naar het
    /// midden kijken, rechtop t.o.v. `world_up`.
    fn ring_poses(world_up: V3, n: usize, radius: f64) -> Vec<CameraPose> {
        let up = normalize(world_up).unwrap();
        // twee assen in het vlak loodrecht op up
        let a = normalize(cross(up, if up[0].abs() < 0.9 { [1.0, 0.0, 0.0] } else { [0.0, 0.0, 1.0] })).unwrap();
        let b = cross(up, a);
        (0..n)
            .map(|i| {
                let t = i as f64 / n as f64 * std::f64::consts::TAU;
                let center = [
                    radius * (t.cos() * a[0] + t.sin() * b[0]) + 0.3 * up[0],
                    radius * (t.cos() * a[1] + t.sin() * b[1]) + 0.3 * up[1],
                    radius * (t.cos() * a[2] + t.sin() * b[2]) + 0.3 * up[2],
                ];
                // camera 10° voorover gekanteld (kijkt iets omlaag) → gemiddelde up wijkt af,
                // de cirkel-normaal niet
                let fwd = normalize([-center[0], -center[1] - 0.2, -center[2]]).unwrap();
                let right = normalize(cross(fwd, up)).unwrap();
                let cam_up = cross(right, fwd);
                CameraPose { up: cam_up, center }
            })
            .collect()
    }

    #[test]
    fn turntable_gebruikt_cirkel_normaal() {
        let world_up = normalize([0.2, 0.9, -0.4]).unwrap();
        let poses = ring_poses(world_up, 36, 3.0);
        let (up, method) = estimate_up(&poses).unwrap();
        assert_eq!(method, "camera-cirkel");
        assert!(dot(up, world_up) > 0.999, "up {:?} vs {:?}", up, world_up);
    }

    #[test]
    fn lijn_valt_terug_op_camera_up() {
        // camera's op een rechte lijn: geen vlak → gemiddelde camera-up
        let poses: Vec<CameraPose> = (0..20)
            .map(|i| CameraPose { up: [0.0, 0.0, 1.0], center: [i as f64, 0.0, 0.0] })
            .collect();
        let (up, method) = estimate_up(&poses).unwrap();
        assert_eq!(method, "camera-up");
        assert!(dot(up, [0.0, 0.0, 1.0]) > 0.999);
    }

    #[test]
    fn parse_poses_leest_images_txt() {
        let tmp = std::env::temp_dir().join(format!("v-splat-horizon-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        // identiteit-rotatie: camera-up = −Y, centrum = −t
        let txt = "# header\n\
                   1 1 0 0 0 1 2 3 1 frame_0001.jpg\n\
                   10.0 20.0 -1 11.0 21.0 5\n\
                   2 1 0 0 0 0 0 0 1 frame_0002.jpg\n\
                   \n";
        std::fs::write(tmp.join("images.txt"), txt).unwrap();
        let poses = parse_poses(&tmp.join("images.txt")).unwrap();
        assert_eq!(poses.len(), 2);
        assert_eq!(poses[0].up, [0.0, -1.0, 0.0]);
        assert_eq!(poses[0].center, [-1.0, -2.0, -3.0]);

        let est = estimate_horizon(&tmp).unwrap();
        assert_eq!(est.images, 2);
        // up = −Y → 180° om X
        assert_up_after(est.up, [est.x, est.y, est.z]);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// Draai op echte projecten in ~/Movies/V-Splat (als ze bestaan): `cargo test horizon_echte -- --nocapture`
    #[test]
    fn horizon_echte_projecten() {
        let Ok(home) = std::env::var("HOME") else { return };
        let root = Path::new(&home).join("Movies/V-Splat");
        let Ok(rd) = std::fs::read_dir(&root) else { return };
        for entry in rd.flatten() {
            let model = entry.path().join("colmap/sparse/0");
            if let Ok(est) = estimate_horizon(&model) {
                eprintln!(
                    "{}: {} images, methode {}, up {:?} → oriëntatie ({}, {}, {})",
                    entry.file_name().to_string_lossy(),
                    est.images,
                    est.method,
                    est.up.map(|v| (v * 1000.0).round() / 1000.0),
                    est.x,
                    est.y,
                    est.z
                );
                assert_up_after(est.up, [est.x, est.y, est.z]);
            }
        }
    }
}
