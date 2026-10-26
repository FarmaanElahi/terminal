/**
 * Demo worker factory. The build step embeds the self-contained worker bundles
 * as strings so the single-file Atlas demo can spawn real workers from Blob
 * URLs without a separate asset server.
 */
export function createWorkerFromSource(source) {
  if (typeof source !== "string" || source.length === 0) return null;
  if (typeof Worker !== "function" || typeof Blob !== "function" || typeof URL?.createObjectURL !== "function") {
    return null;
  }
  const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
  try {
    return new Worker(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}
