/**
 * Trigger a browser file download from in-memory bytes (M9-03). Used by the
 * export panel to offer a plain `!GSE3!` file (for a string too long to paste in
 * a Discord message) and the addon-pack `.zip`. Pure DOM; no network.
 *
 * The panel takes this as an injectable seam (`onDownload`) so its tests assert
 * the produced artifact without touching `URL.createObjectURL`, which jsdom does
 * not implement.
 */
export interface DownloadFile {
  /** Suggested file name, e.g. `Ret_single_target.gse.txt`. */
  name: string;
  /** The file's contents. */
  blob: Blob;
}

/**
 * Download `blob` as `name` by clicking a transient object-URL anchor, then
 * revoke the URL. A no-op outside the browser (no `document`).
 */
export function downloadInBrowser({ name, blob }: DownloadFile): void {
  if (typeof document === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) {
    return;
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
