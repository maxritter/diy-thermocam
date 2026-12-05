import { describe, expect, mock, test } from "bun:test";
import { within } from "@testing-library/react";
import { App } from "@/App";
import {
  type AppUpdaterDriver,
  createAppUpdater,
  friendlyUpdaterError,
  type UpdateDownloadEvent,
} from "@/lib/appUpdater";
import { renderApp } from "@/test/render";
import { cleanReleaseNotes, ReleaseNotes } from "./ReleaseNotes";
import { formatPublishedDate, UpdateDialog } from "./UpdateDialog";

function makeDriver(overrides: Partial<AppUpdaterDriver> = {}): AppUpdaterDriver {
  return {
    isSupported: () => true,
    getCurrentVersion: async () => "1.0.0",
    check: async () => null,
    relaunch: async () => {},
    ...overrides,
  };
}

describe("appUpdater state machine", () => {
  test("silent launch check stays idle when already up to date or offline", async () => {
    const upToDate = createAppUpdater(makeDriver());
    const s1 = await upToDate.check({ silent: true });
    expect(s1.kind).toBe("idle");

    const offline = createAppUpdater(
      makeDriver({
        check: async () => {
          throw new Error("network timed out");
        },
      }),
    );
    const s2 = await offline.check({ silent: true });
    expect(s2.kind).toBe("idle");
  });

  test("manual check reports up_to_date, unsupported, and friendly errors", async () => {
    const upToDate = createAppUpdater(makeDriver());
    expect(await upToDate.check({ silent: false })).toEqual({
      kind: "up_to_date",
      currentVersion: "1.0.0",
    });

    const browser = createAppUpdater(makeDriver({ isSupported: () => false }));
    expect((await browser.check({ silent: false })).kind).toBe("unsupported");

    const failed = createAppUpdater(
      makeDriver({
        check: async () => {
          throw new Error("signature verification failed");
        },
      }),
    );
    const errState = await failed.check({ silent: false });
    expect(errState.kind).toBe("error");
    if (errState.kind === "error") {
      expect(errState.message).toContain("signature verification");
    }
    expect(friendlyUpdaterError(new Error("dns lookup failed"))).toContain("internet connection");
  });

  test("available -> downloading progress -> ready -> restart blocked while busy", async () => {
    const relaunch = mock(async () => {});
    const close = mock(async () => {});
    const updater = createAppUpdater(
      makeDriver({
        relaunch,
        check: async () => ({
          currentVersion: "1.0.0",
          version: "1.0.1",
          date: "2026-12-10T10:00:00Z",
          body: "Bug fixes and faster SD thumbnails.",
          close,
          async downloadAndInstall(onEvent?: (e: UpdateDownloadEvent) => void) {
            onEvent?.({ event: "Started", data: { contentLength: 10_000_000 } });
            onEvent?.({ event: "Progress", data: { chunkLength: 4_000_000 } });
            onEvent?.({ event: "Progress", data: { chunkLength: 6_000_000 } });
            onEvent?.({ event: "Finished" });
          },
        }),
      }),
    );

    const seen: string[] = [];
    const off = updater.subscribe(() => seen.push(updater.getState().kind));

    const avail = await updater.check({ silent: true });
    expect(avail.kind).toBe("available");
    expect(updater.pendingVersion()).toBe("1.0.1");

    await updater.downloadAndInstall();
    expect(updater.getState()).toEqual({ kind: "ready", version: "1.0.1" });
    expect(seen).toContain("downloading");
    expect(close).toHaveBeenCalledTimes(1);

    // Must refuse to restart while recording or firmware flashing is active.
    expect(await updater.restart({ busy: true })).toBe(false);
    expect(relaunch).toHaveBeenCalledTimes(0);

    // Once idle, restart invokes Tauri relaunch().
    expect(await updater.restart({ busy: false })).toBe(true);
    expect(relaunch).toHaveBeenCalledTimes(1);
    off();
  });
});

describe("the release date", () => {
  test("reads day first in every locale, US English included", () => {
    // Local noon, so the day is 5 December in every time zone the test runs in.
    const raw = "2026-12-05T12:00:00";
    expect(formatPublishedDate(raw, "en-US")).toBe("5 Dec 2026");
    for (const locale of ["en-GB", "de-DE", "fr-FR"]) {
      const month = new Intl.DateTimeFormat(locale, { month: "short" }).format(new Date(raw));
      expect(formatPublishedDate(raw, locale)).toBe(`5 ${month} 2026`);
    }
    expect(formatPublishedDate(null)).toBeNull();
    expect(formatPublishedDate("not a date")).toBeNull();
  });
});

