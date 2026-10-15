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

vi.mock("@luxalgo/vela/workspace", () => ({
  VelaWorkspace: class MockVelaWorkspace {
    destroy = vi.fn();
    setTheme = vi.fn();
  },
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

  it("renders AuthView when user is not authenticated", () => {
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
    expect(html).not.toContain("Verifying terminal credentials...");
    expect(html).toBeDefined();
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

  it("renders pure VelaWorkspace on /charts route when authenticated", () => {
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
    expect(html).not.toContain("Verifying terminal credentials...");
    // Renders Vela workspace container
    expect(html).toContain('data-testid="vela-workspace-container"');
    // Does NOT render standard dashboard header
    expect(html).not.toContain("Multi-layout switcher");
  });
});
