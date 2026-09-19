/**
 * TradingView LocalStorageSaveLoadAdapter.
 *
 * Direct implementation of TradingView's official LocalStorageSaveLoadAdapter reference.
 * Supports chart layouts, study templates, drawing templates, chart templates,
 * and separate line tool (drawings) storage.
 */

export interface ChartMetaInfo {
  id: string | number;
  name: string;
  symbol: string;
  resolution: string;
  timestamp: number;
}

export interface ChartData {
  id?: string | number;
  name: string;
  symbol: string;
  resolution: string;
  content: string;
  timestamp?: number;
}

export interface StudyTemplateMetaInfo {
  name: string;
}

export interface StudyTemplateData {
  name: string;
  content: string;
}

export interface DrawingTemplate {
  name: string;
  toolName: string;
  content: string;
}

export interface ChartTemplateContent {
  [key: string]: any;
}

export interface ChartTemplate {
  content: ChartTemplateContent;
}

export interface SavedChartTemplate extends ChartTemplate {
  name: string;
}

export interface LineToolsAndGroupsState {
  sources?: Map<string, any>;
  groups?: Map<string, any>;
}

export type LineToolsAndGroupsLoadRequestType = "all" | "symbol";
export type LineToolsAndGroupsLoadRequestContext = any;

export interface SavedChartData extends ChartData {
  timestamp: number;
  id: string;
}

export const storageKeys = {
  charts: "LocalStorageSaveLoadAdapter_charts",
  studyTemplates: "LocalStorageSaveLoadAdapter_studyTemplates",
  drawingTemplates: "LocalStorageSaveLoadAdapter_drawingTemplates",
  chartTemplates: "LocalStorageSaveLoadAdapter_chartTemplates",
  drawings: "LocalStorageSaveLoadAdapter_drawings",
} as const;

type LayoutDrawings = Record<string, any>;
type SavedDrawings = Record<string, LayoutDrawings>;

export class LocalStorageSaveLoadAdapter {
  private _charts: SavedChartData[] = [];
  private _studyTemplates: StudyTemplateData[] = [];
  private _drawingTemplates: DrawingTemplate[] = [];
  private _chartTemplates: SavedChartTemplate[] = [];
  private _isDirty = false;
  protected _drawings: SavedDrawings = {};
  private _intervalId: any = null;

  public constructor() {
    this._charts = (
      this._getFromLocalStorage<SavedChartData[]>(storageKeys.charts) ?? []
    ).filter(
      (c) =>
        c &&
        c.id &&
        typeof c.content === "string" &&
        c.content !== "undefined" &&
        c.content.trim() !== "",
    );
    this._studyTemplates =
      this._getFromLocalStorage<StudyTemplateData[]>(
        storageKeys.studyTemplates,
      ) ?? [];
    this._drawingTemplates =
      this._getFromLocalStorage<DrawingTemplate[]>(
        storageKeys.drawingTemplates,
      ) ?? [];
    this._chartTemplates =
      this._getFromLocalStorage<SavedChartTemplate[]>(
        storageKeys.chartTemplates,
      ) ?? [];
    this._drawings =
      this._getFromLocalStorage<SavedDrawings>(storageKeys.drawings) ?? {};

    if (typeof window !== "undefined") {
      this._intervalId = setInterval(() => {
        if (this._isDirty) {
          this._saveAllToLocalStorage();
          this._isDirty = false;
        }
      }, 1000);
    }
  }

  public getAllCharts(): Promise<ChartMetaInfo[]> {
    // Sort newest first so load_last_chart picks up the latest layout
    const sorted = [...this._charts].sort(
      (a, b) => (b.timestamp || 0) - (a.timestamp || 0),
    );
    return Promise.resolve(sorted);
  }

  public removeChart(id: string | number): Promise<void> {
    const idStr = String(id);
    for (let i = 0; i < this._charts.length; ++i) {
      const chart = this._charts[i];
      if (chart && String(chart.id) === idStr) {
        this._charts.splice(i, 1);
        this._isDirty = true;
        this._saveAllToLocalStorage();
        return Promise.resolve();
      }
    }
    return Promise.reject(new Error("The chart does not exist"));
  }

