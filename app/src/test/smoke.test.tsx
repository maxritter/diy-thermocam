import { expect, spyOn, test } from "bun:test";
import { StrictMode } from "react";
import { App } from "@/App";
import { backend } from "@/lib/backend";
import { renderApp } from "./render";

test("the shell renders with the Live tab", async () => {
  const { findByRole } = renderApp(<App />);
  expect(await findByRole("button", { name: /^Live\b/ })).toBeTruthy();
});

test("re-running App's effects leaves the live stream alone", async () => {
  // StrictMode runs every effect's cleanup once on mount, as a dev hot reload does. The stream
  // belongs to the connection, so neither may stop it (Studio 1.2 stalled at 0 fps after one).
  const stop = spyOn(backend, "stopStream");
  try {
    const { findByRole, unmount } = renderApp(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    expect(await findByRole("button", { name: /^Live\b/ })).toBeTruthy();
    unmount();
    expect(stop).not.toHaveBeenCalled();
  } finally {
    stop.mockRestore();
  }
});
