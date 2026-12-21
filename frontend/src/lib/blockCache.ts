import type { QueryClient } from "@tanstack/react-query";
import type { User } from "@/lib/api";

/**
 * After a block or its undoing, everything on screen is asked for again, and pages kept from earlier visits are
 * dropped: a page that is closed now would otherwise keep showing its old copy, because a refused refresh leaves it.
 */
export function refreshAfterBlock(queryClient: QueryClient, memberId: string, blocked: boolean) {
  queryClient.setQueryData<User>(["user", memberId], (member) => member && { ...member, blocked_by_me: blocked });
  queryClient.removeQueries({ queryKey: ["business", memberId] });
  queryClient.removeQueries({ type: "inactive", predicate: (query) => query.queryKey[0] !== "user" });
  void queryClient.invalidateQueries();
}