  public saveChart(chartData: ChartData): Promise<string> {
    if (!chartData || !chartData.content || chartData.content === "undefined") {
      return Promise.reject(
        new Error("Cannot save chart with empty or undefined content"),
      );
    }

    const idStr = String(chartData.id || this._generateUniqueChartId());
    const existingIndex = this._charts.findIndex(
      (c) => String(c.id) === idStr,
    );
    if (existingIndex !== -1) {
      this._charts.splice(existingIndex, 1);
    }

    const savedChartData: SavedChartData = {
      ...chartData,
      id: idStr,
      timestamp: chartData.timestamp || Math.round(Date.now() / 1000),
    };
    this._charts.push(savedChartData);
    this._isDirty = true;
    this._saveAllToLocalStorage();
    return Promise.resolve(savedChartData.id);
  }

  public getChartContent(id: string | number): Promise<string> {
    const idStr = String(id);
    for (let i = 0; i < this._charts.length; ++i) {
      const chart = this._charts[i];
      if (chart && String(chart.id) === idStr) {
        const content = chart.content;
        if (!content || content === "undefined") {
          return Promise.reject(new Error("Chart content is invalid"));
        }
        return Promise.resolve(content);
      }
    }
    return Promise.reject(new Error("The chart does not exist"));
  }

  public removeStudyTemplate(
    studyTemplateData: StudyTemplateMetaInfo,
  ): Promise<void> {
    for (let i = 0; i < this._studyTemplates.length; ++i) {
      const item = this._studyTemplates[i];
      if (item && item.name === studyTemplateData.name) {
        this._studyTemplates.splice(i, 1);
        this._isDirty = true;
        this._saveAllToLocalStorage();
        return Promise.resolve();
      }
    }
    return Promise.reject(new Error("The study template does not exist"));
  }

  public getStudyTemplateContent(
    studyTemplateData: StudyTemplateMetaInfo,
  ): Promise<string> {
    for (let i = 0; i < this._studyTemplates.length; ++i) {
      const item = this._studyTemplates[i];
      if (item && item.name === studyTemplateData.name) {
        return Promise.resolve(item.content);
      }
    }
    return Promise.reject(new Error("The study template does not exist"));
  }

  public saveStudyTemplate(
    studyTemplateData: StudyTemplateData,
  ): Promise<void> {
    for (let i = 0; i < this._studyTemplates.length; ++i) {
      const item = this._studyTemplates[i];
      if (item && item.name === studyTemplateData.name) {
        this._studyTemplates.splice(i, 1);
        break;
      }
    }
    this._studyTemplates.push(studyTemplateData);
    this._isDirty = true;
    this._saveAllToLocalStorage();
    return Promise.resolve();
  }

  public getAllStudyTemplates(): Promise<StudyTemplateData[]> {
    return Promise.resolve(this._studyTemplates);
  }

  public removeDrawingTemplate(
    toolName: string,
    templateName: string,
  ): Promise<void> {
    for (let i = 0; i < this._drawingTemplates.length; ++i) {
      const item = this._drawingTemplates[i];
      if (
        item &&
        item.name === templateName &&
        item.toolName === toolName
      ) {
        this._drawingTemplates.splice(i, 1);
        this._isDirty = true;
        this._saveAllToLocalStorage();
        return Promise.resolve();
      }
    }
    return Promise.reject(new Error("The drawing template does not exist"));
  }

  public loadDrawingTemplate(
    toolName: string,
    templateName: string,
  ): Promise<string> {
    for (let i = 0; i < this._drawingTemplates.length; ++i) {
      const item = this._drawingTemplates[i];
      if (
        item &&
        item.name === templateName &&
        item.toolName === toolName
      ) {
        return Promise.resolve(item.content);
      }
    }
    return Promise.reject(new Error("The drawing template does not exist"));
  }

  public saveDrawingTemplate(
    toolName: string,
    templateName: string,
    content: string,
  ): Promise<void> {
    for (let i = 0; i < this._drawingTemplates.length; ++i) {
      const item = this._drawingTemplates[i];
      if (
        item &&
        item.name === templateName &&
        item.toolName === toolName
      ) {
        this._drawingTemplates.splice(i, 1);
        break;
      }
    }
    this._drawingTemplates.push({
      name: templateName,
      content: content,
      toolName: toolName,
    });
    this._isDirty = true;
    this._saveAllToLocalStorage();
    return Promise.resolve();
  }

