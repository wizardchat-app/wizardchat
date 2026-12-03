use std::io::Cursor;

use image::{ImageReader, Limits};

const SAMPLES_PER_SIDE: u32 = 64;
const HUE_BUCKETS: usize = 24;
const MIN_CHROMA: f32 = 0.1;
const MIN_LIGHTNESS: f32 = 0.12;
const MAX_LIGHTNESS: f32 = 0.9;
const MIN_COLORFUL_SHARE: f32 = 0.03;

#[derive(Clone, Copy, Default)]
struct Bucket {
    weight: f32,
    rgb: [f32; 3],
}

pub fn representative_color(bytes: &[u8]) -> Option<String> {
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .ok()?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(4096);
    limits.max_image_height = Some(4096);
    limits.max_alloc = Some(64 * 1024 * 1024);
    reader.limits(limits);
    let image = reader.decode().ok()?.into_rgba8();
    let (width, height) = image.dimensions();
    if width == 0 || height == 0 {
        return None;
    }

    let step_x = width.div_ceil(SAMPLES_PER_SIDE);
    let step_y = height.div_ceil(SAMPLES_PER_SIDE);
    let mut buckets = [Bucket::default(); HUE_BUCKETS];
    let (mut sampled, mut colorful) = (0u32, 0u32);
    for y in (0..height).step_by(step_y as usize) {
        for x in (0..width).step_by(step_x as usize) {
            let [r, g, b, a] = image.get_pixel(x, y).0;
            if a < 128 {
                continue;
            }
            sampled += 1;
            let rgb = [r, g, b].map(|c| f32::from(c) / 255.0);
            let max = rgb.iter().copied().fold(0.0, f32::max);
            let min = rgb.iter().copied().fold(1.0, f32::min);
            let chroma = max - min;
            let lightness = (max + min) / 2.0;
            if chroma < MIN_CHROMA || !(MIN_LIGHTNESS..=MAX_LIGHTNESS).contains(&lightness) {
                continue;
            }
            colorful += 1;
            let weight = chroma * chroma * (1.0 - (2.0 * lightness - 1.0).abs());
            let bucket = &mut buckets[hue_bucket(rgb, max, chroma)];
            bucket.weight += weight;
            for (sum, c) in bucket.rgb.iter_mut().zip(rgb) {
                *sum += c * weight;
            }
        }
    }
    if sampled == 0 || (colorful as f32) < sampled as f32 * MIN_COLORFUL_SHARE {
        return None;
    }

    let window = |i: usize| [HUE_BUCKETS - 1, 0, 1].map(|d| buckets[(i + d) % HUE_BUCKETS]);
    let best = (0..HUE_BUCKETS).max_by(|&a, &b| {
        let sum = |i| window(i).iter().map(|b| b.weight).sum::<f32>();
        sum(a).total_cmp(&sum(b))
    })?;
    let chosen = window(best);
    let weight: f32 = chosen.iter().map(|b| b.weight).sum();
    if weight <= 0.0 {
        return None;
    }
    let [r, g, b] = [0, 1, 2].map(|c| {
        let value = chosen.iter().map(|b| b.rgb[c]).sum::<f32>() / weight;
        (value * 255.0).round().clamp(0.0, 255.0) as u8
    });
    Some(format!("#{r:02x}{g:02x}{b:02x}"))
}

fn hue_bucket([r, g, b]: [f32; 3], max: f32, chroma: f32) -> usize {
    let sector = if max == r {
        ((g - b) / chroma).rem_euclid(6.0)
    } else if max == g {
        (b - r) / chroma + 2.0
    } else {
        (r - g) / chroma + 4.0
    };
    ((sector / 6.0 * HUE_BUCKETS as f32) as usize).min(HUE_BUCKETS - 1)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageFormat, Rgba, RgbaImage};

    fn png(image: &RgbaImage) -> Vec<u8> {
        let mut bytes = Vec::new();
        image
            .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
            .unwrap();
        bytes
    }

    #[test]
    fn solid_colour_is_returned() {
        let image = RgbaImage::from_pixel(64, 64, Rgba([200, 40, 60, 255]));
        assert_eq!(
            representative_color(&png(&image)).as_deref(),
            Some("#c8283c")
        );
    }

    #[test]
    fn greyscale_and_transparent_images_have_none() {
        let grey = RgbaImage::from_fn(64, 64, |x, _| {
            let v = (x * 4) as u8;
            Rgba([v, v, v, 255])
        });
        assert_eq!(representative_color(&png(&grey)), None);
        let clear = RgbaImage::from_pixel(8, 8, Rgba([255, 0, 0, 0]));
        assert_eq!(representative_color(&png(&clear)), None);
    }

    #[test]
    fn dominant_hue_wins_over_background_and_minor_colours() {
        let image = RgbaImage::from_fn(64, 64, |x, y| match (x, y) {
            (0..=7, _) => Rgba([250, 250, 250, 255]),
            (_, 0..=7) => Rgba([20, 20, 20, 255]),
            (8..=15, _) => Rgba([220, 30, 30, 255]),
            _ => Rgba([30, 90, 200, 255]),
        });
        assert_eq!(
            representative_color(&png(&image)).as_deref(),
            Some("#1e5ac8")
        );
    }

    #[test]
    fn garbage_has_none() {
        assert_eq!(representative_color(b"not an image"), None);
    }
}
