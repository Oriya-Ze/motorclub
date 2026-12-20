import { api } from "@/lib/api";
import { loadPostDraft } from "@/lib/postDraft";
import { productDraftImages } from "@/lib/productDraft";

/** The server deletes an upload nothing uses after two days, and one that a draft holds 30 days after the last report. */
const REPORT_AGAIN_MS = 12 * 60 * 60 * 1000;

let last: { uploads: string; at: number; missing: Promise<string[]> } | null = null;

/**
 * Tells the server which uploads the drafts on this device hold, so it keeps them. Called when the app opens and
 * each time a draft is saved; the same uploads are reported once. Returns the ones no longer stored.
 */
export function keepDraftUploads(userId: string): Promise<string[]> {
  const media = loadPostDraft(userId)?.media ?? [];
  const keys = [...new Set([...media.flatMap((item) => [item.reference, item.originalReference]), ...productDraftImages(userId)])]
    .filter((key): key is string => Boolean(key?.startsWith("users/")));
  if (!keys.length) return Promise.resolve([]);
  const uploads = `${userId} ${keys.join(" ")}`;
  if (last?.uploads === uploads && Date.now() - last.at < REPORT_AGAIN_MS) return last.missing;
  const missing = api.keepDraftUploads(keys).then((answer) => answer.missing);
  const report = { uploads, at: Date.now(), missing };
  last = report;
  // Not reported after all: the next save tries again.
  missing.catch(() => {
    if (last === report) last = null;
  });
  return missing;
}
