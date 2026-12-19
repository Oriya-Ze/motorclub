import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import BrandedSpinner from "@/components/BrandedSpinner";
import { Button } from "@/components/ui/Button";

/** What LoadMore reads from useInfiniteQuery. */
interface Pages {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  fetchNextPage: () => unknown;
}

/**
 * The end of a long list: loads the next page as it comes near the screen. The button does the same for anyone who
 * gets here without scrolling, and after a failure nothing is retried until it is pressed.
 */
export default function LoadMore({ list }: { list: Pages }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = list;

  useEffect(() => {
    const el = ref.current;
    if (!el || !hasNextPage || isFetchingNextPage || isFetchNextPageError) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void fetchNextPage();
      },
      { rootMargin: "400px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  if (!hasNextPage) return null;
  return (
    <div ref={ref} className="flex min-h-14 flex-col items-center justify-center gap-2 py-2">
      {isFetchingNextPage ? (
        <BrandedSpinner size="sm" />
      ) : (
        <>
          {isFetchNextPageError && <p role="alert" className="text-sm text-muted-foreground">{t("loadMore.failed")}</p>}
          <Button variant="outline" size="sm" onClick={() => void fetchNextPage()}>
            {t(isFetchNextPageError ? "loadError.retry" : "loadMore.button")}
          </Button>
        </>
      )}
    </div>
  );
}
