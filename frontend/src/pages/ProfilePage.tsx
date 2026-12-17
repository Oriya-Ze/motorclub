import { useMutation, useQuery } from "@tanstack/react-query";
import { Bookmark, Car, Mail, Plus, User as UserIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { useMessagesPanelOptional } from "@/components/MessagesPanel";
import { toast } from "sonner";
import AddVehicleForm from "@/components/AddVehicleForm";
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
import { api, Post, Vehicle } from "@/lib/api";
import { getBusinessProfilePath } from "@/lib/businessProfile";
import { cn, displayName, formatHandle } from "@/lib/utils";

type Tab = "posts" | "saved" | "garage";

export default function ProfilePage() {
  const { t } = useTranslation();
  const { userId } = useParams();
  const [searchParams] = useSearchParams();
  const messagesPanel = useMessagesPanelOptional();
  const { user: authUser } = useAuth();
  const requireAccount = useRequireAccount();
  const initialTab = searchParams.get("tab");
  const [tab, setTab] = useState<Tab>(
    initialTab === "garage" || initialTab === "saved" ? initialTab : "posts"
  );
  const [followList, setFollowList] = useState<"followers" | "following" | null>(null);
  const [showAddVehicle, setShowAddVehicle] = useState(false);

  useEffect(() => {
    const urlTab = searchParams.get("tab");
    if (urlTab === "garage" || urlTab === "saved") setTab(urlTab);
  }, [searchParams]);

  const profileUserId = userId ?? authUser?.id;
  const isOwnProfile = Boolean(authUser && profileUserId === authUser.id);
  const [reporting, setReporting] = useState(false);

  const { data: profile, isLoading: profileLoading, error: profileError } = useQuery({
    queryKey: ["user", profileUserId],
    queryFn: () => api.getUser(profileUserId!),
    enabled: Boolean(profileUserId),
  });

  const { data: posts = [], isLoading: postsLoading } = useQuery({
    queryKey: ["user-posts", profileUserId],
    queryFn: () => api.getPosts({ userId: profileUserId! }),
    enabled: Boolean(profileUserId),
  });

  const postCount = posts.length;

  const { data: savedPosts = [], isLoading: savedLoading } = useQuery({
    queryKey: ["saved-posts"],
    queryFn: () => api.getSavedPosts(),
    enabled: isOwnProfile && tab === "saved",
  });

  const { data: garage = [], isLoading: garageLoading } = useQuery({
    queryKey: ["garage", profileUserId],
    queryFn: () => (isOwnProfile ? api.getMyGarage() : api.getUserGarage(profileUserId!)),
    enabled: Boolean(profileUserId),
  });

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

  if (!authUser && !userId) return null;
  if (!profileUserId) return <div className="text-center py-12 text-muted-foreground">{t("profile.notFound")}</div>;
  if (profileLoading && !profile) return <ProfileSkeleton />;
  if (profileError || !profile) return <div className="text-center py-12 text-muted-foreground">{t("profile.notFound")}</div>;

  if (profile.account_type === "business") {
    const requested = searchParams.get("tab");
    const qs = requested === "garage" || requested === "saved" ? `?tab=${requested}` : "";
    return <Navigate to={`${getBusinessProfilePath(profile.business_type, profile.id)}${qs}`} replace />;
  }

  const accountTypeLabel = profile.account_type === "business" ? t("profile.businessAccount") : t("profile.personalAccount");

  const tabs: { id: Tab; label: string }[] = [
    { id: "posts", label: t("profile.posts") },
    ...(isOwnProfile ? [{ id: "saved" as Tab, label: t("savedPosts") }] : []),
    { id: "garage", label: isOwnProfile ? t("garage.myGarage") : t("garage.tools") },
  ];

  const loading = tab === "posts" ? postsLoading : tab === "saved" ? savedLoading : garageLoading;

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <Card className="rounded-[22px]">
        <CardContent className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-4">
            <Avatar user={profile} size="xl" preview className="ring-2 ring-primary ring-offset-2 ring-offset-background" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h1 className="text-xl sm:text-2xl font-display leading-tight">{displayName(profile)}</h1>
                {profile.is_verified && (
                  <span className="inline-flex items-center gap-1 text-primary text-xs font-bold">
                    <VerifiedBadge className="w-4 h-4" />
                    {t("profile.verified")}
                  </span>
                )}
              </div>
              <p className="text-sm text-muted-foreground">{formatHandle(profile)}</p>
              <span className="mt-1 inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-primary/12 text-primary font-semibold">
                <UserIcon className="w-3 h-3" />
                {accountTypeLabel}
              </span>
            </div>
            {!isOwnProfile && profileUserId && (
              <button type="button" className="self-start text-xs text-muted-foreground underline min-h-[44px] px-1" onClick={() => requireAccount("report") && setReporting(true)}>{t("reports.title")}</button>
            )}
          </div>

          {profile.bio ? <p className="user-text text-sm leading-relaxed text-foreground/90">{profile.bio}</p> : null}
          {profile.profile_public === false && (
            <p className="text-xs text-muted-foreground">{t("profile.privateAccount")}</p>
          )}

          <div className="flex items-center gap-5 text-sm text-muted-foreground">
            <span><b className="text-base font-extrabold text-foreground">{postCount}</b> {t("profile.posts")}</span>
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

      {tab !== "garage" && garage.length > 0 && (
        <section aria-labelledby="profile-garage-strip" className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 id="profile-garage-strip" className="text-base font-black">{t("garage.stripTitle")}</h2>
            <button type="button" onClick={() => setTab("garage")} className="min-h-9 px-1 text-[13px] font-bold text-primary hover:underline">
              {t("garage.seeAll")}
            </button>
          </div>
          <ul className="-mx-4 flex snap-x gap-2.5 overflow-x-auto px-4 pb-1 scrollbar-hide">
            {garage.map((v: Vehicle) => (
              <li key={v.id} className="w-[46%] shrink-0 snap-start sm:w-[calc(50%-5px)]">
                <Link to={`/vehicles/${v.id}`} className="glass-card block overflow-hidden rounded-[18px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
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
                  <p className="truncate px-2.5 py-2 text-[13px] font-extrabold">{v.nickname?.trim() || `${v.make} ${v.model}`}</p>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex gap-1 p-1 glass-card rounded-2xl" role="tablist">
        {tabs.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              "flex-1 min-h-10 rounded-xl text-sm font-semibold transition-colors flex items-center justify-center gap-1.5",
              tab === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {id === "saved" && <Bookmark className="w-4 h-4" />}
            {id === "garage" && <Car className="w-4 h-4" />}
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
          {garage.length === 0 && !showAddVehicle ? (
            <div className="text-center py-12 text-muted-foreground">
              {isOwnProfile ? t("garage.emptyDesc") : t("garage.empty")}
            </div>
          ) : garage.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {garage.map((v: Vehicle) => (
                <VehicleCard key={v.id} vehicle={v} showPrimary={isOwnProfile} />
              ))}
            </div>
          ) : null}
          {isOwnProfile && !showAddVehicle && (
            <button
              type="button"
              onClick={() => setShowAddVehicle(true)}
              className="flex min-h-14 w-full items-center justify-center gap-2 rounded-[18px] border border-dashed border-foreground/25 text-sm font-extrabold hover:border-primary/60 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="h-4 w-4" aria-hidden />
              {t("garage.addByPlate")}
            </button>
          )}
        </div>
      ) : tab === "saved" ? (
        savedPosts.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground">{t("profile.noPosts")}</div>
        ) : (
          <ProfilePostGrid posts={savedPosts} />
        )
      ) : posts.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">{t("profile.noPosts")}</div>
      ) : (
        <ProfilePostGrid posts={posts} />
      )}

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
