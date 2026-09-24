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
 * - label  -> TradingView Drawings API (balloon / callout, 100% read-only)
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
    if (!Array.isArray(events)) return;

    for (const ev of events) {
      if (!ev || !ev.call) continue;

      const [ns, method] = ev.call.split(".");
      const id = ev.pineHandleId;

      if (!ns || id === undefined) continue;

      switch (ns) {
        case "box":
          this.handleBoxEvent(method, id, ev.args);
          break;
        case "line":
          this.handleLineEvent(method, id, ev.args);
          break;
        case "label":
          this.handleLabelEvent(method, id, ev.args);
          break;
        case "table":
          this.handleTableEvent(method, id, ev.args);
          break;
      }
    }
  }

  private handleBoxEvent(method: string | undefined, id: number, args: unknown[]): void {
    if (method === "new") {
      this.boxes.set(id, {
        id,
        left: Number(args[0]),
        top: Number(args[1]),
        right: Number(args[2]),
        bottom: Number(args[3]),
        border_color: typeof args[4] === "string" && args[4] !== "na" ? args[4] : undefined,
        border_width: typeof args[5] === "number" ? args[5] : undefined,
        bgcolor: typeof args[7] === "string" && args[7] !== "na" ? args[7] : undefined,
        isDirty: true,
      });
    } else if (method === "delete") {
      this.boxes.delete(id);
      this.deletedHandles.push({ ns: "box", id });
    } else if (this.boxes.has(id)) {
      const box = this.boxes.get(id)!;
      box.isDirty = true;
      switch (method) {
        case "set_left":
          box.left = Number(args[1]);
          break;
        case "set_right":
          box.right = Number(args[1]);
          break;
        case "set_top":
          box.top = Number(args[1]);
          break;
        case "set_bottom":
          box.bottom = Number(args[1]);
          break;
        case "set_bgcolor":
          box.bgcolor = typeof args[1] === "string" && args[1] !== "na" ? String(args[1]) : undefined;
          break;
        case "set_border_color":
          box.border_color = typeof args[1] === "string" && args[1] !== "na" ? String(args[1]) : undefined;
          break;
        case "set_border_width":
          box.border_width = Number(args[1]);
          break;
      }
    }
  }

  private handleLineEvent(method: string | undefined, id: number, args: unknown[]): void {
    if (method === "new") {
      this.lines.set(id, {
        id,
        x1: Number(args[0]),
        y1: Number(args[1]),
        x2: Number(args[2]),
        y2: Number(args[3]),
        color: typeof args[5] === "string" && args[5] !== "na" ? args[5] : undefined,
        width: typeof args[7] === "number" ? args[7] : undefined,
        isDirty: true,
      });
    } else if (method === "delete") {
      this.lines.delete(id);
      this.deletedHandles.push({ ns: "line", id });
    } else if (this.lines.has(id)) {
      const line = this.lines.get(id)!;
      line.isDirty = true;
      switch (method) {
        case "set_xy1":
          line.x1 = Number(args[1]);
          line.y1 = Number(args[2]);
          break;
        case "set_xy2":
          line.x2 = Number(args[1]);
          line.y2 = Number(args[2]);
          break;
        case "set_color":
          line.color = typeof args[1] === "string" && args[1] !== "na" ? String(args[1]) : undefined;
          break;
        case "set_width":
          line.width = Number(args[1]);
          break;
      }
    }
  }

  private handleLabelEvent(method: string | undefined, id: number, args: unknown[]): void {
    if (method === "new") {
      this.labels.set(id, {
        id,
        x: Number(args[0]),
        y: Number(args[1]),
        text: String(args[2] ?? ""),
        yloc: typeof args[4] === "string" ? args[4] : undefined,
        color: typeof args[5] === "string" && args[5] !== "na" ? args[5] : undefined,
        style: typeof args[6] === "string" ? args[6] : undefined,
        textcolor: typeof args[7] === "string" && args[7] !== "na" ? args[7] : undefined,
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
      switch (method) {
        case "set_text":
          label.text = String(args[1] ?? "");
          break;
        case "set_xy":
          label.x = Number(args[1]);
          label.y = Number(args[2]);
          break;
        case "set_color":
          label.color = typeof args[1] === "string" && args[1] !== "na" ? String(args[1]) : undefined;
          break;
        case "set_textcolor":
          label.textcolor = typeof args[1] === "string" && args[1] !== "na" ? String(args[1]) : undefined;
          break;
      }
    }
  }

  private handleTableEvent(method: string | undefined, id: number, args: unknown[]): void {
    if (method === "new") {
      this.tables.set(id, {
        id,
        position: String(args[0] || "top_right"),
        columns: Number(args[1] || 1),
        rows: Number(args[2] || 1),
        bgcolor: typeof args[3] === "string" && args[3] !== "na" ? args[3] : undefined,
        border_color: typeof args[5] === "string" && args[5] !== "na" ? args[5] : undefined,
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
        text_color: typeof args[6] === "string" && args[6] !== "na" ? args[6] : undefined,
        text_size: typeof args[7] === "string" ? args[7] : undefined,
        bgcolor: typeof args[8] === "string" && args[8] !== "na" ? args[8] : undefined,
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

  constructor(private getChartApi: () => any) {}

  public sync(store: VisualEventsStore): void {
    const chart = this.getChartApi();
    if (!chart || typeof chart.createMultipointShape !== "function") return;

    // 1. Process deletions
    while (store.deletedHandles.length > 0) {
      const item = store.deletedHandles.pop();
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

    // 2. Sync Boxes -> TradingView 'rectangle' multipoint shape
    for (const [id, box] of store.boxes.entries()) {
      const key = `box_${id}`;
      if (!this.entityMap.has(key)) {
        try {
          // Coordinates in seconds
          const t1 = this.resolveTime(box.left);
          const t2 = this.resolveTime(box.right);

          const res = chart.createMultipointShape(
            [
              { time: t1, price: box.top },
              { time: t2, price: box.bottom },
            ],
            {
              shape: "rectangle",
              lock: true,              // Read-only: cannot be moved
              disableSelection: true, // Read-only: cannot be selected
              disableSave: true,      // Read-only: excluded from saved layouts
              disableUndo: true,      // Read-only: excluded from undo stack
              overrides: {
                backgroundColor: box.bgcolor || "rgba(33, 150, 243, 0.15)",
                color: box.border_color || "#2196F3",
                linewidth: box.border_width || 1,
                fillBackground: Boolean(box.bgcolor),
              },
            }
          );

          this.handleEntityResult(key, res);
          box.isDirty = false;
        } catch (err) {
          console.warn("[PineChart] Failed to create rectangle shape:", err);
        }
      }
    }

    // 3. Sync Lines -> TradingView 'trend_line' multipoint shape
    for (const [id, line] of store.lines.entries()) {
      const key = `line_${id}`;
      if (!this.entityMap.has(key)) {
        try {
          const t1 = this.resolveTime(line.x1);
          const t2 = this.resolveTime(line.x2);

          const res = chart.createMultipointShape(
            [
              { time: t1, price: line.y1 },
              { time: t2, price: line.y2 },
            ],
            {
              shape: "trend_line",
              lock: true,              // Read-only
              disableSelection: true, // Read-only
              disableSave: true,      // Read-only
              disableUndo: true,      // Read-only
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
          console.warn("[PineChart] Failed to create line shape:", err);
        }
      }
    }

    // 4. Sync Labels -> TradingView 'balloon' / 'callout' shape
    for (const [id, label] of store.labels.entries()) {
      const key = `label_${id}`;
      if (!this.entityMap.has(key)) {
        try {
          const t = this.resolveTime(label.x);
          const shapeType = label.style === "label_up" ? "arrow_up" : label.style === "label_down" ? "arrow_down" : "balloon";

          const res = chart.createShape(
            { time: t, price: label.y },
            {
              shape: shapeType,
              text: label.text || "",
              lock: true,              // Read-only
              disableSelection: true, // Read-only
              disableSave: true,      // Read-only
              disableUndo: true,      // Read-only
              overrides: {
                color: label.color || "#10B981",
                textcolor: label.textcolor || "#FFFFFF",
                fontsize: label.size === "small" ? 10 : label.size === "large" ? 16 : 12,
              },
            }
          );

          this.handleEntityResult(key, res);
          label.isDirty = false;
        } catch (err) {
          console.warn("[PineChart] Failed to create label shape:", err);
        }
      }
    }
  }

  private resolveTime(val: number): number {
    // If epoch milliseconds (> 1e11), convert to seconds
    if (val > 10000000000) {
      return Math.floor(val / 1000);
    }
    // Already in seconds
    return Math.floor(val);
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

  private isHistoricalCalculation = false;

  constructor(
    getChartApi: () => any,
    getContainer: () => HTMLElement | null
  ) {
    this.drawingsRenderer = new TVDrawingsRenderer(getChartApi);
    this.tableRenderer = new DOMTableRenderer(getContainer);
  }

  public startBatch(): void {
    this.isHistoricalCalculation = true;
  }

  public endBatch(): void {
    this.isHistoricalCalculation = false;
    this.commit();
  }

  public ingestBarEvents(events: unknown): void {
    if (Array.isArray(events) && events.length > 0) {
      this.store.processEvents(events as VisualEvent[]);

      // If not historical batching, commit immediately on new real-time bar
      if (!this.isHistoricalCalculation) {
        this.commit();
      }
    }
  }

  public commit(): void {
    this.drawingsRenderer.sync(this.store);
    this.tableRenderer.sync(this.store);
  }

  public clear(): void {
    this.store.clear();
    this.drawingsRenderer.clear();
    this.tableRenderer.clear();
  }
}
