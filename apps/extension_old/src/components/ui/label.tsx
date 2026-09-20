import * as React from "react";

import { cn } from "../../lib/utils.js";

function Label({
  className,
  ...props
}: React.ComponentProps<"label">): React.ReactElement {
  return (
    <label
      data-slot="label"
      className={cn(
        "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

export { Label };
