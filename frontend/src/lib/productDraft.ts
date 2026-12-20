export function productDraftKey(userId: string): string {
  return `motorclub_product_draft_v1:${userId}`;
}

/** The photos of the product draft saved on this device. */
export function productDraftImages(userId: string): string[] {
  try {
    const draft = JSON.parse(localStorage.getItem(productDraftKey(userId)) || "null") as { images?: unknown } | null;
    return Array.isArray(draft?.images) ? draft.images.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}
