/** Content-addressed, edit-stable ids for one Pine instance's outputs. */
export class IdentityMap {
  private readonly ordinals = new Map<string, number>();

  next(kind: string, title: string, stableKey?: unknown): string {
    const bucket = `${kind}:${(title || kind).trim().toLowerCase()}`;
    const ordinal = this.ordinals.get(bucket) ?? 0;
    this.ordinals.set(bucket, ordinal + 1);
    const slug = (title || kind)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_.-]+/g, "-")
      .replace(/^-+|-+$/g, "") || kind;
    const key = stableKey === undefined ? "" : `:${String(stableKey).replace(/[^a-zA-Z0-9_.-]+/g, "-")}`;
    return `pine:${kind}:${slug}:${ordinal}${key}`;
  }
}
