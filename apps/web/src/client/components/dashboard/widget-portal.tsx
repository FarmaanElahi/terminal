import type React from "react";
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { getWidget } from "../../lib/widget-registry";
import { useLayoutStore } from "../../stores/layout-store";
import type { LayoutNode } from "../../types/layout";

interface PortalRegistry {
  register: (instanceId: string, el: HTMLElement) => void;
  unregister: (instanceId: string) => void;
}

const PortalCtx = createContext<PortalRegistry>({
  register: () => {},
  unregister: () => {},
});

/** Hook PaneContainer children use to register a div as a portal target. */
export function usePortalTarget(instanceId: string): React.RefObject<HTMLDivElement | null> {
  const { register, unregister } = useContext(PortalCtx);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (el !== null) register(instanceId, el);
    return () => unregister(instanceId);
  }, [instanceId, register, unregister]);

  return ref;
}

// ─── Collect all live widget instances ─────────────────────────────

interface ActiveWidget {
  instanceId: string;
  widgetType: string;
  settings: Record<string, unknown>;
}

function collectFromTree(node: LayoutNode, result: ActiveWidget[]): void {
  if (node.type === "pane") {
    const tab = node.tabs[node.activeTabIndex] ?? node.tabs[0];
    if (tab !== undefined) {
      result.push({
        instanceId: tab.id,
        widgetType: tab.widgetType,
        settings: tab.settings,
      });
    }
    return;
  }
  for (const child of node.children) collectFromTree(child, result);
}

// ─── Stable widget renderer ────────────────────────────────────────

const StableWidget = memo(
  function StableWidget({
    instanceId,
    widgetType,
    settings,
  }: {
    instanceId: string;
    widgetType: string;
    settings: Record<string, unknown>;
  }): React.ReactElement | null {
    const def = getWidget(widgetType);
    const Component = def?.component;

    const handleSettingsChange = useCallback(
      (patch: Record<string, unknown>) => {
        useLayoutStore.getState().updateWidgetSettings(instanceId, patch);
      },
      [instanceId],
    );

    if (Component === undefined) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1 p-4 text-center">
          <span className="font-mono text-[11px] text-muted-foreground">
            Widget disabled
          </span>
          <span className="font-mono text-[10px] text-muted-foreground/60">
            {widgetType}
          </span>
        </div>
      );
    }
    return (
      <Component
        instanceId={instanceId}
        settings={settings}
        onSettingsChange={handleSettingsChange}
      />
    );
  },
  (prev, next) => {
    if (prev.instanceId !== next.instanceId) return false;
    if (prev.widgetType !== next.widgetType) return false;
    if (prev.settings === next.settings) return true;
    const prevKeys = Object.keys(prev.settings);
    const nextKeys = Object.keys(next.settings);
    if (prevKeys.length !== nextKeys.length) return false;
    return prevKeys.every((k) => prev.settings[k] === next.settings[k]);
  },
);

// ─── Provider ──────────────────────────────────────────────────────

export function WidgetPortalProvider({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const targetsRef = useRef(new Map<string, HTMLElement>());
  const [, bump] = useState(0);

  const register = useCallback((id: string, el: HTMLElement) => {
    targetsRef.current.set(id, el);
    bump((n) => n + 1);
  }, []);

  const unregister = useCallback((id: string) => {
    targetsRef.current.delete(id);
  }, []);

  const activeLayoutId = useLayoutStore((s) => s.activeLayoutId);
  const layouts = useLayoutStore((s) => s.layouts);
  const layout = layouts.find((l) => l.id === activeLayoutId) ?? layouts[0];

  const instances: ActiveWidget[] = [];
  if (layout !== undefined) {
    collectFromTree(layout.root, instances);
    for (const fw of layout.floatingWindows) {
      const tab = fw.pane.tabs[fw.pane.activeTabIndex] ?? fw.pane.tabs[0];
      if (tab !== undefined) {
        instances.push({
          instanceId: tab.id,
          widgetType: tab.widgetType,
          settings: tab.settings,
        });
      }
    }
  }

  return (
    <PortalCtx.Provider value={{ register, unregister }}>
      {children}
      {instances.map(({ instanceId, widgetType, settings }) => {
        const target = targetsRef.current.get(instanceId);
        const widget = (
          <StableWidget
            key={instanceId}
            instanceId={instanceId}
            widgetType={widgetType}
            settings={settings}
          />
        );
        if (target !== undefined) {
          return createPortal(widget, target, instanceId);
        }
        return (
          <div key={instanceId} style={{ display: "none" }}>
            {widget}
          </div>
        );
      })}
    </PortalCtx.Provider>
  );
}
