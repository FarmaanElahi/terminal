/**
 * VisualEventsRenderer — Host Renderer for Imperative Pine Script Drawings
 *
 * Implements the Opus Aether Pine Transpiler Host Rendering Contract:
 * https://github.com/Opus-Aether-AI/pine-transpiler/blob/main/docs/HOST_RENDERING_CONTRACT.md
 *
 * Consumes the `__visualEvents` stream emitted by the transpiled indicator
 * on each bar to render stateful drawing handles (box, line, label, table)
 * via TradingView Chart Line Tools & Canvas Overlay.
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
}

export class VisualEventsStore {
  public boxes: Map<number, BoxDrawing> = new Map();
  public lines: Map<number, LineDrawing> = new Map();
  public labels: Map<number, LabelDrawing> = new Map();
  public tables: Map<number, TableDrawing> = new Map();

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
        border_color: typeof args[4] === "string" ? args[4] : undefined,
        border_width: typeof args[5] === "number" ? args[5] : undefined,
        bgcolor: typeof args[7] === "string" ? args[7] : undefined,
      });
    } else if (method === "delete") {
      this.boxes.delete(id);
    } else if (this.boxes.has(id)) {
      const box = this.boxes.get(id)!;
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
          box.bgcolor = String(args[1]);
          break;
        case "set_border_color":
          box.border_color = String(args[1]);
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
        color: typeof args[5] === "string" ? args[5] : undefined,
        width: typeof args[7] === "number" ? args[7] : undefined,
      });
    } else if (method === "delete") {
      this.lines.delete(id);
    } else if (this.lines.has(id)) {
      const line = this.lines.get(id)!;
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
          line.color = String(args[1]);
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
        color: typeof args[5] === "string" ? args[5] : undefined,
        style: typeof args[6] === "string" ? args[6] : undefined,
        textcolor: typeof args[7] === "string" ? args[7] : undefined,
      });
    } else if (method === "delete") {
      this.labels.delete(id);
    } else if (this.labels.has(id)) {
      const label = this.labels.get(id)!;
      switch (method) {
        case "set_text":
          label.text = String(args[1] ?? "");
          break;
        case "set_xy":
          label.x = Number(args[1]);
          label.y = Number(args[2]);
          break;
        case "set_color":
          label.color = String(args[1]);
          break;
        case "set_textcolor":
          label.textcolor = String(args[1]);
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
        bgcolor: typeof args[3] === "string" ? args[3] : undefined,
        cells: new Map(),
      });
    } else if (method === "delete") {
      this.tables.delete(id);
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
        text_color: typeof args[6] === "string" ? args[6] : undefined,
        bgcolor: typeof args[8] === "string" ? args[8] : undefined,
      });
    } else if (method === "clear" && this.tables.has(id)) {
      const table = this.tables.get(id)!;
      table.cells.clear();
    }
  }

  public clear(): void {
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

  constructor(private getChart: () => any) {}

  /**
   * Called on every bar calculate with the returned plot values and __visualEvents
   */
  public handleBarOutput(values: unknown): void {
    if (!values || typeof values !== "object") return;

    const events = (values as any).__visualEvents as VisualEvent[] | undefined;
    if (Array.isArray(events) && events.length > 0) {
      this.store.processEvents(events);
      this.syncToTradingView();
    }
  }

  /**
   * Synchronize current store state with TradingView's Line Tools shapes
   */
  public syncToTradingView(): void {
    const chart = this.getChart();
    if (!chart || typeof chart.createMultipointShape !== "function") return;

    // 1. Sync Boxes -> TradingView 'rectangle' multipoint shape
    for (const [id, box] of this.store.boxes.entries()) {
      const key = `box_${id}`;
      if (!this.entityMap.has(key)) {
        try {
          const res = chart.createMultipointShape(
            [
              { time: Math.floor(box.left / 1000), price: box.top },
              { time: Math.floor(box.right / 1000), price: box.bottom },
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
              },
            }
          );
          if (res && typeof (res as Promise<unknown>).then === "function") {
            (res as Promise<unknown>).then((id) => { if (id) this.entityMap.set(key, String(id)); }).catch(() => {});
          } else if (res) {
            this.entityMap.set(key, String(res));
          }
        } catch (e) {
          // Chart may still be initializing or points off-screen
        }
      }
    }

    // 2. Sync Lines -> TradingView 'trend_line' shape
    for (const [id, line] of this.store.lines.entries()) {
      const key = `line_${id}`;
      if (!this.entityMap.has(key)) {
        try {
          const res = chart.createMultipointShape(
            [
              { time: Math.floor(line.x1 / 1000), price: line.y1 },
              { time: Math.floor(line.x2 / 1000), price: line.y2 },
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
          if (res && typeof (res as Promise<unknown>).then === "function") {
            (res as Promise<unknown>).then((id) => { if (id) this.entityMap.set(key, String(id)); }).catch(() => {});
          } else if (res) {
            this.entityMap.set(key, String(res));
          }
        } catch (e) {}
      }
    }

    // 3. Clean up deleted entities
    for (const [key, entityId] of this.entityMap.entries()) {
      const [ns, idStr] = key.split("_");
      const id = Number(idStr);
      let exists = false;
      if (ns === "box") exists = this.store.boxes.has(id);
      if (ns === "line") exists = this.store.lines.has(id);
      if (ns === "label") exists = this.store.labels.has(id);

      if (!exists) {
        try {
          if (typeof chart.removeEntity === "function") {
            chart.removeEntity(entityId);
          }
        } catch (e) {}
        this.entityMap.delete(key);
      }
    }
  }

  public clear(): void {
    const chart = this.getChart();
    if (chart && typeof chart.removeEntity === "function") {
      for (const entityId of this.entityMap.values()) {
        try {
          chart.removeEntity(entityId);
        } catch (e) {}
      }
    }
    this.entityMap.clear();
    this.store.clear();
  }
}
