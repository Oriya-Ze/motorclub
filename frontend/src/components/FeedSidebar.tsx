import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { Calendar, Car, Hash, ShoppingBag } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { api } from "@/lib/api";
import { useBootSettled } from "@/lib/bootGate";
import { dateLocale } from "@/i18n";
import { formatIls, productPriceLabel } from "@/components/ProductCard";
import StoredImage from "@/components/StoredImage";
import VehiclePlaceholder from "@/components/VehiclePlaceholder";
import { mediaUrl } from "@/lib/media";
import { pickStoredImageUrl } from "@/lib/postMedia";

const WIDE = "(min-width: 1024px)";

function subscribeWide(listener: () => void) {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/** The sidebar shows only on wide screens (lg); a phone never sees it, so it should not load it either. */
function useWideScreen() {
  return useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => false);
}

export default function FeedSidebar() {
  const { t, i18n } = useTranslation();
  const wide = useWideScreen();
  const bootSettled = useBootSettled();
  const enabled = wide && bootSettled;

  const { data: events = [] } = useQuery({
    queryKey: ["events"],
    queryFn: () => api.getEvents(),
    staleTime: 120_000,
    enabled,
  });

  const { data: hashtags = [] } = useQuery({
    queryKey: ["trending-hashtags"],
    queryFn: () => api.trendingHashtags(),
    staleTime: 120_000,
    enabled,
  });

  // Desktop only: a few rides from the community and the newest products, beside the posts.
  const { data: vehicles = [] } = useQuery({
    queryKey: ["explore-vehicles"],
    queryFn: () => api.exploreVehicles(),
    staleTime: 120_000,
    enabled,
  });

  const { data: newProducts } = useQuery({
    queryKey: ["product-page", "", "", "newest", "", ""],
    queryFn: () => api.getProducts({ sort: "newest", limit: 24 }),
    staleTime: 120_000,
    enabled,
  });

  const rides = vehicles.filter((vehicle) => vehicle.thumbnail).slice(0, 4);
  const products = (newProducts?.items ?? []).filter((product) => product.image_urls?.[0]).slice(0, 3);

  const upcoming = events
    .filter((e) => new Date(e.event_date) > new Date())
    .slice(0, 3);

  return (
    <aside className="hidden lg:block w-80 shrink-0 space-y-4 sticky top-24 self-start">
      {upcoming.length > 0 && (
        <Card>
          <CardContent className="pt-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Calendar className="w-4 h-4 text-primary" />
              {t("events")}
            </div>
            <ul className="space-y-2">
              {upcoming.map((event) => (
                <li key={event.id} className="text-sm">
                  <p className="font-medium line-clamp-1">{event.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(event.event_date).toLocaleDateString(dateLocale(i18n.language), {
                      weekday: "short",
                      day: "numeric",
                      month: "short",
                    })}
                    {event.location && ` · ${event.location}`}
                  </p>
                </li>
              ))}
            </ul>
            <Link to="/events">
              <Button variant="outline" size="sm" className="w-full">{t("events")}</Button>
            </Link>
          </CardContent>
        </Card>
      )}

      {rides.length > 0 && (
        <Card>
          <CardContent className="pt-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-sm font-semibold">
                <Car className="w-4 h-4 text-primary" aria-hidden />
                {t("feedSidebar.rides")}
              </span>
              <Link to="/explore" className="text-xs font-semibold text-muted-foreground hover:text-foreground">{t("garage.seeAll")}</Link>
            </div>
            <ul className="grid grid-cols-2 gap-2">
              {rides.map((vehicle) => {
                const title = vehicle.nickname || [vehicle.make, vehicle.model].filter(Boolean).join(" ");
                return (
                  <li key={vehicle.id}>
                    <Link to={`/vehicles/${vehicle.id}`} className="block overflow-hidden rounded-xl bg-foreground/[0.04] hover:bg-foreground/[0.08]">
                      <span className="relative block aspect-video overflow-hidden bg-muted">
                        {vehicle.thumbnail ? (
                          <img src={mediaUrl(vehicle.thumbnail)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                        ) : (
                          <VehiclePlaceholder className="absolute inset-0 h-full w-full" iconClassName="w-6 h-6" />
                        )}
                      </span>
                      <span className="block truncate px-2 py-1.5 text-xs font-semibold">{title}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}

      {products.length > 0 && (
        <Card>
          <CardContent className="pt-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-sm font-semibold">
                <ShoppingBag className="w-4 h-4 text-primary" aria-hidden />
                {t("feedSidebar.newInShop")}
              </span>
              <Link to="/shop" className="text-xs font-semibold text-muted-foreground hover:text-foreground">{t("garage.seeAll")}</Link>
            </div>
            <ul className="space-y-2">
              {products.map((product) => (
                <li key={product.id}>
                  <Link to={`/shop?product=${product.id}`} className="flex items-center gap-3 rounded-xl p-1 hover:bg-foreground/[0.06]">
                    <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-white">
                      <StoredImage
                        fit="cover"
                        sourceKey={product.image_urls![0]}
                        preferredKey={pickStoredImageUrl(product.image_urls![0], null, "feed")}
                        className="absolute inset-0 h-full w-full"
                        loading="lazy"
                      />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{product.name}</span>
                      <span className="block text-xs font-bold">{productPriceLabel(product, formatIls(product.price), t)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {hashtags.length > 0 && (
        <Card>
          <CardContent className="pt-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Hash className="w-4 h-4 text-primary" />
              {t("trendingHashtags")}
            </div>
            <div className="flex flex-wrap gap-2">
              {hashtags.slice(0, 6).map((h) => (
                <Link
                  key={h.tag}
                  to={`/explore?tag=${h.tag}`}
                  className="text-xs px-2.5 py-1 rounded-full bg-foreground/[0.06] text-foreground/85 hover:bg-foreground/[0.1] transition-colors"
                >
                  #{h.tag}
                </Link>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </aside>
  );
}
