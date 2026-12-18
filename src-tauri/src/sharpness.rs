//! Frame-scherpte-score (Laplacian-variantie op grijswaarden) voor anti-motion-blur selectie.

use image::GrayImage;

/// Bereken de Laplacian-variantie van een grijswaarden-afbeelding.
/// Hogere waarde = scherper beeld.
pub fn laplacian_variance(img: &GrayImage) -> f64 {
    let (w, h) = img.dimensions();
    if w < 3 || h < 3 {
        return 0.0;
    }
    let px = |x: u32, y: u32| -> i32 { img.get_pixel(x, y)[0] as i32 };
    let mut sum = 0.0;
    let mut sum_sq = 0.0;
    let mut count = 0u64;
    for y in 1..h - 1 {
        for x in 1..w - 1 {
            let lap = -4 * px(x, y) + px(x - 1, y) + px(x + 1, y) + px(x, y - 1) + px(x, y + 1);
            let v = lap as f64;
            sum += v;
            sum_sq += v * v;
            count += 1;
        }
    }
    if count == 0 {
        return 0.0;
    }
    let mean = sum / count as f64;
    sum_sq / count as f64 - mean * mean
}

/// Laad een afbeelding en geef de scherpte-score terug.
pub fn score_image(path: &std::path::Path) -> anyhow::Result<f64> {
    let img = image::open(path)?.to_luma8();
    Ok(laplacian_variance(&img))
}

/// Kies het scherpste frame uit een lijst van paden.
pub fn sharpest(paths: &[std::path::PathBuf]) -> anyhow::Result<Option<(std::path::PathBuf, f64)>> {
    let mut best: Option<(std::path::PathBuf, f64)> = None;
    for p in paths {
        let score = score_image(p)?;
        if best.as_ref().map_or(true, |(_, s)| score > *s) {
            best = Some((p.clone(), score));
        }
    }
    Ok(best)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn variance_of_flat_is_zero() {
        let img = GrayImage::from_pixel(10, 10, image::Luma([128u8]));
        let v = laplacian_variance(&img);
        assert!(v < 1.0, "vlak beeld moet ~0 variance hebben, kreeg {}", v);
    }

    #[test]
    fn variance_of_noise_is_high() {
        let mut img = GrayImage::new(20, 20);
        for (i, p) in img.pixels_mut().enumerate() {
            p[0] = ((i * 37) % 256) as u8;
        }
        let v = laplacian_variance(&img);
        assert!(v > 100.0, "ruis moet hoge variance hebben, kreeg {}", v);
    }
}
