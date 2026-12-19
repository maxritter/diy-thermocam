//! The inspection report: one web page for one or more captures. A header (title, site, who
//! inspected, date, camera, notes), a summary table of every capture, then one block per capture
//! with its picture, its regions' readings and its notes. Pictures are embedded, so the page is
//! one file that opens anywhere and prints cleanly.

use std::fmt::Write as _;

use base64::Engine as _;
use serde::Deserialize;

use super::{
    encode_png, render_export_canvas, render_line_profile_svg, ExportError, ExportOptions,
};
use crate::imaging::DisplayPipeline;
use crate::palettes::Palette;
use crate::radiometry::{raw_to_object_c, RadiometryParams};
use crate::roi::{evaluate_roi, sample_line_profile, Roi, RoiGeometry};

/// What the report says about the job; every field may be empty.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct ReportHeader {
    pub title: String,
    pub site: String,
    pub inspector: String,
    /// Already formatted for people ("5 Dec 2026").
    pub date: String,
    pub camera: String,
    pub notes: String,
}

/// One capture in the report.
pub struct ReportEntry<'a> {
    pub name: &'a str,
    /// When it was taken, formatted for people; may be empty.
    pub taken: &'a str,
    pub notes: &'a str,
    pub pixels: &'a [u16],
    pub width: u16,
    pub height: u16,
    pub min_raw: u16,
    pub max_raw: u16,
    pub palette: &'a Palette,
    pub rad: RadiometryParams,
    pub pipeline: &'a DisplayPipeline,
    pub rois: &'a [Roi],
}

fn esc(s: &str) -> String {
    super::escape_html(s)
}

/// The value a region's row shows: a spot's average, a difference, or the highest reading.
fn row_value(roi: &Roi, pixels: &[u16], w: u16, h: u16, rad: RadiometryParams) -> Option<f32> {
    let st = evaluate_roi(roi, pixels, w, h, rad);
    if st.pixel_count == 0 {
        return None;
    }
    Some(match roi.geometry {
        RoiGeometry::Spot { .. } => st.mean_c,
        RoiGeometry::Delta { .. } => st.delta_c?,
        _ => st.max_c,
    })
}

const STYLE: &str = "\
:root{color-scheme:light}\
body{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;max-width:1040px;margin:2rem auto;padding:0 1.5rem;color:#171717;font-size:14px;line-height:1.45}\
header{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:1.5rem;padding-bottom:1rem;border-bottom:2px solid #171717}\
.kicker{font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:#5b5f66}\
h1{margin:.25rem 0 0;font-size:26px;letter-spacing:-.01em}\
header dl{display:grid;grid-template-columns:repeat(2,auto);gap:.35rem 1.5rem;margin:0;align-content:start}\
dt{color:#5b5f66;font-size:12px}dd{margin:0;font-weight:500}\
.notes{white-space:pre-wrap;margin:1rem 0}\
table{width:100%;border-collapse:collapse;margin:.75rem 0;font-variant-numeric:tabular-nums}\
th,td{border-bottom:1px solid #e6e6e6;padding:.45rem .6rem;text-align:right;white-space:nowrap}\
th:first-child,td:first-child{text-align:left;white-space:normal}\
th{color:#5b5f66;font-weight:500;font-size:12px}\
section{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:1.25rem;margin-top:1.5rem;padding-top:1.25rem;border-top:1px solid #e6e6e6;break-inside:avoid}\
section img{width:100%;border-radius:6px;border:1px solid #e6e6e6}\
h2{margin:0 0 .2rem;font-size:16px}.meta{margin:0 0 .5rem;color:#5b5f66;font-size:12px}\
section .line{grid-column:1/-1}\
@media print{body{margin:0;max-width:none}section{break-inside:avoid}}";