describe("UpdateDialog & GearMenu integration", () => {
  test("renders available, downloading, ready, busy-deferred, up_to_date, and error states", async () => {
    const onDownload = mock(() => {});
    const onRestart = mock(() => {});
    const onCheckAgain = mock(() => {});
    const onOpenReleases = mock(() => {});

    const { rerender, getByRole, user } = renderApp(
      <UpdateDialog
        open
        onOpenChange={() => {}}
        state={{
          kind: "available",
          currentVersion: "1.0.0",
          version: "1.0.1",
          date: "2026-12-10T10:00:00Z",
          body: "Faster SD browsing",
        }}
        busy={false}
        onCheckAgain={onCheckAgain}
        onDownload={onDownload}
        onRestart={onRestart}
        onOpenReleases={onOpenReleases}
      />,
    );

    const dlg = getByRole("dialog", { name: "Update available" });
    expect(within(dlg).getByText("1.0.0")).toBeTruthy();
    expect(within(dlg).getByText("1.0.1")).toBeTruthy();
    expect(within(dlg).getByText(/^Signed release · 10 \S+ 2026$/)).toBeTruthy();
    expect(within(dlg).getByText("Faster SD browsing")).toBeTruthy();
    await user.click(within(dlg).getByRole("button", { name: "Download & Install" }));
    expect(onDownload).toHaveBeenCalledTimes(1);

    rerender(
      <UpdateDialog
        open
        onOpenChange={() => {}}
        state={{
          kind: "downloading",
          version: "1.0.1",
          downloadedBytes: 5_242_880,
          totalBytes: 10_485_760,
        }}
        busy={false}
        onCheckAgain={onCheckAgain}
        onDownload={onDownload}
        onRestart={onRestart}
        onOpenReleases={onOpenReleases}
      />,
    );
    expect(
      getByRole("progressbar", { name: "Download progress" }).getAttribute("aria-valuenow"),
    ).toBe("50");

    rerender(
      <UpdateDialog
        open
        onOpenChange={() => {}}
        state={{ kind: "ready", version: "1.0.1" }}
        busy
        onCheckAgain={onCheckAgain}
        onDownload={onDownload}
        onRestart={onRestart}
        onOpenReleases={onOpenReleases}
      />,
    );
    const busyRestart = getByRole("button", { name: "Restart Studio" }) as HTMLButtonElement;
    expect(busyRestart.disabled).toBe(true);

    rerender(
      <UpdateDialog
        open
        onOpenChange={() => {}}
        state={{ kind: "ready", version: "1.0.1" }}
        busy={false}
        onCheckAgain={onCheckAgain}
        onDownload={onDownload}
        onRestart={onRestart}
        onOpenReleases={onOpenReleases}
      />,
    );
    await user.click(getByRole("button", { name: "Restart Studio" }));
    expect(onRestart).toHaveBeenCalledTimes(1);

    rerender(
      <UpdateDialog
        open
        onOpenChange={() => {}}
        state={{ kind: "error", message: "Offline", silent: false }}
        busy={false}
        onCheckAgain={onCheckAgain}
        onDownload={onDownload}
        onRestart={onRestart}
        onOpenReleases={onOpenReleases}
      />,
    );
    await user.click(getByRole("button", { name: "Try again" }));
    expect(onCheckAgain).toHaveBeenCalledTimes(1);
    await user.click(getByRole("button", { name: "Open Releases" }));
    expect(onOpenReleases).toHaveBeenCalledTimes(1);
  });

  test("Gear Menu toggles Automatic updates and opens Check for updates dialog", async () => {
    const { findByRole, user } = renderApp(<App />);
    await user.click(await findByRole("button", { name: "Settings" }));
    const menu = await findByRole("dialog", { name: "Settings" });

    const autoSwitch = within(menu).getByRole("switch", {
      name: "Automatic updates",
    }) as HTMLInputElement;
    expect(autoSwitch.checked).toBe(true);
    await user.click(autoSwitch);
    expect(autoSwitch.checked).toBe(false);

    await user.click(within(menu).getByRole("button", { name: "Check for updates…" }));
    const updDialog = await findByRole("dialog", { name: "Updates" });
    expect(within(updDialog).getByText(/desktop app/i)).toBeTruthy();
  });

  test("ReleaseNotes strips Downloads tables/boilerplate and renders headings, lists, bold & code", async () => {
    const raw = `DIY-Thermocam Studio 1.1.0 adds automatic camera firmware updates.

## Downloads

| | File |
| --- | --- |
| **Studio for macOS** | \`DIY-Thermocam-Studio-macOS.dmg\` |

Already running **Studio 1.0.0**? Use Check for updates.

## What's new

- **Automatic firmware updates:** Downloads \`firmware.hex\` and verifies SHA-256.
- **Custom builds:** Still available under **Camera › Custom .hex…**.

The full list is in the [changelog](https://github.com/maxritter/diy-thermocam/blob/master/CHANGELOG.md).`;

    const cleaned = cleanReleaseNotes(raw);
    expect(cleaned).not.toContain("## Downloads");
    expect(cleaned).not.toContain("| --- |");
    expect(cleaned).not.toContain("Already running");
    expect(cleaned).not.toContain("The full list is in");

    const { getByRole } = renderApp(<ReleaseNotes markdown={raw} />);
    const region = getByRole("region", { name: "Release notes" });
    expect(within(region).getByRole("heading", { name: "What's new" })).toBeTruthy();
    expect(within(region).getByText("Automatic firmware updates:")).toBeTruthy();
    expect(within(region).getByText("firmware.hex").tagName).toBe("CODE");
    expect(within(region).queryByRole("heading", { name: "Downloads" })).toBeNull();
    expect(region.textContent).not.toContain("DIY-Thermocam-Studio-macOS.dmg");
  });
});
