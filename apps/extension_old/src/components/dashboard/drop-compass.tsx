import type React from "react";
import { useCallback, useRef, useState } from "react";
import { useDrop } from "react-dnd";

import type { DragItem, DropZone } from "../../types/layout.js";

interface DropCompassProps {
  paneId: string;
  onDrop: (item: DragItem, zone: DropZone) => void;
  children: React.ReactNode;
}

/**
 * VSCode-style 5-zone drop target:
 *   - center 40% square → add as tab
 *   - nearest edge otherwise → split (north/south/east/west)
 *
 * Port of terminal-data/src/web/src/components/dashboard/drop-compass.tsx
 */
function getZoneFromPoint(
  rect: DOMRect,
  clientX: number,
  clientY: number,
): DropZone {
  const x = (clientX - rect.left) / rect.width;
  const y = (clientY - rect.top) / rect.height;
  if (x > 0.3 && x < 0.7 && y > 0.3 && y < 0.7) return "center";
  const distTop = y;
  const distBottom = 1 - y;
  const distLeft = x;
  const distRight = 1 - x;
  const min = Math.min(distTop, distBottom, distLeft, distRight);
  if (min === distTop) return "north";
  if (min === distBottom) return "south";
  if (min === distLeft) return "west";
  return "east";
}

export function DropCompass({
  paneId,
  onDrop,
  children,
}: DropCompassProps): React.ReactElement {
  const containerRef = useRef<HTMLDivElement>(null);
  const [activeZone, setActiveZone] = useState<DropZone | null>(null);

  const handleHover = useCallback(
    (
      _item: DragItem,
      monitor: { getClientOffset: () => { x: number; y: number } | null },
    ) => {
      const offset = monitor.getClientOffset();
      const el = containerRef.current;
      if (offset === null || el === null) {
        setActiveZone(null);
        return;
      }
      setActiveZone(getZoneFromPoint(el.getBoundingClientRect(), offset.x, offset.y));
    },
    [],
  );

  const [{ isOver, canDrop }, dropRef] = useDrop(
    () => ({
      accept: ["pane", "tab"],
      hover: handleHover,
      drop: (item: DragItem, monitor) => {
        if (monitor.didDrop()) return;
        const offset = monitor.getClientOffset();
        const el = containerRef.current;
        if (offset === null || el === null) return;
        onDrop(item, getZoneFromPoint(el.getBoundingClientRect(), offset.x, offset.y));
      },
      canDrop: () => true,
      collect: (monitor) => ({
        isOver: monitor.isOver({ shallow: true }),
        canDrop: monitor.canDrop(),
      }),
    }),
    [paneId, onDrop, handleHover],
  );

  const setRefs = useCallback(
    (el: HTMLDivElement | null) => {
      containerRef.current = el;
      (dropRef as unknown as (el: HTMLDivElement | null) => void)(el);
    },
    [dropRef],
  );

  const showOverlay = isOver && canDrop;

  return (
    <div ref={setRefs} className="relative h-full w-full">
      {children}
      {showOverlay ? (
        <div className="pointer-events-none absolute inset-0 z-50">
          <div className="absolute inset-0 rounded-sm border-2 border-primary/20 bg-primary/5" />
          {activeZone === "north" ? (
            <Zone side="north" label="↑ Split Top" />
          ) : null}
          {activeZone === "south" ? (
            <Zone side="south" label="↓ Split Bottom" />
          ) : null}
          {activeZone === "west" ? (
            <Zone side="west" label="← Split Left" />
          ) : null}
          {activeZone === "east" ? (
            <Zone side="east" label="→ Split Right" />
          ) : null}
          {activeZone === "center" ? (
            <div className="absolute inset-2 flex items-center justify-center rounded-sm border-2 border-dashed border-primary bg-primary/15">
              <Badge>⊞ Add as Tab</Badge>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Zone({
  side,
  label,
}: {
  side: "north" | "south" | "east" | "west";
  label: string;
}): React.ReactElement {
  const cls = {
    north: "top-0 left-0 right-0 h-1/2 border-b-2 border-primary rounded-t-sm",
    south: "bottom-0 left-0 right-0 h-1/2 border-t-2 border-primary rounded-b-sm",
    west: "top-0 bottom-0 left-0 w-1/2 border-r-2 border-primary rounded-l-sm",
    east: "top-0 bottom-0 right-0 w-1/2 border-l-2 border-primary rounded-r-sm",
  }[side];
  return (
    <div
      className={`absolute ${cls} flex items-center justify-center bg-primary/15`}
    >
      <Badge>{label}</Badge>
    </div>
  );
}

function Badge({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <div className="rounded bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground shadow">
      {children}
    </div>
  );
}