/// The report as one HTML page. `opts` sets the picture size and what is drawn on it.
pub fn generate_inspection_report(
    header: &ReportHeader,
    entries: &[ReportEntry<'_>],
    opts: &ExportOptions,
) -> Result<String, ExportError> {
    let unit = opts.unit;
    let title = if header.title.trim().is_empty() {
        "Thermal inspection"
    } else {
        header.title.trim()
    };

    let columns = summary_columns(entries);

    let mut html = String::with_capacity(64 * 1024);
    let _ = write!(
        html,
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">\
         <meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\
         <title>{}</title><style>{STYLE}</style></head><body><header><div>\
         <div class=\"kicker\">Thermal inspection report</div><h1>{}</h1></div><dl>",
        esc(title),
        esc(title)
    );
    for (k, v) in [
        ("Site", &header.site),
        ("Inspected by", &header.inspector),
        ("Date", &header.date),
        ("Camera", &header.camera),
    ] {
        if !v.trim().is_empty() {
            let _ = write!(html, "<div><dt>{k}</dt><dd>{}</dd></div>", esc(v.trim()));
        }
    }
    html.push_str("</dl></header>");
    if !header.notes.trim().is_empty() {
        let _ = write!(html, "<p class=\"notes\">{}</p>", esc(header.notes.trim()));
    }

    // Summary of every capture.
    if entries.len() > 1 || !columns.is_empty() {
        html.push_str("<table><thead><tr><th>Capture</th><th>Hottest</th><th>Coldest</th>");
        for c in &columns {
            let _ = write!(html, "<th>{}</th>", esc(c));
        }
        html.push_str("</tr></thead><tbody>");
        for e in entries {
            let (lo, hi) = extremes(e.pixels);
            let _ = write!(
                html,
                "<tr><td>{}</td><td>{}</td><td>{}</td>",
                esc(e.name),
                unit.format(raw_to_object_c(hi, e.rad), 1),
                unit.format(raw_to_object_c(lo, e.rad), 1)
            );
            for c in &columns {
                let v = e
                    .rois
                    .iter()
                    .find(|r| &r.label == c)
                    .and_then(|r| row_value(r, e.pixels, e.width, e.height, e.rad));
                match v {
                    Some(v) => {
                        let _ = write!(html, "<td>{}</td>", unit.format(v, 1));
                    }
                    None => html.push_str("<td>–</td>"),
                }
            }
            html.push_str("</tr>");
        }
        html.push_str("</tbody></table>");
    }

    for (i, e) in entries.iter().enumerate() {
        let (w, h, rgb) = render_export_canvas(
            e.pixels, e.width, e.height, e.min_raw, e.max_raw, e.palette, e.rad, e.pipeline,
            e.rois, opts,
        );
        let png = encode_png(w, h, &rgb)?;
        let b64 = base64::engine::general_purpose::STANDARD.encode(&png);
        let mut meta = Vec::new();
        if !e.taken.is_empty() {
            meta.push(esc(e.taken));
        }
        meta.push(esc(&e.palette.label));
        meta.push(format!("ε {:.2}", e.rad.emissivity));
        meta.push(format!(
            "reflected {}",
            unit.format(e.rad.reflected_temp_c, 1)
        ));
        let _ = write!(
            html,
            "<section><img src=\"data:image/png;base64,{b64}\" alt=\"{}\"><div><h2>{} · {}</h2>\
             <p class=\"meta\">{}</p>",
            esc(e.name),
            i + 1,
            esc(e.name),
            meta.join(" · ")
        );
        if !e.rois.is_empty() {
            html.push_str(
                "<table><thead><tr><th>Region</th><th>Min</th><th>Avg</th><th>Max</th>\
                 <th>σ</th><th>ε</th></tr></thead><tbody>",
            );
            for r in e.rois {
                let s = evaluate_roi(r, e.pixels, e.width, e.height, e.rad);
                let _ = write!(
                    html,
                    "<tr><td>{}</td><td>{}</td><td>{}</td><td>{}</td><td>{:.2}</td><td>{:.2}</td></tr>",
                    esc(&r.label),
                    unit.format(s.min_c, 1),
                    unit.format(s.mean_c, 1),
                    unit.format(s.max_c, 1),
                    s.std_dev_c,
                    s.effective_emissivity
                );
            }
            html.push_str("</tbody></table>");
        }
        if !e.notes.trim().is_empty() {
            let _ = write!(html, "<p class=\"notes\">{}</p>", esc(e.notes.trim()));
        }
        html.push_str("</div>");
        if let Some(line) = e.rois.iter().find_map(|r| match r.geometry {
            RoiGeometry::Line { x0, y0, x1, y1 } => Some(sample_line_profile(
                e.pixels, e.width, e.height, x0, y0, x1, y1, e.rad,
            )),
            _ => None,
        }) {
            let svg = render_line_profile_svg(&line, unit);
            if !svg.is_empty() {
                let _ = write!(html, "<div class=\"line\">{svg}</div>");
            }
        }
        html.push_str("</section>");
    }
    html.push_str("</body></html>");
    Ok(html)
}

/// A capture's name as a file name: characters no file system takes become a dash.
pub fn file_safe_name(name: &str) -> String {
    let cleaned: String = name
        .trim()
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '-',
            c if c.is_control() => '-',
            c => c,
        })
        .collect();
    let cleaned = cleaned.trim_matches(|c: char| c == '.' || c.is_whitespace());
    if cleaned.is_empty() {
        "Capture".into()
    } else {
        cleaned.into()
    }
}

