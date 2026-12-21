import { SITE_URL } from "@/lib/appShell";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Clock,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  Share2,
  Star,
  Wrench,
  Ban,
  Flag,
  Map as MapIcon,
  Navigation,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import Avatar from "@/components/Avatar";
import AddVehicleForm from "@/components/AddVehicleForm";
import CreateProductModal from "@/components/CreateProductModal";
import CreateServiceDialog from "@/components/CreateServiceDialog";
import FollowButton from "@/components/FollowButton";
import LoadError from "@/components/LoadError";
import LoadMore from "@/components/LoadMore";
import NotFound from "@/components/NotFound";
import PostCard from "@/components/PostCard";
import SavedProducts from "@/components/SavedProducts";
import MyProducts from "@/components/MyProducts";
import BlockDialog from "@/components/BlockDialog";
import OverflowMenu from "@/components/OverflowMenu";
import ProductCard, { formatIls } from "@/components/ProductCard";
import ProductDetailModal from "@/components/ProductDetailModal";
import VehicleCard from "@/components/VehicleCard";
import VehiclePlaceholder from "@/components/VehiclePlaceholder";
import VerifiedBadge from "@/components/VerifiedBadge";
import { useMessagesPanelOptional } from "@/components/MessagesPanel";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { ProfileSkeleton, PostSkeleton } from "@/components/Skeleton";
import { useAuth } from "@/contexts/AuthContext";
import { useRequireAccount } from "@/components/GuestPrompt";
import { ApiError, api, BusinessTaggedWork, Post, Product, Vehicle } from "@/lib/api";
import {
  DAY_KEYS,
  getBusinessListPath,
  mapsEmbedUrl,
  mapsUrl,
  wazeUrl,
  whatsappUrl,
} from "@/lib/businessProfile";
import { businessTypesOf } from "@/lib/businessTypes";
import { allPosts, allProducts, isNotFound, shopProducts, userPosts } from "@/lib/pagedQueries";
import { usePageTitle } from "@/lib/pageTitle";
import { safeReturnTo } from "@/lib/returnTo";
import ReportDialog from "@/components/ReportDialog";
import { mediaUrl } from "@/lib/media";
import { isDialable } from "@/lib/numericInput";
import { cn } from "@/lib/utils";

type Tab = "posts" | "products" | "services" | "works" | "reviews" | "garage" | "saved";

function StarRating({ value, onChange, readonly }: { value: number; onChange?: (v: number) => void; readonly?: boolean }) {
  return (
    <div className="flex gap-1">
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          disabled={readonly}
          onClick={() => onChange?.(star)}
          className={cn("transition-colors", readonly ? "cursor-default" : "hover:scale-110")}
        >
          <Star
            className={cn("w-5 h-5", star <= value ? "fill-amber-400 text-amber-400" : "text-muted-foreground/30")}
          />
        </button>
      ))}
    </div>
  );
}

