import { GripHorizontal } from "lucide-react";
import type React from "react";
import { useCallback, useRef, useState } from "react";

import { useLayoutStore } from "../../stores/layout-store.js";
import type { FloatingWindow as FloatingWindowType } from "../../types/layout.js";

import { PaneContainer } from "./pane-container.js";

/**
 * Draggable/resizable window floating over the main layout grid.
 *
 * Port of terminal-data/src/web/src/components/dashboard/floating-panel.tsx
 */
export function FloatingPanel({
  fw,
}: {
  fw: FloatingWindowType;
}): React.ReactElement {
  const updateFloatingPosition = useLayoutStore((s) => s.updateFloatingPosition);
  const updateFloatingSize = useLayoutStore((s) => s.updateFloatingSize);
  const panelRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);

  const handleDragStart = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      setIsDragging(true);
      const startX = e.clientX - fw.x;
      const startY = e.clientY - fw.y;
      const onMove = (me: PointerEvent): void => {
        requestAnimationFrame(() =>
          updateFloatingPosition(fw.id, me.clientX - startX, me.clientY - startY),
        );
      };
      const onUp = (): void => {
        setIsDragging(false);
        document.removeEventListener("pointermove", onMove);
        document.removeEventListener("pointerup", onUp);
      };
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onUp);
    },
    [fw.id, fw.x, fw.y, updateFloatingPosition],
  );

  const handleResizeStart = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsResizing(true);
      const startX = e.clientX;
      const startY = e.clientY;
      const startW = fw.w;
      const startH = fw.h;
      const onMove = (me: PointerEvent): void => {
        const newW = Math.max(200, startW + (me.clientX - startX));
        const newH = Math.max(150, startH + (me.clientY - startY));
        requestAnimationFrame(() => updateFloatingSize(fw.id, newW, newH));
      };
      const onUp = (): void => {
        setIsResizing(false);
        document.removeEventListener("pointermove", onMove);
        document.removeEventListener("pointerup", onUp);
      };
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onUp);
    },
    [fw.id, fw.w, fw.h, updateFloatingSize],
  );

  return (
    <div
      ref={panelRef}
      className={`absolute overflow-hidden rounded-md border border-border bg-card shadow-2xl ${isDragging ? "cursor-grabbing opacity-80" : ""} ${isResizing ? "cursor-se-resize" : ""}`}
      style={{
        left: fw.x,
        top: fw.y,
        width: fw.w,
        height: fw.h,
        zIndex: fw.zIndex,
      }}
    >
      <div
        className="flex h-6 cursor-grab items-center justify-center border-b border-border bg-muted/80 active:cursor-grabbing"
        onPointerDown={handleDragStart}
        style={{ touchAction: "none" }}
      >
        <GripHorizontal className="h-4 w-4 text-muted-foreground" />
      </div>
      <div className="h-[calc(100%-24px)]">
        <PaneContainer pane={fw.pane} />
      </div>
      <div
        className="absolute bottom-0 right-0 h-4 w-4 cursor-se-resize"
        onPointerDown={handleResizeStart}
        style={{ touchAction: "none" }}
      >
        <svg
          className="absolute bottom-0.5 right-0.5 h-3 w-3 text-muted-foreground"
          viewBox="0 0 10 10"
        >
          <path
            d="M8 2L2 8M8 5L5 8"
            stroke="currentColor"
            strokeWidth="1.5"
            fill="none"
          />
        </svg>
      </div>
    </div>
  );
}
