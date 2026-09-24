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

/**
 * VisualEventsStore — Maintains stateful drawing handles for an indicator
 */
export class VisualEventsStore {
  public boxes: Map<number, BoxDrawing> = new Map();
  public lines: Map<number, LineDrawing> = new Map();
  public labels: Map<number, LabelDrawing> = new Map();
  public tables: Map<number, TableDrawing> = new Map();

  // Keep track of deleted IDs to remove corresponding chart shapes
  public deletedHandles: { ns: string; id: number }[] = [];

  /**
   * Process a batch of visual events from a bar calculation
   */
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
      const left = parseCoord(args[0]);
      const top = parseCoord(args[1]);
      const right = parseCoord(args[2]);
      const bottom = parseCoord(args[3]);
      const border_color = parseColor(args[4]) || style?.colors?.[1];
      const border_width = typeof args[5] === "number" ? args[5] : style?.linewidth ?? undefined;
      const bgcolor = parseColor(args[9]) || parseColor(args[7]) || style?.colors?.[0];

      this.boxes.set(id, {
        id,
        left,
        top,
        right,
        bottom,
        border_color,
        border_width,
        bgcolor,
        isDirty: true,
      });
      console.log(
        `%c[PineChart:Visual]%c box.new [id=${id}] left=${left}, top=${top}, right=${right}, bottom=${bottom}`,
        "color: #06b6d4; font-weight: bold;",
        ""
      );
    } else if (method === "delete") {
      this.boxes.delete(id);
      this.deletedHandles.push({ ns: "box", id });
      console.log(`%c[PineChart:Visual]%c box.delete [id=${id}]`, "color: #ef4444; font-weight: bold;", "");
    } else if (this.boxes.has(id)) {
      const box = this.boxes.get(id)!;
      box.isDirty = true;

      // When transpiler passes the handle object as args[0]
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
      const x1 = parseCoord(args[0]);
      const y1 = parseCoord(args[1]);
      const x2 = parseCoord(args[2]);
      const y2 = parseCoord(args[3]);
      const color = parseColor(args[6]) || parseColor(args[5]) || style?.colors?.[0];
      const width = typeof args[8] === "number" ? args[8] : typeof args[7] === "number" ? args[7] : style?.linewidth ?? undefined;

      this.lines.set(id, {
        id,
        x1,
        y1,
        x2,
        y2,
        color,
        width,
        isDirty: true,
      });
      console.log(
        `%c[PineChart:Visual]%c line.new [id=${id}] (${x1}, ${y1}) -> (${x2}, ${y2})`,
        "color: #06b6d4; font-weight: bold;",
        ""
      );
    } else if (method === "delete") {
      this.lines.delete(id);
      this.deletedHandles.push({ ns: "line", id });
      console.log(`%c[PineChart:Visual]%c line.delete [id=${id}]`, "color: #ef4444; font-weight: bold;", "");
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
      const x = parseCoord(args[0]);
      const y = parseCoord(args[1]);
      const text = String(args[2] ?? "");
      const xloc = typeof args[3] === "string" ? args[3] : undefined;
      const yloc = typeof args[4] === "string" ? args[4] : undefined;
      const color = parseColor(args[5]) || style?.colors?.[0];
      const lblStyle = typeof args[6] === "string" ? args[6] : undefined;
      const textcolor = parseColor(args[7]) || style?.colors?.[1];
      const size = typeof args[8] === "string" ? args[8] : undefined;
      const tooltip = typeof args[9] === "string" ? args[9] : undefined;

      this.labels.set(id, {
        id,
        x,
        y,
        text,
        xloc,
        yloc,
        color,
        style: lblStyle,
        textcolor,
        size,
        tooltip,
        isDirty: true,
      });

      console.log(
        `%c[PineChart:Visual]%c label.new [id=${id}] x=${x}, y=${y}, text="${text}"`,
        "color: #06b6d4; font-weight: bold;",
        ""
      );
    } else if (method === "delete") {
      this.labels.delete(id);
      this.deletedHandles.push({ ns: "label", id });
      console.log(`%c[PineChart:Visual]%c label.delete [id=${id}]`, "color: #ef4444; font-weight: bold;", "");
    } else if (this.labels.has(id)) {
      const label = this.labels.get(id)!;
      label.isDirty = true;

      // Handle object passed in args[0]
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

      console.log(
        `%c[PineChart:Visual]%c label.${method} [id=${id}] -> x=${label.x}, y=${label.y}, text="${label.text}"`,
        "color: #06b6d4; font-weight: bold;",
        ""
      );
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
      console.log(
        `%c[PineChart:Visual]%c table.new [id=${id}] pos=${args[0]} cols=${args[1]} rows=${args[2]}`,
        "color: #06b6d4; font-weight: bold;",
        ""
      );
    } else if (method === "delete") {
      this.tables.delete(id);
      this.deletedHandles.push({ ns: "table", id });
      console.log(`%c[PineChart:Visual]%c table.delete [id=${id}]`, "color: #ef4444; font-weight: bold;", "");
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
 * TVDrawingsRenderer — Synchronizes Box, Line, and Label drawings with TradingView Drawings API
 *
 * Enforces 100% read-only constraints:
 * - lock: true
 * - disableSelection: true
 * - disableSave: true
 * - disableUndo: true
 */
export class TVDrawingsRenderer {
  private entityMap: Map<string, string> = new Map(); // key: `${ns}_${id}`, val: tvEntityId

  constructor(
    private getChartApi: () => any,
    private resolveTime: (val: number, xloc?: string) => number
  ) {}

  public sync(store: VisualEventsStore): void {
    const chart = this.getChartApi();
    if (!chart) {
      console.warn("[PineChart:Visual] Cannot sync drawings: Chart API not available yet");
      return;
    }

    // 1. Process deletions
    while (store.deletedHandles.length > 0) {
      const item = store.deletedHandles.pop();
      if (!item) continue;
      const key = `${item.ns}_${item.id}`;
      const entityId = this.entityMap.get(key);
      if (entityId && typeof chart.removeEntity === "function") {
        try {
          chart.removeEntity(entityId);
          console.log(`%c[PineChart:Visual]%c Removed entity ${entityId} (${key})`, "color: #ef4444;", "");
        } catch (err) {
          console.warn(`[PineChart:Visual] Failed to remove entity ${entityId}:`, err);
        }
      }
      this.entityMap.delete(key);
    }

    let ownerStudyId: string | undefined;
    try {
      if (typeof chart.getAllStudies === "function") {
        const studies = chart.getAllStudies();
        if (Array.isArray(studies) && studies.length > 0) {
          ownerStudyId = String(studies[0].id);
        }
      }
    } catch {}

    // 2. Sync Boxes -> TradingView 'rectangle' multipoint shape
    if (typeof chart.createMultipointShape === "function") {
      for (const [id, box] of store.boxes.entries()) {
        const key = `box_${id}`;

        // Skip if coordinates are not fully defined yet (e.g. box.new(na, na, ...))
        if (
          !Number.isFinite(box.left) ||
          !Number.isFinite(box.top) ||
          !Number.isFinite(box.right) ||
          !Number.isFinite(box.bottom)
        ) {
          continue;
        }

        // If dirty and existing entity on chart, remove old entity before recreating
        if (box.isDirty && this.entityMap.has(key)) {
          const oldEntityId = this.entityMap.get(key);
          if (oldEntityId && typeof chart.removeEntity === "function") {
            try {
              chart.removeEntity(oldEntityId);
            } catch {}
          }
          this.entityMap.delete(key);
        }

        if (!this.entityMap.has(key)) {
          try {
            const t1 = this.resolveTime(box.left, box.xloc);
            const t2 = this.resolveTime(box.right, box.xloc);

            console.log(
              `%c[PineChart:Visual]%c Creating rectangle [id=${id}]: (${t1}, ${box.top}) -> (${t2}, ${box.bottom})`,
              "color: #10b981; font-weight: bold;",
              ""
            );

            const res = chart.createMultipointShape(
              [
                { time: t1, price: box.top },
                { time: t2, price: box.bottom },
              ],
              {
                shape: "rectangle",
                lock: true,              // 100% Read-only
                disableSelection: true, // 100% Read-only
                disableSave: true,      // 100% Read-only
                disableUndo: true,      // 100% Read-only
                filled: Boolean(box.bgcolor),
                showInObjectsTree: false,
                zOrder: "top",
                ...(ownerStudyId ? { ownerStudyId } : {}),
                overrides: {
                  backgroundColor: box.bgcolor || "rgba(33, 150, 243, 0.18)",
                  color: box.border_color || "#2196F3",
                  linewidth: box.border_width || 1,
                  fillBackground: Boolean(box.bgcolor),
                },
              }
            );

            this.handleEntityResult(key, res);
            box.isDirty = false;
          } catch (err) {
            console.warn("[PineChart:Visual] Failed to create rectangle shape:", err);
          }
        }
      }
    }

    // 3. Sync Lines -> TradingView 'trend_line' multipoint shape
    if (typeof chart.createMultipointShape === "function") {
      for (const [id, line] of store.lines.entries()) {
        const key = `line_${id}`;

        if (
          !Number.isFinite(line.x1) ||
          !Number.isFinite(line.y1) ||
          !Number.isFinite(line.x2) ||
          !Number.isFinite(line.y2)
        ) {
          continue;
        }

        if (line.isDirty && this.entityMap.has(key)) {
          const oldEntityId = this.entityMap.get(key);
          if (oldEntityId && typeof chart.removeEntity === "function") {
            try {
              chart.removeEntity(oldEntityId);
            } catch {}
          }
          this.entityMap.delete(key);
        }

        if (!this.entityMap.has(key)) {
          try {
            const t1 = this.resolveTime(line.x1, line.xloc);
            const t2 = this.resolveTime(line.x2, line.xloc);

            console.log(
              `%c[PineChart:Visual]%c Creating trend_line [id=${id}]: (${t1}, ${line.y1}) -> (${t2}, ${line.y2})`,
              "color: #10b981; font-weight: bold;",
              ""
            );

            const res = chart.createMultipointShape(
              [
                { time: t1, price: line.y1 },
                { time: t2, price: line.y2 },
              ],
              {
                shape: "trend_line",
                lock: true,              // 100% Read-only
                disableSelection: true, // 100% Read-only
                disableSave: true,      // 100% Read-only
                disableUndo: true,      // 100% Read-only
                showInObjectsTree: false,
                zOrder: "top",
                ...(ownerStudyId ? { ownerStudyId } : {}),
                overrides: {
                  linecolor: line.color || "#FF9800",
                  linewidth: line.width || 1,
                  extendLeft: line.extend === "left" || line.extend === "both",
                  extendRight: line.extend === "right" || line.extend === "both",
                },
              }
            );

            this.handleEntityResult(key, res);
            line.isDirty = false;
          } catch (err) {
            console.warn("[PineChart:Visual] Failed to create line shape:", err);
          }
        }
      }
    }

    // 4. Sync Labels -> TradingView 'text' / 'arrow_up' / 'arrow_down' shape
    if (typeof chart.createShape === "function") {
      for (const [id, label] of store.labels.entries()) {
        const key = `label_${id}`;

        const ylocStr = String(label.yloc || "").toLowerCase();
        const isStickedAbove = ylocStr.includes("abovebar");
        const isStickedBelow = ylocStr.includes("belowbar");
        const isSticked = isStickedAbove || isStickedBelow;

        // Skip if coordinates are uninitialized or NaN (e.g. label.new(na, na, ...))
        // StickedPoint anchors directly to high/low channel, so numeric price is not mandatory
        if (!Number.isFinite(label.x) || (!Number.isFinite(label.y) && !isSticked)) {
          continue;
        }

        if (label.isDirty && this.entityMap.has(key)) {
          const oldEntityId = this.entityMap.get(key);
          if (oldEntityId && typeof chart.removeEntity === "function") {
            try {
              chart.removeEntity(oldEntityId);
            } catch {}
          }
          this.entityMap.delete(key);
        }

        if (!this.entityMap.has(key)) {
          try {
            const t = this.resolveTime(label.x, label.xloc);

            // Arrow shape as requested: arrow_down / arrow_up based on style and yloc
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

            // StickedPoint: Determined by an OHLC price channel ('high' or 'low') on a bar at a specified timestamp.
            // PricedPoint: Determined by a numeric price on a bar at a specified timestamp.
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

            console.log(
              `%c[PineChart:Visual]%c Creating label [id=${id}] shape="${shapeType}" at (${t}, ${point.channel ? `channel:${point.channel}` : `price:${point.price}`}): "${label.text}"`,
              "color: #10b981; font-weight: bold;",
              ""
            );

            const fontSize = label.size === "small" ? 10 : label.size === "large" ? 15 : 12;
            const shapeColor = label.color || "#2962FF";
            const rawTextColor = label.textcolor || "#FFFFFF";

            const res = chart.createShape(
              point as any,
              {
                shape: shapeType,
                text: label.text || "",
                lock: true,              // 100% Read-only
                disableSelection: true, // 100% Read-only
                disableSave: true,      // 100% Read-only
                disableUndo: true,      // 100% Read-only
                filled: true,
                showInObjectsTree: false,
                zOrder: "top",
                ...(ownerStudyId ? { ownerStudyId } : {}),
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
          } catch (err) {
            console.warn("[PineChart:Visual] Failed to create label shape:", err);
          }
        }
      }
    }
  }

  private handleEntityResult(key: string, result: unknown): void {
    if (result && typeof (result as Promise<unknown>).then === "function") {
      (result as Promise<unknown>)
        .then((entityId) => {
          if (entityId) {
            this.entityMap.set(key, String(entityId));
            console.log(`%c[PineChart:Visual]%c Created shape for ${key} -> entityId: ${entityId}`, "color: #10b981;", "");
          }
        })
        .catch((err) => {
          console.warn(`[PineChart:Visual] Promise error creating shape for ${key}:`, err);
        });
    } else if (result) {
      this.entityMap.set(key, String(result));
      console.log(`%c[PineChart:Visual]%c Created shape for ${key} -> entityId: ${result}`, "color: #10b981;", "");
    }
  }

  public clear(): void {
    const chart = this.getChartApi();
    if (chart && typeof chart.removeEntity === "function") {
      for (const entityId of this.entityMap.values()) {
        try {
          chart.removeEntity(entityId);
        } catch {}
      }
    }
    this.entityMap.clear();
  }
}

/**
 * DOMTableRenderer — Viewport HTML Overlay for Pine Script Tables
 *
 * Mounts an absolute transparent overlay container over the chart.
 * Renders CSS Grid / HTML tables according to Pine position semantics:
 * - top_right, top_left, bottom_right, bottom_left, middle_center, etc.
 * Uses pointer-events: none so clicks pass straight to the chart.
 */
export class DOMTableRenderer {
  private overlayRoot: HTMLElement | null = null;
  private tableElements: Map<number, HTMLElement> = new Map();

  constructor(private getContainer: () => HTMLElement | null) {}

  private ensureRoot(): HTMLElement | null {
    if (this.overlayRoot && this.overlayRoot.isConnected) {
      return this.overlayRoot;
    }

    const container = this.getContainer();
    if (!container) return null;

    let root = container.querySelector(".pinechart-tables-overlay") as HTMLElement | null;
    if (!root) {
      root = document.createElement("div");
      root.className = "pinechart-tables-overlay";
      Object.assign(root.style, {
        position: "absolute",
        inset: "0",
        pointerEvents: "none",
        zIndex: "6",
        overflow: "hidden",
        userSelect: "none",
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      });
      container.appendChild(root);
    }

    this.overlayRoot = root;
    return root;
  }

  public sync(store: VisualEventsStore): void {
    const root = this.ensureRoot();
    if (!root) return;

    // Handle table deletions
    for (const [id, el] of this.tableElements.entries()) {
      if (!store.tables.has(id)) {
        el.remove();
        this.tableElements.delete(id);
      }
    }

    // Render active tables
    for (const [id, table] of store.tables.entries()) {
      if (!table.isDirty && this.tableElements.has(id)) continue;

      let el = this.tableElements.get(id);
      if (!el) {
        el = document.createElement("div");
        el.className = `pinechart-table pinechart-table-${id}`;
        Object.assign(el.style, {
          position: "absolute",
          pointerEvents: "none",
          backgroundColor: table.bgcolor || "#1a1e29",
          border: `${table.border_width || 1}px solid ${table.border_color || "#2a2e39"}`,
          borderRadius: "4px",
          boxShadow: "0 4px 12px rgba(0,0,0,0.5)",
          padding: "2px",
          display: "grid",
          gridTemplateColumns: `repeat(${table.columns}, minmax(40px, auto))`,
          gap: "1px",
        });

        this.applyPosition(el, table.position);
        root.appendChild(el);
        this.tableElements.set(id, el);
      }

      // Render cells
      el.innerHTML = "";
      for (let r = 0; r < table.rows; r++) {
        for (let c = 0; c < table.columns; c++) {
          const cellKey = `${c}_${r}`;
          const cell = table.cells.get(cellKey);
          const cellDiv = document.createElement("div");
          Object.assign(cellDiv.style, {
            padding: "4px 8px",
            backgroundColor: cell?.bgcolor || "transparent",
            color: cell?.text_color || "#e0e3eb",
            fontSize: cell?.text_size === "small" ? "10px" : cell?.text_size === "large" ? "14px" : "11px",
            fontWeight: "500",
            textAlign: "center",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            whiteSpace: "nowrap",
          });
          cellDiv.textContent = cell?.text || "";
          el.appendChild(cellDiv);
        }
      }

      table.isDirty = false;
    }
  }

  private applyPosition(el: HTMLElement, pos: string): void {
    switch (pos) {
      case "top_right":
        Object.assign(el.style, { top: "12px", right: "12px", bottom: "auto", left: "auto" });
        break;
      case "top_left":
        Object.assign(el.style, { top: "12px", left: "60px", bottom: "auto", right: "auto" });
        break;
      case "bottom_right":
        Object.assign(el.style, { bottom: "32px", right: "60px", top: "auto", left: "auto" });
        break;
      case "bottom_left":
        Object.assign(el.style, { bottom: "32px", left: "60px", top: "auto", right: "auto" });
        break;
      case "middle_center":
        Object.assign(el.style, {
          top: "50%",
          left: "50%",
          transform: "translate(-50%, -50%)",
        });
        break;
      default:
        Object.assign(el.style, { top: "12px", right: "12px" });
        break;
    }
  }

  public clear(): void {
    if (this.overlayRoot) {
      this.overlayRoot.innerHTML = "";
    }
    this.tableElements.clear();
  }
}

/**
 * VisualEventsHostBridge — Connects PineJS indicator calculation stream to Host Renderers
 */
export class VisualEventsHostBridge {
  public store: VisualEventsStore = new VisualEventsStore();
  public drawingsRenderer: TVDrawingsRenderer;
  public tableRenderer: DOMTableRenderer;

  // Mapping from bar_index to Unix timestamp in milliseconds
  public barTimes: Map<number, number> = new Map();

  constructor(
    private getChartApi: () => any,
    getContainer: () => HTMLElement | null
  ) {
    this.drawingsRenderer = new TVDrawingsRenderer(getChartApi, (val, xloc) => this.resolveTime(val, xloc));
    this.tableRenderer = new DOMTableRenderer(getContainer);
  }

  /**
   * Record the open timestamp (ms) of a bar by its bar_index
   */
  public recordBarTime(barIndex: number, timeMs: number): void {
    if (Number.isFinite(barIndex) && Number.isFinite(timeMs) && timeMs > 0) {
      this.barTimes.set(barIndex, timeMs);
    }
  }

  /**
   * Resolve an arbitrary coordinate (bar_index, epoch ms, or epoch s) to Unix seconds for TradingView
   */
  public resolveTime(val: number, xloc?: string): number {
    if (!Number.isFinite(val)) {
      return Math.floor(Date.now() / 1000);
    }

    // 1. If explicitly bar_time, or already epoch milliseconds (> 1e11)
    if (xloc === "bar_time" || val > 10000000000) {
      return Math.floor(val / 1000);
    }

    // 2. If already epoch seconds (> 1e8, i.e. year 1973+)
    if (val > 100000000) {
      return Math.floor(val);
    }

    // 3. Otherwise, val represents a bar_index (e.g. 0, 10, 150)
    const barIndex = Math.round(val);
    if (this.barTimes.has(barIndex)) {
      return Math.floor(this.barTimes.get(barIndex)! / 1000);
    }

    // If out of range, interpolate or extrapolate using known bars
    const sortedIndices = Array.from(this.barTimes.keys()).sort((a, b) => a - b);
    const firstIdx = sortedIndices[0];
    const lastIdx = sortedIndices[sortedIndices.length - 1];

    if (
      sortedIndices.length >= 2 &&
      typeof firstIdx === "number" &&
      typeof lastIdx === "number"
    ) {
      const firstTime = this.barTimes.get(firstIdx);
      const lastTime = this.barTimes.get(lastIdx);
      if (typeof firstTime === "number" && typeof lastTime === "number") {
        const avgStepMs = (lastTime - firstTime) / (lastIdx - firstIdx || 1);

        if (barIndex > lastIdx) {
          const extrapolatedMs = lastTime + (barIndex - lastIdx) * avgStepMs;
          return Math.floor(extrapolatedMs / 1000);
        }
        if (barIndex < firstIdx) {
          const extrapolatedMs = firstTime - (firstIdx - barIndex) * avgStepMs;
          return Math.floor(extrapolatedMs / 1000);
        }
      }
    } else if (typeof firstIdx === "number") {
      const singleTime = this.barTimes.get(firstIdx);
      if (typeof singleTime === "number") {
        return Math.floor(singleTime / 1000);
      }
    }

    // Fallback: chart visible range end, or current time
    try {
      const chart = this.getChartApi();
      if (chart && typeof chart.getVisibleRange === "function") {
        const vr = chart.getVisibleRange();
        if (vr && Number.isFinite(vr.to)) {
          return Math.floor(vr.to);
        }
      }
    } catch {}

    // Fallback: current time in seconds
    return Math.floor(Date.now() / 1000);
  }

  public ingestBarEvents(events: unknown): void {
    if (Array.isArray(events) && events.length > 0) {
      this.store.processEvents(events as VisualEvent[]);
    }
  }

  public commit(): void {
    console.log(
      `%c[PineChart:Visual]%c Committing drawings sync: ${this.store.boxes.size} boxes, ${this.store.lines.size} lines, ${this.store.labels.size} labels, ${this.store.tables.size} tables (known bar times: ${this.barTimes.size})`,
      "color: #8b5cf6; font-weight: bold;",
      ""
    );
    this.drawingsRenderer.sync(this.store);
    this.tableRenderer.sync(this.store);
  }

  public clear(): void {
    this.barTimes.clear();
    this.store.clear();
    this.drawingsRenderer.clear();
    this.tableRenderer.clear();
  }
}
