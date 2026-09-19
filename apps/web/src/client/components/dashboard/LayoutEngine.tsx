import type React from "react";

import { useLayoutStore } from "../../stores/layout-store";
import type { LayoutNode, PaneNode } from "../../types/layout";

import { FloatingPanel } from "./floating-panel";
import { LayoutNodeRenderer } from "./layout-node";
import { PaneContainer } from "./pane-container";

function findPaneInTree(node: LayoutNode, id: string): PaneNode | null {
  if (node.type === "pane" && node.id === id) return node;
  if (node.type === "split") {
    for (const child of node.children) {
      const found = findPaneInTree(child, id);
      if (found !== null) return found;
    }
  }
  return null;
}

export function LayoutEngine(): React.ReactElement | null {
  const activeLayoutId = useLayoutStore((s) => s.activeLayoutId);
  const layouts = useLayoutStore((s) => s.layouts);
  const maximizedPaneId = useLayoutStore((s) => s.maximizedPaneId);

  const layout = layouts.find((l) => l.id === activeLayoutId) ?? layouts[0];
  if (layout === undefined) return null;

  const maximizedPane =
    maximizedPaneId !== null ? findPaneInTree(layout.root, maximizedPaneId) : null;

  return (
    <div className="relative flex h-full w-full flex-1 overflow-hidden">
      <div className={`h-full w-full ${maximizedPane !== null ? "invisible" : ""}`}>
        <LayoutNodeRenderer node={layout.root} />
      </div>

      {maximizedPane !== null ? (
        <div className="absolute inset-0 z-40 bg-background">
          <PaneContainer pane={maximizedPane} />
        </div>
      ) : null}

      {layout.floatingWindows.map((fw) => (
        <FloatingPanel key={fw.id} fw={fw} />
      ))}
    </div>
  );
}
