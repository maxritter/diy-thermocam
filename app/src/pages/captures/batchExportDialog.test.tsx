import { beforeEach, describe, expect, mock, test } from "bun:test";
import { waitFor, within } from "@testing-library/react";
import type { ExportSource } from "@/app/ExportDialog";
import { createToastStore, Toasts } from "@/app/Toasts";
import type { CaptureItem, ThermoSidecar } from "@/lib/api/captures";
import { DEFAULT_PALETTES } from "@/lib/palettes";
import { generateDemoFrame } from "@/lib/thermal";
import type { DisplayPipeline, ReportRequest, Roi } from "@/lib/types";
import { renderApp } from "@/test/render";
import { type BatchExportApi, BatchExportDialog, resetBatchChoices } from "./BatchExportDialog";
import type { LibraryEntry } from "./Library";

function item(name: string, kind: CaptureItem["kind"] = "snapshot"): CaptureItem {
  const path = `/Users/me/Pictures/Thermocam/${name}`;
  return {
    id: `local:${path}`,
    ref: { kind: "local", path },
    where: "computer",
    fileName: name,
    kind,
    size: null,
    frames: null,
    mtimeMs: null,
  };
}

function entry(title: string, name: string, kind: CaptureItem["kind"] = "snapshot"): LibraryEntry {
  return { item: item(name, kind), title, meta: "", taken: null, other: false };
}

const ENTRIES = [
  entry("House east side", "20261125102847.DAT"),
  entry("Solar", "20261125102014.DAT"),
  entry("Video", "20261126101500", "recording"),
  entry("PCB load", "20261125104107.DAT"),
];

const box = (label: string): Roi => ({
  id: label,
  label,
  geometry: { kind: "box", x: 10, y: 10, w: 20, h: 20 },
  emissivity_override: null,
  reflected_temp_override_c: null,
  visible: true,
});

const PIPELINE = {
  filter: "none",
  upscaler: "edge_preserve",
  sharpen_amount: 0.45,
  rotate_180: false,
  flip_horizontal: true,
  histogram_eq: false,
  isotherm: { mode: "off", low_c: 40, high_c: 60, color: [0, 230, 160] },
  quarter_turns: 1,
} as unknown as DisplayPipeline;

const LIVE: ExportSource = {
  frame: null,
  palette: DEFAULT_PALETTES[1],
  range: { mode: "auto" },
  rad: { cal_offset: -273.15, cal_slope: 0.01, emissivity: 0.95, reflected_temp_c: 22 },
  pipeline: PIPELINE,
  rois: [box("Box 1"), box("Spot 1")],
  unit: "celsius",
};

const SIDECAR: ThermoSidecar = {
  schema_version: 2,
  palette_id: "ironblack",
  range: { mode: "auto", min_c: null, max_c: null },
  material: { emissivity: 0.9, reflected_c: 18 },
  sensor_material: null,
  regions: [
    { id: "own", name: "Own box", geometry: box("x").geometry, material: null, visible: true },
  ],
  notes: { name: "House east side", text: "Draught" },
};

function setup(over: Partial<BatchExportApi> = {}) {
  const api: BatchExportApi = {
    pickFolder: mock(async () => "/Users/me/Desktop"),
    loadFirstFrame: mock(async (it: CaptureItem) => {
      if (it.fileName.startsWith("20261125102014")) throw { kind: "bad_file", detail: "bad" };
      return generateDemoFrame(4);
    }),
    sidecarLoad: mock(async (ref) => ({
      sidecar: ref.kind === "local" && ref.path.endsWith("102847.DAT") ? SIDECAR : null,
      quarantined: null,
    })),
    exportMedia: mock(async (req: Record<string, unknown>) => String(req.output_path)),
    exportReport: mock(async (req: ReportRequest) => String(req.output_path)),
    saveFile: mock(async (_n: string, _d: Uint8Array, _m: string, p: string) => p),
    reveal: mock(async () => {}),
    openReport: mock(async () => {}),
    ...over,
  };
  const toasts = createToastStore();
  const onOpenChange = mock((_o: boolean) => {});
  const onReportHeaderChange = mock((_h: unknown) => {});
  const view = renderApp(
    <>
      <BatchExportDialog
        open
        onOpenChange={onOpenChange}
        entries={ENTRIES}
        pictures={new Map()}
        api={api}
        live={() => LIVE}
        reportHeader={{ title: "Windows", site: "12 Elm Road", inspector: "M. R." }}
        onReportHeaderChange={onReportHeaderChange}
        toasts={toasts}
        platform="mac"
        locale="en-GB"
        now={() => new Date(2026, 11, 5, 10, 20, 14)}
      />
      <Toasts store={toasts} />
    </>,
  );
  return { ...view, api, toasts, onOpenChange, onReportHeaderChange };
}

