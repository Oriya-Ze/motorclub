import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Calendar, ChevronLeft, ChevronRight, Hash, MessageSquare, Search, Users, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import ExploreSearchResults from "@/components/explore/ExploreSearchResults";
import ExplorePhotoGrid from "@/components/explore/ExplorePhotoGrid";
import ExploreTabs from "@/components/explore/ExploreTabs";
import ExploreVehicleGrid from "@/components/explore/ExploreVehicleGrid";
import { parseExploreTab, shopRedirectFor, type ExploreTab } from "@/components/explore/types";
import LoadError from "@/components/LoadError";
import LoadMore from "@/components/LoadMore";
import PageHeading from "@/components/PageHeading";
import { Input } from "@/components/ui/Input";
import { api } from "@/lib/api";
import { allPosts, hashtagPosts } from "@/lib/pagedQueries";
import { usePageTitle } from "@/lib/pageTitle";
import { pickStoredImageUrl } from "@/lib/postMedia";

/** Groups, forums and events: the community, reached from Explore. */
function CommunityLinks() {
  const { t } = useTranslation();
  const links = [
    { to: "/groups", icon: Users, title: t("groups"), body: t("groupsSubtitle") },
    { to: "/forums", icon: MessageSquare, title: t("forums"), body: t("forumsSubtitle") },
    { to: "/events", icon: Calendar, title: t("events"), body: t("eventsSubtitle") },
  ];
  return (
    <div className="space-y-3">
      {links.map(({ to, icon: Icon, title, body }) => (
        <Link
          key={to}
          to={to}
          className="glass-card flex items-center gap-3 rounded-2xl p-3.5 transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <Icon className="h-5 w-5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{title}</span>
            <span className="block text-sm text-muted-foreground">{body}</span>
          </span>
          <ChevronLeft className="h-5 w-5 shrink-0 text-muted-foreground ltr:rotate-180" aria-hidden />
        </Link>
      ))}
    </div>
  );
}

export default function ExplorePage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [vehicleQuery, setVehicleQuery] = useState("");
  const vehicleSearch = vehicleQuery.trim();
  const tag = params.get("tag")?.trim() || "";
  const tab = parseExploreTab(params.get("tab"));
  // The search lives in the URL (?q=), so going back from a result returns to the same results.
  const urlQuery = params.get("q") ?? "";
  const [searchText, setSearchText] = useState(urlQuery);
  const search = urlQuery.trim();
  const searching = search.length >= 2;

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


  const { data: searchedVehicles = [], isLoading: searchLoading, isError: searchFailed, refetch: refetchSearch } = useQuery({
    queryKey: ["garage-search", vehicleSearch],
    queryFn: () => api.searchVehicles(vehicleSearch),
    enabled: tab === "vehicles" && vehicleSearch.length >= 2,
  });

  const { data: vehicles = [], isLoading: vehiclesLoading, isError: vehiclesFailed, refetch: refetchVehicles } = useQuery({
    queryKey: ["explore-vehicles"],
    queryFn: () => api.exploreVehicles(),
    enabled: tab === "vehicles" && !searching,
  });

  const tagList = useInfiniteQuery({ ...hashtagPosts(tag), enabled: !!tag });
  const tagPosts = allPosts(tagList.data);
  const tagPostsLoading = tagList.isLoading;
  usePageTitle(tag && `#${tag}`);

  const setTab = (next: ExploreTab) => {
    const nextParams = new URLSearchParams(params);
    nextParams.set("tab", next);
    nextParams.delete("tag");
    setParams(nextParams, { replace: true });
  };

  const clearTag = () => {
    const nextParams = new URLSearchParams(params);
    nextParams.delete("tag");
    setParams(nextParams, { replace: true });
  };

  const shopPath = shopRedirectFor(params);
  if (shopPath) return <Navigate to={shopPath} replace />;

  if (tag) {
    // A post's original image is deleted once it is processed, so each tile shows the processed copy.
    const imagePosts = tagPosts
      .filter((p) => p.image_urls?.[0])
      .map((p) => ({ ...p, thumbnail: pickStoredImageUrl(p.image_urls?.[0], p.image_media, "feed") || undefined }));
    const postCountLabel =
      tagPosts.length === 1
        ? t("exploreTagPosts_one")
        : t("exploreTagPosts", { count: tagPosts.length });

    return (
      <div className="space-y-5 pb-20 md:pb-6 max-w-2xl mx-auto">
        <button
          type="button"
          onClick={clearTag}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ChevronRight className="w-4 h-4" />
          {t("exploreBackToTags")}
        </button>

        <header className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-display tracking-wide flex items-center gap-2">
            <Hash className="w-6 h-6 text-primary shrink-0" />
            #{tag}
          </h1>
          {/* While there is more to load the number is not known yet. */}
          {tagList.isSuccess && !tagList.hasNextPage && <p className="text-sm text-muted-foreground">{postCountLabel}</p>}
        </header>

        {tagList.isError && tagPosts.length === 0 ? (
          <LoadError onRetry={() => void tagList.refetch()} />
        ) : (
          <>
            <ExplorePhotoGrid
              posts={imagePosts}
              isLoading={tagPostsLoading}
              emptyAction="none"
              emptyTitle={t("exploreTagEmpty", { tag })}
              emptyDescription={undefined}
            />
            <LoadMore list={tagList} />
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-20 md:pb-6 max-w-2xl mx-auto">
      <PageHeading subtitle={t("exploreSubtitle")}>{t("explore")}</PageHeading>

      <div className="relative">
        <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          type="search"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          placeholder={t("exploreSearch.placeholder")}
          aria-label={t("exploreSearch.label")}
          enterKeyHint="search"
          className="h-11 ps-9 pe-10"
        />
        {searchText && (
          <button
            type="button"
            onClick={() => setSearchText("")}
            aria-label={t("exploreSearch.clear")}
            className="absolute end-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted/60"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>

      {searching ? (
        <ExploreSearchResults key={search} query={search} />
      ) : (
      <>
      {search.length === 1 && <p className="text-sm text-muted-foreground">{t("exploreSearch.minChars")}</p>}

      <ExploreTabs active={tab} onChange={setTab} />

      {tab === "vehicles" && (
        <section className="space-y-3">
          <h2 className="font-display text-xl tracking-wide">{t("exploreGarages")}</h2>
          <Input
            value={vehicleQuery}
            onChange={(e) => setVehicleQuery(e.target.value)}
            placeholder={t("garage.searchVehicles")}
            aria-label={t("garage.searchVehicles")}
            className="h-11"
          />
          <ExploreVehicleGrid
            vehicles={
              vehicleSearch.length >= 2
                ? searchedVehicles.map((v) => ({
                    id: v.id,
                    make: v.make,
                    model: v.model,
                    year: v.year,
                    nickname: v.nickname,
                    thumbnail: pickStoredImageUrl(v.image_urls?.[0], v.image_media, "feed") || undefined,
                    owner: v.owner,
                  }))
                : vehicles
            }
            isLoading={vehicleSearch.length >= 2 ? searchLoading : vehiclesLoading}
            onRetry={
              vehicleSearch.length >= 2
                ? searchFailed ? () => void refetchSearch() : undefined
                : vehiclesFailed ? () => void refetchVehicles() : undefined
            }
          />
        </section>
      )}

      {tab === "community" && <CommunityLinks />}

      </>
      )}
    </div>
  );
}
