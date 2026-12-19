use std::io::Cursor;

use thermocam_core::demo_scenes::demo_scene_frame;
use thermocam_core::export::{
    encode_jpeg_with_metadata, encode_png_with_metadata, encode_radiometric_tiff_16,
    encode_radiometric_tiff_32f, encode_regions_summary_csv, encode_temperature_npy,
    encode_visual_tiff_rgb, encode_webp_lossless, preview_export_dimensions, render_export_canvas,
    ExportOptions, ExportResolution, ExportTheme, RadiometricMeta, RoiLabelDetail,
};
use thermocam_core::imaging::DisplayPipeline;
use thermocam_core::palettes::find_palette;
use thermocam_core::radiometry::{raw_to_object_c, RadiometryParams, TempUnit};
use thermocam_core::roi::{Roi, RoiGeometry};

fn sample_rois() -> Vec<Roi> {
    vec![
        Roi {
            id: "s1".into(),
            label: "Spot 1".into(),
            geometry: RoiGeometry::Spot {
                x: 32,
                y: 36,
                kernel: 1,
                show_raw: false,
            },
            emissivity_override: None,
            reflected_temp_override_c: None,
            visible: true,
        },
        Roi {
            id: "b1".into(),
            label: "Box 1".into(),
            geometry: RoiGeometry::Box {
                x: 56,
                y: 28,
                w: 44,
                h: 32,
            },
            emissivity_override: None,
            reflected_temp_override_c: None,
            visible: true,
        },
        Roi {
            id: "d1".into(),
            label: "Diff".into(),
            geometry: RoiGeometry::Delta {
                x0: 25,
                y0: 90,
                x1: 110,
                y1: 50,
            },
            emissivity_override: None,
            reflected_temp_override_c: None,
            visible: true,
        },
    ]
}

#[test]
fn aspect_matched_resolutions_have_zero_letterboxing_and_borderless_option() {
    let pipe = DisplayPipeline::default();
    let borderless = ExportOptions {
        resolution: ExportResolution::Thermal4k,
        show_colorbar: false,
        show_hud: false,
        ..ExportOptions::default()
    };
    assert_eq!(
        preview_export_dimensions(160, 120, &pipe, &borderless),
        (3840, 2880)
    );

    let with_bar = ExportOptions {
        resolution: ExportResolution::Thermal4k,
        show_colorbar: true,
        show_hud: true,
        ..ExportOptions::default()
    };
    let (w, h) = preview_export_dimensions(160, 120, &pipe, &with_bar);
    assert!(w > 3840 && h > 2880);

    // Rotated 90° turns thermal area portrait (2880 × 3840)
    let rotated = DisplayPipeline {
        quarter_turns: 1,
        ..DisplayPipeline::default()
    };
    assert_eq!(
        preview_export_dimensions(160, 120, &rotated, &borderless),
        (2880, 3840)
    );
}

#[test]
fn renders_all_visual_formats_with_metadata_and_themes() {
    let fr = demo_scene_frame(1);
    let pal = find_palette("rainbow").expect("rainbow palette");
    let rad = RadiometryParams {
        cal_offset: fr.meta.cal_offset,
        cal_slope: fr.meta.cal_slope,
        emissivity: 0.95,
        reflected_temp_c: 22.0,
    };
    let pipe = DisplayPipeline::default();
    let rois = sample_rois();

    for theme in [ExportTheme::Dark, ExportTheme::Light] {
        let opts = ExportOptions {
            resolution: ExportResolution::ThermalHd,
            show_colorbar: true,
            show_histogram: true,
            show_hud: true,
            show_regions: true,
            roi_detail: RoiLabelDetail::Full,
            roi_colors: vec![Some(0), Some(2), Some(3)],
            show_hot_cold: true,
            show_center: true,
            show_grid: true,
            theme,
            title: Some("Bench inspection".into()),
            ..ExportOptions::default()
        };
        let (w, h, rgb) = render_export_canvas(
            &fr.pixels,
            fr.meta.width,
            fr.meta.height,
            fr.meta.min_raw,
            fr.meta.max_raw,
            &pal,
            rad,
            &pipe,
            &rois,
            &opts,
        );
        assert_eq!(rgb.len(), (w * h * 3) as usize);
        let expected_bg = match theme {
            ExportTheme::Dark => [11, 12, 14],
            ExportTheme::Light => [255, 255, 255],
        };
        assert_eq!(&rgb[0..3], &expected_bg);

        let meta = RadiometricMeta {
            title: "Bench inspection",
            palette_label: &pal.label,
            sensor_w: fr.meta.width,
            sensor_h: fr.meta.height,
            rad,
            unit: TempUnit::Celsius,
            min_c: raw_to_object_c(fr.meta.min_raw, rad),
            max_c: raw_to_object_c(fr.meta.max_raw, rad),
        };
        let png = encode_png_with_metadata(w, h, &rgb, Some(&meta)).unwrap();
        assert!(png.starts_with(&[0x89, b'P', b'N', b'G']));
        assert!(
            png.windows(b"DIY-Thermocam Studio".len())
                .any(|w| w == b"DIY-Thermocam Studio"),
            "PNG carries Software metadata"
        );
        if let Ok(dir) = std::env::var("THERMOCAM_DUMP_DIR") {
            let name = match theme {
                ExportTheme::Dark => "export-hd-dark.png",
                ExportTheme::Light => "export-hd-light.png",
            };
            std::fs::write(std::path::Path::new(&dir).join(name), &png).unwrap();
        }

        let jpg = encode_jpeg_with_metadata(w, h, &rgb, 95, Some(&meta)).unwrap();
        assert!(jpg.starts_with(&[0xFF, 0xD8, 0xFF, 0xFE]));

        let tiff_rgb = encode_visual_tiff_rgb(w, h, &rgb, Some(&meta)).unwrap();
        assert!(tiff_rgb.starts_with(b"II*\0") || tiff_rgb.starts_with(b"MM\0*"));

        let webp = encode_webp_lossless(w, h, &rgb).unwrap();
        assert!(webp.starts_with(b"RIFF") && &webp[8..12] == b"WEBP");
    }
}

