/**
 * VisualEventsRenderer — Host Renderer for Imperative Pine Script Drawings
 *
 * Implements the Opus Aether Pine Transpiler Host Rendering Contract:
 * https://github.com/Opus-Aether-AI/pine-transpiler/blob/main/docs/HOST_RENDERING_CONTRACT.md
 *
 * Consumes the `__visualEvents` stream emitted by the transpiled indicator
 * on each bar to render stateful drawing handles:
 * - box    -> TradingView Drawings API (rectangle, 100% read-only)
 * - line   -> TradingView Drawings API (trend_line, 100% read-only)
 * - label  -> TradingView Drawings API (text / arrow_up / arrow_down, 100% read-only)
 * - table  -> Viewport DOM Overlay (HTML Grid, pointer-events: none)
 */

export interface VisualStyleSemantics {
  colors: string[];
  transp: number | null;
  linewidth: number | null;
  offset: number | null;
  display: string | number | null;
}

export interface VisualEvent {
  call: string;
  args: unknown[];
  barIndex: number;
  pineHandleId?: number;
  style?: VisualStyleSemantics | null;
}

export interface BoxDrawing {
  id: number;
  left: number; // Unix timestamp ms or bar_index
  top: number; // Price
  right: number;
  bottom: number;
  border_color?: string;
  border_width?: number;
  bgcolor?: string;
  extend?: string;
  xloc?: string;
  isDirty?: boolean;
}

export interface LineDrawing {
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color?: string;
  width?: number;
  style?: string;
  extend?: string;
  xloc?: string;
  isDirty?: boolean;
}

export interface LabelDrawing {
  id: number;
  x: number;
  y: number;
  text: string;
  color?: string;
  textcolor?: string;
  style?: string;
  yloc?: string;
  xloc?: string;
  tooltip?: string;
  size?: string;
  isDirty?: boolean;
}

export interface TableCell {
  column: number;
  row: number;
  text: string;
  width?: number;
  height?: number;
  text_color?: string;
  text_size?: string;
  bgcolor?: string;
}

export interface TableDrawing {
  id: number;
  position: string;
  columns: number;
  rows: number;
  bgcolor?: string;
  border_color?: string;
  border_width?: number;
  cells: Map<string, TableCell>; // key: `${column}_${row}`
  isDirty?: boolean;
}

function parseCoord(val: unknown): number {
  if (val === null || val === undefined || val === "na" || val === "") return NaN;
  const n = Number(val);
  return Number.isFinite(n) ? n : NaN;
}

function parseColor(val: unknown): string | undefined {
  if (typeof val !== "string" || !val || val === "na") return undefined;
  return val;
}

export class VisualEventsStore {
  public boxes: Map<number, BoxDrawing> = new Map();
  public lines: Map<number, LineDrawing> = new Map();
  public labels: Map<number, LabelDrawing> = new Map();
  public tables: Map<number, TableDrawing> = new Map();
  public deletedHandles: { ns: string; id: number }[] = [];

  public processEvents(events: VisualEvent[]): void {
    if (!Array.isArray(events) || events.length === 0) return;

    for (const ev of events) {
      if (!ev || !ev.call) continue;

      const [ns, method] = ev.call.split(".");
      const id = ev.pineHandleId;

      if (!ns || id === undefined) continue;

      switch (ns) {
        case "box":
          this.handleBoxEvent(method, id, ev.args, ev.style);
          break;
        case "line":
          this.handleLineEvent(method, id, ev.args, ev.style);
          break;
        case "label":
          this.handleLabelEvent(method, id, ev.args, ev.style);
          break;
        case "table":
          this.handleTableEvent(method, id, ev.args, ev.style);
          break;
      }
    }
  }

