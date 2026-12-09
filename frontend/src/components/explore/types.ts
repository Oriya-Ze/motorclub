export type ExploreTab = "shop" | "vehicles" | "businesses";

export const EXPLORE_TABS: ExploreTab[] = ["shop", "vehicles", "businesses"];

export function parseExploreTab(value: string | null): ExploreTab {
  if (value === "vehicles" || value === "businesses") return value;
  // The shop took the place of the photos tab; old ?tab=photos and ?tab=tags links open it.
  return "shop";
}
