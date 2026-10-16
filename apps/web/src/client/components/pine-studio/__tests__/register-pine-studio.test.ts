import { describe, it, expect, vi, beforeEach } from "vitest";

const mockRegisterSidePanel = vi.fn();
const mockRegisterIcon = vi.fn();
const mockRender = vi.fn();
const mockUnmount = vi.fn();
const mockCreateRoot = vi.fn(() => ({
  render: mockRender,
  unmount: mockUnmount,
}));

vi.mock("@luxalgo/vela/plugin", () => ({
  registerSidePanel: mockRegisterSidePanel,
  registerIcon: mockRegisterIcon,
}));

vi.mock("react-dom/client", () => ({
  createRoot: mockCreateRoot,
}));

vi.mock("../PineStudioPanel.js", () => ({
  PineStudioPanel: function MockPineStudioPanel() {
    return null;
  },
}));

describe("register-pine-studio", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  it("registers icon and side panel descriptor with expected configuration", async () => {
    const { initPineStudioSidePanel } = await import("../register-pine-studio.js");

    initPineStudioSidePanel();

    expect(mockRegisterIcon).toHaveBeenCalledTimes(1);
    expect(mockRegisterIcon).toHaveBeenCalledWith(
      "pine-code",
      expect.stringContaining('<svg viewBox="0 0 16 16"')
    );
    expect(mockRegisterIcon).toHaveBeenCalledWith(
      "pine-code",
      expect.stringContaining('width="1em"')
    );

    expect(mockRegisterSidePanel).toHaveBeenCalledTimes(1);
    const descriptor = mockRegisterSidePanel.mock.calls[0]![0];
    expect(descriptor).toMatchObject({
      id: "pine-studio",
      title: "Pine Studio",
      icon: "pine-code",
      order: 30,
      width: 480,
      minWidth: 340,
      maxWidth: 960,
      resizable: true,
      maximizable: true,
      overlay: true,
    });
    expect(typeof descriptor.mount).toBe("function");
  });

  it("is idempotent when called multiple times", async () => {
    const { initPineStudioSidePanel } = await import("../register-pine-studio.js");

    initPineStudioSidePanel();
    initPineStudioSidePanel();
    initPineStudioSidePanel();

    expect(mockRegisterIcon).toHaveBeenCalledTimes(1);
    expect(mockRegisterSidePanel).toHaveBeenCalledTimes(1);
  });

  it("mounts React root and unmounts upon destroy", async () => {
    const { initPineStudioSidePanel } = await import("../register-pine-studio.js");

    initPineStudioSidePanel();
    const descriptor = mockRegisterSidePanel.mock.calls[0]![0];

    const mockCtx = {
      chart: {} as any,
      symbol: "NSE:NIFTY",
      timeframe: "1D",
    } as any;
    const mockBody = {} as HTMLElement;
    const mockHeader = {
      slot: {} as HTMLElement,
      setTitle: vi.fn(),
      maximized: false,
      setMaximized: vi.fn(),
    } as any;

    const handle = descriptor.mount(mockCtx, mockBody, mockHeader);

    expect(mockCreateRoot).toHaveBeenCalledTimes(1);
    expect(mockCreateRoot).toHaveBeenCalledWith(mockBody);
    expect(mockRender).toHaveBeenCalledTimes(1);

    expect(handle).toBeDefined();
    expect(typeof handle?.destroy).toBe("function");

    handle?.destroy?.();
    expect(mockUnmount).toHaveBeenCalledTimes(1);
  });
});
