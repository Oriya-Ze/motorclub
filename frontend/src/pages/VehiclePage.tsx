import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Flag, ImagePlus, Lock, Pencil, PenLine, Share2, Star, Trash2, Upload, Volume2, Wrench } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import Avatar from "@/components/Avatar";
import FollowButton from "@/components/FollowButton";
import LoadError from "@/components/LoadError";
import NotFound from "@/components/NotFound";
import OverflowMenu from "@/components/OverflowMenu";
import PostCard from "@/components/PostCard";
import ProcessedVideo from "@/components/ProcessedVideo";
import ReportDialog from "@/components/ReportDialog";
import ShareSheet from "@/components/ShareSheet";
import VehicleCard from "@/components/VehicleCard";
import VehicleImageCarousel from "@/components/VehicleImageCarousel";
import VehicleModEditor from "@/components/VehicleModEditor";
import VerifiedVehicleBadge from "@/components/VerifiedVehicleBadge";
import VehicleSaleSection from "@/components/VehicleSaleSection";
import VehiclePassport from "@/components/VehiclePassport";
import VehiclePhotosField from "@/components/VehiclePhotosField";
import { ProfileSkeleton, PostSkeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { useAuth } from "@/contexts/AuthContext";
import { useRequireAccount } from "@/components/GuestPrompt";
import { api, Vehicle, VehicleModItem, type VideoMedia } from "@/lib/api";
import { getBusinessProfilePath, getUserProfilePath } from "@/lib/businessProfile";
import { VIDEO_UPLOADS_ENABLED } from "@/lib/mediaUpload";
import { formatEngineLabel } from "@/lib/formatLabels";
import { isFailure, isNotFound } from "@/lib/pagedQueries";
import { usePageTitle } from "@/lib/pageTitle";
import { cn, displayName, formatHandle } from "@/lib/utils";
import { digitsOnly, YEAR_DIGITS } from "@/lib/numericInput";
import { dateLocale } from "@/i18n";

function SpecItem({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <div title={title} className="glass-card flex min-h-[60px] flex-col-reverse items-center justify-center rounded-2xl px-1.5 py-2 text-center">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="max-w-full truncate text-lg font-black leading-tight">{value}</dd>
    </div>
  );
}

function catalogTitle(vehicle: Pick<Vehicle, "year" | "make" | "model">) {
  return [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(" ");
}

function displayTitle(vehicle: Vehicle) {
  return vehicle.nickname?.trim() || [vehicle.make, vehicle.model].filter(Boolean).join(" ");
}

export default function VehiclePage() {
  const { t, i18n } = useTranslation();
  const { vehicleId } = useParams();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const requireAccount = useRequireAccount();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [showShare, setShowShare] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Partial<Vehicle>>({});
  const [photosBusy, setPhotosBusy] = useState(false);
  const [uploadingClip, setUploadingClip] = useState<"walkaround" | "sound" | null>(null);
  const [clipPreviews, setClipPreviews] = useState<Record<string, string>>({});
  const clipUrls = useRef<string[]>([]);
  useEffect(() => () => clipUrls.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const { data: vehicle, isLoading, error, refetch } = useQuery({
    queryKey: ["vehicle", vehicleId],
    queryFn: () => api.getVehicle(vehicleId!),
    enabled: Boolean(vehicleId),
  });

  const { data: posts = [], isLoading: postsLoading, error: postsError, refetch: refetchPosts } = useQuery({
    queryKey: ["vehicle-posts", vehicleId],
    queryFn: () => api.getVehiclePosts(vehicleId!),
    enabled: Boolean(vehicleId),
  });

  const { data: similar = [] } = useQuery({
    queryKey: ["vehicle-similar", vehicleId],
    queryFn: () => api.getSimilarVehicles(vehicleId!),
    enabled: Boolean(vehicleId),
  });

  const deleteVehicle = useMutation({
    mutationFn: () => api.deleteVehicle(vehicleId!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["garage"] });
      toast.success(t("garage.deleted"));
      navigate("/profile?tab=garage");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const setPrimary = useMutation({
    mutationFn: () => api.updateVehicle(vehicleId!, { is_primary: true }),
    onSuccess: (updated) => {
      queryClient.setQueryData(["vehicle", vehicleId], { ...vehicle, ...updated });
      queryClient.invalidateQueries({ queryKey: ["garage"] });
      toast.success(t("garage.primarySet"));
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const saveEdit = useMutation({
    mutationFn: () =>
      api.updateVehicle(vehicleId!, {
        // Details verified by licence plate are locked on the server; they are not sent at all.
        ...(vehicle?.registry_verified
          ? {}
          : {
              make: draft.make,
              model: draft.model,
              year: draft.year ? Number(draft.year) : null,
              trim: draft.trim || null,
              color: draft.color || null,
              engine: draft.engine || null,
            }),
        description: draft.description || null,
        nickname: draft.nickname?.trim() || null,
        walkaround_url: draft.walkaround_url || null,
        sound_url: draft.sound_url || null,
        mod_items: (draft.mod_items ?? []).filter((item) => item.name.trim()),
        image_urls: draft.image_urls ?? [],
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(["vehicle", vehicleId], { ...vehicle, ...updated, owner: vehicle?.owner });
      queryClient.invalidateQueries({ queryKey: ["garage"] });
      setEditing(false);
      toast.success(t("garage.saved"));
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const followMut = useMutation({
    mutationFn: () => (vehicle?.is_following ? api.unfollowVehicle(vehicleId!) : api.followVehicle(vehicleId!)),
    onSuccess: (data) => {
      queryClient.setQueryData(["vehicle", vehicleId], {
        ...vehicle,
        is_following: data.following,
        follower_count: data.follower_count,
      });
      toast.success(data.following ? t("garage.followSuccess") : t("garage.unfollowSuccess"));
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const clipMedia = (key: string | null | undefined) => vehicle?.video_media?.find((item) => item.source_key === key);

  const uploadClip = async (kind: "walkaround" | "sound", file: File | undefined) => {
    if (!file) return;
    setUploadingClip(kind);
    try {
      const result = await api.uploadMedia(file, "vehicle");
      if (result.mediaType !== "video") {
        toast.error(t("error"));
        return;
      }
      const field = kind === "walkaround" ? "walkaround_url" : "sound_url";
      const preview = URL.createObjectURL(file);
      clipUrls.current.push(preview);
      setClipPreviews((prev) => ({ ...prev, [result.reference]: preview }));
      setDraft((prev) => ({ ...prev, [field]: result.reference }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("error"));
    } finally {
      setUploadingClip(null);
    }
  };

  const lockedProps = vehicle?.registry_verified
    ? { readOnly: true, "aria-readonly": true, className: "cursor-not-allowed bg-muted/40 text-muted-foreground" }
    : {};

  usePageTitle(vehicle && [vehicle.nickname, vehicle.make, vehicle.model, vehicle.year].filter(Boolean).join(" "));

  if (isLoading) return <ProfileSkeleton />;
  if (!vehicle) {
    if (error && !isNotFound(error)) return <LoadError page onRetry={() => void refetch()} />;
    return (
      <NotFound message={t("garage.notFound")}>
        <Link to={user ? "/explore" : "/auth"} className="text-sm font-semibold text-primary hover:underline">
          {user ? t("explore") : t("login")}
        </Link>
      </NotFound>
    );
  }

  const isOwner = user?.id === vehicle.user_id;
  const owner = vehicle.owner;
  const title = displayTitle(vehicle);
  const catalog = catalogTitle(vehicle);
  const photoCount = vehicle.image_urls?.length ?? 0;
  const vehicleUrl = `${window.location.origin}/vehicles/${vehicle.id}`;
  const ownerPath = owner ? getUserProfilePath(owner) : "/";
  const mods = vehicle.mod_items?.filter((item) => item.name) ?? [];
  const clubSince = new Date(vehicle.created_at).toLocaleDateString(dateLocale(i18n.language), {
    month: "short",
    year: "numeric",
  });

  const startEdit = (opts?: { addFirstMod?: boolean }) => {
    setDraft({
      make: vehicle.make,
      model: vehicle.model,
      year: vehicle.year ?? undefined,
      trim: vehicle.trim ?? "",
      color: vehicle.color ?? "",
      engine: vehicle.engine ?? "",
      description: vehicle.description ?? "",
      nickname: vehicle.nickname ?? "",
      walkaround_url: vehicle.walkaround_url ?? "",
      sound_url: vehicle.sound_url ?? "",
      mod_items: mods.length
        ? mods
        : opts?.addFirstMod
          ? [{ id: crypto.randomUUID(), category: "other", name: "", brand: "", shop_id: null, shop: null }]
          : [],
      image_urls: vehicle.image_urls ?? [],
    });
    setEditing(true);
  };

  // The registry's engine line reads like "1.2L · 85 כ״ס · בנזין": the tiles show the size and the horsepower apart.
  const engineParts = formatEngineLabel(vehicle.engine).split(" · ").filter(Boolean);
  const horsepower = engineParts.map((part) => part.match(/^(\d{2,4})\s*(?:כ["״]?ס|hp)$/i)?.[1]).find(Boolean);
  const engineMain = engineParts.find((part) => !/^(\d{2,4})\s*(?:כ["״]?ס|hp)$/i.test(part));
  const specs = [
    engineMain ? { label: t("garage.engine"), value: engineMain, full: formatEngineLabel(vehicle.engine) } : null,
    horsepower ? { label: t("garage.horsepower"), value: horsepower } : null,
    vehicle.color ? { label: t("garage.color"), value: vehicle.color } : null,
    vehicle.year ? { label: t("garage.year"), value: String(vehicle.year) } : null,
    vehicle.trim && vehicle.trim.length <= 12 ? { label: t("garage.trim"), value: vehicle.trim } : null,
  ]
    .filter((item): item is { label: string; value: string; full?: string } => Boolean(item))
    .slice(0, 4);
  const hasDetails = Boolean(vehicle.description || mods.length || vehicle.walkaround_url || vehicle.sound_url || isOwner);

  if (editing) {
    return (
      <div className="max-w-2xl mx-auto space-y-4 pb-20 md:pb-6">
        <Card className="rounded-2xl">
          <CardContent className="pt-4 pb-5">
            <div className="space-y-3">
            <VehiclePhotosField
              initialUrls={draft.image_urls ?? []}
              imageMedia={vehicle.image_media}
              onChange={(image_urls) => setDraft((prev) => ({ ...prev, image_urls }))}
              onBusyChange={setPhotosBusy}
              disabled={saveEdit.isPending}
            />
            <Input
              value={draft.nickname ?? ""}
              onChange={(e) => setDraft({ ...draft, nickname: e.target.value })}
              placeholder={t("garage.nicknamePlaceholder")}
              maxLength={40}
            />
            <p className="text-xs text-muted-foreground -mt-2">{t("garage.nicknameOptional")}</p>
            {vehicle.registry_verified ? (
              <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                <Lock className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
                {t("garage.editor.plateLocked")}
              </p>
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              <Input value={draft.make ?? ""} onChange={(e) => setDraft({ ...draft, make: e.target.value })} placeholder={t("garage.make")} aria-label={t("garage.make")} {...lockedProps} />
              <Input value={draft.model ?? ""} onChange={(e) => setDraft({ ...draft, model: e.target.value })} placeholder={t("garage.model")} aria-label={t("garage.model")} {...lockedProps} />
              <Input value={draft.year ? String(draft.year) : ""} onChange={(e) => { const year = digitsOnly(e.target.value, YEAR_DIGITS); setDraft({ ...draft, year: year ? Number(year) : undefined }); }} placeholder={t("garage.year")} aria-label={t("garage.year")} dir="ltr" inputMode="numeric" {...lockedProps} />
              <Input value={draft.trim ?? ""} onChange={(e) => setDraft({ ...draft, trim: e.target.value })} placeholder={t("garage.trim")} aria-label={t("garage.trim")} {...lockedProps} />
              <Input value={draft.color ?? ""} onChange={(e) => setDraft({ ...draft, color: e.target.value })} placeholder={t("garage.color")} aria-label={t("garage.color")} {...lockedProps} />
              <Input value={draft.engine ?? ""} onChange={(e) => setDraft({ ...draft, engine: e.target.value })} placeholder={t("garage.engine")} aria-label={t("garage.engine")} {...lockedProps} />
            </div>
            <textarea
              value={draft.description ?? ""}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              placeholder={t("garage.storyPlaceholder")}
              rows={2}
              className="w-full bg-muted/30 border border-border rounded-xl px-4 py-2 text-sm resize-none"
            />
            <VehicleModEditor
              items={(draft.mod_items as VehicleModItem[]) ?? []}
              onChange={(mod_items) => setDraft({ ...draft, mod_items })}
              disabled={saveEdit.isPending}
            />
            {VIDEO_UPLOADS_ENABLED && (
            <>
            <ClipField
              label={t("garage.walkaround")}
              url={draft.walkaround_url}
              previewUrl={clipPreviews[draft.walkaround_url ?? ""]}
              video={clipMedia(draft.walkaround_url)}
              refresh={refetch}
              uploading={uploadingClip === "walkaround"}
              disabled={saveEdit.isPending}
              onUpload={(file) => void uploadClip("walkaround", file)}
              onRemove={() => setDraft({ ...draft, walkaround_url: "" })}
            />
            <ClipField
              label={t("garage.soundClip")}
              url={draft.sound_url}
              previewUrl={clipPreviews[draft.sound_url ?? ""]}
              video={clipMedia(draft.sound_url)}
              refresh={refetch}
              uploading={uploadingClip === "sound"}
              disabled={saveEdit.isPending}
              onUpload={(file) => void uploadClip("sound", file)}
              onRemove={() => setDraft({ ...draft, sound_url: "" })}
            />
            </>
            )}
            <div className="flex gap-2">
              <Button className="flex-1" onClick={() => saveEdit.mutate()} disabled={!draft.make || !draft.model || photosBusy || saveEdit.isPending}>
                {t("garage.saveChanges")}
              </Button>
              <Button variant="outline" onClick={() => setEditing(false)}>
                {t("cancel")}
              </Button>
            </div>
          </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const hasPhotos = (vehicle.image_urls ?? []).length > 0;
  const postAbout = () =>
    navigate(location.pathname, {
      state: { openCreatePost: true, vehicleId: vehicle.id, returnTo: location.pathname },
    });

  /* Phones: one column in a set order (the `order` classes). Desktop: the photo, specs and story on one side, the
     owner's tools (actions, passport, sale) in a column beside them. The two wrappers are `display: contents` on
     phones so their children join one list. */
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-3 pb-20 md:pb-6 lg:grid lg:max-w-6xl lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-6">
      <div className="contents lg:block lg:space-y-3">
      <div className="relative order-1">
        <VehicleImageCarousel
          urls={vehicle.image_urls ?? []}
          imageMedia={vehicle.image_media}
          className="overflow-hidden rounded-2xl"
          imageClassName="rounded-none aspect-[4/3] h-auto sm:aspect-video sm:h-auto"
          alt={title}
        />
        {isOwner && !hasPhotos && (
          // The owner of a card without photos gets the one action that matters most here.
          <div className="absolute inset-0 z-[5] flex items-center justify-center">
            <Button onClick={() => startEdit()} className="gap-2">
              <ImagePlus className="h-5 w-5" aria-hidden />
              {t("vehicleSale.addPhotos")}
            </Button>
          </div>
        )}
        <Link
          to={isOwner ? "/profile?tab=garage" : ownerPath}
          aria-label={t("back")}
          className="glass-card absolute top-3 start-3 z-10 flex h-11 w-11 items-center justify-center rounded-xl text-foreground hover:text-primary"
        >
          <ArrowRight className="h-5 w-5 ltr:rotate-180" aria-hidden />
        </Link>
      </div>

      <section className="glass-card relative z-10 order-2 mx-2 !-mt-12 rounded-2xl px-4 py-3.5" aria-labelledby="vehicle-title">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 id="vehicle-title" className="text-2xl font-black leading-tight">{title}</h1>
              {vehicle.registry_verified && <VerifiedVehicleBadge className="px-2 text-xs font-extrabold" />}
              {isOwner && vehicle.is_primary && (
                <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-primary/12 text-primary font-bold">
                  <Star className="w-3 h-3 fill-primary" aria-hidden />
                  {t("garage.primaryMine")}
                </span>
              )}
            </div>
            {vehicle.nickname?.trim() && catalog && (
              <p className="text-sm text-muted-foreground mt-0.5">{catalog}{vehicle.trim ? ` · ${vehicle.trim}` : ""}</p>
            )}
            <p className="mt-0.5 text-sm text-muted-foreground">
              {!vehicle.nickname?.trim() && vehicle.year ? `${vehicle.year} · ` : ""}
              {owner && (
                <>
                  {t("garage.byOwner")}{" "}
                  <Link to={ownerPath} className="font-bold text-foreground hover:text-primary">{formatHandle(owner).replace(/^@/, "")}</Link>
                  {" · "}
                </>
              )}
              {t("garage.followersCount", { count: vehicle.follower_count ?? 0 })}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">{t("garage.inClubSince", { date: clubSince })}</p>
          </div>
          <Button size="icon" variant="ghost" className="-me-1.5 -mt-1 shrink-0" onClick={() => setShowShare(true)} aria-label={t("shareVehicle")}>
            <Share2 className="h-5 w-5" aria-hidden />
          </Button>
        </div>
      </section>

      {specs.length > 0 && (
        <dl className={cn("order-3 grid gap-2", specs.length >= 4 ? "grid-cols-4" : specs.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
          {specs.map((spec) => (
            <SpecItem key={spec.label} label={spec.label} value={spec.value} title={spec.full} />
          ))}
        </dl>
      )}

      {hasDetails && (
        <Card className="order-8 rounded-2xl">
          <CardContent className="space-y-4 pt-4 pb-4">
              {vehicle.description && (
                <div>
                  <h2 className="text-base font-black mb-1">{t("garage.story")}</h2>
                  <p className="user-text text-sm text-muted-foreground whitespace-pre-wrap">{vehicle.description}</p>
                </div>
              )}

              {mods.length > 0 ? (
                <div className="space-y-2">
                  <h2 className="text-base font-black">{t("garage.buildSheet")}</h2>
                  <ul className="space-y-2">
                    {mods.map((item) => (
                      <li key={item.id || item.name} className="rounded-xl border border-border/50 px-3 py-2.5">
                        <p className="text-xs text-primary font-medium">{t(`garage.modCategory.${item.category}`)}</p>
                        <p className="text-sm font-medium">
                          {item.brand ? `${item.brand} · ${item.name}` : item.name}
                        </p>
                        {item.shop && (
                          <Link
                            to={
                              item.shop.account_type === "business"
                                ? getBusinessProfilePath(item.shop.business_type, item.shop.id)
                                : `/profile/${item.shop.id}`
                            }
                            className="text-xs text-muted-foreground hover:text-primary"
                          >
                            {t("garage.doneAt", { name: item.shop.full_name })}
                          </Link>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : isOwner ? (
                <div className="space-y-2">
                  <h2 className="text-base font-black">{t("garage.buildSheet")}</h2>
                  <p className="text-sm text-muted-foreground">{t("garage.addFirstModHint")}</p>
                  <Button size="sm" variant="outline" type="button" onClick={() => startEdit({ addFirstMod: true })}>
                    <Wrench className="w-4 h-4 me-1" />
                    {t("garage.addFirstMod")}
                  </Button>
                </div>
              ) : null}

              {(vehicle.walkaround_url || vehicle.sound_url) && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {vehicle.walkaround_url && (
                    <div className="space-y-1.5">
                      <h2 className="text-base font-black">{t("garage.walkaround")}</h2>
                      <ProcessedVideo
                        key={vehicle.walkaround_url}
                        sourceKey={vehicle.walkaround_url}
                        video={clipMedia(vehicle.walkaround_url)}
                        refresh={refetch}
                        className="max-h-[70vh] w-full rounded-xl bg-black"
                      />
                    </div>
                  )}
                  {vehicle.sound_url && (
                    <div className="space-y-1.5">
                      <h2 className="text-base font-black flex items-center gap-1.5">
                        <Volume2 className="w-4 h-4" />
                        {t("garage.soundClip")}
                      </h2>
                      <ProcessedVideo
                        key={vehicle.sound_url}
                        sourceKey={vehicle.sound_url}
                        video={clipMedia(vehicle.sound_url)}
                        refresh={refetch}
                        className="max-h-[70vh] w-full rounded-xl bg-black"
                      />
                    </div>
                  )}
                </div>
              )}
          </CardContent>
        </Card>
      )}

      {similar.length > 0 && (
        <div className="order-10">
          <h2 className="text-sm font-semibold mb-3">{t("garage.similarVehicles")}</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {similar.map((item) => (
              <VehicleCard key={item.id} vehicle={item} />
            ))}
          </div>
        </div>
      )}

      <div className="order-11">
        <h2 className="text-sm font-semibold mb-3">{t("garage.linkedPosts")}</h2>
        {postsLoading ? (
          <>
            <PostSkeleton />
            <PostSkeleton />
          </>
        ) : isFailure(postsError) && posts.length === 0 ? (
          <LoadError onRetry={() => void refetchPosts()} />
        ) : posts.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("garage.noPostsYet")}</p>
        ) : (
          <div className="space-y-0">
            {posts.map((post) => (
              <PostCard key={post.id} post={post} variant="feed" />
            ))}
          </div>
        )}
      </div>

      </div>

      <aside className="contents lg:sticky lg:top-24 lg:block lg:space-y-3">
      {isOwner && (
        // One main action; the rest (edit, primary, delete) in the "⋯" menu, delete last and in red.
        <div className="order-4 flex gap-2">
          <Button className="flex-1" onClick={postAbout}>
            <PenLine className="h-4 w-4" aria-hidden />
            {t("garage.postAbout")}
          </Button>
          <OverflowMenu
            buttonClassName="border border-foreground/[0.14] bg-foreground/[0.05]"
            items={[
              { label: t("garage.edit"), icon: Pencil, onSelect: () => startEdit() },
              ...(!vehicle.is_primary
                ? [{ label: t("garage.setPrimary"), icon: Star, onSelect: () => setPrimary.mutate(), disabled: setPrimary.isPending }]
                : []),
              {
                label: t("garage.delete"),
                icon: Trash2,
                destructive: true,
                disabled: deleteVehicle.isPending,
                onSelect: () => {
                  if (window.confirm(t("garage.confirmDelete"))) deleteVehicle.mutate();
                },
              },
            ]}
          />
        </div>
      )}

      {!isOwner && (
        <div className="order-4 flex gap-2">
          <Button className="flex-1" variant={vehicle.is_following ? "outline" : "default"} disabled={followMut.isPending} onClick={() => requireAccount("followVehicle") && followMut.mutate()}>
            {vehicle.is_following ? t("garage.unfollowVehicle") : t("garage.followVehicle")}
          </Button>
          <OverflowMenu
            buttonClassName="border border-foreground/[0.14] bg-foreground/[0.05]"
            items={[{ label: t("reports.title"), icon: Flag, onSelect: () => requireAccount("report") && setReporting(true) }]}
          />
        </div>
      )}

      {!isOwner && owner && (
        <div className="glass-card order-5 flex items-center gap-3 rounded-2xl px-3.5 py-2.5">
          <Link to={ownerPath} className="flex min-w-0 flex-1 items-center gap-3">
            <Avatar user={owner} size="md" />
            <span className="min-w-0">
              <span className="block truncate text-sm font-extrabold">{displayName(owner)}</span>
              <span className="block truncate text-xs text-muted-foreground">{t("garage.ownerLabel")} · {formatHandle(owner)}</span>
            </span>
          </Link>
          <FollowButton userId={owner.id} />
        </div>
      )}

      {isOwner && (
        <div className="order-6">
          <VehiclePassport vehicleId={vehicle.id} focus={searchParams.get("reminder")} />
        </div>
      )}

      <div className="order-7 empty:hidden">
        <VehicleSaleSection vehicle={vehicle} isOwner={isOwner} />
      </div>

      </aside>

      <ShareSheet
        open={showShare}
        onClose={() => setShowShare(false)}
        heading={t("shareVehicle")}
        url={vehicleUrl}
        text={t("shareVehicleMessage", { name: title })}
        sentToastKey="vehicleSharedToUser"
      />
      {reporting && <ReportDialog targetType="vehicle" targetId={vehicle.id} onClose={() => setReporting(false)} />}
    </div>
  );
}

function ClipField({
  label,
  url,
  previewUrl,
  video,
  refresh,
  uploading,
  disabled,
  onUpload,
  onRemove,
}: {
  label: string;
  url?: string | null;
  /** A clip added in this visit, from the device: its upload is being processed and may not load yet. */
  previewUrl?: string;
  video?: VideoMedia | null;
  refresh: () => unknown;
  uploading: boolean;
  disabled?: boolean;
  onUpload: (file: File | undefined) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{label}</p>
      {url ? (
        <div className="space-y-2">
          {previewUrl ? (
            <video src={previewUrl} controls playsInline className="w-full rounded-xl bg-black max-h-48" />
          ) : (
            <ProcessedVideo key={url} sourceKey={url} video={video} refresh={refresh} className="max-h-48 w-full rounded-xl bg-black" />
          )}
          <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={onRemove}>
            {t("garage.removeClip")}
          </Button>
        </div>
      ) : (
        <label className="flex items-center justify-center gap-2 h-11 rounded-xl border border-dashed border-border text-sm text-muted-foreground cursor-pointer hover:bg-muted/40">
          <Upload className="w-4 h-4" />
          {uploading ? t("videoUploading") : t("garage.uploadClip")}
          <input
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            className="hidden"
            disabled={disabled || uploading}
            onChange={(e) => onUpload(e.target.files?.[0])}
          />
        </label>
      )}
    </div>
  );
}
