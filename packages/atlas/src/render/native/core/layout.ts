import type {
  RendererLayout,
  RendererPaneLayout,
  RendererPaneScale,
  RendererStudyPane,
} from "../../../core/ports/IChartRenderer.js";

const TOP = 8;
const TIME_AXIS_H = 28;

/** Pixel layout for the main pane plus optional study panes. Pure math. */
export function computeChartLayout(
  width: number,
  height: number,
  studyPanes: readonly { id: string; title: string; height?: number }[] = [],
): RendererLayout {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const priceAxisW = w < 720 ? 56 : 64;
  const top = TOP;
  const timeAxisH = TIME_AXIS_H;
  const plotRight = Math.max(80, w - priceAxisW);
  const plotBottom = Math.max(80, h - timeAxisH);
  const gap = 8;
  const paneCount = studyPanes.length;
  const availableForStudies = Math.max(0, plotBottom - top - 90);
  const paneHeight = paneCount
    ? clamp(availableForStudies / paneCount - gap, 36, 112)
    : 0;

  const panes: RendererStudyPane[] = [];
  let paneBottom = plotBottom;
  for (let index = paneCount - 1; index >= 0; index -= 1) {
    const descriptor = studyPanes[index];
    if (!descriptor) continue;
    const height = clamp(
      descriptor.height ?? paneHeight,
      36,
      Math.max(36, plotBottom - top - 90),
    );
    const topEdge = paneBottom - height;
    panes[index] = {
      id: descriptor.id,
      title: descriptor.title,
      top: topEdge,
      bottom: paneBottom,
      height,
    };
    paneBottom = topEdge - gap;
  }

  const mainBottom = Math.max(top + 90, paneCount ? paneBottom : plotBottom);
  const main = { top, bottom: mainBottom, height: mainBottom - top };
  const scale: RendererPaneScale = {
    id: "main:right",
    side: "right",
    mode: "price",
    log: false,
    min: null,
    max: null,
    domain: "price",
    format: "price",
    axisVisible: true,
    axisX: plotRight,
    axisWidth: priceAxisW,
    top,
    bottom: mainBottom,
    height: mainBottom - top,
  };
  const mainPane: RendererPaneLayout = {
    id: "main",
    main: true,
    collapsed: false,
    visible: true,
    studyIds: [],
    scales: [scale],
    plotLeft: 0,
    plotRight,
    top,
    bottom: mainBottom,
    height: mainBottom - top,
  };

  return {
    width: w,
    height: h,
    top,
    plotLeft: 0,
    plotRight,
    plotWidth: plotRight,
    plotBottom,
    priceAxisW,
    leftAxisW: 0,
    rightAxisW: priceAxisW,
    timeAxisH,
    main,
    studyPanes: panes,
    panes: [mainPane],
    volumeHeight: clamp(main.height * 0.25, 26, 120),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