beforeEach(() => resetBatchChoices());

const FOLDER = "/Users/me/Desktop/Thermocam export 2026-12-05 10.20.14";

describe("Export several captures", () => {
  test("lists the captures, skips recordings, and shows Report only while its tile is on", async () => {
    const { findByRole, user } = setup();
    const dialog = await findByRole("dialog", { name: "Export 3 captures" });
    const thumbs = within(dialog).getByRole("list", { name: "The captures" });
    expect(
      within(thumbs)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["House east side", "Solar", "PCB load"]);
    expect(within(dialog).getByText("1 recording skipped").title).toBe(
      "Export recordings from their player",
    );
    expect(within(dialog).queryByRole("group", { name: "Report" })).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Report" }));
    const report = within(dialog).getByRole("group", { name: "Report" });
    expect((within(report).getByLabelText("Title") as HTMLInputElement).value).toBe("Windows");
    expect((within(report).getByLabelText("Site") as HTMLInputElement).value).toBe("12 Elm Road");
    await user.click(within(dialog).getByRole("button", { name: "Report" }));
    expect(within(dialog).queryByRole("group", { name: "Report" })).toBeNull();
    const live = within(dialog).getByRole("button", { name: "Live’s · 2" });
    expect(live.title).toBe("Box 1 and Spot 1 from Live, on every capture");
  });

  test("exports every kind into one new folder, skips the unreadable capture and names it", async () => {
    const { findByRole, user, api, onReportHeaderChange, findByText } = setup();
    const dialog = await findByRole("dialog", { name: "Export 3 captures" });
    for (const name of ["Temperatures", "TIFF", "Report"]) {
      await user.click(within(dialog).getByRole("button", { name }));
    }
    await user.click(within(dialog).getByRole("button", { name: "JPEG" }));
    await user.click(within(dialog).getByRole("button", { name: "4K" }));
    await user.click(within(dialog).getByRole("button", { name: "Temperature scale" }));
    await user.type(within(dialog).getByLabelText("Notes"), "Outside 2 °C");
    await user.click(within(dialog).getByRole("button", { name: "Export…" }));

    const msg = (await findByText(/^Exported 2 captures/)).closest("[role=status]") as HTMLElement;
    expect(msg.textContent).toContain("Couldn’t read Solar");

    const media = (api.exportMedia as ReturnType<typeof mock>).mock.calls.map(
      (c) => c[0] as Record<string, unknown>,
    );
    expect(media.map((r) => r.output_path)).toEqual([
      `${FOLDER}/Pictures/House east side.jpg`,
      `${FOLDER}/Temperatures/House east side.csv`,
      `${FOLDER}/TIFF/House east side.tiff`,
      `${FOLDER}/Pictures/PCB load.jpg`,
      `${FOLDER}/Temperatures/PCB load.csv`,
      `${FOLDER}/TIFF/PCB load.tiff`,
    ]);
    const pic = media[0];
    expect([pic.kind, pic.resolution, pic.show_colorbar, pic.show_hud]).toEqual([
      "jpg",
      "uhd4k",
      false,
      true,
    ]);
    // Live's display (palette and turn), the capture's own material and regions.
    expect(pic.palette_id).toBe(DEFAULT_PALETTES[1].id);
    expect(pic.pipeline).toEqual(PIPELINE);
    expect((pic.rad as { emissivity: number }).emissivity).toBe(0.9);
    expect((pic.rois as Roi[]).map((r) => r.label)).toEqual(["Own box"]);

    const [name, , mime, path] = (api.saveFile as ReturnType<typeof mock>).mock.calls[0];
    expect([name, mime, path]).toEqual(["Summary.csv", "text/csv", `${FOLDER}/Summary.csv`]);

    const report = (api.exportReport as ReturnType<typeof mock>).mock.calls[0][0] as ReportRequest;
    expect(report.output_path).toBe(`${FOLDER}/Windows.html`);
    expect(report.header).toEqual({
      title: "Windows",
      site: "12 Elm Road",
      inspector: "M. R.",
      date: "5 Dec 2026",
      camera: "DIY-Thermocam",
      notes: "Outside 2 °C",
    });
    expect(report.captures.map((c) => [c.name, c.notes])).toEqual([
      ["House east side", "Draught"],
      ["PCB load", ""],
    ]);
    expect(onReportHeaderChange).toHaveBeenCalledWith({
      title: "Windows",
      site: "12 Elm Road",
      inspector: "M. R.",
    });

    await user.click(within(msg).getByRole("button", { name: "Open report", hidden: true }));
    expect(api.openReport).toHaveBeenCalledWith(`${FOLDER}/Windows.html`);
  });

  test("Live's regions are measured on every capture", async () => {
    const { findByRole, user, api, findByText } = setup();
    const dialog = await findByRole("dialog", { name: "Export 3 captures" });
    await user.click(within(dialog).getByRole("button", { name: "Live’s · 2" }));
    await user.click(within(dialog).getByRole("button", { name: "Summary" }));
    await user.click(within(dialog).getByRole("button", { name: "Export…" }));
    const msg = (await findByText(/^Exported 2 captures/)).closest("[role=status]") as HTMLElement;
    const media = (api.exportMedia as ReturnType<typeof mock>).mock.calls.map(
      (c) => c[0] as Record<string, unknown>,
    );
    // Pictures alone: no sub-folder.
    expect(media.map((r) => r.output_path)).toEqual([
      `${FOLDER}/House east side.png`,
      `${FOLDER}/PCB load.png`,
    ]);
    for (const r of media) {
      expect((r.rois as Roi[]).map((x) => x.label)).toEqual(["Box 1", "Spot 1"]);
    }
    await user.click(within(msg).getByRole("button", { name: "Show in Finder", hidden: true }));
    expect(api.reveal).toHaveBeenCalledWith(FOLDER);
    expect(within(msg).queryByRole("button", { name: "Open report", hidden: true })).toBeNull();
  });

  test("a summary that cannot be saved still writes the report, and names the summary", async () => {
    const { findByRole, user, api, findByText } = setup({
      saveFile: mock(async () => {
        throw { kind: "io", detail: "Summary.csv is open in another app" };
      }),
    });
    const dialog = await findByRole("dialog", { name: "Export 3 captures" });
    await user.click(within(dialog).getByRole("button", { name: "Report" }));
    await user.click(within(dialog).getByRole("button", { name: "Export…" }));
    const msg = (await findByText(/^Exported 2 captures/)).closest("[role=status]") as HTMLElement;
    expect(msg.textContent).toContain("Couldn’t read Solar, the summary");
    expect(msg.textContent).not.toContain("the report");
    expect(api.exportReport).toHaveBeenCalledTimes(1);
    expect(within(msg).getByRole("button", { name: "Open report", hidden: true })).toBeTruthy();
  });

  test("a cancelled folder choice exports nothing", async () => {
    const { findByRole, user, api, onOpenChange } = setup({ pickFolder: mock(async () => null) });
    const dialog = await findByRole("dialog", { name: "Export 3 captures" });
    await user.click(within(dialog).getByRole("button", { name: "Export…" }));
    await waitFor(() => expect(api.pickFolder).toHaveBeenCalledTimes(1));
    expect(api.exportMedia).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});
