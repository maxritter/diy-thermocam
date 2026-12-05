import { describe, expect, test } from "bun:test";
import { generateDemoFrame } from "@/lib/thermal";
import type { Roi } from "@/lib/types";
import { batchPlan, exportFolderName, fileSafeName, summaryCsv } from "./batchExport";

const NOW = new Date(2026, 11, 5, 10, 20, 14);

describe("the batch export plan", () => {
  test("one kind: the files sit in one new folder, named after the captures", () => {
    const plan = batchPlan({
      kinds: ["pictures"],
      names: ["House east side", "25 Nov 2026 · 10:20:14", "PCB load"],
      parent: "/Users/me/Desktop",
      pictureFormat: "jpg",
      reportFormat: "html",
      reportTitle: "",
      now: NOW,
    });
    expect(plan.folder).toBe("/Users/me/Desktop/Thermocam export 2026-12-05 10.20.14");
    expect(plan.files.map((f) => f.path)).toEqual([
      `${plan.folder}/House east side.jpg`,
      `${plan.folder}/25 Nov 2026 · 10-20-14.jpg`,
      `${plan.folder}/PCB load.jpg`,
    ]);
    expect([plan.summary, plan.report]).toEqual([null, null]);
  });

  test("several kinds: each kind of per-capture file gets its own sub-folder", () => {
    const plan = batchPlan({
      kinds: ["report", "tiff", "pictures", "temperatures", "summary"],
      names: ["Roof", "Roof"],
      parent: "/Users/me/Desktop/",
      pictureFormat: "png",
      reportFormat: "md",
      reportTitle: "Windows / roof",
      now: NOW,
    });
    const f = plan.folder;
    expect(plan.files.map((x) => [x.kind, x.capture, x.path])).toEqual([
      ["pictures", 0, `${f}/Pictures/Roof.png`],
      ["pictures", 1, `${f}/Pictures/Roof 2.png`],
      ["temperatures", 0, `${f}/Temperatures/Roof.csv`],
      ["temperatures", 1, `${f}/Temperatures/Roof 2.csv`],
      ["tiff", 0, `${f}/TIFF/Roof.tiff`],
      ["tiff", 1, `${f}/TIFF/Roof 2.tiff`],
    ]);
    expect(plan.summary).toBe(`${f}/Summary.csv`);
    expect(plan.report).toBe(`${f}/Windows - roof.md`);
  });

  test("a report without a title is Thermal inspection; Windows folders keep backslashes", () => {
    const plan = batchPlan({
      kinds: ["report"],
      names: ["A"],
      parent: "C:\\Users\\me\\Desktop",
      pictureFormat: "png",
      reportFormat: "html",
      reportTitle: "  ",
      now: NOW,
    });
    expect(plan.report).toBe(
      "C:\\Users\\me\\Desktop\\Thermocam export 2026-12-05 10.20.14\\Thermal inspection.html",
    );
    expect(plan.files).toEqual([]);
  });

  test("file-safe names and the folder name", () => {
    expect(fileSafeName(' a:b*c?"d<e>f|g ')).toBe("a-b-c--d-e-f-g");
    expect(fileSafeName("...")).toBe("Capture");
    expect(exportFolderName(NOW)).toBe("Thermocam export 2026-12-05 10.20.14");
  });
});

describe("the summary table", () => {
  test("a row for the whole image, then one per region, in the chosen unit", () => {
    const frame = generateDemoFrame(3);
    const rad = { cal_offset: -273.15, cal_slope: 0.01, emissivity: 0.95, reflected_temp_c: 22 };
    const box: Roi = {
      id: "b1",
      label: "Box, 1",
      geometry: { kind: "box", x: 10, y: 10, w: 20, h: 20 },
      emissivity_override: null,
      reflected_temp_override_c: null,
      visible: true,
    };
    const csv = summaryCsv(
      [
        { name: "House", file: "20261125102014.DAT", taken: "25 Nov", frame, rad, rois: [box] },
        { name: "PCB", file: "20261125104107.DAT", taken: "", frame, rad, rois: [] },
      ],
      "fahrenheit",
    );
    const lines = csv.trim().split("\n");
    expect(lines[0]).toBe("capture,file,taken,region,min °F,avg °F,max °F");
    expect(lines).toHaveLength(4);
    expect(lines[1].startsWith("House,20261125102014.DAT,25 Nov,Whole image,")).toBe(true);
    expect(lines[2].startsWith('House,20261125102014.DAT,25 Nov,"Box, 1",')).toBe(true);
    expect(lines[3].startsWith("PCB,20261125104107.DAT,,Whole image,")).toBe(true);
    const [min, avg, max] = lines[1].split(",").slice(4).map(Number);
    expect(min).toBeLessThanOrEqual(avg);
    expect(avg).toBeLessThanOrEqual(max);
  });
});
