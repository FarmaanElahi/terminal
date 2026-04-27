import type React from "react";
import { memo } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";

import { useLayoutStore } from "../../stores/layout-store.js";
import type { LayoutNode } from "../../types/layout.js";

import { PaneContainer } from "./pane-container.js";

/**
 * Recursive renderer:
 *   SplitNode → react-resizable-panels Group + alternating Panel / Separator
 *   PaneNode  → PaneContainer
 *
 * Note the orientation flip: our "vertical" split places children side-by-side,
 * which in react-resizable-panels is a `horizontal` Group (and vice versa).
 */
export const LayoutNodeRenderer = memo(function LayoutNodeRenderer({
  node,
}: {
  node: LayoutNode;
}): React.ReactElement {
  if (node.type === "pane") return <PaneContainer pane={node} />;

  const orientation = node.direction === "vertical" ? "horizontal" : "vertical";
  const isHorizontal = orientation === "horizontal";

  const elements: React.ReactNode[] = [];
  node.children.forEach((child, i) => {
    elements.push(
      <Panel
        key={child.id}
        id={child.id}
        defaultSize={(node.sizes[i] ?? 1 / node.children.length) * 100}
        minSize={5}
        className="overflow-hidden"
      >
        <LayoutNodeRenderer node={child} />
      </Panel>,
    );
    if (i < node.children.length - 1) {
      elements.push(
        <Separator
          key={`sep-${child.id}`}
          className={`
            group relative flex items-center justify-center bg-border
            transition-colors hover:bg-primary/30 active:bg-primary/50
            ${isHorizontal ? "w-1.5 cursor-col-resize" : "h-1.5 cursor-row-resize"}
          `}
        >
          <div
            className={`
              rounded-full bg-muted-foreground/20 group-hover:bg-primary/50
              ${isHorizontal ? "h-8 w-0.5" : "h-0.5 w-8"}
            `}
          />
        </Separator>,
      );
    }
  });

  return (
    <Group
      orientation={orientation}
      className="h-full w-full"
      onLayoutChanged={(layout: Record<string, number>) => {
        const sizes = node.children.map((c) => (layout[c.id] ?? 0) / 100);
        useLayoutStore.getState().resizeSplit(node.id, sizes);
      }}
    >
      {elements}
    </Group>
  );
});
