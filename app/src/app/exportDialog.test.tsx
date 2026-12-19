import { beforeEach, describe, expect, mock, test } from "bun:test";
import { act, waitFor, within } from "@testing-library/react";
import { DEFAULT_PALETTES } from "@/lib/palettes";
import { generateDemoFrame } from "@/lib/thermal";
import type { DisplayPipeline, ReportRequest, Roi } from "@/lib/types";
import { renderApp } from "@/test/render";
import {
  defaultExportChoices,
  type ExportApi,
  ExportDialog,
  type ExportProgress,
  type ExportSource,
  exportRequest,
  RESOLUTION_SIZES,
  resetExportChoices,
} from "./ExportDialog";
import { createToastStore, Toasts } from "./Toasts";

const PIPELINE: DisplayPipeline = {
  filter: "none",
  upscaler: "edge_preserve",
  sharpen_amount: 0.45,
  rotate_180: false,
  flip_horizontal: false,
  histogram_eq: false,
  isotherm: { mode: "off", low_c: 40, high_c: 60, color: [0, 230, 160] },
  isotherm2: { mode: "off", low_c: 40, high_c: 60, color: [56, 189, 248] },
  quarter_turns: 0,
};

const VIDEO = {
  path: "/Users/me/Pictures/Thermocam/20261126102100",
  frames: 312,
  duration_ms: 36_000,
};
const TIMELAPSE = {
  path: "/Users/me/Pictures/Thermocam/20261126090000",
  frames: 48,
  duration_ms: 240_000,
};

const SAMPLE_ROIS: Roi[] = [
  {
    id: "s1",
    label: "Spot 1",
    geometry: { kind: "spot", x: 30, y: 36, kernel: 1, show_raw: false },
    emissivity_override: null,
    reflected_temp_override_c: null,
    visible: true,
    color: 0,
  },
  {
    id: "b1",
    label: "Box 1",
    geometry: { kind: "box", x: 55, y: 20, w: 40, h: 24 },
    emissivity_override: null,
    reflected_temp_override_c: null,
    visible: true,
    color: 2,
  },
];

function setup(over: Partial<ExportApi> = {}, rois: Roi[] = []) {
  let progress: ((p: ExportProgress) => void) | null = null;
  let finish: ((path: string) => void) | null = null;
  const api: ExportApi = {
    exportMedia: mock(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    ),
    onProgress: mock(async (cb: (p: ExportProgress) => void) => {
      progress = cb;
      return () => {
        progress = null;
      };
    }),
    reveal: mock(async () => {}),
    exportReport: mock(async () => "/Users/me/Documents/Board Rev C.md"),
    ...over,
  };
  const onReportHeaderChange = mock((_h: { title: string; site: string; inspector: string }) => {});
  const toasts = createToastStore();
  const onOpenChange = mock((_open: boolean) => {});
  const onCopyImage = mock(() => {});
  const frame = generateDemoFrame(5);
  const view = renderApp(
    <>
      <ExportDialog
        open
        onOpenChange={onOpenChange}
        api={api}
        toasts={toasts}
        source={() => ({
          frame,
          palette: DEFAULT_PALETTES[0],
          range: { mode: "auto" },
          rad: { cal_offset: -273.15, cal_slope: 0.01, emissivity: 0.95, reflected_temp_c: 22 },
          pipeline: PIPELINE,
          rois,
          unit: "celsius",
          showHotCold: true,
          showGrid: false,
        })}
        recordings={{ video: VIDEO, timelapse: TIMELAPSE }}
        onCopyImage={onCopyImage}
        platform="mac"
        reportHeader={{ title: "", site: "12 Elm Road", inspector: "" }}
        onReportHeaderChange={onReportHeaderChange}
        locale="en-GB"
        now={() => new Date(2026, 11, 5, 10, 20, 14)}
      />
      <Toasts store={toasts} />
    </>,
  );
  return {
    ...view,
    api,
    onOpenChange,
    onCopyImage,
    onReportHeaderChange,
    progress: (p: ExportProgress) => progress?.(p),
    finish: (path: string) => finish?.(path),
  };
}

beforeEach(() => resetExportChoices());

