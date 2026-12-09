import type { QueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { startBootGate, whenBootSettled } from "@/lib/bootGate";
import { preloadPage } from "@/lib/pageLoaders";
import { conversationsQuery, unreadCountQuery } from "@/lib/liveQueries";

const PAGE_SIZE = 10;

function prefetchFeed(queryClient: QueryClient) {
  void queryClient.prefetchInfiniteQuery({
    queryKey: ["posts"],
    queryFn: ({ pageParam }) => api.getPosts({ skip: pageParam, limit: PAGE_SIZE }),
    initialPageParam: 0,
  });
  void queryClient.prefetchQuery({
    queryKey: ["stories"],
    queryFn: () => api.getStories(),
  });
}

/**
 * Warm common caches so navigation feels instant. With a stored token this starts at boot, alongside the
 * session check, so the feed does not wait for /auth/me first; a stale token is refreshed once for all of them.
 */
export function prefetchAppData(queryClient: QueryClient) {
  prefetchFeed(queryClient);
  startBootGate(queryClient);
  // Counters and settings are not on the first screen; they follow once it is in (see bootGate).
  whenBootSettled(() => {
    void queryClient.prefetchQuery(unreadCountQuery);
    void queryClient.prefetchQuery(conversationsQuery);
    void queryClient.prefetchQuery({
      queryKey: ["settings"],
      queryFn: () => api.getSettings(),
    });
  });
}

const routePrefetch: Record<string, (qc: QueryClient) => void> = {
  "/": prefetchFeed,
  "/explore": (qc) => {
    // The shop is the first tab; same key and request as MarketplacePage with no filters.
    void qc.prefetchQuery({ queryKey: ["product-page", "", "", "newest", "", ""], queryFn: () => api.getProducts({ sort: "newest", limit: 24 }) });
    void qc.prefetchQuery({ queryKey: ["explore-vehicles"], queryFn: () => api.exploreVehicles() });
    void qc.prefetchQuery({ queryKey: ["services", "", ""], queryFn: () => api.getServices({}) });
  },
  "/services": (qc) => {
    void qc.prefetchQuery({ queryKey: ["services", "", ""], queryFn: () => api.getServices() });
  },
  "/garage": (qc) => {
    void qc.prefetchQuery({ queryKey: ["garage"], queryFn: () => api.getMyGarage() });
  },
  "/groups": (qc) => {
    void qc.prefetchQuery({ queryKey: ["groups"], queryFn: () => api.getGroups() });
  },
  "/community": (qc) => {
    void qc.prefetchQuery({ queryKey: ["groups"], queryFn: () => api.getGroups() });
    void qc.prefetchQuery({ queryKey: ["forums"], queryFn: () => api.getForums() });
  },
  "/forums": (qc) => {
    void qc.prefetchQuery({ queryKey: ["forums"], queryFn: () => api.getForums() });
  },
  "/events": (qc) => {
    void qc.prefetchQuery({ queryKey: ["events"], queryFn: () => api.getEvents() });
  },
  "/marketplace": (qc) => {
    void qc.prefetchQuery({ queryKey: ["products", ""], queryFn: () => api.getProducts({}) });
  },
  "/notifications": (qc) => {
    void qc.prefetchQuery({ queryKey: ["notifications"], queryFn: () => api.getNotifications() });
  },
  "/settings": (qc) => {
    void qc.prefetchQuery({ queryKey: ["settings"], queryFn: () => api.getSettings() });
  },
};

export function prefetchRoute(queryClient: QueryClient, path: string) {
  preloadPage(path);
  const prefetch = routePrefetch[path];
  if (prefetch) prefetch(queryClient);
}
