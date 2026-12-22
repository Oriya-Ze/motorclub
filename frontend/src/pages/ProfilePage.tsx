import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query";
import { Ban, Bookmark, Car, ChevronLeft, Flag, Mail, Package, Plus, User as UserIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMessagesPanelOptional } from "@/components/MessagesPanel";
import { toast } from "sonner";
import AddVehicleForm from "@/components/AddVehicleForm";
import BlockDialog from "@/components/BlockDialog";
import BlockedProfile from "@/components/BlockedProfile";
import LoadError from "@/components/LoadError";
import LoadMore from "@/components/LoadMore";
import MyProducts from "@/components/MyProducts";
import NotFound from "@/components/NotFound";
import OverflowMenu from "@/components/OverflowMenu";
import ProductCard from "@/components/ProductCard";
import ProductDetailModal from "@/components/ProductDetailModal";
import SavedProducts from "@/components/SavedProducts";
import ProfilePostGrid from "@/components/ProfilePostGrid";
import StoredImage from "@/components/StoredImage";
import VehiclePlaceholder from "@/components/VehiclePlaceholder";
import { pickStoredImageUrl } from "@/lib/postMedia";
import Avatar from "@/components/Avatar";
import FollowButton from "@/components/FollowButton";
import FollowersSheet from "@/components/FollowersSheet";
import ReportDialog from "@/components/ReportDialog";
import VerifiedBadge from "@/components/VerifiedBadge";
import VehicleCard from "@/components/VehicleCard";
import { ProfileSkeleton, PostSkeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { useAuth } from "@/contexts/AuthContext";
import { useRequireAccount } from "@/components/GuestPrompt";
import { api, Post, Product, Vehicle } from "@/lib/api";
import { getBusinessProfilePath } from "@/lib/businessProfile";
import { allPosts, allProducts, isNotFound, postCount, shopProducts, userPosts } from "@/lib/pagedQueries";
import { usePageTitle } from "@/lib/pageTitle";
import { cn, displayName, formatHandle } from "@/lib/utils";

type Tab = "posts" | "saved" | "garage" | "products";

const TABS: Tab[] = ["posts", "saved", "garage", "products"];
const isTab = (value: string | null): value is Tab => TABS.includes(value as Tab);

export default function ProfilePage() {
  const { t } = useTranslation();
  const { userId } = useParams();
  const [searchParams] = useSearchParams();
  const messagesPanel = useMessagesPanelOptional();
  const { user: authUser } = useAuth();
  const requireAccount = useRequireAccount();
  const initialTab = searchParams.get("tab");
  const [tab, setTab] = useState<Tab>(isTab(initialTab) ? initialTab : "posts");
  const [openProduct, setOpenProduct] = useState<Product | null>(null);
  const [followList, setFollowList] = useState<"followers" | "following" | null>(null);
  const [showAddVehicle, setShowAddVehicle] = useState(false);

  useEffect(() => {
    const urlTab = searchParams.get("tab");
    if (isTab(urlTab)) setTab(urlTab);
  }, [searchParams]);

  const profileUserId = userId ?? authUser?.id;
  const isOwnProfile = Boolean(authUser && profileUserId === authUser.id);
  // On someone else's profile «saved» is not theirs to show, and «products» is what they sell in the shop.
  const shownTab: Tab = !isOwnProfile && tab === "saved" ? "posts" : tab;

  // What a member sells, as the shop shows it; a visitor gets the tab only when there is something to see.
  const sellerList = useInfiniteQuery({
    ...shopProducts({ businessId: profileUserId }),
    enabled: Boolean(profileUserId) && !isOwnProfile,
  });
  const sellerProducts = allProducts(sellerList.data);
  const sells = sellerProducts.length > 0;
  const navigate = useNavigate();
  const [reporting, setReporting] = useState(false);
  const [blocking, setBlocking] = useState(false);

  const { data: profile, isLoading: profileLoading, error: profileError, refetch: refetchProfile } = useQuery({
    queryKey: ["user", profileUserId],
    queryFn: () => api.getUser(profileUserId!),
    enabled: Boolean(profileUserId),
  });

  const postList = useInfiniteQuery({ ...userPosts(profileUserId ?? ""), enabled: Boolean(profileUserId) });
  const posts = allPosts(postList.data);
  const { data: countData } = useQuery({ ...postCount(profileUserId ?? ""), enabled: Boolean(profileUserId) });

  const { data: savedPosts = [], isLoading: savedLoading, isError: savedPostsFailed, refetch: refetchSavedPosts } = useQuery({
    queryKey: ["saved-posts"],
    queryFn: () => api.getSavedPosts(),
    enabled: isOwnProfile && tab === "saved",
  });

  const { data: savedProducts = [], isError: savedProductsFailed, refetch: refetchSavedProducts } = useQuery({
    queryKey: ["saved-products"],
    queryFn: () => api.getSavedProducts(),
    enabled: isOwnProfile && tab === "saved",
  });

  const { data: garage = [], isLoading: garageLoading, isError: garageFailed, refetch: refetchGarage } = useQuery({
    queryKey: ["garage", profileUserId],
    queryFn: () => (isOwnProfile ? api.getMyGarage() : api.getUserGarage(profileUserId!)),
    enabled: Boolean(profileUserId),
  });

  // A private profile's posts and garage are for approved followers; everyone else is told so, not shown an empty page.
  const isPrivate = !isOwnProfile && profile?.profile_public === false;
  const { data: follow } = useQuery({
    queryKey: ["follow-status", profileUserId],
    queryFn: () => api.getFollowStatus(profileUserId!),
    enabled: Boolean(isPrivate && authUser),
  });
  const closedToViewer = isPrivate && !follow?.following;

  const { data: followersData } = useQuery({
    queryKey: ["followers-count", profileUserId],
    queryFn: () => api.getFollowersCount(profileUserId!),
    enabled: Boolean(profileUserId),
  });

  const { data: followingData } = useQuery({
    queryKey: ["following-count", profileUserId],
    queryFn: () => api.getFollowingCount(profileUserId!),
    enabled: Boolean(profileUserId),
  });

  const messageMutation = useMutation({
    mutationFn: () => api.startConversation(profileUserId!),
    onSuccess: (conv) => messagesPanel?.openMessages(conv),
    onError: (err: Error) => toast.error(err.message),
  });

  usePageTitle(!isOwnProfile && profile ? displayName(profile) : undefined);

  if (!authUser && !userId) return null;
  if (profileLoading && !profile) return <ProfileSkeleton />;
  if (!profile) {
    if (profileError && !isNotFound(profileError)) return <LoadError page onRetry={() => void refetchProfile()} />;
    return (
      <NotFound message={t("profile.notFound")}>
        <Link to="/explore" className="text-sm font-semibold text-primary hover:underline">{t("explore")}</Link>
      </NotFound>
    );
  }

  // Before the business redirect: a blocked business's page is closed too, and this is where it is undone.
  if (profile.blocked_by_me) return <BlockedProfile member={profile} />;

  if (profile.account_type === "business") {
    const requested = searchParams.get("tab");
    const qs = requested === "garage" || requested === "saved" || requested === "products" ? `?tab=${requested}` : "";
    return <Navigate to={`${getBusinessProfilePath(profile.business_type, profile.id)}${qs}`} replace />;
  }

  const accountTypeLabel = profile.account_type === "business" ? t("profile.businessAccount") : t("profile.personalAccount");

  const tabs: { id: Tab; label: string }[] = [
    { id: "posts", label: t("profile.posts") },
    ...(isOwnProfile ? [{ id: "saved" as Tab, label: t("savedPosts") }] : []),
    { id: "garage", label: isOwnProfile ? t("garage.myGarage") : t("garage.tools") },
    // "My products" lives here, with the member's other things, instead of above the shop.
    ...(isOwnProfile
      ? [{ id: "products" as Tab, label: t("profilePage.products") }]
      : sells || tab === "products" ? [{ id: "products" as Tab, label: t("businessProfile.products") }] : []),
  ];

  const loading =
    shownTab === "posts" ? postList.isPending
    : shownTab === "saved" ? savedLoading
    : shownTab === "garage" ? garageLoading
    : shownTab === "products" && !isOwnProfile ? sellerList.isPending
    : false;

  return (
    <div className="mx-auto max-w-lg space-y-4 lg:grid lg:max-w-5xl lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start lg:gap-6 lg:space-y-0">
      {/* Desktop: the profile card stays beside the content. */}
      <aside className="lg:sticky lg:top-24">
      <Card className="rounded-2xl">
        <CardContent className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-4">
            <Avatar user={profile} size="xl" preview className="ring-2 ring-primary ring-offset-2 ring-offset-background" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h1 className="text-xl sm:text-2xl font-display leading-tight">{displayName(profile)}</h1>
                {profile.is_verified && (
                  <span className="inline-flex items-center gap-1 text-verified text-xs font-bold">
                    <VerifiedBadge className="w-4 h-4" />
                    {t("profile.verified")}
                  </span>
                )}
              </div>
              <p className="text-sm text-muted-foreground">{formatHandle(profile)}</p>
              <span className="mt-1 inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-md bg-foreground/[0.06] text-muted-foreground font-semibold">
                <UserIcon className="w-3 h-3" />
                {accountTypeLabel}
              </span>
            </div>
            {!isOwnProfile && profileUserId && (
              <OverflowMenu
                className="-me-2 self-start"
                items={[
                  { label: t("reports.title"), icon: Flag, onSelect: () => requireAccount("report") && setReporting(true) },
                  { label: t("blocks.action"), icon: Ban, onSelect: () => requireAccount("block") && setBlocking(true), destructive: true },
                ]}
              />
            )}
          </div>

          {profile.bio ? <p className="user-text text-sm leading-relaxed text-foreground/90">{profile.bio}</p> : null}
          {profile.profile_public === false && (
            <p className="text-xs text-muted-foreground">{t("profile.privateAccount")}</p>
          )}

          <div className="flex items-center gap-5 text-sm text-muted-foreground">
            <span><b className="text-base font-extrabold text-foreground">{countData?.count ?? posts.length}</b> {t("profile.posts")}</span>
            <button type="button" onClick={() => setFollowList("followers")} className="min-h-[44px] hover:text-foreground">
              <b className="text-base font-extrabold text-foreground">{followersData?.count ?? 0}</b> {t("profile.followers")}
            </button>
            <button type="button" onClick={() => setFollowList("following")} className="min-h-[44px] hover:text-foreground">
              <b className="text-base font-extrabold text-foreground">{followingData?.count ?? 0}</b> {t("profile.following")}
            </button>
          </div>

          <div className="flex gap-2 [&>*]:flex-1">
            {isOwnProfile ? (
              <Link to="/settings" className="flex"><Button variant="outline" className="w-full">{t("profile.editProfile")}</Button></Link>
            ) : (
              <>
                <FollowButton userId={profileUserId!} size="default" />
                <Button variant="outline" disabled={messageMutation.isPending} onClick={() => requireAccount("message") && messageMutation.mutate()}>
                  <Mail className="w-4 h-4" />
                  {t("sendMessage")}
                </Button>
              </>
            )}
          </div>
        </CardContent>
      </Card>
      </aside>

      <div className="min-w-0 space-y-4">
      {tab !== "garage" && garage.length > 0 && (
        <section aria-labelledby="profile-garage-strip" className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 id="profile-garage-strip" className="text-base font-black">{t("garage.stripTitle")}</h2>
            <button type="button" onClick={() => setTab("garage")} className="min-h-9 px-1 text-sm font-bold text-primary hover:underline">
              {t("garage.seeAll")}
            </button>
          </div>
          {garage.length === 1 ? (
            // One vehicle: a compact row across the width, not a half-empty strip or a tall empty frame.
            <Link
              to={`/vehicles/${garage[0].id}`}
              className="glass-card flex items-center gap-3 overflow-hidden rounded-2xl p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {garage[0].image_urls?.[0] ? (
                <StoredImage
                  sourceKey={garage[0].image_urls[0]}
                  preferredKey={pickStoredImageUrl(garage[0].image_urls[0], garage[0].image_media, "feed")}
                  fit="cover"
                  loading="lazy"
                  className="aspect-video w-32 shrink-0 rounded-xl bg-black object-cover"
                />
              ) : (
                <VehiclePlaceholder className="aspect-video h-auto w-32 shrink-0 rounded-xl" iconClassName="w-6 h-6" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-base font-extrabold">{garage[0].nickname?.trim() || `${garage[0].make} ${garage[0].model}`}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {[garage[0].nickname?.trim() ? `${garage[0].make} ${garage[0].model}` : "", garage[0].year].filter(Boolean).join(" · ")}
                </span>
              </span>
              <ChevronLeft className="h-5 w-5 shrink-0 text-muted-foreground ltr:rotate-180" aria-hidden />
            </Link>
          ) : (
          <ul className="-mx-4 flex snap-x gap-2.5 overflow-x-auto px-4 pb-1 scrollbar-hide">
            {garage.map((v: Vehicle) => (
              <li key={v.id} className="w-[46%] shrink-0 snap-start sm:w-[calc(50%-5px)]">
                <Link to={`/vehicles/${v.id}`} className="glass-card block overflow-hidden rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {v.image_urls?.[0] ? (
                    <StoredImage
                      sourceKey={v.image_urls[0]}
                      preferredKey={pickStoredImageUrl(v.image_urls[0], v.image_media, "feed")}
                      fit="cover"
                      loading="lazy"
                      className="aspect-video w-full bg-black object-cover"
                    />
                  ) : (
                    <VehiclePlaceholder className="aspect-video h-auto w-full rounded-none" />
                  )}
                  <p className="truncate px-2.5 py-2 text-sm font-extrabold">{v.nickname?.trim() || `${v.make} ${v.model}`}</p>
                </Link>
              </li>
            ))}
          </ul>
          )}
        </section>
      )}

      <div className="flex gap-1 p-1 glass-card rounded-2xl" role="tablist">
        {tabs.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={shownTab === id}
            onClick={() => setTab(id)}
            className={cn(
              "flex-1 min-h-11 whitespace-nowrap rounded-xl px-1.5 text-sm font-semibold transition-colors flex items-center justify-center gap-1.5",
              shownTab === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {/* Icons only where the four labels have room beside them. */}
            {id === "saved" && <Bookmark className="hidden w-4 h-4 sm:block" aria-hidden />}
            {id === "garage" && <Car className="hidden w-4 h-4 sm:block" aria-hidden />}
            {id === "products" && <Package className="hidden w-4 h-4 sm:block" aria-hidden />}
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <>
          <PostSkeleton />
          <PostSkeleton />
        </>
      ) : tab === "garage" ? (
        <div className="space-y-4">
          {isOwnProfile && showAddVehicle && (
            <AddVehicleForm
              existingCount={garage.length}
              onCreated={() => setShowAddVehicle(false)}
              onClose={() => setShowAddVehicle(false)}
            />
          )}
          {garageFailed && garage.length === 0 && !closedToViewer ? (
            <LoadError onRetry={() => void refetchGarage()} />
          ) : garage.length === 0 && !showAddVehicle ? (
            <div className="text-center py-12 text-muted-foreground">
              {isOwnProfile ? t("garage.emptyDesc") : closedToViewer ? t("profile.privateNote") : t("garage.empty")}
            </div>
          ) : garage.length > 0 ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {garage.map((v: Vehicle) => (
                <VehicleCard key={v.id} vehicle={v} showPrimary={isOwnProfile} />
              ))}
            </div>
          ) : null}
          {isOwnProfile && !showAddVehicle && (
            <button
              type="button"
              onClick={() => setShowAddVehicle(true)}
              className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-foreground/25 text-sm font-extrabold hover:border-primary/60 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="h-4 w-4" aria-hidden />
              {t("garage.addByPlate")}
            </button>
          )}
        </div>
      ) : tab === "products" && isOwnProfile ? (
        <MyProducts />
      ) : tab === "products" ? (
        sellerList.isError && !sells ? (
          <LoadError onRetry={() => void sellerList.refetch()} />
        ) : !sells ? (
          <div className="text-center py-12 text-muted-foreground">{t("noProducts")}</div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {sellerProducts.map((product) => (
                <button
                  key={product.id}
                  type="button"
                  // A vehicle for sale opens its card, as in the shop.
                  onClick={() => (product.vehicle_id ? navigate(`/vehicles/${product.vehicle_id}`) : setOpenProduct(product))}
                  className="h-full min-w-0 text-start rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                >
                  <ProductCard product={product} className="h-full" />
                </button>
              ))}
            </div>
            <LoadMore list={sellerList} />
          </>
        )
      ) : shownTab === "saved" ? (
        <div className="space-y-5">
          {(savedPostsFailed || savedProductsFailed) && (
            <LoadError
              onRetry={() => {
                if (savedPostsFailed) void refetchSavedPosts();
                if (savedProductsFailed) void refetchSavedProducts();
              }}
            />
          )}
          {savedPosts.length === 0 && savedProducts.length === 0 && !savedPostsFailed && !savedProductsFailed ? (
            <div className="text-center py-12 text-muted-foreground">{t("profilePage.nothingSaved")}</div>
          ) : null}
          {savedPosts.length > 0 && <ProfilePostGrid posts={savedPosts} />}
          <SavedProducts products={savedProducts} onOpen={setOpenProduct} />
        </div>
      ) : postList.isError && posts.length === 0 ? (
        <LoadError onRetry={() => void postList.refetch()} />
      ) : posts.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">
          {t(closedToViewer ? "profile.privateNote" : "profile.noPosts")}
        </div>
      ) : (
        <>
          <ProfilePostGrid posts={posts} />
          <LoadMore list={postList} />
        </>
      )}
      </div>

      {openProduct && <ProductDetailModal product={openProduct} onClose={() => setOpenProduct(null)} />}
      {blocking && <BlockDialog member={profile} onClose={() => setBlocking(false)} />}
      {reporting && profileUserId && <ReportDialog targetType="profile" targetId={profileUserId} onClose={() => setReporting(false)} />}
      {followList && (
        <FollowersSheet
          open
          kind={followList}
          userId={profileUserId!}
          onClose={() => setFollowList(null)}
        />
      )}
    </div>
  );
}