#[test]
fn radiometric_tiff_32f_and_16k_and_npy_and_regions_csv_roundtrip() {
    let fr = demo_scene_frame(0);
    let rad = RadiometryParams {
        cal_offset: fr.meta.cal_offset,
        cal_slope: fr.meta.cal_slope,
        emissivity: 0.92,
        reflected_temp_c: 21.5,
    };

    // 32-bit float radiometric TIFF roundtrip via tiff::decoder
    let tiff32 = encode_radiometric_tiff_32f(
        &fr.pixels,
        fr.meta.width,
        fr.meta.height,
        rad,
        TempUnit::Celsius,
    )
    .unwrap();
    let mut dec32 = tiff::decoder::Decoder::new(Cursor::new(&tiff32)).unwrap();
    assert_eq!(dec32.dimensions().unwrap(), (160, 120));
    let desc = dec32
        .get_tag_ascii_string(tiff::tags::Tag::ImageDescription)
        .unwrap();
    assert!(desc.contains("radiometric_float32"));
    assert!(desc.contains("0.92"));
    match dec32.read_image().unwrap() {
        tiff::decoder::DecodingResult::F32(vals) => {
            assert_eq!(vals.len(), 160 * 120);
            let expected0 = raw_to_object_c(fr.pixels[0], rad);
            assert!((vals[0] - expected0).abs() < 1e-4);
        }
        other => panic!("expected F32 TIFF pixels, got {other:?}"),
    }

    // 16-bit centi-Kelvin radiometric TIFF with metadata
    let tiff16 =
        encode_radiometric_tiff_16(&fr.pixels, fr.meta.width, fr.meta.height, rad).unwrap();
    let mut dec16 = tiff::decoder::Decoder::new(Cursor::new(&tiff16)).unwrap();
    let desc16 = dec16
        .get_tag_ascii_string(tiff::tags::Tag::ImageDescription)
        .unwrap();
    assert!(desc16.contains("radiometric_uint16_centikelvin"));

    // NumPy .npy format verification (magic, version 1.0, 64-byte aligned header, float32 payload)
    let npy = encode_temperature_npy(
        &fr.pixels,
        fr.meta.width,
        fr.meta.height,
        rad,
        TempUnit::Celsius,
    );
    assert_eq!(&npy[0..6], b"\x93NUMPY");
    assert_eq!(&npy[6..8], &[1, 0]);
    let header_len = u16::from_le_bytes([npy[8], npy[9]]) as usize;
    assert_eq!((10 + header_len) % 64, 0);
    let header_str = std::str::from_utf8(&npy[10..10 + header_len]).unwrap();
    assert!(header_str.contains("'descr': '<f4'"));
    assert!(header_str.contains("'shape': (120, 160)"));
    let payload = &npy[10 + header_len..];
    assert_eq!(payload.len(), 160 * 120 * 4);
    let px0 = f32::from_le_bytes(payload[0..4].try_into().unwrap());
    assert!((px0 - raw_to_object_c(fr.pixels[0], rad)).abs() < 1e-4);

    // Regions summary CSV
    let rois = sample_rois();
    let csv = encode_regions_summary_csv(
        &fr.pixels,
        fr.meta.width,
        fr.meta.height,
        rad,
        &rois,
        TempUnit::Celsius,
    );
    let lines: Vec<&str> = csv.lines().collect();
    assert_eq!(lines.len(), 6); // header + Whole image + Center + 3 ROIs
    assert!(lines[0].starts_with("Region,Kind,Min (°C)"));
    assert!(lines[3].starts_with("Spot 1,spot,"));
    assert!(lines[4].starts_with("Box 1,box,"));
    assert!(lines[5].starts_with("Diff,delta,"));
}