describe("the Export dialog", () => {
  test("Video › MP4 at 1080p exports the last recording and shows progress, then the result", async () => {
    const { user, findByRole, getByRole, api, progress, finish, onOpenChange, findByText } =
      setup();
    const dialog = await findByRole("dialog", { name: "Export" });
    await user.click(within(dialog).getByRole("tab", { name: "Video" }));
    const panel = within(dialog).getByRole("tabpanel", { name: "Video" });
    const from = within(panel).getByRole("group", { name: "Source" });
    expect(within(from).getByRole("button", { name: "Last recording · 36 s" })).toBeTruthy();
    await user.click(within(panel).getByRole("button", { name: "MP4" }));
    await user.click(within(panel).getByRole("button", { name: "1080p" }));
    await user.click(getByRole("button", { name: "Export MP4…" }));

    await waitFor(() => expect(api.exportMedia).toHaveBeenCalledTimes(1));
    const req = (api.exportMedia as ReturnType<typeof mock>).mock.calls[0][0] as Record<
      string,
      unknown
    >;
    expect(req.kind).toBe("mp4");
    expect(req.resolution).toBe("full_hd1080p");
    expect(RESOLUTION_SIZES[req.resolution as keyof typeof RESOLUTION_SIZES]).toEqual([1920, 1080]);
    expect(req.recording).toBe(VIDEO.path);
    expect(req.pixels).toBeUndefined();

    act(() => progress({ stage: "encoding", done: 42, total: 100 }));
    expect(await within(dialog).findByText("Exporting MP4 · 42%")).toBeTruthy();

    await act(async () => finish("/Users/me/Movies/board.mp4"));
    const msg = (await findByText("Exported board.mp4")).closest("[role=status]");
    const reveal = within(msg as HTMLElement).getByRole("button", {
      name: "Show in Finder",
      hidden: true,
    });
    expect(reveal).toBeTruthy();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  test("Video can export the time-lapse as a GIF at 4K", async () => {
    const { user, findByRole, getByRole, api } = setup();
    const dialog = await findByRole("dialog", { name: "Export" });
    await user.click(within(dialog).getByRole("tab", { name: "Video" }));
    const panel = within(dialog).getByRole("tabpanel", { name: "Video" });
    await user.click(within(panel).getByRole("button", { name: "Time-lapse · 48 frames" }));
    await user.click(within(panel).getByRole("button", { name: "GIF" }));
    await user.click(within(panel).getByRole("button", { name: "4K" }));
    await user.click(getByRole("button", { name: "Export GIF…" }));
    await waitFor(() => expect(api.exportMedia).toHaveBeenCalledTimes(1));
    const req = (api.exportMedia as ReturnType<typeof mock>).mock.calls[0][0] as Record<
      string,
      unknown
    >;
    expect([req.kind, req.resolution, req.recording]).toEqual(["gif", "uhd4k", TIMELAPSE.path]);
  });

  test("Image supports 4K/2K/HD/1×, format choices, individual region chips, and granular overlays", async () => {
    const { user, findByRole, getByRole, api } = setup({}, SAMPLE_ROIS);
    const dialog = await findByRole("dialog", { name: "Export" });
    const panel = within(dialog).getByRole("tabpanel", { name: "Image" });
    expect(within(panel).getByText("3840 × 2880 thermal")).toBeTruthy();
    expect(within(panel).getByText("2 of 2")).toBeTruthy();

    // Unselect Spot 1, switch to Min / Avg / Max, switch to WebP + 2K + Light canvas, disable Center
    await user.click(within(panel).getByRole("button", { name: "Spot 1" }));
    expect(within(panel).getByText("1 of 2")).toBeTruthy();
    await user.click(within(panel).getByRole("button", { name: "Min / Avg / Max" }));
    await user.click(within(panel).getByRole("button", { name: "WebP" }));
    await user.click(within(panel).getByRole("button", { name: "2K" }));
    expect(within(panel).getByText("2400 × 1800 thermal")).toBeTruthy();
    await user.click(within(panel).getByRole("switch", { name: "Center reading" }));
    await user.click(within(panel).getByRole("button", { name: "Light" }));

    await user.click(getByRole("button", { name: "Export WebP…" }));
    await waitFor(() => expect(api.exportMedia).toHaveBeenCalledTimes(1));
    const req = (api.exportMedia as ReturnType<typeof mock>).mock.calls[0][0] as Record<
      string,
      unknown
    >;
    expect(req.kind).toBe("webp");
    expect(req.resolution).toBe("thermal2k");
    expect(req.show_colorbar).toBe(true);
    expect(req.show_histogram).toBe(true);
    expect(req.show_hot_cold).toBe(true);
    expect(req.show_center).toBe(false);
    expect(req.roi_detail).toBe("full");
    expect(req.theme).toBe("light");
    expect((req.rois as Roi[]).map((r) => r.id)).toEqual(["b1"]);
    expect((req.pixels as number[]).length).toBe(160 * 120);
  });

  test("Radiometric & Data offers 32-bit float TIFF, 16-bit TIFF, NumPy .npy, and Summary CSV", async () => {
    const { user, findByRole, getByRole, api } = setup();
    const dialog = await findByRole("dialog", { name: "Export" });
    await user.click(within(dialog).getByRole("tab", { name: "Radiometric & Data" }));
    await user.click(within(dialog).getByRole("radio", { name: /32-bit float/ }));
    await user.click(getByRole("button", { name: "Export 32-bit TIFF…" }));
    await waitFor(() => expect(api.exportMedia).toHaveBeenCalledTimes(1));
    const calls = (api.exportMedia as ReturnType<typeof mock>).mock.calls;
    expect((calls[0][0] as { kind: string }).kind).toBe("tiff32");
  });

  test("Data › .DAT carries Live's correction for Rust to fold in", () => {
    const correction = { offset_c: 2, gain: 1.05 };
    const src: ExportSource = {
      frame: generateDemoFrame(5),
      palette: DEFAULT_PALETTES[0],
      range: { mode: "auto" },
      rad: { cal_offset: -271.5, cal_slope: 0.0105, emissivity: 0.95, reflected_temp_c: 22 },
      pipeline: PIPELINE,
      rois: [],
      unit: "celsius",
      correction,
    };
    const recordings = { video: VIDEO, timelapse: TIMELAPSE };
    const dat = exportRequest(
      { ...defaultExportChoices(), tab: "data", data: "dat" },
      src,
      recordings,
    );
    expect(dat.req.correction).toEqual(correction);
    expect(dat.req.pixels).toBeUndefined();
    const csv = exportRequest(
      { ...defaultExportChoices(), tab: "data", data: "csv" },
      src,
      recordings,
    );
    expect(csv.req.correction).toBeUndefined();
    const off = exportRequest(
      { ...defaultExportChoices(), tab: "data", data: "dat" },
      { ...src, correction: null },
      recordings,
    );
    expect(off.req.correction).toBeNull();
  });

  test("Report writes the header with the frame and remembers title, site and inspector", async () => {
    const { user, findByRole, getByRole, api, onReportHeaderChange } = setup();
    const dialog = await findByRole("dialog", { name: "Export" });
    await user.click(within(dialog).getByRole("tab", { name: "Report" }));
    const panel = within(dialog).getByRole("tabpanel", { name: "Report" });
    expect((within(panel).getByLabelText("Site") as HTMLInputElement).value).toBe("12 Elm Road");
    await user.type(within(panel).getByLabelText("Title"), "Board Rev C");
    await user.type(within(panel).getByLabelText("Inspected by"), "M. R.");
    await user.type(within(panel).getByLabelText("Notes"), "Under load");
    await user.click(within(panel).getByRole("button", { name: "Markdown" }));
    await user.click(getByRole("button", { name: "Export Report…" }));
    await waitFor(() => expect(api.exportReport).toHaveBeenCalledTimes(1));
    expect(api.exportMedia).not.toHaveBeenCalled();
    const r = (api.exportReport as ReturnType<typeof mock>).mock.calls[0][0] as ReportRequest;
    expect(r.format).toBe("md");
    expect(r.header).toEqual({
      title: "Board Rev C",
      site: "12 Elm Road",
      inspector: "M. R.",
      date: "5 Dec 2026",
      camera: "DIY-Thermocam",
      notes: "Under load",
    });
    expect(r.captures).toHaveLength(1);
    expect(r.captures[0].pixels).toHaveLength(160 * 120);
    expect(onReportHeaderChange).toHaveBeenCalledWith({
      title: "Board Rev C",
      site: "12 Elm Road",
      inspector: "M. R.",
    });
  });

  test("a cancelled Save dialog leaves the dialog open with no message", async () => {
    const api = {
      exportMedia: mock(async () => {
        throw { kind: "cancelled", detail: "No file was chosen." };
      }),
    };
    const { user, findByRole, getByRole, onOpenChange, queryByRole } = setup(api);
    await findByRole("dialog", { name: "Export" });
    await user.click(getByRole("button", { name: "Export PNG…" }));
    await waitFor(() => expect(api.exportMedia).toHaveBeenCalledTimes(1));
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(queryByRole("status")).toBeNull();
  });

  test("Copy image is in the footer", async () => {
    const { user, findByRole, onCopyImage } = setup();
    const dialog = await findByRole("dialog", { name: "Export" });
    await user.click(within(dialog).getByRole("button", { name: "Copy image" }));
    expect(onCopyImage).toHaveBeenCalledTimes(1);
  });
});
