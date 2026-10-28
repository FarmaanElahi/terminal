import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { PineEditorPanel } from "../PineEditorPanel";

describe("PineEditorPanel", () => {
  it("renders the editor shell", () => {
    const html = renderToString(
      <PineEditorPanel
        ctx={{} as never}
        chart={{} as never}
      />,
    );
    expect(html).toContain("Pine");
    expect(html).toContain("Run");
    expect(html).toContain("Logs");
  });
});
