import { Search, ShoppingBag, Store, X } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import LogoLoader from "@/components/LogoLoader";
import PageHeading from "@/components/PageHeading";
import { Input } from "@/components/ui/Input";
import { pageLoaders } from "@/lib/pageLoaders";
import { cn } from "@/lib/utils";

const Products = lazy(pageLoaders.marketplace);
const Businesses = lazy(pageLoaders.services);

type ShopTab = "products" | "businesses";

/**
 * The shop: products and businesses, one tab each, under one search. The tab and the search live in the URL
 * (?tab=businesses, ?q=), so going back from a product or a business returns to the same list.
 */
export default function ShopPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tab: ShopTab = params.get("tab") === "businesses" ? "businesses" : "products";
  const urlQuery = params.get("q") ?? "";
  const [searchText, setSearchText] = useState(urlQuery);

  useEffect(() => setSearchText(urlQuery), [urlQuery]);

  useEffect(() => {
    if (searchText === urlQuery) return;
    const timer = window.setTimeout(() => {
      const next = new URLSearchParams(params);
      if (searchText.trim()) next.set("q", searchText);
      else next.delete("q");
      setParams(next, { replace: true });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchText]); // eslint-disable-line react-hooks/exhaustive-deps

  const setTab = (next: ShopTab) => {
    const nextParams = new URLSearchParams(params);
    if (next === "businesses") nextParams.set("tab", next);
    else nextParams.delete("tab");
    // "My products" belongs to the products tab.
    if (next !== "products") nextParams.delete("mine");
    setParams(nextParams, { replace: true });
  };

  const query = urlQuery.trim();
  const placeholder = tab === "products" ? t("shopSearchProducts") : t("shopSearchBusinesses");

  return (
    <div className="space-y-4 pb-24 md:pb-6">
      <PageHeading subtitle={t("shopSubtitle")}>{t("marketplace")}</PageHeading>

      <div className="relative">
        <Search className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          type="search"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
          enterKeyHint="search"
          className="h-12 rounded-2xl ps-10 pe-11 glass-card"
        />
        {searchText && (
          <button
            type="button"
            onClick={() => setSearchText("")}
            aria-label={t("exploreSearch.clear")}
            className="absolute end-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted/60"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>

      <div className="flex gap-1 p-1 glass-card rounded-2xl" role="tablist" aria-label={t("marketplace")}>
        {(["products", "businesses"] as const).map((id) => {
          const Icon = id === "products" ? ShoppingBag : Store;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cn(
                "flex-1 flex items-center justify-center gap-1.5 min-h-10 rounded-xl text-sm font-semibold transition-colors",
                tab === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-muted/40",
              )}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden />
              {id === "products" ? t("shopTabProducts") : t("shopTabBusinesses")}
            </button>
          );
        })}
      </div>

      <Suspense fallback={<LogoLoader />}>
        {tab === "products" ? <Products embedded query={query} /> : <Businesses embedded query={query} />}
      </Suspense>
    </div>
  );
}