  private handleBoxEvent(
    method: string | undefined,
    id: number,
    args: unknown[],
    style?: VisualStyleSemantics | null
  ): void {
    if (method === "new") {
      this.boxes.set(id, {
        id,
        left: parseCoord(args[0]),
        top: parseCoord(args[1]),
        right: parseCoord(args[2]),
        bottom: parseCoord(args[3]),
        border_color: parseColor(args[4]) || style?.colors?.[1],
        border_width: typeof args[5] === "number" ? args[5] : style?.linewidth ?? undefined,
        bgcolor: parseColor(args[9]) || parseColor(args[7]) || style?.colors?.[0],
        isDirty: true,
      });
    } else if (method === "delete") {
      this.boxes.delete(id);
      this.deletedHandles.push({ ns: "box", id });
    } else if (this.boxes.has(id)) {
      const box = this.boxes.get(id)!;
      box.isDirty = true;
      const handleObj = args[0] && typeof args[0] === "object" ? (args[0] as Record<string, unknown>) : null;
      if (handleObj && typeof handleObj.__id === "number") {
        if ("left" in handleObj) box.left = parseCoord(handleObj.left);
        if ("top" in handleObj) box.top = parseCoord(handleObj.top);
        if ("right" in handleObj) box.right = parseCoord(handleObj.right);
        if ("bottom" in handleObj) box.bottom = parseCoord(handleObj.bottom);
        if ("bgcolor" in handleObj) box.bgcolor = parseColor(handleObj.bgcolor);
        if ("border_color" in handleObj) box.border_color = parseColor(handleObj.border_color);
        if ("border_width" in handleObj) box.border_width = Number(handleObj.border_width) || box.border_width;
      }
      switch (method) {
        case "set_left":
          box.left = parseCoord(args[1]);
          break;
        case "set_right":
          box.right = parseCoord(args[1]);
          break;
        case "set_top":
          box.top = parseCoord(args[1]);
          break;
        case "set_bottom":
          box.bottom = parseCoord(args[1]);
          break;
        case "set_bgcolor":
          box.bgcolor = parseColor(args[1]);
          break;
        case "set_border_color":
          box.border_color = parseColor(args[1]);
          break;
        case "set_border_width":
          box.border_width = Number(args[1]) || undefined;
          break;
      }
    }
  }

  private handleLineEvent(
    method: string | undefined,
    id: number,
    args: unknown[],
    style?: VisualStyleSemantics | null
  ): void {
    if (method === "new") {
      this.lines.set(id, {
        id,
        x1: parseCoord(args[0]),
        y1: parseCoord(args[1]),
        x2: parseCoord(args[2]),
        y2: parseCoord(args[3]),
        color: parseColor(args[6]) || parseColor(args[5]) || style?.colors?.[0],
        width: typeof args[8] === "number" ? args[8] : typeof args[7] === "number" ? args[7] : style?.linewidth ?? undefined,
        isDirty: true,
      });
    } else if (method === "delete") {
      this.lines.delete(id);
      this.deletedHandles.push({ ns: "line", id });
    } else if (this.lines.has(id)) {
      const line = this.lines.get(id)!;
      line.isDirty = true;
      const handleObj = args[0] && typeof args[0] === "object" ? (args[0] as Record<string, unknown>) : null;
      if (handleObj && typeof handleObj.__id === "number") {
        if ("x1" in handleObj) line.x1 = parseCoord(handleObj.x1);
        if ("y1" in handleObj) line.y1 = parseCoord(handleObj.y1);
        if ("x2" in handleObj) line.x2 = parseCoord(handleObj.x2);
        if ("y2" in handleObj) line.y2 = parseCoord(handleObj.y2);
        if ("color" in handleObj) line.color = parseColor(handleObj.color);
        if ("width" in handleObj) line.width = Number(handleObj.width) || line.width;
      }
      switch (method) {
        case "set_xy1":
          line.x1 = parseCoord(args[1]);
          line.y1 = parseCoord(args[2]);
          break;
        case "set_xy2":
          line.x2 = parseCoord(args[1]);
          line.y2 = parseCoord(args[2]);
          break;
        case "set_x1":
          line.x1 = parseCoord(args[1]);
          break;
        case "set_y1":
          line.y1 = parseCoord(args[1]);
          break;
        case "set_x2":
          line.x2 = parseCoord(args[1]);
          break;
        case "set_y2":
          line.y2 = parseCoord(args[1]);
          break;
        case "set_color":
          line.color = parseColor(args[1]);
          break;
        case "set_width":
          line.width = Number(args[1]) || undefined;
          break;
      }
    }
  }

