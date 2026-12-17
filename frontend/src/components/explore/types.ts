export type ExploreTab = "vehicles" | "community";

export const EXPLORE_TABS: ExploreTab[] = ["vehicles", "community"];

/** The shop and the businesses moved to their own page (/shop); Explore keeps vehicles and the community. */
export function parseExploreTab(value: string | null): ExploreTab {
  return value === "community" ? "community" : "vehicles";
}

/** Old Explore links to the shop, a product or the businesses open the shop page instead. */
export function shopRedirectFor(params: URLSearchParams): string | null {
  const tab = params.get("tab");
  const toShop = tab === "shop" || tab === "photos" || tab === "tags" || tab === "businesses" || params.has("product") || params.has("mine") || params.has("create");
  if (!toShop) return null;
  const next = new URLSearchParams(params);
  if (tab === "businesses") next.set("tab", "businesses");
  else next.delete("tab");
  const qs = next.toString();
  return qs ? `/shop?${qs}` : "/shop";
}
