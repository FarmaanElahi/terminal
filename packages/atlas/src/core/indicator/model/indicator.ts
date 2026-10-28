export interface PaneAxisBand {
  frac: number;
  label: string;
}

export type PaneAxis = "none" | { bands: PaneAxisBand[] };
