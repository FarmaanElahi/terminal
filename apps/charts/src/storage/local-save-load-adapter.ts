/**
 * TradingView save_load_adapter backed completely by window.localStorage.
 * Stores chart layouts, drawings, and indicator templates without cloud sync.
 */

export interface ChartMeta {
  id: string;
  name: string;
  symbol: string;
  resolution: string;
  timestamp: number;
}

export interface ChartData {
  id?: string;
  name: string;
  symbol: string;
  resolution: string;
  content: string;
}

const CHARTS_LIST_KEY = "terminal:charts:list";
const CHART_CONTENT_PREFIX = "terminal:charts:content:";
const STUDY_TEMPLATE_PREFIX = "terminal:templates:study:";
const DRAWING_TEMPLATE_PREFIX = "terminal:templates:drawing:";

export class LocalSaveLoadAdapter {
  private activeChartId: string | null = null;
  private activeChartName: string | null = null;

  getActiveChartId(): string | null {
    return this.activeChartId;
  }

  getActiveChartName(): string | null {
    return this.activeChartName;
  }

  setActiveChart(id: string | null, name: string | null = null): void {
    this.activeChartId = id;
    this.activeChartName = name;
  }

  // ── Charts Management ──

  async getAllCharts(): Promise<ChartMeta[]> {
    try {
      const raw = localStorage.getItem(CHARTS_LIST_KEY);
      if (!raw) return [];
      const list = JSON.parse(raw) as ChartMeta[];
      if (!Array.isArray(list)) return [];
      // Sort newest first
      return list.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    } catch {
      return [];
    }
  }

  async removeChart(chartId: string): Promise<void> {
    try {
      const charts = await this.getAllCharts();
      const filtered = charts.filter((c) => c.id !== chartId);
      localStorage.setItem(CHARTS_LIST_KEY, JSON.stringify(filtered));
      localStorage.removeItem(CHART_CONTENT_PREFIX + chartId);
      if (this.activeChartId === chartId) {
        this.activeChartId = null;
        this.activeChartName = null;
      }
    } catch (err) {
      console.warn("[LocalSaveLoadAdapter] removeChart failed:", err);
    }
  }

  async saveChart(chartData: ChartData): Promise<string> {
    const id = chartData.id || this.activeChartId || `chart_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const charts = await this.getAllCharts();
    const existingIndex = charts.findIndex((c) => c.id === id);

    const meta: ChartMeta = {
      id,
      name: chartData.name || "Default Layout",
      symbol: chartData.symbol,
      resolution: chartData.resolution,
      timestamp: Math.floor(Date.now() / 1000),
    };

    if (existingIndex >= 0) {
      charts.splice(existingIndex, 1);
    }
    // Prepend newest
    charts.unshift(meta);

    try {
      localStorage.setItem(CHARTS_LIST_KEY, JSON.stringify(charts));
      localStorage.setItem(CHART_CONTENT_PREFIX + id, chartData.content);
      this.activeChartId = id;
      this.activeChartName = meta.name;
    } catch (err) {
      console.error("[LocalSaveLoadAdapter] saveChart failed:", err);
      throw err;
    }

    return id;
  }

  async getChartContent(chartId: string): Promise<string> {
    const content = localStorage.getItem(CHART_CONTENT_PREFIX + chartId);
    if (!content) {
      throw new Error(`Chart not found: ${chartId}`);
    }
    this.activeChartId = chartId;
    const charts = await this.getAllCharts();
    const found = charts.find((c) => c.id === chartId);
    if (found) {
      this.activeChartName = found.name;
    }
    return content;
  }

  // ── Study (Indicator) Templates ──

  async getAllStudyTemplates(): Promise<{ name: string }[]> {
    const templates: { name: string }[] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(STUDY_TEMPLATE_PREFIX)) {
          const name = key.slice(STUDY_TEMPLATE_PREFIX.length);
          templates.push({ name });
        }
      }
    } catch (err) {
      console.warn("[LocalSaveLoadAdapter] getAllStudyTemplates failed:", err);
    }
    return templates;
  }

  async removeStudyTemplate(info: { name: string }): Promise<void> {
    localStorage.removeItem(STUDY_TEMPLATE_PREFIX + info.name);
  }

  async saveStudyTemplate(info: { name: string; content: string }): Promise<void> {
    localStorage.setItem(STUDY_TEMPLATE_PREFIX + info.name, info.content);
  }

  async getStudyTemplateContent(info: { name: string }): Promise<string> {
    const content = localStorage.getItem(STUDY_TEMPLATE_PREFIX + info.name);
    if (!content) throw new Error(`Study template not found: ${info.name}`);
    return content;
  }

  // ── Drawing Templates ──

  async getAllDrawingTemplates(): Promise<string[]> {
    const names: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(DRAWING_TEMPLATE_PREFIX)) {
        names.push(key.slice(DRAWING_TEMPLATE_PREFIX.length));
      }
    }
    return names;
  }

  async loadDrawingTemplate(toolName: string, templateName: string): Promise<string> {
    const key = `${DRAWING_TEMPLATE_PREFIX}${toolName}:${templateName}`;
    const content = localStorage.getItem(key);
    if (!content) throw new Error(`Drawing template not found: ${toolName}/${templateName}`);
    return content;
  }

  async saveDrawingTemplate(
    toolName: string,
    templateName: string,
    content: string,
  ): Promise<void> {
    const key = `${DRAWING_TEMPLATE_PREFIX}${toolName}:${templateName}`;
    localStorage.setItem(key, content);
  }

  async removeDrawingTemplate(toolName: string, templateName: string): Promise<void> {
    const key = `${DRAWING_TEMPLATE_PREFIX}${toolName}:${templateName}`;
    localStorage.removeItem(key);
  }
}

export const localSaveLoadAdapter = new LocalSaveLoadAdapter();
