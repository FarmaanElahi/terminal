import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { useSession } from "../lib/auth-client.js";
import { App } from "../App.js";

vi.mock("../lib/auth-client.js", () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("../lib/iframe-bridge.js", () => ({
  setupIframeBridge: vi.fn(() => () => {}),
}));

vi.mock("../lib/alert-notifier.js", () => ({
  startAlertNotifier: vi.fn(() => () => {}),
}));

describe("App Route Guard & Router", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders credentials loading spinner while session is pending", () => {
    vi.mocked(useSession).mockReturnValue({
      data: null,
      isPending: true,
      error: null,
    } as any);

    const html = renderToString(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Verifying terminal credentials...");
  });

  it("guards the chart route when the user is not authenticated", () => {
    vi.mocked(useSession).mockReturnValue({
      data: null,
      isPending: false,
      error: null,
    } as any);

    const html = renderToString(
      <MemoryRouter initialEntries={["/charts"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Initializing Terminal Auth...");
    expect(html).not.toContain("Loading chart workspace...");
  });

  it("renders dashboard on / route when authenticated", () => {
    vi.mocked(useSession).mockReturnValue({
      data: {
        user: { id: "user_123", email: "trader@terminal.local", name: "Trader" },
        session: { id: "sess_123", userId: "user_123" },
      },
      isPending: false,
      error: null,
    } as any);

    const html = renderToString(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).not.toContain("Verifying terminal credentials...");
    // Dashboard header brand
    expect(html).toContain("Terminal");
  });

  it("lets authenticated users reach the chart route", () => {
    vi.mocked(useSession).mockReturnValue({
      data: {
        user: { id: "user_123", email: "trader@terminal.local", name: "Trader" },
        session: { id: "sess_123", userId: "user_123" },
      },
      isPending: false,
      error: null,
    } as any);

    const html = renderToString(
      <MemoryRouter initialEntries={["/charts?symbol=NSE:INFY"]}>
        <App />
      </MemoryRouter>,
    );
    // The route is allowed through; the lazy chart page shows its suspense fallback
    // during this synchronous render.
    expect(html).toContain("Loading chart workspace...");
    expect(html).not.toContain("Terminal Authentication");
  });
});