function ActionIcon({
  href,
  onClick,
  label,
  children,
  className,
}: {
  href?: string;
  onClick?: () => void;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  const cls = cn(
    "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-foreground/[0.14] bg-foreground/[0.05]",
    "text-foreground hover:text-primary hover:border-primary/40 transition-colors",
    className,
  );

  if (href) {
    return (
      <a href={href} onClick={onClick} aria-label={label} className={cls} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  }

  return (
    <button type="button" onClick={onClick} aria-label={label} className={cls}>
      {children}
    </button>
  );
}

export default function BusinessProfilePage() {
  const { t } = useTranslation();
  const { userId } = useParams();
  const { user: authUser } = useAuth();
  const requireAccount = useRequireAccount();
  const messagesPanel = useMessagesPanelOptional();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>("posts");
  const [showAddVehicle, setShowAddVehicle] = useState(false);
  const [reviewRating, setReviewRating] = useState(5);
  const [reporting, setReporting] = useState(false);
  const [reportingReview, setReportingReview] = useState<string | null>(null);
  const [blocking, setBlocking] = useState(false);
  const [reviewText, setReviewText] = useState("");
  const [reviewFormReady, setReviewFormReady] = useState(false);
  // The map loads only when asked for: an embedded map is heavy and pushed the content below the first screen.
  const [showMap, setShowMap] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  const { data: business, isLoading, error, refetch: refetchBusiness } = useQuery({
    queryKey: ["business", userId],
    queryFn: () => api.getBusiness(userId!),
    enabled: Boolean(userId),
  });

  useEffect(() => {
    if (userId && business && authUser && authUser.id !== userId) {
      void api.recordBusinessEvent(userId, "view").catch(() => undefined);
    }
  }, [userId, business?.id, authUser?.id]);

  const { data: services = [], isLoading: servicesLoading, isError: servicesFailed, refetch: refetchServices } = useQuery({
    queryKey: ["business-services", userId],
    queryFn: () => api.getBusinessServices(userId!),
    enabled: Boolean(userId) && tab === "services",
  });

  const { data: works = [], isLoading: worksLoading, isError: worksFailed, refetch: refetchWorks } = useQuery({
    queryKey: ["business-works", userId],
    queryFn: () => api.getBusinessWorks(userId!),
    enabled: Boolean(userId) && tab === "works",
  });

  const postList = useInfiniteQuery({ ...userPosts(userId ?? ""), enabled: Boolean(userId) && tab === "posts" });
  const posts = allPosts(postList.data);

  const isOwn = Boolean(authUser && userId && authUser.id === userId);

  useEffect(() => {
    const requested = searchParams.get("tab");
    // The business's vehicles and its tagged works share one tab.
    if (requested === "garage") setTab("works");
    else if (requested === "posts" || requested === "products" || requested === "services" || requested === "works" || requested === "reviews") {
      setTab(requested);
    }
    if (requested === "saved" && isOwn) setTab("saved");
  }, [searchParams, isOwn]);

  const { data: garage = [], isLoading: garageLoading, isError: garageFailed, refetch: refetchGarage } = useQuery({
    queryKey: ["garage", userId],
    queryFn: () => (isOwn ? api.getMyGarage() : api.getUserGarage(userId!)),
    enabled: Boolean(userId) && tab === "works",
  });

  // The same published products the shop shows for this business.
  const productList = useInfiniteQuery({
    ...shopProducts({ businessId: userId }),
    enabled: Boolean(userId) && tab === "products" && !isOwn,
  });
  const businessProducts = allProducts(productList.data);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [creatingProduct, setCreatingProduct] = useState(false);
  const [creatingService, setCreatingService] = useState(false);
  const navigate = useNavigate();
  const reviewFormRef = useRef<HTMLDivElement>(null);
  const tabBarRef = useRef<HTMLDivElement>(null);
  const [jumpToReview, setJumpToReview] = useState(false);

  const { data: savedPosts = [], isLoading: savedLoading, isError: savedPostsFailed, refetch: refetchSavedPosts } = useQuery({
    queryKey: ["saved-posts"],
    queryFn: () => api.getSavedPosts(),
    enabled: isOwn && tab === "saved",
  });

  // Saved posts and saved products, as in a member's profile.
  const { data: savedProducts = [], isLoading: savedProductsLoading, isError: savedProductsFailed, refetch: refetchSavedProducts } = useQuery({
    queryKey: ["saved-products"],
    queryFn: () => api.getSavedProducts(),
    enabled: isOwn && tab === "saved",
  });

  const { data: reviews = [], isLoading: reviewsLoading, isError: reviewsFailed, refetch: refetchReviews } = useQuery({
    queryKey: ["business-reviews", userId],
    queryFn: () => api.getBusinessReviews(userId!),
    enabled: Boolean(userId),
  });

  const myReview = useMemo(() => {
    if (!authUser) return null;
    return reviews.find((review) => review.reviewer?.id === authUser.id) ?? null;
  }, [authUser, reviews]);

  useEffect(() => {
    setReviewFormReady(false);
    setReviewRating(5);
    setReviewText("");
  }, [userId]);

  useEffect(() => {
    if (reviewFormReady || reviewsLoading || !authUser) return;
    if (myReview) {
      setReviewRating(myReview.rating);
      setReviewText(myReview.text ?? "");
    }
    setReviewFormReady(true);
  }, [authUser, myReview, reviewFormReady, reviewsLoading]);

  const messageMutation = useMutation({
    mutationFn: () => api.startConversation(userId!),
    onSuccess: (conv) => messagesPanel?.openMessages(conv),
    onError: (err: Error) => toast.error(err.message),
  });

  const reviewMutation = useMutation({
    mutationFn: () => api.createBusinessReview(userId!, { rating: reviewRating, text: reviewText.trim() || undefined }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["business-reviews", userId] });
      queryClient.invalidateQueries({ queryKey: ["business", userId] });
      toast.success(t("businessProfile.reviewSaved"));
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const trackEvent = (eventType: string) => {
    if (!userId || !authUser || authUser.id === userId) return;
    void api.recordBusinessEvent(userId, eventType).catch(() => undefined);
  };

  const handleShare = async () => {
    trackEvent("share_click");
    const url = `${SITE_URL}${window.location.pathname}${window.location.search}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: business?.full_name, url });
        return;
      } catch {
        /* user cancelled */
      }
    }
    await navigator.clipboard.writeText(url);
    toast.success(t("businessProfile.linkCopied"));
  };

  const specializations = useMemo(() => {
    if (!business) return [];
    const items: string[] = [];
    for (const type of businessTypesOf(business)) {
      items.push(t(`businessCategories.${type}`, { defaultValue: type }));
    }
    for (const cert of business.certifications ?? []) {
      const trimmed = cert.trim();
      if (trimmed && !items.includes(trimmed)) items.push(trimmed);
    }
    return items;
  }, [business, t]);

  const displayRating = useMemo(() => {
    if (!business) return null;
    const avg = business.rating_avg;
    if (avg != null && !Number.isNaN(Number(avg))) {
      return Number(avg).toFixed(1);
    }
    if (reviews.length > 0) {
      const computed = reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length;
      return computed.toFixed(1);
    }
    return null;
  }, [business, reviews]);

  // Keep the active tab visible in the (horizontally scrolling) tab bar. Only the bar scrolls, never the page,
  // so this does not interrupt the scroll to the review form below.
  useEffect(() => {
    const bar = tabBarRef.current;
    const active = bar?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!bar || !active) return;
    const barBox = bar.getBoundingClientRect();
    const box = active.getBoundingClientRect();
    if (box.left < barBox.left) bar.scrollBy({ left: box.left - barBox.left - 8 });
    else if (box.right > barBox.right) bar.scrollBy({ left: box.right - barBox.right + 8 });
  }, [tab]);

  // After «דרג»: once the reviews tab has rendered its form, scroll to it and focus the first star.
  useEffect(() => {
    if (!jumpToReview || tab !== "reviews" || reviewsLoading) return;
    const form = reviewFormRef.current;
    if (!form) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    form.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    form.querySelector<HTMLElement>("button, input, textarea")?.focus({ preventScroll: true });
    setJumpToReview(false);
  }, [jumpToReview, tab, reviewsLoading]);

  usePageTitle(business?.full_name);

  if (isLoading) return <ProfileSkeleton />;
  if (!business) {
    // The member blocked this business: their profile page says so and offers to undo it.
    if (error instanceof ApiError && error.detail === "blocked_by_you") return <Navigate to={`/profile/${userId}`} replace />;
    if (error && !isNotFound(error)) return <LoadError page onRetry={() => void refetchBusiness()} />;
    return (
      <NotFound message={t("businessProfile.notFound")}>
        <Link to={getBusinessListPath()} className="text-sm font-semibold text-primary hover:underline">{t("businessProfile.backToList")}</Link>
      </NotFound>
    );
  }

  // A back link only when the visitor really came from a list; reaching a profile from the menu, a post or a
  // shared link should not present the business directory as where they came from.
  const backPath = safeReturnTo(searchParams.get("from"));
  const reviewCount = business.review_count ?? reviews.length;
  // A visitor sees the rating buttons too; using them asks them to join.
  const canReview = !isOwn;

  // «דרג» opens the reviews tab and brings the rating form into view (see the effect below).
  const openReviewsTab = () => {
    if (!requireAccount("review")) return;
    setTab("reviews");
    setJumpToReview(true);
  };

  // Five tabs that fit a phone: the business's vehicles join its tagged works.
  const tabs: { id: Tab; label: string }[] = [
    { id: "posts", label: t("workshops.posts") },
    { id: "products", label: t("businessProfile.products") },
    { id: "services", label: t("businessProfile.services") },
    { id: "works", label: t("businessProfile.works") },
    { id: "reviews", label: t("businessProfile.reviews") },
    ...(isOwn ? [{ id: "saved" as Tab, label: t("savedPosts") }] : []),
  ];

  const loading =
    tab === "posts" ? postList.isPending
    : tab === "products" ? productList.isPending && !isOwn
    : tab === "services" ? servicesLoading
    : tab === "works" ? worksLoading || garageLoading
    : tab === "saved" ? savedLoading || savedProductsLoading
    : reviewsLoading;

  // No call or WhatsApp button for a number nobody can call (some were entered as zeros).
  const phone = isDialable(business.business_phone) ? business.business_phone : null;

  // What to load again when the open tab failed and has nothing to show. A failure is not an empty tab.
  const failed: (() => unknown)[] =
    tab === "posts" ? (postList.isError && posts.length === 0 ? [postList.refetch] : [])
    : tab === "products" ? (!isOwn && productList.isError && businessProducts.length === 0 ? [productList.refetch] : [])
    : tab === "services" ? (servicesFailed && services.length === 0 ? [refetchServices] : [])
    : tab === "works" ? [...(worksFailed && works.length === 0 ? [refetchWorks] : []), ...(garageFailed && garage.length === 0 ? [refetchGarage] : [])]
    : tab === "saved" ? [...(savedPostsFailed ? [refetchSavedPosts] : []), ...(savedProductsFailed ? [refetchSavedProducts] : [])]
    : reviewsFailed && reviews.length === 0 ? [refetchReviews] : [];

  // Today's hours for the one-line summary; the full week opens below it.
  const todayHours = business.business_hours?.[String(new Date().getDay())];

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-20 md:pb-8 lg:grid lg:max-w-6xl lg:grid-cols-[380px_minmax(0,1fr)] lg:items-start lg:gap-6 lg:space-y-0">
      <div className="space-y-5 lg:sticky lg:top-24">
      {backPath && (
        // One row: back at the start, report at the end, so the two never run into each other.
        <div className="flex items-center justify-between gap-3">
          {backPath ? (
            <Link
              to={backPath}
              className="inline-flex min-h-9 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              <ArrowRight className="w-4 h-4 ltr:rotate-180" aria-hidden />
              {t("productEditor.back")}
            </Link>
          ) : (
            <span />
          )}
        </div>
      )}
      {selectedProduct && (
        <ProductDetailModal
          product={selectedProduct}
          onClose={() => setSelectedProduct(null)}
          onChanged={() => queryClient.invalidateQueries({ queryKey: ["product-page"] })}
        />
      )}
      {isOwn && (
        <CreateProductModal
          open={creatingProduct}
          onClose={() => setCreatingProduct(false)}
          onCreated={() => {
            // A new product shows here once it passes review; until then it is under "my products".
            for (const key of [["product-page"], ["products"], ["my-products"]]) {
              void queryClient.invalidateQueries({ queryKey: key });
            }
          }}
        />
      )}
      {isOwn && creatingService && <CreateServiceDialog showProfileLink={false} onClose={() => setCreatingService(false)} />}
      {blocking && (
        <BlockDialog
          member={{ id: business.id, full_name: business.full_name, username: business.username ?? "" }}
          onClose={() => setBlocking(false)}
          onBlocked={() => navigate(`/profile/${business.id}`, { replace: true })}
        />
      )}
      {reportingReview && <ReportDialog targetType="review" targetId={reportingReview} onClose={() => setReportingReview(null)} />}
      {reporting && userId && <ReportDialog targetType="profile" targetId={userId} onClose={() => setReporting(false)} />}

      <Card className="overflow-hidden rounded-2xl">
        {business.cover_image_url && (
          <div className="relative h-28 sm:h-36">
            <img src={mediaUrl(business.cover_image_url)} alt="" className="absolute inset-0 h-full w-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-card/90 via-card/10 to-transparent" />
          </div>
        )}
        <CardContent className="relative space-y-4 px-4 pb-5 pt-4 sm:px-5">
          <div className="flex items-center gap-3.5">
            <Avatar
              user={{
                id: business.id,
                full_name: business.full_name,
                profile_picture_url: business.profile_picture_url,
              }}
              size="xl"
              preview
              className="shrink-0 rounded-2xl ring-2 ring-primary ring-offset-2 ring-offset-background [&_img]:rounded-2xl"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h1 className="truncate text-xl font-black leading-tight sm:text-2xl">{business.full_name}</h1>
                {business.is_verified && <VerifiedBadge className="h-5 w-5 shrink-0" />}
                {business.is_open_now != null && (
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-xs font-bold",
                      business.is_open_now ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" : "bg-foreground/10 text-muted-foreground",
                    )}
                  >
                    {business.is_open_now ? t("businessProfile.openNow") : t("businessProfile.closedNow")}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={canReview ? (authUser ? openReviewsTab : () => setTab("reviews")) : () => setTab("reviews")}
                className="inline-flex min-h-8 items-center gap-1 text-sm font-bold"
                aria-label={displayRating ? t("businessProfile.ratingLabel", { rating: displayRating }) : t("businessProfile.noRatingYet")}
              >
                <Star className="h-4 w-4 shrink-0 fill-amber-400 text-amber-400" aria-hidden />
                {displayRating ?? "—"}
                {reviewCount > 0 && <span className="text-xs font-normal text-muted-foreground">({reviewCount})</span>}
              </button>
            </div>
            {!isOwn && (
              <OverflowMenu
                className="-me-2 self-start"
                items={[
                  { label: t("reports.title"), icon: Flag, onSelect: () => requireAccount("report") && setReporting(true) },
                  { label: t("blocks.action"), icon: Ban, onSelect: () => requireAccount("block") && setBlocking(true), destructive: true },
                ]}
              />
            )}
          </div>

          {specializations.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label={t("businessProfile.specializations")}>
              {specializations.map((item) => (
                <li key={item} className="rounded-lg border border-foreground/[0.12] bg-foreground/[0.05] px-2.5 py-1 text-xs font-semibold">
                  {item}
                </li>
              ))}
            </ul>
          )}

          {/* Calling matters as much as messaging for a local business, so both are full buttons. */}
          {!isOwn && (
            <div className="flex gap-2">
              <Button className="flex-1" disabled={messageMutation.isPending} onClick={() => requireAccount("message") && messageMutation.mutate()}>
                <MessageCircle className="h-4 w-4" aria-hidden />
                {t("workshops.message")}
              </Button>
              {phone ? (
                <a
                  href={`tel:${phone}`}
                  onClick={() => trackEvent("call_click")}
                  className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-foreground/[0.14] bg-foreground/[0.05] px-4 font-bold hover:bg-foreground/[0.1]"
                >
                  <Phone className="h-4 w-4" aria-hidden />
                  {t("workshops.call")}
                </a>
              ) : (
                <div className="flex flex-1 [&>*]:w-full [&>*]:whitespace-nowrap">
                  <FollowButton userId={userId!} size="default" />
                </div>
              )}
            </div>
          )}
          <div className="flex gap-2">
            {!isOwn && phone && (
              <div className="flex flex-1 [&>*]:w-full [&>*]:whitespace-nowrap">
                <FollowButton userId={userId!} size="default" />
              </div>
            )}
            {phone && (
              <ActionIcon href={whatsappUrl(phone)} onClick={() => trackEvent("whatsapp_click")} label="WhatsApp">
                <MessageCircle className="h-4 w-4" />
              </ActionIcon>
            )}
            <ActionIcon onClick={() => void handleShare()} label={t("businessProfile.share")}>
              <Share2 className="h-4 w-4" />
            </ActionIcon>
            {canReview && (
              <ActionIcon onClick={openReviewsTab} label={myReview ? t("businessProfile.editReview") : t("businessProfile.rateBusiness")}>
                <Star className={cn("h-4 w-4", myReview && "fill-amber-400 text-amber-400")} />
              </ActionIcon>
            )}
          </div>

          {business.business_description && (
            <div>
              <p className={cn("user-text whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground", !aboutOpen && "line-clamp-3")}>
                {business.business_description}
              </p>
              {business.business_description.length > 140 && (
                <button type="button" onClick={() => setAboutOpen((open) => !open)} className="mt-1 min-h-8 text-sm font-bold">
                  {aboutOpen ? t("businessPage.less") : t("businessPage.more")}
                </button>
              )}
            </div>
          )}

          {/* One quiet block for where and when: today's hours (the week opens below), the address with navigation,
              and the map only on request. */}
          {(business.business_address || (business.business_hours && Object.keys(business.business_hours).length > 0)) && (
            <div className="divide-y divide-foreground/[0.08] rounded-2xl border border-foreground/[0.1] bg-foreground/[0.03]">
              {business.business_hours && Object.keys(business.business_hours).length > 0 && (
                <details className="group px-3.5 py-2.5">
                  <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 text-sm [&::-webkit-details-marker]:hidden">
                    <Clock className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="font-semibold">{t("businessPage.today")}</span>
                    <span dir="ltr" className="text-muted-foreground">
                      {!todayHours ? "—" : todayHours.closed ? t("businessProfile.closed") : `${todayHours.open ?? "—"} – ${todayHours.close ?? "—"}`}
                    </span>
                    <span className="ms-auto text-xs font-bold text-muted-foreground group-open:hidden">{t("businessPage.allHours")}</span>
                  </summary>
                  <div className="space-y-1.5 pb-1 pt-2 text-sm">
                    {DAY_KEYS.map((key) => {
                      const day = business.business_hours?.[key];
                      if (!day) return null;
                      return (
                        <div key={key} className="flex justify-between gap-3">
                          <span className="text-muted-foreground">{t(`businessProfile.days.${key}`)}</span>
                          <span dir="ltr" className="font-medium">
                            {day.closed ? t("businessProfile.closed") : `${day.open ?? "—"} – ${day.close ?? "—"}`}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </details>
              )}
              {business.business_address && (
                <div className="space-y-2.5 px-3.5 py-2.5">
                  <p className="flex min-h-9 items-center gap-2 text-sm">
                    <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1">{business.business_address}</span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={wazeUrl(business.business_address)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => trackEvent("navigate_click")}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-foreground/[0.14] bg-foreground/[0.05] px-3 text-sm font-bold hover:bg-foreground/[0.1]"
                    >
                      <Navigation className="h-4 w-4" aria-hidden />
                      Waze
                    </a>
                    <a
                      href={mapsUrl(business.business_address)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => trackEvent("navigate_click")}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-foreground/[0.14] bg-foreground/[0.05] px-3 text-sm font-bold hover:bg-foreground/[0.1]"
                    >
                      <Navigation className="h-4 w-4" aria-hidden />
                      Google Maps
                    </a>
                    <button
                      type="button"
                      onClick={() => setShowMap((open) => !open)}
                      aria-expanded={showMap}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground"
                    >
                      <MapIcon className="h-4 w-4" aria-hidden />
                      {showMap ? t("businessPage.hideMap") : t("businessPage.showMap")}
                    </button>
                  </div>
                  {showMap && (
                    <iframe
                      title={t("businessProfile.map")}
                      src={mapsEmbedUrl(business.business_address)}
                      className="h-48 w-full rounded-xl border-0"
                      loading="lazy"
                      referrerPolicy="no-referrer-when-downgrade"
                    />
                  )}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
      </div>

      <div className="min-w-0 space-y-5">
      {/* Tabs */}
      <div className="glass-card sticky top-[76px] z-20 rounded-2xl p-1">
        <div ref={tabBarRef} className="flex gap-1 overflow-x-auto scrollbar-hide">
          {tabs.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-current={tab === id ? "page" : undefined}
              onClick={() => setTab(id)}
              className={cn(
                "min-h-11 flex-1 shrink-0 whitespace-nowrap rounded-xl px-2 text-sm font-bold transition-colors sm:px-3",
                tab === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Tab content */}
      {loading ? (
        <div className="space-y-4">
          <PostSkeleton />
          <PostSkeleton />
        </div>
      ) : failed.length > 0 ? (
        <LoadError onRetry={() => failed.forEach((again) => void again())} />
      ) : tab === "posts" ? (
        posts.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground rounded-2xl border border-dashed border-border/60">
            {t("workshops.noPosts")}
          </div>
        ) : (
          <div className="space-y-4">
            {posts.map((post) => <PostCard key={post.id} post={post} />)}
            <LoadMore list={postList} />
          </div>
        )
      ) : tab === "saved" && isOwn ? (
        savedPosts.length === 0 && savedProducts.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground rounded-2xl border border-dashed border-border/60">
            {t("profilePage.nothingSaved")}
          </div>
        ) : (
          <div className="space-y-5">
            {savedPosts.length > 0 && <div className="space-y-4">{savedPosts.map((post: Post) => <PostCard key={post.id} post={post} />)}</div>}
            <SavedProducts products={savedProducts} onOpen={setSelectedProduct} />
          </div>
        )
      ) : tab === "products" ? (
        <div className="space-y-3">
        {isOwn && (
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setCreatingProduct(true)}>
              <Plus className="w-4 h-4 me-1" aria-hidden />
              {t("businessSettings.addProduct")}
            </Button>
          </div>
        )}
        {/* The owner sees every product with its review status; visitors see what is in the shop. */}
        {isOwn ? (
          <MyProducts />
        ) : businessProducts.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground rounded-2xl border border-dashed border-border/60 px-4 space-y-3">
            <p>{t("businessProfile.noProducts")}</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {businessProducts.map((product) => (
              <button
                key={product.id}
                type="button"
                onClick={() =>
                  product.vehicle_id ? navigate(`/vehicles/${product.vehicle_id}`) : setSelectedProduct(product)
                }
                className="h-full min-w-0 text-start rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
              >
                <ProductCard product={product} className="h-full" />
              </button>
            ))}
            </div>
            <LoadMore list={productList} />
          </>
        )}
        </div>
      ) : tab === "works" ? (
        <div className="space-y-5">
          {works.length === 0 && garage.length === 0 && !showAddVehicle ? (
            <div className="text-center py-12 text-muted-foreground rounded-2xl border border-dashed border-border/60 px-4">
              <p>{t("businessProfile.noWorks")}</p>
              <p className="text-xs mt-2">{t("businessProfile.worksHint")}</p>
            </div>
          ) : null}
          {works.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {works.map((work) => (
                <WorkCard key={work.vehicle_id} work={work} />
              ))}
            </div>
          )}
          {(garage.length > 0 || isOwn) && (
            <section aria-labelledby="business-vehicles" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 id="business-vehicles" className="text-base font-black">{t("businessPage.vehicles")}</h2>
                {isOwn && (
                  <Button size="sm" variant="outline" onClick={() => setShowAddVehicle((open) => !open)}>
                    <Plus className="w-4 h-4" aria-hidden />
                    {t("garage.add")}
                  </Button>
                )}
              </div>
              {isOwn && showAddVehicle && (
                <AddVehicleForm existingCount={garage.length} onCreated={() => setShowAddVehicle(false)} onClose={() => setShowAddVehicle(false)} />
              )}
              {garage.length > 0 ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {garage.map((vehicle: Vehicle) => (
                    <VehicleCard key={vehicle.id} vehicle={vehicle} showPrimary={isOwn} />
                  ))}
                </div>
              ) : isOwn && !showAddVehicle ? (
                <p className="text-sm text-muted-foreground">{t("garage.emptyDesc")}</p>
              ) : null}
            </section>
          )}
        </div>
      ) : tab === "services" ? (
        <div className="space-y-3">
        {isOwn && (
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setCreatingService(true)}>
              <Plus className="w-4 h-4 me-1" aria-hidden />
              {t("businessSettings.addService")}
            </Button>
          </div>
        )}
        {services.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground rounded-2xl border border-dashed border-border/60">
            {t("businessProfile.noServices")}
          </div>
        ) : (
          <div className="space-y-2">
            {services.map((service) => (
              <div key={service.id} className="glass-card flex items-center gap-3 rounded-2xl px-3.5 py-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                  <Wrench className="h-5 w-5" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-extrabold">{service.name}</h3>
                  {(service.duration_minutes != null || service.description) && (
                    <p className="user-text mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                      {service.duration_minutes != null && t("businessProfile.durationMinutes", { count: service.duration_minutes })}
                      {service.duration_minutes != null && service.description ? " · " : ""}
                      {service.description}
                    </p>
                  )}
                </div>
                {service.price_from != null && (
                  <span className="shrink-0 text-base font-black">{formatIls(service.price_from)}+</span>
                )}
              </div>
            ))}
          </div>
        )}
        </div>
      ) : (
        <div className="space-y-4">
          {!authUser && !isOwn && (
            <Button size="sm" onClick={() => requireAccount("review")}>
              {t("businessProfile.writeReview")}
            </Button>
          )}
          {canReview && authUser && (
            <Card ref={reviewFormRef} className="border-border/60 scroll-mt-24">
              <CardContent className="pt-4 pb-4 space-y-3">
                <h3 className="font-semibold">
                  {myReview ? t("businessProfile.yourReview") : t("businessProfile.writeReview")}
                </h3>
                <StarRating value={reviewRating} onChange={setReviewRating} />
                <Input
                  value={reviewText}
                  onChange={(e) => setReviewText(e.target.value)}
                  placeholder={t("businessProfile.reviewPlaceholder")}
                />
                <Button size="sm" disabled={reviewMutation.isPending} onClick={() => reviewMutation.mutate()}>
                  {myReview ? t("businessProfile.updateReview") : t("businessProfile.submitReview")}
                </Button>
              </CardContent>
            </Card>
          )}
          {reviews.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground rounded-2xl border border-dashed border-border/60">
              {t("businessProfile.noReviews")}
            </div>
          ) : (
            reviews.map((review) => (
              <Card key={review.id} className="border-border/60">
                <CardContent className="pt-4 pb-4 space-y-2">
                  <div className="flex items-center gap-3">
                    <Avatar
                      user={{
                        id: review.reviewer?.id ?? review.id,
                        full_name: review.reviewer?.full_name ?? "?",
                        profile_picture_url: review.reviewer?.profile_picture_url,
                      }}
                      size="sm"
                    />
                    <div>
                      <p className="font-medium text-sm">{review.reviewer?.full_name}</p>
                      <StarRating value={review.rating} readonly />
                    </div>
                    {review.reviewer && review.reviewer.id !== authUser?.id && (
                      <OverflowMenu
                        className="-me-2 ms-auto"
                        items={[
                          {
                            label: t("reports.title"),
                            icon: Flag,
                            onSelect: () => {
                              if (requireAccount("report")) setReportingReview(review.id);
                            },
                          },
                        ]}
                      />
                    )}
                  </div>
                  {review.text && <p className="text-sm text-muted-foreground">{review.text}</p>}
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}
      </div>
    </div>
  );
}

function WorkCard({ work }: { work: BusinessTaggedWork }) {
  const subtitle = work.title !== work.catalog ? work.catalog : work.owner_name;
  return (
    <Link
      to={`/vehicles/${work.vehicle_id}`}
      className="group rounded-xl overflow-hidden border border-border/50 bg-card hover:border-primary/40 transition-colors text-start"
    >
      {work.image_url ? (
        <img src={mediaUrl(work.image_url)} alt="" className="w-full h-24 object-cover" />
      ) : (
        <VehiclePlaceholder className="h-24" iconClassName="w-8 h-8" />
      )}
      <div className="px-2 py-1.5 space-y-0.5">
        <p className="text-xs font-semibold truncate">{work.title}</p>
        {subtitle ? <p className="text-xs text-muted-foreground truncate">{subtitle}</p> : null}
        <p className="text-xs text-primary truncate">{work.mod_name}</p>
      </div>
    </Link>
  );
}