  private handleLabelEvent(
    method: string | undefined,
    id: number,
    args: unknown[],
    style?: VisualStyleSemantics | null
  ): void {
    if (method === "new") {
      this.labels.set(id, {
        id,
        x: parseCoord(args[0]),
        y: parseCoord(args[1]),
        text: String(args[2] ?? ""),
        xloc: typeof args[3] === "string" ? args[3] : undefined,
        yloc: typeof args[4] === "string" ? args[4] : undefined,
        color: parseColor(args[5]) || style?.colors?.[0],
        style: typeof args[6] === "string" ? args[6] : undefined,
        textcolor: parseColor(args[7]) || style?.colors?.[1],
        size: typeof args[8] === "string" ? args[8] : undefined,
        tooltip: typeof args[9] === "string" ? args[9] : undefined,
        isDirty: true,
      });
    } else if (method === "delete") {
      this.labels.delete(id);
      this.deletedHandles.push({ ns: "label", id });
    } else if (this.labels.has(id)) {
      const label = this.labels.get(id)!;
      label.isDirty = true;
      const handleObj = args[0] && typeof args[0] === "object" ? (args[0] as Record<string, unknown>) : null;
      if (handleObj && typeof handleObj.__id === "number") {
        if ("x" in handleObj) label.x = parseCoord(handleObj.x);
        if ("y" in handleObj) label.y = parseCoord(handleObj.y);
        if ("text" in handleObj && handleObj.text !== undefined) label.text = String(handleObj.text);
        if ("color" in handleObj) label.color = parseColor(handleObj.color);
        if ("textcolor" in handleObj) label.textcolor = parseColor(handleObj.textcolor);
        if ("yloc" in handleObj && typeof handleObj.yloc === "string") label.yloc = handleObj.yloc;
        if ("xloc" in handleObj && typeof handleObj.xloc === "string") label.xloc = handleObj.xloc;
      }
      switch (method) {
        case "set_text":
          label.text = String(args[1] ?? "");
          break;
        case "set_xy":
          label.x = parseCoord(args[1]);
          label.y = parseCoord(args[2]);
          break;
        case "set_x":
          label.x = parseCoord(args[1]);
          break;
        case "set_y":
          label.y = parseCoord(args[1]);
          break;
        case "set_color":
          label.color = parseColor(args[1]);
          break;
        case "set_textcolor":
          label.textcolor = parseColor(args[1]);
          break;
        case "set_style":
          if (typeof args[1] === "string") label.style = args[1];
          break;
        case "set_yloc":
          if (typeof args[1] === "string") label.yloc = args[1];
          break;
        case "set_xloc":
          if (typeof args[1] === "string") label.xloc = args[1];
          break;
      }
    }
  }

  private handleTableEvent(
    method: string | undefined,
    id: number,
    args: unknown[],
    style?: VisualStyleSemantics | null
  ): void {
    if (method === "new") {
      this.tables.set(id, {
        id,
        position: String(args[0] || "top_right"),
        columns: Number(args[1] || 1),
        rows: Number(args[2] || 1),
        bgcolor: parseColor(args[3]) || style?.colors?.[0],
        border_color: parseColor(args[5]),
        border_width: typeof args[6] === "number" ? args[6] : undefined,
        cells: new Map(),
        isDirty: true,
      });
    } else if (method === "delete") {
      this.tables.delete(id);
      this.deletedHandles.push({ ns: "table", id });
    } else if (method === "cell" && this.tables.has(id)) {
      const table = this.tables.get(id)!;
      const column = Number(args[1]);
      const row = Number(args[2]);
      const key = `${column}_${row}`;
      table.cells.set(key, {
        column,
        row,
        text: String(args[3] ?? ""),
        width: typeof args[4] === "number" ? args[4] : undefined,
        height: typeof args[5] === "number" ? args[5] : undefined,
        text_color: parseColor(args[6]) || style?.colors?.[0],
        text_size: typeof args[7] === "string" ? args[7] : undefined,
        bgcolor: parseColor(args[8]),
      });
      table.isDirty = true;
    } else if (method === "clear" && this.tables.has(id)) {
      const table = this.tables.get(id)!;
      table.cells.clear();
      table.isDirty = true;
    }
  }

  public clear(): void {
    for (const id of this.boxes.keys()) this.deletedHandles.push({ ns: "box", id });
    for (const id of this.lines.keys()) this.deletedHandles.push({ ns: "line", id });
    for (const id of this.labels.keys()) this.deletedHandles.push({ ns: "label", id });
    for (const id of this.tables.keys()) this.deletedHandles.push({ ns: "table", id });

    this.boxes.clear();
    this.lines.clear();
    this.labels.clear();
    this.tables.clear();
  }
}

/**
 * VisualEventsBridge — Bridges indicator calculation output directly to TradingView Line Tools
 */
