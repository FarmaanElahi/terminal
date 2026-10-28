/**
 * Conservative Pine formatter: normalize whitespace and indentation only.
 * Pine indentation is semantic, so expressions and block structure are kept.
 */
export function formatPineSource(source: string): string {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let blanks = 0;

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) {
      blanks++;
      if (blanks <= 1) out.push("");
      continue;
    }
    blanks = 0;
    const leading = /^[ \t]*/.exec(line)?.[0] ?? "";
    const spaces = leading.replace(/\t/g, "    ").length;
    const level = Math.max(0, Math.round(spaces / 4));
    out.push("    ".repeat(level) + line.trim());
  }

  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return `${out.join("\n")}\n`;
}
