import React from "react";
import { PineStudio } from "../pine-studio/PineStudio";
import type { WidgetProps } from "../../types/layout";

export function PineStudioWidget({ settings }: WidgetProps): React.ReactElement {
  return (
    <div className="w-full h-full">
      <PineStudio
        initialSymbol={(settings?.symbol as string) || "NSE:NIFTY"}
        initialInterval={(settings?.interval as string) || "15"}
      />
    </div>
  );
}