export class VisualEventsBridge {
  private store: VisualEventsStore = new VisualEventsStore();
  private entityMap: Map<string, string> = new Map(); // key: `${ns}_${id}`, val: tvEntityId
  public barTimes: Map<number, number> = new Map();

  constructor(private getChart: () => any) {}

  public recordBarTime(barIndex: number, timeMs: number): void {
    if (Number.isFinite(barIndex) && Number.isFinite(timeMs) && timeMs > 0) {
      this.barTimes.set(barIndex, timeMs);
    }
  }

  public resolveTime(val: number, xloc?: string): number {
    if (!Number.isFinite(val)) return Math.floor(Date.now() / 1000);
    if (xloc === "bar_time" || val > 10000000000) return Math.floor(val / 1000);
    if (val > 100000000) return Math.floor(val);

    const barIndex = Math.round(val);
    if (this.barTimes.has(barIndex)) {
      return Math.floor(this.barTimes.get(barIndex)! / 1000);
    }

    const sorted = Array.from(this.barTimes.keys()).sort((a, b) => a - b);
    const firstIdx = sorted[0];
    const lastIdx = sorted[sorted.length - 1];

    if (
      sorted.length >= 2 &&
      typeof firstIdx === "number" &&
      typeof lastIdx === "number"
    ) {
      const firstTime = this.barTimes.get(firstIdx);
      const lastTime = this.barTimes.get(lastIdx);
      if (typeof firstTime === "number" && typeof lastTime === "number") {
        const step = (lastTime - firstTime) / (lastIdx - firstIdx || 1);
        if (barIndex > lastIdx) return Math.floor((lastTime + (barIndex - lastIdx) * step) / 1000);
        if (barIndex < firstIdx) return Math.floor((firstTime - (firstIdx - barIndex) * step) / 1000);
      }
    } else if (typeof firstIdx === "number") {
      const single = this.barTimes.get(firstIdx);
      if (typeof single === "number") return Math.floor(single / 1000);
    }

    return Math.floor(Date.now() / 1000);
  }

  public handleBarOutput(values: unknown): void {
    if (!values || typeof values !== "object") return;

    const events = (values as any).__visualEvents as VisualEvent[] | undefined;
    if (Array.isArray(events) && events.length > 0) {
      this.store.processEvents(events);
      this.syncToTradingView();
    }
  }

