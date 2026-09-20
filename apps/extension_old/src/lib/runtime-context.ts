/**
 * Which UI surface the current realm is rendering — sidepanel or full tab.
 *
 * Both HTML entry points (`src/sidepanel/index.html`, `src/tab/index.html`)
 * mount the same React App. Header chrome differs slightly (the pop-out
 * button only makes sense in the sidepanel), so components branch on this.
 */
export function isFullTab(): boolean {
  return (
    typeof window !== "undefined" && window.location.pathname.includes("/tab/")
  );
}

export function isSidepanel(): boolean {
  return !isFullTab();
}
