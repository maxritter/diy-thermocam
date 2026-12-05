import { describe, expect, mock, spyOn, test } from "bun:test";
import { act, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { createToastStore, Toasts } from "@/app/Toasts";
import { type CaptureItem, capturesApi } from "@/lib/api/captures";
import type { TempCorrection } from "@/lib/correction";
import type { CaptureNaming as CaptureNamingMode } from "@/lib/settings";
import type { RecordingInfo, RenderSpec, SnapshotInfo } from "@/lib/types";
import { renderApp } from "@/test/render";
import { CaptureBar } from "./CaptureBar";
import { type CaptureActions, type CaptureApi, createCaptureActions } from "./captureActions";
import { RecordingBar } from "./RecordingBar";

const SPEC: RenderSpec = { palette_id: "inferno", scale: 4 };
const SAVED: SnapshotInfo = {
  path: "/Users/me/Pictures/Thermocam/20261126102014.DAT",
  png_path: null,
};

function stubApi(over: Partial<CaptureApi> = {}): CaptureApi {
  return {
    snapshot: mock(async () => SAVED),
    renderPng: mock(async () => new ArrayBuffer(8)),
    reveal: mock(async () => {}),
    writeClipboardPng: mock(async () => {}),
    recordStart: mock(async () => ({ path: "/Users/me/Pictures/Thermocam/20261126102100" })),
    recordStop: mock(async () => ({
      path: "/Users/me/Pictures/Thermocam/20261126102100",
      frames: 312,
      duration_ms: 36_000,
      stopped: "user" as const,
      detail: null,
    })),
    recordStatus: mock(async () => null),
    ...over,
  };
}

function setup(api: CaptureApi, opts: { png?: boolean } = {}) {
  const toasts = createToastStore();
  const chooseFolder = mock(() => {});
  const exportVideo = mock((_info: RecordingInfo) => {});
  const actions = createCaptureActions({
    api,
    toasts,
    spec: () => SPEC,
    pngOnSnapshot: () => opts.png ?? false,
    chooseFolder,
    exportVideo,
    sensorMaterial: () => null,
    platform: "mac",
  });
  const view = renderApp(
    <>
      <RecordingBar recorder={actions.recorder} connection="live" streaming fps={8.7} />
      <CaptureBar
        actions={actions}
        streaming
        connection="live"
        panelHidden={false}
        onTogglePause={() => {}}
        onCalibrate={() => {}}
        onExport={() => {}}
        onTogglePanel={() => {}}
      />
      <Toasts store={toasts} />
    </>,
  );
  return { ...view, actions, toasts, chooseFolder, exportVideo };
}

describe("Snapshot", () => {
  test("a folder Studio may not write to says so and offers another folder", async () => {
    // macOS answers a privacy block on Pictures with "Operation not permitted (os error 1)".
    const api = stubApi({
      snapshot: mock(async () => {
        throw { kind: "read_only", detail: "Operation not permitted (os error 1)" };
      }),
    });
    const { user, getByRole, findByRole, chooseFolder } = setup(api);
    await user.click(getByRole("button", { name: "Snapshot" }));
    const alert = await findByRole("alert");
    expect(alert.textContent).toContain("Couldn’t save: Studio can’t write to this folder.");
    expect(alert.textContent).not.toContain("read-only");
    await user.click(within(alert).getByRole("button", { name: "Choose another folder" }));
    expect(chooseFolder).toHaveBeenCalledTimes(1);
  });

  test("a saved snapshot offers Copy image, Save PNG… and Show in Finder", async () => {
    const api = stubApi();
    const { user, getByRole, findByText } = setup(api);
    await user.click(getByRole("button", { name: "Snapshot" }));
    expect(api.snapshot).toHaveBeenCalledWith(null, null, null);
    const msg = (await findByText("Snapshot saved to Captures")).closest("[role=status]");
    if (!(msg instanceof HTMLElement)) throw new Error("no message");
    for (const name of ["Copy image", "Save PNG…", "Show in Finder"]) {
      expect(within(msg).getByRole("button", { name })).toBeTruthy();
    }

    await user.click(within(msg).getByRole("button", { name: "Copy image" }));
    const source = { kind: "local", path: SAVED.path };
    await waitFor(() => expect(api.writeClipboardPng).toHaveBeenCalledTimes(1));
    expect(api.renderPng).toHaveBeenCalledWith(source, SPEC, {});
  });

  test("Save PNG… renders with a Save dialog and Show in Finder reveals the file", async () => {
    const api = stubApi({ renderPng: mock(async () => ({ path: "/tmp/x.png" })) });
    const { user, getByRole, findByText, actions } = setup(api);
    await user.click(getByRole("button", { name: "Snapshot" }));
    let msg = (await findByText("Snapshot saved to Captures")).closest("[role=status]");
    await user.click(within(msg as HTMLElement).getByRole("button", { name: "Save PNG…" }));
    await waitFor(() =>
      expect(api.renderPng).toHaveBeenCalledWith({ kind: "local", path: SAVED.path }, SPEC, {
        dialog: true,
      }),
    );
    await findByText("Exported x.png");

    await act(() => actions.snapshot());
    msg = (await findByText("Snapshot saved to Captures")).closest("[role=status]");
    await user.click(within(msg as HTMLElement).getByRole("button", { name: "Show in Finder" }));
    expect(api.reveal).toHaveBeenCalledWith(SAVED.path);
  });

  test("a saved snapshot's pictures do not apply the correction a second time", async () => {
    // The saved .DAT already holds the correction in its calibration; the live frame does not.
    const api = stubApi();
    const withCorrection: RenderSpec = { ...SPEC, correction: { offset_c: 3, gain: 1.04 } };
    const actions = createCaptureActions({
      api,
      toasts: createToastStore(),
      spec: () => withCorrection,
      pngOnSnapshot: () => false,
      chooseFolder: () => {},
      exportVideo: () => {},
      sensorMaterial: () => null,
      platform: "mac",
    });
    const source = { kind: "local" as const, path: SAVED.path };
    await act(() => actions.copyImage(source));
    expect(api.renderPng).toHaveBeenLastCalledWith(source, SPEC, {});
    await act(() => actions.savePng(source));
    expect(api.renderPng).toHaveBeenLastCalledWith(source, SPEC, { dialog: true });
    await act(() => actions.copyImage());
    expect(api.renderPng).toHaveBeenLastCalledWith("latest", withCorrection, {});
  });

  test("with PNG on every snapshot, the PNG is rendered with the view's spec", async () => {
    const api = stubApi();
    const { user, getByRole } = setup(api, { png: true });
    await user.click(getByRole("button", { name: "Snapshot" }));
    expect(api.snapshot).toHaveBeenCalledWith(SPEC, null, null);
  });
});

describe("Record", () => {
  test("recording shows its bar, waits Pause and Calibrate, and stops with its message", async () => {
    const api = stubApi();
    const { user, getByRole, findByRole, findByText, actions, exportVideo } = setup(api);
    await user.click(getByRole("button", { name: "Record" }));
    expect(api.recordStart).toHaveBeenCalledWith({
      sensorMaterial: null,
      name: null,
      correction: null,
    });
    await findByRole("button", { name: "Stop recording" });
    expect((getByRole("button", { name: "Pause" }) as HTMLButtonElement).disabled).toBe(true);
    expect((getByRole("button", { name: "Calibrate" }) as HTMLButtonElement).disabled).toBe(true);
    expect((getByRole("button", { name: "Export…" }) as HTMLButtonElement).disabled).toBe(true);
    expect((getByRole("button", { name: "Snapshot" }) as HTMLButtonElement).disabled).toBe(false);
    await findByText(/^Recording/);

    await user.click(getByRole("button", { name: "Stop recording" }));
    // Rust sends `recording-stopped` after every stop; the message comes from it.
    const info = await api.recordStop();
    act(() => actions.recorder.stopped(info));
    const msg = (await findByText("Recording saved to Captures · 36 s")).closest("[role=status]");
    await user.click(within(msg as HTMLElement).getByRole("button", { name: "Export video…" }));
    expect(exportVideo).toHaveBeenCalledWith(info);
    await findByRole("button", { name: "Record" });
  });

  test("a time-lapse starts from the Record menu with its interval", async () => {
    const api = stubApi();
    const { user, getByRole, findByRole, findByText } = setup(api);
    await user.click(getByRole("button", { name: "Recording options" }));
    const menu = await findByRole("dialog", { name: "Recording options" });
    await user.selectOptions(within(menu).getByLabelText("Time-lapse interval"), "10 seconds");
    await user.click(within(menu).getByRole("button", { name: "Start time-lapse" }));
    expect(api.recordStart).toHaveBeenCalledWith({
      intervalMs: 10_000,
      sensorMaterial: null,
      name: null,
      correction: null,
    });
    await findByRole("button", { name: "Stop time-lapse" });
    await findByText(/Every 10 s · 0 saved/);
  });

  test("a recording that cannot start because Studio may not write to the folder says so", async () => {
    const api = stubApi({
      recordStart: mock(async () => {
        throw { kind: "read_only", detail: "Permission denied" };
      }),
    });
    const { user, getByRole, findByRole } = setup(api);
    await user.click(getByRole("button", { name: "Record" }));
    const alert = await findByRole("alert");
    expect(alert.textContent).toContain("Couldn’t save: Studio can’t write to this folder.");
    await findByRole("button", { name: "Record" });
  });
});

interface Naming {
  mode: CaptureNamingMode;
  name: string;
}

/** The bar holding its naming choice, as App keeps it in settings. */
function NamedBar(props: {
  actions: CaptureActions;
  holder: { current: Naming };
  /** The folder's names; left out, the bar reads Studio's own listing. */
  folder?: string[];
}): React.JSX.Element {
  const { folder } = props;
  const [state, setState] = useState(props.holder.current);
  props.holder.current = state;
  return (
    <CaptureBar
      actions={props.actions}
      streaming
      connection="live"
      panelHidden={false}
      onTogglePause={() => {}}
      onCalibrate={() => {}}
      onExport={() => {}}
      onTogglePanel={() => {}}
      naming={{
        ...state,
        onChange: setState,
        capturesDir: "/Users/me/Pictures/Thermocam",
        listNames: folder ? async () => [...folder] : undefined,
      }}
    />
  );
}

describe("Capture names", () => {
  /** The bar with a name button; the folder holds `folder` and grows with each capture. */
  function setupNamed(api: CaptureApi, folder: string[], correction: TempCorrection | null = null) {
    const holder = { current: { mode: "time", name: "" } as Naming };
    const actions = createCaptureActions({
      api,
      toasts: createToastStore(),
      spec: () => SPEC,
      pngOnSnapshot: () => false,
      chooseFolder: () => {},
      exportVideo: () => {},
      sensorMaterial: () => null,
      captureName: () => (holder.current.mode === "name" ? holder.current.name : null),
      correction: () => correction,
      platform: "mac",
    });
    return {
      ...renderApp(<NamedBar actions={actions} holder={holder} folder={folder} />),
      actions,
    };
  }

  test("by date and time the button is an icon; a name shows the next one and is used", async () => {
    const folder = ["Kitchen 003.DAT", "20261126102014.DAT"];
    const api = stubApi({
      // Rust saves the snapshot under the next number.
      snapshot: mock(async (_png: RenderSpec | null, name?: string | null) => {
        folder.push(`${name} 004.DAT`);
        return SAVED;
      }),
    });
    const { user, getByRole, findByRole } = setupNamed(api, folder);
    const tag = getByRole("button", { name: "Capture names" });
    expect(tag.textContent).toBe("");

    await user.click(tag);
    const pop = await findByRole("dialog", { name: "Capture names" });
    expect(within(pop).getByText(/^\d{14}\.DAT$/)).toBeTruthy();
    expect(within(pop).queryByRole("textbox")).toBeNull();
    await user.click(within(pop).getByRole("button", { name: "Name" }));
    await user.type(within(pop).getByRole("textbox", { name: "Capture name" }), "Kitchen");
    await waitFor(() => expect(within(pop).getByText("Kitchen 004.DAT")).toBeTruthy());
    await user.keyboard("{Enter}");

    const named = await findByRole("button", { name: "Capture names: next Kitchen 004" });
    expect(named.textContent).toBe("Kitchen 004");
    await user.click(getByRole("button", { name: "Snapshot" }));
    expect(api.snapshot).toHaveBeenCalledWith(null, "Kitchen", null);
    await findByRole("button", { name: "Capture names: next Kitchen 005" });

    await user.click(getByRole("button", { name: "Record" }));
    expect(api.recordStart).toHaveBeenCalledWith({
      sensorMaterial: null,
      name: "Kitchen",
      correction: null,
    });
  });

  test("the next name counts an edit whose capture is gone, as Rust does", async () => {
    // Kitchen 009.DAT was deleted in Finder after it was edited: its edits file stays, the
    // Captures listing hides it, and Rust numbers the next capture 010.
    const names = spyOn(capturesApi, "captureFolderNames").mockResolvedValue([
      "Kitchen 008.DAT",
      "Kitchen 009.DAT.thermo.json",
    ]);
    const listing = spyOn(capturesApi, "listComputer").mockResolvedValue([
      {
        fileName: "Kitchen 008.DAT",
        ref: { kind: "local", path: "/Users/me/Pictures/Thermocam/Kitchen 008.DAT" },
      } as unknown as CaptureItem,
    ]);
    try {
      const holder = { current: { mode: "name", name: "Kitchen" } as Naming };
      const actions = createCaptureActions({
        api: stubApi(),
        toasts: createToastStore(),
        spec: () => SPEC,
        pngOnSnapshot: () => false,
        chooseFolder: () => {},
        exportVideo: () => {},
        sensorMaterial: () => null,
        captureName: () => holder.current.name,
        correction: () => null,
        platform: "mac",
      });
      const { findByRole } = renderApp(<NamedBar actions={actions} holder={holder} />);
      await findByRole("button", { name: "Capture names: next Kitchen 010" });
    } finally {
      names.mockRestore();
      listing.mockRestore();
    }
  });

  test("going back to date and time keeps the name for next time", async () => {
    const { user, getByRole, findByRole } = setupNamed(stubApi(), []);
    await user.click(getByRole("button", { name: "Capture names" }));
    let pop = await findByRole("dialog", { name: "Capture names" });
    await user.click(within(pop).getByRole("button", { name: "Name" }));
    await user.type(within(pop).getByRole("textbox", { name: "Capture name" }), "Roof");
    await user.click(within(pop).getByRole("button", { name: "Date and time" }));
    expect(within(pop).queryByRole("textbox")).toBeNull();
    await user.click(within(pop).getByRole("button", { name: "Name" }));
    pop = await findByRole("dialog", { name: "Capture names" });
    expect((within(pop).getByRole("textbox") as HTMLInputElement).value).toBe("Roof");
    await waitFor(() => expect(within(pop).getByText("Roof 001.DAT")).toBeTruthy());
  });

  test("snapshots and recordings carry the temperature correction while it is on", async () => {
    const api = stubApi();
    const c = { offset_c: -1.5, gain: 1 };
    const { actions } = setupNamed(api, [], c);
    await act(() => actions.snapshot());
    expect(api.snapshot).toHaveBeenCalledWith(null, null, c);
    await act(() => actions.recorder.startTimelapse(5_000));
    expect(api.recordStart).toHaveBeenCalledWith({
      intervalMs: 5_000,
      sensorMaterial: null,
      name: null,
      correction: c,
    });
  });
});