/// Text for one Markdown table cell.
fn md_cell(s: &str) -> String {
    s.trim().replace('|', "\\|").replace(['\r', '\n'], " ")
}

/// A picture file of a Markdown report: its name and PNG bytes.
pub type ReportPicture = (String, Vec<u8>);

/// The report as Markdown, with the same header, summary and blocks as the web page. Pictures
/// are separate PNG files in `pictures_dir` (relative to the Markdown file); they are returned
/// as `(file name, bytes)` for the caller to write.
pub fn generate_inspection_markdown(
    header: &ReportHeader,
    entries: &[ReportEntry<'_>],
    opts: &ExportOptions,
    pictures_dir: &str,
) -> Result<(String, Vec<ReportPicture>), ExportError> {
    let unit = opts.unit;
    let title = if header.title.trim().is_empty() {
        "Thermal inspection"
    } else {
        header.title.trim()
    };
    let columns = summary_columns(entries);

    let mut md = format!("# {}\n\n*Thermal inspection report*\n\n", title.trim());
    let facts: Vec<(&str, &String)> = [
        ("Site", &header.site),
        ("Inspected by", &header.inspector),
        ("Date", &header.date),
        ("Camera", &header.camera),
    ]
    .into_iter()
    .filter(|(_, v)| !v.trim().is_empty())
    .collect();
    if !facts.is_empty() {
        md.push_str("| | |\n|---|---|\n");
        for (k, v) in facts {
            let _ = writeln!(md, "| {k} | {} |", md_cell(v));
        }
        md.push('\n');
    }
    if !header.notes.trim().is_empty() {
        let _ = write!(md, "{}\n\n", header.notes.trim());
    }

    if entries.len() > 1 || !columns.is_empty() {
        md.push_str("| Capture | Hottest | Coldest |");
        for c in &columns {
            let _ = write!(md, " {} |", md_cell(c));
        }
        md.push_str("\n|---|---:|---:|");
        md.push_str(&"---:|".repeat(columns.len()));
        md.push('\n');
        for e in entries {
            let (lo, hi) = extremes(e.pixels);
            let _ = write!(
                md,
                "| {} | {} | {} |",
                md_cell(e.name),
                unit.format(raw_to_object_c(hi, e.rad), 1),
                unit.format(raw_to_object_c(lo, e.rad), 1)
            );
            for c in &columns {
                let v = e
                    .rois
                    .iter()
                    .find(|r| &r.label == c)
                    .and_then(|r| row_value(r, e.pixels, e.width, e.height, e.rad));
                let _ = write!(md, " {} |", v.map_or("–".into(), |v| unit.format(v, 1)));
            }
            md.push('\n');
        }
        md.push('\n');
    }

    let mut pictures = Vec::with_capacity(entries.len());
    for (i, e) in entries.iter().enumerate() {
        let (w, h, rgb) = render_export_canvas(
            e.pixels, e.width, e.height, e.min_raw, e.max_raw, e.palette, e.rad, e.pipeline,
            e.rois, opts,
        );
        let file = format!("{:02} {}.png", i + 1, file_safe_name(e.name));
        let _ = write!(
            md,
            "## {} · {}\n\n![{}](<{}/{}>)\n\n",
            i + 1,
            e.name.trim(),
            md_cell(e.name),
            pictures_dir,
            file
        );
        pictures.push((file, encode_png(w, h, &rgb)?));
        let mut meta = Vec::new();
        if !e.taken.is_empty() {
            meta.push(e.taken.to_string());
        }
        meta.push(e.palette.label.clone());
        meta.push(format!("ε {:.2}", e.rad.emissivity));
        meta.push(format!(
            "reflected {}",
            unit.format(e.rad.reflected_temp_c, 1)
        ));
        let _ = write!(md, "{}\n\n", meta.join(" · "));
        if !e.rois.is_empty() {
            md.push_str("| Region | Min | Avg | Max | σ | ε |\n|---|---:|---:|---:|---:|---:|\n");
            for r in e.rois {
                let s = evaluate_roi(r, e.pixels, e.width, e.height, e.rad);
                let _ = writeln!(
                    md,
                    "| {} | {} | {} | {} | {:.2} | {:.2} |",
                    md_cell(&r.label),
                    unit.format(s.min_c, 1),
                    unit.format(s.mean_c, 1),
                    unit.format(s.max_c, 1),
                    s.std_dev_c,
                    s.effective_emissivity
                );
            }
            md.push('\n');
        }
        if !e.notes.trim().is_empty() {
            let _ = write!(md, "{}\n\n", e.notes.trim());
        }
    }
    Ok((md, pictures))
}

/// Summary columns: every region name, in the order first seen.
fn summary_columns(entries: &[ReportEntry<'_>]) -> Vec<String> {
    let mut columns: Vec<String> = Vec::new();
    for e in entries {
        for r in e.rois {
            if !columns.contains(&r.label) {
                columns.push(r.label.clone());
            }
        }
    }
    columns
}

/// The coldest and hottest raw values.
fn extremes(pixels: &[u16]) -> (u16, u16) {
    pixels
        .iter()
        .fold((u16::MAX, 0u16), |(a, b), &p| (a.min(p), b.max(p)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::export::ExportResolution;
    use crate::palettes::builtin_palettes;
    use crate::radiometry::TempUnit;

    fn frame(base: u16) -> Vec<u16> {
        (0..160u32 * 120)
            .map(|i| base + (i % 160) as u16 * 10)
            .collect()
    }

    #[test]
    fn report_has_header_summary_and_one_block_per_capture() {
        let palettes = builtin_palettes();
        let palette = &palettes[0];
        let pipeline = DisplayPipeline::default();
        let rad = RadiometryParams::default();
        let a = frame(29_000);
        let b = frame(30_000);
        let rois = vec![Roi {
            id: "b1".into(),
            label: "Box <1>".into(),
            geometry: RoiGeometry::Box {
                x: 10,
                y: 10,
                w: 20,
                h: 20,
            },
            emissivity_override: None,
            reflected_temp_override_c: None,
            visible: true,
        }];
        let entry = |name: &'static str, px: &'static [u16]| ReportEntry {
            name,
            taken: "25 Nov 2026 · 10:28:47",
            notes: "",
            pixels: px,
            width: 160,
            height: 120,
            min_raw: 29_000,
            max_raw: 32_000,
            palette,
            rad,
            pipeline: &pipeline,
            rois: &rois,
        };
        let a: &'static [u16] = Box::leak(a.into_boxed_slice());
        let b: &'static [u16] = Box::leak(b.into_boxed_slice());
        let header = ReportHeader {
            title: "Windows & roof".into(),
            site: "12 Elm Road".into(),
            inspector: "M. R.".into(),
            date: "5 Dec 2026".into(),
            camera: String::new(),
            notes: "Outside 2 °C".into(),
        };
        let opts = ExportOptions {
            resolution: ExportResolution::Custom {
                width: 320,
                height: 240,
            },
            show_colorbar: false,
            show_hud: false,
            unit: TempUnit::Celsius,
            jpeg_quality: 90,
            ..ExportOptions::default()
        };
        let html =
            generate_inspection_report(&header, &[entry("House", a), entry("Solar", b)], &opts)
                .unwrap();
        assert!(html.contains("<h1>Windows &amp; roof</h1>"));
        assert!(html.contains("<dd>12 Elm Road</dd>"));
        assert!(
            !html.contains("<dt>Camera</dt>"),
            "empty fields are left out"
        );
        assert!(
            html.contains("<th>Box &lt;1&gt;</th>"),
            "region names are escaped"
        );
        assert_eq!(html.matches("<section>").count(), 2);
        assert_eq!(html.matches("data:image/png;base64,").count(), 2);
        assert!(html.contains("<h2>2 · Solar</h2>"));
        assert!(html.contains("Outside 2 °C"));
    }

    #[test]
    fn an_empty_title_reads_thermal_inspection() {
        let palettes = builtin_palettes();
        let opts = ExportOptions {
            resolution: ExportResolution::Custom {
                width: 160,
                height: 120,
            },
            show_colorbar: false,
            show_hud: false,
            unit: TempUnit::Celsius,
            jpeg_quality: 90,
            ..ExportOptions::default()
        };
        let px = frame(29_000);
        let pipeline = DisplayPipeline::default();
        let e = ReportEntry {
            name: "One",
            taken: "",
            notes: "",
            pixels: &px,
            width: 160,
            height: 120,
            min_raw: 29_000,
            max_raw: 31_000,
            palette: &palettes[0],
            rad: RadiometryParams::default(),
            pipeline: &pipeline,
            rois: &[],
        };
        let html = generate_inspection_report(&ReportHeader::default(), &[e], &opts).unwrap();
        assert!(html.contains("<h1>Thermal inspection</h1>"));
        assert!(
            !html.contains("<table>"),
            "one capture without regions needs no tables"
        );
    }

    #[test]
    fn markdown_has_the_same_header_summary_and_blocks_with_pictures_beside_it() {
        let palettes = builtin_palettes();
        let pipeline = DisplayPipeline::default();
        let rois = vec![Roi {
            id: "s1".into(),
            label: "Spot | 1".into(),
            geometry: RoiGeometry::Spot {
                x: 40,
                y: 40,
                kernel: 1,
                show_raw: false,
            },
            emissivity_override: None,
            reflected_temp_override_c: None,
            visible: true,
        }];
        let a = frame(29_000);
        let b = frame(30_000);
        fn entry<'a>(
            name: &'a str,
            px: &'a [u16],
            palette: &'a Palette,
            pipeline: &'a DisplayPipeline,
        ) -> ReportEntry<'a> {
            ReportEntry {
                name,
                taken: "",
                notes: "",
                pixels: px,
                width: 160,
                height: 120,
                min_raw: 29_000,
                max_raw: 32_000,
                palette,
                rad: RadiometryParams::default(),
                pipeline,
                rois: &[],
            }
        }
        let mut first = entry("House: east", &a, &palettes[0], &pipeline);
        first.rois = &rois;
        first.notes = "Draught at the frame";
        let second = entry("Solar", &b, &palettes[0], &pipeline);
        let header = ReportHeader {
            title: "Windows".into(),
            site: "12 Elm Road".into(),
            inspector: "M. R.".into(),
            date: "5 Dec 2026".into(),
            camera: "DIY-Thermocam".into(),
            notes: "Outside 2 °C".into(),
        };
        let opts = ExportOptions {
            resolution: ExportResolution::Custom {
                width: 160,
                height: 120,
            },
            show_colorbar: false,
            show_hud: false,
            unit: TempUnit::Celsius,
            jpeg_quality: 90,
            ..ExportOptions::default()
        };
        let (md, pictures) =
            generate_inspection_markdown(&header, &[first, second], &opts, "Windows pictures")
                .unwrap();
        assert!(md.starts_with("# Windows\n"));
        assert!(md.contains("| Site | 12 Elm Road |"));
        assert!(md.contains("| Capture | Hottest | Coldest | Spot \\| 1 |"));
        assert!(
            md.contains("| Solar |") && md.contains(" – |"),
            "a missing region reads –"
        );
        assert!(md.contains("## 1 · House: east"));
        assert!(md.contains("![House: east](<Windows pictures/01 House- east.png>)"));
        assert!(md.contains("## 2 · Solar"));
        assert!(md.contains("Draught at the frame"));
        assert_eq!(pictures.len(), 2);
        assert_eq!(pictures[1].0, "02 Solar.png");
        assert!(pictures[0].1.starts_with(&[0x89, b'P', b'N', b'G']));
    }

    #[test]
    fn file_safe_names_keep_words_and_drop_separators() {
        assert_eq!(file_safe_name("PCB load"), "PCB load");
        assert_eq!(file_safe_name("a/b\\c:d?"), "a-b-c-d-");
        assert_eq!(file_safe_name("  ..  "), "Capture");
    }
}
