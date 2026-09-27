/**
 * DomWidget — placeholder. DOM depth data will be re-implemented
 * with a new data source in a future update.
 */
import type React from "react";
import { EmptyState } from "../ui/empty-state";
import type { WidgetProps } from "../../types/layout";

export function DomWidget(_props: WidgetProps): React.ReactElement {
  return (
    <div className="flex h-full items-center justify-center">
      <EmptyState
        title="DOM Unavailable"
        body="Depth of Market data is being migrated to a new data source."
      />
    </div>
  );
}
