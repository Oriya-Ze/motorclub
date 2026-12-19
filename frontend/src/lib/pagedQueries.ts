import { infiniteQueryOptions } from "@tanstack/react-query";
import { api, ApiError, type Post, type ProductPage } from "@/lib/api";

/** True when the server answered that this does not exist (or is not open to the viewer), as opposed to a failure. */
export function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 422);
}

/** True for a failure worth trying again: no answer, or a server error. A refusal (4xx) will be the same next time. */
export function isFailure(error: unknown): boolean {
  return Boolean(error) && !(error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 429);
}

/** A list read page by page can repeat an item when something new is added on top between two pages. */
function uniqueById<T extends { id: string }>(items: T[]): T[] {
  return [...new Map(items.map((item) => [item.id, item])).values()];
}

const FEED_PAGE = 10;
const GRID_PAGE = 24;
const SHOP_PAGE = 24;

function postPages(key: unknown[], size: number, filter: { userId?: string; hashtag?: string }) {
  return infiniteQueryOptions({
    queryKey: ["posts", ...key],
    queryFn: ({ pageParam }: { pageParam: number }) => api.getPosts({ ...filter, skip: pageParam, limit: size }),
    initialPageParam: 0,
    getNextPageParam: (last: Post[], _all: Post[][], skip: number) => (last.length < size ? undefined : skip + size),
  });
}

/** Every key starts with "posts", so publishing, deleting or liking a post refreshes all of these lists. */
export const feedPosts = () => postPages(["feed"], FEED_PAGE, {});
export const userPosts = (userId: string) => postPages(["user", userId], GRID_PAGE, { userId });
export const hashtagPosts = (hashtag: string) => postPages(["tag", hashtag], GRID_PAGE, { hashtag });

export const postCount = (userId: string) => ({
  queryKey: ["posts", "count", userId],
  queryFn: () => api.getPostsCount(userId),
});

export interface ShopFilters {
  category?: string;
  q?: string;
  sort?: string;
  condition?: string;
  seller?: string;
  businessId?: string;
}

/** The shop's products, or one business's. Empty filters are left out, so an unfiltered shop always has one key. */
export function shopProducts(filters: ShopFilters = {}) {
  const set = Object.fromEntries(Object.entries(filters).filter(([, value]) => value)) as ShopFilters;
  return infiniteQueryOptions({
    queryKey: ["product-page", "list", set],
    queryFn: ({ pageParam }: { pageParam: number }) => api.getProducts({ ...set, skip: pageParam, limit: SHOP_PAGE }),
    initialPageParam: 0,
    getNextPageParam: (last: ProductPage, _all: ProductPage[], skip: number) =>
      last.items.length > 0 && skip + last.items.length < last.total ? skip + last.items.length : undefined,
  });
}

export const allPosts = (data: { pages: Post[][] } | undefined) => uniqueById(data?.pages.flat() ?? []);
export const allProducts = (data: { pages: ProductPage[] } | undefined) =>
  uniqueById(data?.pages.flatMap((page) => page.items) ?? []);
