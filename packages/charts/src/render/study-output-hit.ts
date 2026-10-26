/** Result of hit-testing a chart study output element. */
export interface StudyPlotHit {
  studyId: string;
  type: string;
  plotId: string;
  plotType: string;
  kind: "plot" | "price-label";
}