  public syncToTradingView(): void {
    const chart = this.getChart();
    if (!chart) return;

    // 1. Process deletions
    while (this.store.deletedHandles.length > 0) {
      const item = this.store.deletedHandles.pop();
      if (!item) continue;
      const key = `${item.ns}_${item.id}`;
      const entityId = this.entityMap.get(key);
      if (entityId && typeof chart.removeEntity === "function") {
        try {
          chart.removeEntity(entityId);
        } catch {}
      }
      this.entityMap.delete(key);
    }

    // 2. Sync Boxes
    if (typeof chart.createMultipointShape === "function") {
      for (const [id, box] of this.store.boxes.entries()) {
        const key = `box_${id}`;
        if (!Number.isFinite(box.left) || !Number.isFinite(box.top) || !Number.isFinite(box.right) || !Number.isFinite(box.bottom)) continue;

        if (box.isDirty && this.entityMap.has(key)) {
          const old = this.entityMap.get(key);
          if (old && typeof chart.removeEntity === "function") {
            try { chart.removeEntity(old); } catch {}
          }
          this.entityMap.delete(key);
        }

        if (!this.entityMap.has(key)) {
          try {
            const t1 = this.resolveTime(box.left, box.xloc);
            const t2 = this.resolveTime(box.right, box.xloc);
            const res = chart.createMultipointShape(
              [
                { time: t1, price: box.top },
                { time: t2, price: box.bottom },
              ],
              {
                shape: "rectangle",
                lock: true,
                disableSelection: true,
                disableSave: true,
                disableUndo: true,
                overrides: {
                  backgroundColor: box.bgcolor || "rgba(33, 150, 243, 0.2)",
                  color: box.border_color || "#2196F3",
                  linewidth: box.border_width || 1,
                  fillBackground: Boolean(box.bgcolor),
                },
              }
            );
            this.handleEntityResult(key, res);
            box.isDirty = false;
          } catch {}
        }
      }
    }

    // 3. Sync Lines
    if (typeof chart.createMultipointShape === "function") {
      for (const [id, line] of this.store.lines.entries()) {
        const key = `line_${id}`;
        if (!Number.isFinite(line.x1) || !Number.isFinite(line.y1) || !Number.isFinite(line.x2) || !Number.isFinite(line.y2)) continue;

        if (line.isDirty && this.entityMap.has(key)) {
          const old = this.entityMap.get(key);
          if (old && typeof chart.removeEntity === "function") {
            try { chart.removeEntity(old); } catch {}
          }
          this.entityMap.delete(key);
        }

        if (!this.entityMap.has(key)) {
          try {
            const t1 = this.resolveTime(line.x1, line.xloc);
            const t2 = this.resolveTime(line.x2, line.xloc);
            const res = chart.createMultipointShape(
              [
                { time: t1, price: line.y1 },
                { time: t2, price: line.y2 },
              ],
              {
                shape: "trend_line",
                lock: true,
                disableSelection: true,
                disableSave: true,
                disableUndo: true,
                overrides: {
                  linecolor: line.color || "#FF9800",
                  linewidth: line.width || 1,
                },
              }
            );
            this.handleEntityResult(key, res);
            line.isDirty = false;
          } catch {}
        }
      }
    }

    // 4. Sync Labels
    if (typeof chart.createShape === "function") {
      for (const [id, label] of this.store.labels.entries()) {
        const key = `label_${id}`;
        const ylocStr = String(label.yloc || "").toLowerCase();
        const isStickedAbove = ylocStr.includes("abovebar");
        const isStickedBelow = ylocStr.includes("belowbar");
        const isSticked = isStickedAbove || isStickedBelow;

        if (!Number.isFinite(label.x) || (!Number.isFinite(label.y) && !isSticked)) continue;

        if (label.isDirty && this.entityMap.has(key)) {
          const old = this.entityMap.get(key);
          if (old && typeof chart.removeEntity === "function") {
            try { chart.removeEntity(old); } catch {}
          }
          this.entityMap.delete(key);
        }

        if (!this.entityMap.has(key)) {
          try {
            const t = this.resolveTime(label.x, label.xloc);
            let shapeType = "arrow_down";
            if (label.style && label.style.includes("up")) {
              shapeType = "arrow_up";
            } else if (label.style && label.style.includes("down")) {
              shapeType = "arrow_down";
            } else if (label.style === "none" || label.style === "style_none") {
              shapeType = "text";
            } else if (label.style === "flag") {
              shapeType = "flag";
            } else if (isStickedBelow) {
              shapeType = "arrow_up";
            } else {
              shapeType = "arrow_down";
            }

            const point: Record<string, unknown> = { time: t };
            if (isStickedAbove) {
              point.channel = "high";
              if (Number.isFinite(label.y)) point.price = label.y;
            } else if (isStickedBelow) {
              point.channel = "low";
              if (Number.isFinite(label.y)) point.price = label.y;
            } else if (Number.isFinite(label.y)) {
              point.price = label.y;
            } else {
              point.channel = "close";
            }

            const fontSize = label.size === "small" ? 10 : label.size === "large" ? 15 : 12;
            const shapeColor = label.color || "#2962FF";
            const rawTextColor = label.textcolor || "#FFFFFF";

            const res = chart.createShape(
              point as any,
              {
                shape: shapeType,
                text: label.text || "",
                lock: true,
                disableSelection: true,
                disableSave: true,
                disableUndo: true,
                filled: true,
                showInObjectsTree: false,
                zOrder: "top",
                overrides: {
                  text: label.text || "",
                  color: shapeColor,
                  backgroundColor: shapeColor,
                  textColor: rawTextColor,
                  fontsize: fontSize,
                },
              }
            );
            this.handleEntityResult(key, res);
            label.isDirty = false;
          } catch {}
        }
      }
    }
  }

  private handleEntityResult(key: string, result: unknown): void {
    if (result && typeof (result as Promise<unknown>).then === "function") {
      (result as Promise<unknown>)
        .then((entityId) => {
          if (entityId) this.entityMap.set(key, String(entityId));
        })
        .catch(() => {});
    } else if (result) {
      this.entityMap.set(key, String(result));
    }
  }

  public clear(): void {
    const chart = this.getChart();
    if (chart && typeof chart.removeEntity === "function") {
      for (const entityId of this.entityMap.values()) {
        try {
          chart.removeEntity(entityId);
        } catch {}
      }
    }
    this.entityMap.clear();
    this.barTimes.clear();
    this.store.clear();
  }
}
