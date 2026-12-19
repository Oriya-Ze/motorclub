/**
 * Lets the browser's Back button close the open dialog instead of leaving the page. Each tracked dialog adds a history
 * entry for the same address, marked with how many dialogs are open at that point. Going back below a dialog's entry
 * closes it; a dialog closed some other way takes its entry with it.
 */
const KEY = "motorclubDialogs";
const open: { close: () => void }[] = [];
let timer: number | undefined;

function entryDepth(): number {
  return Number((window.history.state as Record<string, unknown> | null)?.[KEY] ?? 0);
}

/** Steps back over entries whose dialogs are gone, so no Back press is spent on them. */
function dropLeftoverEntries() {
  const extra = entryDepth() - open.length;
  if (extra > 0) window.history.go(-extra);
}

export function trackDialog(close: () => void): () => void {
  const dialog = { close };
  open.push(dialog);
  // A dialog reopened before the cleanup below ran (React's development double mount) keeps the entry it had.
  if (entryDepth() < open.length) window.history.pushState({ ...window.history.state, [KEY]: open.length }, "");
  return () => {
    open.splice(open.indexOf(dialog), 1);
    window.clearTimeout(timer);
    timer = window.setTimeout(dropLeftoverEntries, 0);
  };
}

window.addEventListener("popstate", () => {
  const depth = entryDepth();
  // Back from a page that was opened from inside a dialog lands on that dialog's old entry: go on to the page itself.
  if (depth > open.length) return dropLeftoverEntries();
  for (const dialog of open.slice(depth).reverse()) dialog.close();
});
