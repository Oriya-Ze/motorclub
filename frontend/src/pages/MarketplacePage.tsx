import { SearchX, ShoppingBag, SlidersHorizontal, X } from "lucide-react";
import { createPortal } from "react-dom";
import { keepPreviousData, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import ProductCard from "@/components/ProductCard";
import CreateProductModal from "@/components/CreateProductModal";
import EmptyState from "@/components/EmptyState";
import LoadError from "@/components/LoadError";
import LoadMore from "@/components/LoadMore";
import PageHeading from "@/components/PageHeading";
import ProductDetailModal from "@/components/ProductDetailModal";
import { CardGridSkeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui/Button";
import { api, Product } from "@/lib/api";
import { allProducts, shopProducts } from "@/lib/pagedQueries";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { useDialog } from "@/hooks/useDialog";

const CATEGORIES = ["vehicles", "spareParts", "accessories", "other"] as const;

/**
 * The products of the shop. It is shown inside the shop page (embedded), whose search box passes `query`;
 * /marketplace redirects there.
 */
export default function MarketplacePage({ embedded = false, query }: { embedded?: boolean; query?: string }) {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [category, setCategory] = useState<string>("");
  const [selected, setSelected] = useState<Product | null>(null);
  const navigate = useNavigate();
  const [showCreate, setShowCreate] = useState(false);
  const queryClient = useQueryClient();

  const [ownQueryText, setQueryText] = useState("");
  // The shop page has one search for both tabs; on its own, this page keeps its own box.
  const queryText = query ?? ownQueryText;
  const [sort, setSort] = useState("newest");
  const [condition, setCondition] = useState("");
  const [seller, setSeller] = useState("");
  const list = useInfiniteQuery({
    ...shopProducts({ category, q: queryText.trim(), sort: sort === "newest" ? "" : sort, condition, seller }),
    // Keep the current products on screen while a new filter loads, so the page (and the open sheet) stays put.
    placeholderData: keepPreviousData,
  });
  const products = allProducts(list.data);
  const total = list.data?.pages[list.data.pages.length - 1]?.total ?? 0;
  const { user } = useAuth();
  // A visitor reads the shop; their own listings and the publish form need an account.
  const mine = Boolean(user) && searchParams.get("mine") === "1";
  const productParam = searchParams.get("product");

  const [showFilters, setShowFilters] = useState(false);
  const activeFilters = (condition ? 1 : 0) + (seller ? 1 : 0) + (sort !== "newest" ? 1 : 0);
  const filtered = Boolean(category || condition || seller);
  const showAll = () => {
    setCategory("");
    setCondition("");
    setSeller("");
    setQueryText("");
    if (!searchParams.has("q")) return;
    const next = new URLSearchParams(searchParams);
    next.delete("q");
    setSearchParams(next, { replace: true });
  };

  // "My products" moved to the profile; old links (notifications, bookmarks) land there.
  useEffect(() => {
    if (mine) navigate("/profile?tab=products", { replace: true });
  }, [mine, navigate]);

  // Links from notifications and the admin console open one product: /marketplace?product=<id>.
  // Clearing the parameter re-runs this effect, so the request must not be cancelled by its cleanup.
  useEffect(() => {
    if (!productParam) return;
    api.getProduct(productParam)
      .then((product) => (product.vehicle_id ? navigate(`/vehicles/${product.vehicle_id}`) : setSelected(product)))
      .catch(() => toast.error(t("productEditor.unavailable")));
    const next = new URLSearchParams(searchParams);
    next.delete("product");
    setSearchParams(next, { replace: true });
  }, [productParam]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (searchParams.get("create") !== "1") return;
    if (user) setShowCreate(true);
    const next = new URLSearchParams(searchParams);
    next.delete("create");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  if (list.isPending && !mine) {
    return <CardGridSkeleton count={8} className="grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" />;
  }

  return (
    <div className={cn("space-y-4", !embedded && "pb-20 md:pb-6")}>
      {!embedded && (
        <div>
          <PageHeading>{t("productEditor.shopTitle")}</PageHeading>
          <p className="text-sm text-muted-foreground">{t("productEditor.shopBody")}</p>
        </div>
      )}

      {/* One row before the products: the filter sheet and the categories. Publishing lives in the "+" menu. */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setShowFilters(true)}
          aria-haspopup="dialog"
          className="relative inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl glass-card px-3 text-sm font-semibold"
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden />
          {t("shopFilters.button")}
          {activeFilters > 0 && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-foreground px-1 text-xs font-bold text-background">
              <span className="sr-only">{t("shopFilters.active", { count: activeFilters })}</span>
              <span aria-hidden>{activeFilters}</span>
            </span>
          )}
        </button>
        <div className="-me-4 flex min-w-0 gap-2 overflow-x-auto pe-4 scrollbar-hide" role="group" aria-label={t("filterByCategory")}>
          {["", ...CATEGORIES].map((cat) => (
            <button
              key={cat || "all"}
              type="button"
              onClick={() => setCategory(cat)}
              aria-pressed={category === cat}
              className={cn(
                "h-10 shrink-0 rounded-xl px-3.5 text-sm font-semibold transition-colors",
                category === cat ? "bg-foreground text-background" : "glass-card text-foreground/80 hover:text-foreground",
              )}
            >
              {cat ? t(`categories.${cat}`) : t("allCategories")}
            </button>
          ))}
        </div>
      </div>
      {query === undefined && (
        <input
          value={queryText}
          onChange={(event) => setQueryText(event.target.value)}
          placeholder={t("productEditor.search")}
          aria-label={t("productEditor.search")}
          className="h-10 w-full rounded-xl glass-card px-3 text-sm"
        />
      )}
      {!(list.isError && products.length === 0) && (
        <p className="text-xs text-muted-foreground" aria-live="polite">{t("productEditor.resultCount", { count: total })}</p>
      )}

      {products.length === 0 && list.isError ? (
        <LoadError onRetry={() => void list.refetch()} />
      ) : products.length === 0 && (queryText.trim() || filtered) ? (
        // The shop is not empty; this search or filter just found nothing.
        <EmptyState
          icon={SearchX}
          title={queryText.trim() ? t("shopSearch.noResults", { query: queryText.trim() }) : t("shopSearch.noMatches")}
          description={filtered ? t("shopSearch.noMatchesHint") : t("shopSearch.noResultsHint")}
          action={<Button variant="outline" size="sm" onClick={showAll}>{t("shopSearch.clearAll")}</Button>}
        />
      ) : products.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          title={t("noProducts")}
          description={t("marketplaceEmptyCta")}
          action={
            user ? (
              <Button size="sm" onClick={() => setShowCreate(true)}>{t("productEditor.publish")}</Button>
            ) : embedded ? undefined : (
              <Link to="/explore"><Button variant="outline" size="sm">{t("explore")}</Button></Link>
            )
          }
        />
      ) : (
        <>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {products.map((product) => (
            <button
              key={product.id}
              type="button"
              // A vehicle listing is the vehicle's card, so it opens the card.
              onClick={() => (product.vehicle_id ? navigate(`/vehicles/${product.vehicle_id}`) : setSelected(product))}
              className="h-full min-w-0 text-start rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            >
              <ProductCard product={product} className="h-full" />
            </button>
          ))}
        </div>
        <LoadMore list={list} />
        </>
      )}

      {showFilters && (
        <FilterSheet
          onClose={() => setShowFilters(false)}
          condition={condition}
          setCondition={setCondition}
          seller={seller}
          setSeller={setSeller}
          sort={sort}
          setSort={setSort}
          total={total}
        />
      )}

      {selected && (
        <ProductDetailModal
          product={selected}
          onClose={() => setSelected(null)}
          onChanged={() => {
            void queryClient.invalidateQueries({ queryKey: ["product-page"] });
            void queryClient.invalidateQueries({ queryKey: ["products"] });
            void queryClient.invalidateQueries({ queryKey: ["my-products"] });
          }}
        />
      )}

      {user && (
      <CreateProductModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreated={() => {
          void queryClient.invalidateQueries({ queryKey: ["product-page"] });
          void queryClient.invalidateQueries({ queryKey: ["products"] });
          void queryClient.invalidateQueries({ queryKey: ["my-products"] });
        }}
      />
      )}
    </div>
  );
}


function ChoiceGroup({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: [string, string][];
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-black">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([optionValue, optionLabel]) => (
          <button
            key={optionValue || "any"}
            type="button"
            aria-pressed={value === optionValue}
            onClick={() => onChange(optionValue)}
            className={cn(
              "h-10 rounded-xl px-3.5 text-sm font-semibold transition-colors",
              value === optionValue ? "bg-foreground text-background" : "border border-foreground/[0.14] bg-foreground/[0.04] hover:bg-foreground/[0.08]",
            )}
          >
            {optionLabel}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** Condition, seller type and order, in a sheet from the bottom (a dialog on desktop). Changes apply at once. */
function FilterSheet({
  onClose,
  condition,
  setCondition,
  seller,
  setSeller,
  sort,
  setSort,
  total,
}: {
  onClose: () => void;
  condition: string;
  setCondition: (value: string) => void;
  seller: string;
  setSeller: (value: string) => void;
  sort: string;
  setSort: (value: string) => void;
  total: number;
}) {
  const { t } = useTranslation();
  const dialogRef = useDialog(true, onClose);
  const reset = () => {
    setCondition("");
    setSeller("");
    setSort("newest");
  };
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} aria-hidden />
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shop-filters-title"
        className="relative outline-none w-full max-w-md space-y-5 rounded-t-3xl glass-card !bg-card/95 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-3xl"
      >
        <div className="flex items-center justify-between">
          <h2 id="shop-filters-title" className="text-lg font-black">{t("shopFilters.title")}</h2>
          <button type="button" onClick={onClose} aria-label={t("close")} className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-foreground/[0.07]" autoFocus>
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <ChoiceGroup
          label={t("productEditor.conditionLabel")}
          value={condition}
          onChange={setCondition}
          options={[
            ["", t("shopFilters.any")],
            ["new", t("productEditor.condition.new")],
            ["used", t("productEditor.condition.used")],
            ["refurbished", t("productEditor.condition.refurbished")],
          ]}
        />
        <ChoiceGroup
          label={t("productEditor.sellerType")}
          value={seller}
          onChange={setSeller}
          options={[
            ["", t("shopFilters.any")],
            ["business", t("productEditor.sellerBusiness")],
            ["personal", t("productEditor.sellerPersonal")],
          ]}
        />
        <ChoiceGroup
          label={t("productEditor.sort")}
          value={sort}
          onChange={setSort}
          options={[
            ["newest", t("productEditor.sortNewest")],
            ["price_asc", t("productEditor.sortPriceAsc")],
            ["price_desc", t("productEditor.sortPriceDesc")],
          ]}
        />
        <div className="flex gap-2 pt-1">
          <Button variant="ghost" onClick={reset}>{t("shopFilters.clear")}</Button>
          <Button className="flex-1" onClick={onClose}>{t("shopFilters.show", { count: total })}</Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