  public getDrawingTemplates(): Promise<string[]> {
    return Promise.resolve(
      this._drawingTemplates.map(function (template: DrawingTemplate) {
        return template.name;
      }),
    );
  }

  public async getAllChartTemplates(): Promise<string[]> {
    return this._chartTemplates.map((x) => x.name);
  }

  public async saveChartTemplate(
    templateName: string,
    content: ChartTemplateContent,
  ): Promise<void> {
    const theme = this._chartTemplates.find((x) => x.name === templateName);
    if (theme) {
      theme.content = content;
    } else {
      this._chartTemplates.push({ name: templateName, content });
    }
    this._isDirty = true;
    this._saveAllToLocalStorage();
  }

  public async removeChartTemplate(templateName: string): Promise<void> {
    this._chartTemplates = this._chartTemplates.filter(
      (x) => x.name !== templateName,
    );
    this._isDirty = true;
    this._saveAllToLocalStorage();
  }

  public async getChartTemplateContent(
    templateName: string,
  ): Promise<ChartTemplate> {
    const content = this._chartTemplates.find(
      (x) => x.name === templateName,
    )?.content;
    return {
      content: content ? structuredClone(content) : ({} as ChartTemplateContent),
    };
  }

  // Only used if `saveload_separate_drawings_storage` featureset is enabled
  public async saveLineToolsAndGroups(
    layoutId: string,
    chartId: string | number,
    state: LineToolsAndGroupsState,
  ): Promise<void> {
    const drawings = state.sources;
    if (!drawings) return;

    const key = this._getDrawingKey(layoutId, chartId);
    if (!this._drawings[key]) {
      this._drawings[key] = {};
    }

    for (const [toolKey, toolState] of drawings) {
      if (toolState === null) {
        delete this._drawings[key][toolKey];
      } else {
        this._drawings[key][toolKey] = toolState;
      }
    }
    this._isDirty = true;
    this._saveAllToLocalStorage();
  }

  // Only used if `saveload_separate_drawings_storage` featureset is enabled
  public async loadLineToolsAndGroups(
    layoutId: string | undefined,
    chartId: string | number,
    _requestType: LineToolsAndGroupsLoadRequestType,
    _requestContext: LineToolsAndGroupsLoadRequestContext,
  ): Promise<Partial<LineToolsAndGroupsState> | null> {
    if (!layoutId) {
      return null;
    }
    const rawSources = this._drawings[this._getDrawingKey(layoutId, chartId)];
    if (!rawSources) return null;
    const sources = new Map();

    for (const [key, state] of Object.entries(rawSources)) {
      sources.set(key, state);
    }

    return {
      sources,
    };
  }

  private _generateUniqueChartId(): string {
    const existingIds = this._charts.map((i) => String(i.id));
    while (true) {
      const uid = Math.random().toString(16).slice(2);
      if (!existingIds.includes(uid)) {
        return uid;
      }
    }
  }

  protected _getFromLocalStorage<T extends unknown>(key: string): T | null {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const dataFromStorage = window.localStorage.getItem(key);
    try {
      return JSON.parse(dataFromStorage || "null");
    } catch {
      return null;
    }
  }

  protected _saveToLocalStorage(key: string, data: any): void {
    if (typeof window === "undefined" || !window.localStorage) return;
    const dataString = JSON.stringify(data);
    window.localStorage.setItem(key, dataString);
  }

  protected _saveAllToLocalStorage(): void {
    this._saveToLocalStorage(storageKeys.charts, this._charts);
    this._saveToLocalStorage(
      storageKeys.studyTemplates,
      this._studyTemplates,
    );
    this._saveToLocalStorage(
      storageKeys.drawingTemplates,
      this._drawingTemplates,
    );
    this._saveToLocalStorage(
      storageKeys.chartTemplates,
      this._chartTemplates,
    );
    this._saveToLocalStorage(storageKeys.drawings, this._drawings);
  }

  private _getDrawingKey(
    layoutId: string,
    chartId: string | number,
  ): string {
    return `${layoutId}/${chartId}`;
  }

  public dispose(): void {
    if (this._intervalId) {
      clearInterval(this._intervalId);
      this._intervalId = null;
    }
  }
}

export const localSaveLoadAdapter = new LocalStorageSaveLoadAdapter();
