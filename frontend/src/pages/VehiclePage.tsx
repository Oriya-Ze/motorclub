import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Camera, Flag, Lock, PenLine, Share2, Star, Trash2, Upload, Volume2, Wrench } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import Avatar from "@/components/Avatar";
import FollowButton from "@/components/FollowButton";
import PostCard from "@/components/PostCard";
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
import { api, Vehicle, VehicleModItem } from "@/lib/api";
import { getBusinessProfilePath, getUserProfilePath } from "@/lib/businessProfile";
import { mediaUrl } from "@/lib/media";
import { VIDEO_UPLOADS_ENABLED } from "@/lib/mediaUpload";
import { formatEngineLabel } from "@/lib/formatLabels";
import { displayName, formatHandle } from "@/lib/utils";
import { digitsOnly, YEAR_DIGITS } from "@/lib/numericInput";
import { dateLocale } from "@/i18n";

function SpecItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="glass-card rounded-2xl px-2 py-2.5 text-center flex flex-col-reverse">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="text-base font-black leading-tight">{value}</dd>
    </div>
  );
}

function catalogTitle(vehicle: Pick<Vehicle, "year" | "make" | "model">) {
  return [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(" ");
}

function displayTitle(vehicle: Vehicle) {
  return vehicle.nickname?.trim() || catalogTitle(vehicle);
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

  const { data: vehicle, isLoading, error } = useQuery({
    queryKey: ["vehicle", vehicleId],
    queryFn: () => api.getVehicle(vehicleId!),
    enabled: Boolean(vehicleId),
  });

  const { data: posts = [], isLoading: postsLoading } = useQuery({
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

  if (isLoading) return <ProfileSkeleton />;
  if (error || !vehicle) {
    return (
      <div className="text-center py-12 space-y-3">
        <p className="text-muted-foreground">{t("garage.notFound")}</p>
        {!user && (
          <Link to="/auth" className="text-sm text-primary hover:underline">
            {t("login")}
          </Link>
        )}
      </div>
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

  return (
    <div className="max-w-2xl mx-auto space-y-4 pb-20 md:pb-6">
      <Link to={isOwner ? "/profile?tab=garage" : ownerPath} className="inline-flex min-h-9 items-center gap-1.5 text-sm text-muted-foreground hover:text-primary">
        <ArrowRight className="w-4 h-4 ltr:rotate-180" aria-hidden />
        {t("back")}
      </Link>

      <Card className="overflow-hidden rounded-[22px]">
        {!editing && (
          <VehicleImageCarousel
            urls={vehicle.image_urls ?? []}
            imageMedia={vehicle.image_media}
            className="rounded-none"
            imageClassName="rounded-none aspect-video h-auto sm:h-auto"
            alt={title}
          />
        )}
        <CardContent className="pt-4 pb-5 space-y-4">
          {editing ? (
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
              <p className="text-[11px] text-muted-foreground -mt-2">{t("garage.nicknameOptional")}</p>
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
                uploading={uploadingClip === "walkaround"}
                disabled={saveEdit.isPending}
                onUpload={(file) => void uploadClip("walkaround", file)}
                onRemove={() => setDraft({ ...draft, walkaround_url: "" })}
              />
              <ClipField
                label={t("garage.soundClip")}
                url={draft.sound_url}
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
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-2xl font-display tracking-wide">{title}</h1>
                    {vehicle.registry_verified && <VerifiedVehicleBadge className="text-xs" />}
                    {isOwner && vehicle.is_primary && (
                      <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary font-medium">
                        <Star className="w-3 h-3 fill-primary" />
                        {t("garage.primaryMine")}
                      </span>
                    )}
                  </div>
                  {vehicle.nickname?.trim() && catalog && (
                    <p className="text-sm text-muted-foreground mt-0.5">{catalog}{vehicle.trim ? ` · ${vehicle.trim}` : ""}</p>
                  )}
                  {!vehicle.nickname?.trim() && vehicle.trim && (
                    <p className="text-sm text-muted-foreground mt-0.5">{vehicle.trim}</p>
                  )}
                  <p className="text-xs text-muted-foreground mt-1">{t("garage.inClubSince", { date: clubSince })}</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => setShowShare(true)}>
                  <Share2 className="w-4 h-4 me-1" />
                  {t("shareVehicle")}
                </Button>
              </div>

              <div className="flex flex-wrap gap-2 text-xs">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-foreground/[0.07] text-muted-foreground">
                  {t("garage.followersCount", { count: vehicle.follower_count ?? 0 })}
                </span>
                {photoCount > 0 && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-foreground/[0.07] text-muted-foreground">
                    <Camera className="w-3.5 h-3.5" />
                    {t("garage.photoCount", { count: photoCount })}
                  </span>
                )}
                {mods.length > 0 && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary/12 text-primary">
                    <Wrench className="w-3.5 h-3.5" />
                    {t("garage.hasMods")}
                  </span>
                )}
              </div>

              <VehicleSaleSection vehicle={vehicle} isOwner={isOwner} />

              {!isOwner && (
                <div className="flex flex-wrap gap-2">
                  <>
                      <Button size="sm" variant={vehicle.is_following ? "outline" : "default"} disabled={followMut.isPending} onClick={() => requireAccount("followVehicle") && followMut.mutate()}>
                        {vehicle.is_following ? t("garage.unfollowVehicle") : t("garage.followVehicle")}
                      </Button>
                      <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => requireAccount("report") && setReporting(true)}>
                        <Flag className="w-4 h-4 me-1" aria-hidden />
                        {t("reports.title")}
                      </Button>
                  </>
                </div>
              )}

              {owner && (
                <div className="flex items-center gap-3">
                  <Link to={ownerPath} className="flex items-center gap-3 min-w-0 flex-1">
                    <Avatar user={owner} size="md" />
                    <div className="min-w-0">
                      <p className="font-medium text-sm truncate">{displayName(owner)}</p>
                      <p className="text-xs text-muted-foreground">{formatHandle(owner)}</p>
                    </div>
                  </Link>
                  {!isOwner && <FollowButton userId={owner.id} />}
                </div>
              )}

              {(vehicle.color || vehicle.engine || vehicle.year) && (
                <dl className="grid grid-cols-3 gap-2">
                  {vehicle.year && <SpecItem label={t("garage.year")} value={String(vehicle.year)} />}
                  {vehicle.color && <SpecItem label={t("garage.color")} value={vehicle.color} />}
                  {vehicle.engine && <SpecItem label={t("garage.engine")} value={formatEngineLabel(vehicle.engine)} />}
                </dl>
              )}

              {vehicle.description && (
                <div>
                  <h2 className="text-sm font-semibold mb-1">{t("garage.story")}</h2>
                  <p className="user-text text-sm text-muted-foreground whitespace-pre-wrap">{vehicle.description}</p>
                </div>
              )}

              {mods.length > 0 ? (
                <div className="space-y-2">
                  <h2 className="text-sm font-semibold">{t("garage.buildSheet")}</h2>
                  <ul className="space-y-2">
                    {mods.map((item) => (
                      <li key={item.id || item.name} className="rounded-xl border border-border/50 px-3 py-2.5">
                        <p className="text-[11px] text-primary font-medium">{t(`garage.modCategory.${item.category}`)}</p>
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
                <div className="space-y-2 rounded-2xl border border-dashed border-primary/40 bg-primary/5 p-4">
                  <h2 className="text-sm font-semibold">{t("garage.buildSheet")}</h2>
                  <p className="text-sm text-muted-foreground">{t("garage.addFirstModHint")}</p>
                  <Button size="sm" type="button" onClick={() => startEdit({ addFirstMod: true })}>
                    <Wrench className="w-4 h-4 me-1" />
                    {t("garage.addFirstMod")}
                  </Button>
                </div>
              ) : null}

              {(vehicle.walkaround_url || vehicle.sound_url) && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {vehicle.walkaround_url && (
                    <div className="space-y-1.5">
                      <h2 className="text-sm font-semibold">{t("garage.walkaround")}</h2>
                      <video src={mediaUrl(vehicle.walkaround_url)} controls playsInline className="w-full rounded-xl bg-black" />
                    </div>
                  )}
                  {vehicle.sound_url && (
                    <div className="space-y-1.5">
                      <h2 className="text-sm font-semibold flex items-center gap-1.5">
                        <Volume2 className="w-4 h-4" />
                        {t("garage.soundClip")}
                      </h2>
                      <video src={mediaUrl(vehicle.sound_url)} controls playsInline className="w-full rounded-xl bg-black" />
                    </div>
                  )}
                </div>
              )}

              {isOwner && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    size="sm"
                    onClick={() =>
                      navigate(location.pathname, {
                        state: { openCreatePost: true, vehicleId: vehicle.id, returnTo: location.pathname },
                      })
                    }
                  >
                    <PenLine className="w-4 h-4 me-1" />
                    {t("garage.postAbout")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => startEdit()}>
                    {t("garage.edit")}
                  </Button>
                  {!vehicle.is_primary && (
                    <Button size="sm" variant="outline" onClick={() => setPrimary.mutate()} disabled={setPrimary.isPending}>
                      <Star className="w-4 h-4 me-1" />
                      {t("garage.setPrimary")}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-destructive hover:text-destructive"
                    onClick={() => {
                      if (window.confirm(t("garage.confirmDelete"))) deleteVehicle.mutate();
                    }}
                    disabled={deleteVehicle.isPending}
                  >
                    <Trash2 className="w-4 h-4 me-1" />
                    {t("garage.delete")}
                  </Button>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {isOwner && !editing && <VehiclePassport vehicleId={vehicle.id} focus={searchParams.get("reminder")} />}

      {similar.length > 0 && (
        <div>
          <h2 className="text-sm font-semibold mb-3">{t("garage.similarVehicles")}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {similar.map((item) => (
              <VehicleCard key={item.id} vehicle={item} />
            ))}
          </div>
        </div>
      )}

      <div>
        <h2 className="text-sm font-semibold mb-3">{t("garage.linkedPosts")}</h2>
        {postsLoading ? (
          <>
            <PostSkeleton />
            <PostSkeleton />
          </>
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
  uploading,
  disabled,
  onUpload,
  onRemove,
}: {
  label: string;
  url?: string | null;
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
          <video src={mediaUrl(url)} controls playsInline className="w-full rounded-xl bg-black max-h-48" />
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
