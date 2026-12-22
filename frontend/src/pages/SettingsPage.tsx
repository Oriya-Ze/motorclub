import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell, Building2, Camera, Eye, Globe, KeyRound, Lock, Moon, Palette, Shield, Sun, UserCircle,
  LogOut,
} from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import LoadError from "@/components/LoadError";
import BusinessSettingsSection from "@/components/BusinessSettingsSection";
import BusinessUpgradeModal from "@/components/BusinessUpgradeModal";
import Avatar from "@/components/Avatar";
import BlockedMembers from "@/components/BlockedMembers";
import ChangePasswordSection from "@/components/ChangePasswordSection";
import { Button, buttonClassName } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { SettingsSkeleton } from "@/components/Skeleton";
import { Input } from "@/components/ui/Input";
import { useAuth } from "@/contexts/AuthContext";
import { useImageCropUpload } from "@/hooks/useImageCropUpload";
import { APP_LANGUAGES, LANGUAGE_LABEL_KEYS, switchAppLanguage, type AppLanguage } from "@/i18n";
import { api } from "@/lib/api";
import { IS_APP } from "@/lib/appShell";
import type { BusinessUpgradeFormData } from "@/lib/businessTypes";
import { applyTheme, type Theme } from "@/lib/theme";
import { cn, displayName, formatHandle } from "@/lib/utils";

type SettingsTab = "profile" | "preferences" | "business" | "account" | "admin";

/** In the app: whether this phone can receive them at all, which only iOS's own settings can change once refused. */
function PhonePushStatus() {
  const { t } = useTranslation();
  const [state, setState] = useState<"granted" | "denied" | "ask" | null>(null);
  useEffect(() => {
    let gone = false;
    void import("@/lib/pushNotifications")
      .then((push) => push.pushState())
      .then((next) => !gone && setState(next))
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, []);
  if (state === "denied") return <p role="note" className="my-2 rounded-xl border border-border p-3 text-sm">{t("push.denied")}</p>;
  if (state !== "ask") return null;
  const enable = async () => {
    const push = await import("@/lib/pushNotifications");
    setState(await push.allowPushes());
  };
  return (
    <Button type="button" variant="outline" className="my-2 w-full" onClick={() => void enable()}>
      {t("push.enable")}
    </Button>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  description?: string;
}) {
  const id = useId();
  // The switch is named by its label and described by the line under it. "On" is green, not the red used for
  // actions and alerts, so an enabled setting does not read as a warning.
  return (
    <label className="flex items-start justify-between gap-4 py-3 cursor-pointer border-b border-border/40 last:border-0">
      <div className="min-w-0">
        <span id={`${id}-label`} className="text-sm font-medium block">{label}</span>
        {description && <span id={`${id}-desc`} className="text-xs text-muted-foreground mt-0.5 block">{description}</span>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={description ? `${id}-desc` : undefined}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative w-11 h-6 rounded-full transition-colors shrink-0 mt-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          checked ? "bg-success" : "bg-foreground/20"
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform",
            checked ? "start-5" : "start-0.5"
          )}
        />
      </button>
    </label>
  );
}

const TAB_ICONS = {
  profile: UserCircle,
  preferences: Palette,
  business: Building2,
  account: KeyRound,
  admin: Shield,
} as const;

export default function SettingsPage() {
  const { t, i18n } = useTranslation();
  const { user, refreshUser, logout } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [fullName, setFullName] = useState("");
  const [bio, setBio] = useState("");
  const [showUpgradeForm, setShowUpgradeForm] = useState(false);
  // ?tab=account opens a tab directly, e.g. coming back from the delete-account page; an unknown tab falls back below.
  const [activeTab, setActiveTab] = useState<SettingsTab>(() => (searchParams.get("tab") as SettingsTab | null) ?? "profile");

  const avatarUpload = useImageCropUpload({
    purpose: "avatar",
    onUploaded: async (result) => {
      try {
        await api.updateProfile({ profile_picture_url: result.reference });
        await refreshUser();
        queryClient.invalidateQueries({ queryKey: ["user"] });
        toast.success(t("profile.updated"));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t("error"));
      }
    },
    onError: (err) => toast.error(err.message),
  });

  useEffect(() => {
    if (user) {
      setFullName(user.full_name ?? "");
      setBio(user.bio ?? "");
    }
  }, [user]);

  useEffect(() => {
    if (searchParams.get("upgrade") !== "1" || !user) return;
    if (user.account_type !== "business") {
      setActiveTab("account");
      setShowUpgradeForm(true);
    }
    const next = new URLSearchParams(searchParams);
    next.delete("upgrade");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, user]);

  const { data: settings, isError: settingsFailed, refetch: refetchSettings } = useQuery({
    queryKey: ["settings"],
    queryFn: () => api.getSettings(),
  });

  const updateSettings = useMutation({
    mutationFn: (data: Record<string, unknown>) => api.updateSettings(data),
    onSuccess: (data) => {
      queryClient.setQueryData(["settings"], data);
      toast.success(t("settingsSaved"));
    },
    onError: (err: Error) => toast.error(err.message),
  });


  const { data: upgradeRequest, refetch: refetchUpgrade } = useQuery({
    queryKey: ["business-upgrade"],
    queryFn: () => api.getMyBusinessUpgrade(),
    enabled: user?.account_type !== "business",
  });

  useEffect(() => {
    if (upgradeRequest?.status === "approved" && user?.account_type !== "business") {
      void refreshUser();
    }
  }, [upgradeRequest?.status, user?.account_type, refreshUser]);

  const businessUpgrade = useMutation({
    mutationFn: (data: BusinessUpgradeFormData) => api.requestBusinessUpgrade(data),
    onSuccess: async () => {
      setShowUpgradeForm(false);
      await refetchUpgrade();
      toast.success(t("businessUpgradePending"));
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const updateProfile = useMutation({
    mutationFn: () => api.updateProfile({ full_name: fullName.trim(), bio: bio.trim() || null }),
    onSuccess: async () => {
      await refreshUser();
      queryClient.invalidateQueries({ queryKey: ["user"] });
      toast.success(t("profile.updated"));
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const tabs = useMemo(() => {
    const list: SettingsTab[] = ["profile", "preferences", "account"];
    if (user?.account_type === "business") list.splice(2, 0, "business");
    if (user?.is_admin || user?.is_moderator) list.push("admin");
    return list;
  }, [user?.account_type, user?.is_admin, user?.is_moderator]);

  useEffect(() => {
    if (!tabs.includes(activeTab)) setActiveTab("profile");
  }, [tabs, activeTab]);

  const handleToggle = (key: string, value: boolean) => {
    updateSettings.mutate({ [key]: value });
  };

  const handleTheme = (theme: Theme) => {
    applyTheme(theme);
    updateSettings.mutate({ theme });
  };

  const handleLanguage = (language: AppLanguage) => {
    void switchAppLanguage(language);
    updateSettings.mutate({ language });
  };

  const nameChanged = user
    ? fullName.trim() !== (user.full_name ?? "").trim() || bio.trim() !== (user.bio ?? "").trim()
    : false;
  const accountTypeLabel =
    user?.account_type === "business" ? t("profile.businessAccount") : t("profile.personalAccount");

  if (!settings) return settingsFailed ? <LoadError page onRetry={() => void refetchSettings()} /> : <SettingsSkeleton />;

  return (
    <>
      {avatarUpload.cropModal}
      <div className="max-w-4xl mx-auto pb-10">
        <div className="mb-3 md:mb-6">
          <h1 className="sr-only text-3xl font-display md:not-sr-only">{t("settingsTitle")}</h1>
          <p className="hidden text-muted-foreground text-sm mt-1 md:block">{t("settingsSubtitle")}</p>
        </div>

        <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
          <nav className="flex lg:flex-col gap-2 overflow-x-auto pb-1 lg:pb-0 scrollbar-hide">
            {tabs.map((tab) => {
              const Icon = TAB_ICONS[tab];
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={cn(
                    "flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-colors shrink-0",
                    activeTab === tab
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "glass-card text-foreground/80 hover:text-foreground"
                  )}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {t(`settingsTabs.${tab}`)}
                </button>
              );
            })}
          </nav>

          <div className="min-w-0 space-y-5">
            {activeTab === "profile" && user && (
              <>
                <Card className="overflow-hidden">
                  <div className="h-24 bg-gradient-to-l from-primary/30 via-primary/10 to-transparent" />
                  <CardContent className="pt-0 pb-6">
                    <div className="-mt-12 flex flex-col sm:flex-row sm:items-end gap-4 mb-6">
                      <div className="relative shrink-0 mx-auto sm:mx-0">
                        <Avatar user={user} size="2xl" preview className="border-4 border-card ring-2 ring-primary/25" />
                        <label className="absolute bottom-0 end-0 w-11 h-11 rounded-full bg-primary text-primary-foreground flex items-center justify-center cursor-pointer shadow-md hover:opacity-90 transition-opacity focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-card">
                          <Camera className="w-4 h-4" aria-hidden />
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            aria-label={t("settingsPage.changePhoto")}
                            className="sr-only"
                            disabled={avatarUpload.uploading}
                            onChange={(e) => avatarUpload.handleSelect(e.target.files)}
                          />
                        </label>
                      </div>
                      <div className="flex-1 text-center sm:text-start min-w-0 pb-1">
                        <p className="font-semibold text-xl truncate">{displayName(user)}</p>
                        <p className="text-sm text-muted-foreground truncate">{formatHandle(user)}</p>
                        <p className="text-xs text-muted-foreground truncate mt-0.5">{user.email}</p>
                        <span className="inline-flex items-center gap-1 mt-2 text-xs px-2.5 py-1 rounded-full bg-muted text-muted-foreground">
                          <UserCircle className="w-3.5 h-3.5" />
                          {accountTypeLabel}
                        </span>
                      </div>
                      <Link to="/profile" className="shrink-0 mx-auto sm:mx-0 sm:mb-1">
                        <Button variant="outline" size="sm">{t("workshops.viewProfile")}</Button>
                      </Link>
                    </div>

                    <div className="space-y-4 border-t border-border/50 pt-5">
                      <div className="space-y-2">
                        <label htmlFor="settings-full-name" className="text-sm font-medium">{t("fullName")}</label>
                        <Input id="settings-full-name" value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" />
                      </div>
                      <div className="space-y-2">
                        <label htmlFor="settings-bio" className="text-sm font-medium">{t("profile.bio")}</label>
                        <textarea
                          id="settings-bio"
                          value={bio}
                          onChange={(e) => setBio(e.target.value.replace(/\s*\n\s*/g, " "))}
                          maxLength={160}
                          rows={2}
                          dir="auto"
                          placeholder={t("profile.bioPlaceholder")}
                          aria-describedby="settings-bio-count"
                          className="w-full resize-none rounded-xl border border-input bg-background px-3 py-2 text-sm"
                        />
                        <p id="settings-bio-count" className="text-xs text-muted-foreground">{bio.length}/160</p>
                      </div>
                      <div className="space-y-2">
                        <label htmlFor="settings-username" className="text-sm font-medium flex items-center gap-1.5">
                          {t("username")}
                          <Lock className="w-3.5 h-3.5 text-muted-foreground" aria-hidden />
                        </label>
                        <Input id="settings-username" value={formatHandle(user)} readOnly disabled dir="ltr" aria-describedby="settings-username-hint" className="bg-muted/40 text-muted-foreground cursor-not-allowed" />
                        <p id="settings-username-hint" className="text-xs text-muted-foreground">{t("usernameLocked")}</p>
                      </div>
                      <Button size="sm" disabled={!nameChanged || !fullName.trim() || updateProfile.isPending} onClick={() => updateProfile.mutate()}>
                        {t("profile.saveChanges")}
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                {user.account_type !== "business" && (
                  <Card className="border-primary/20 bg-gradient-to-br from-primary/5 to-transparent">
                    <CardContent className="pt-5 pb-5">
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-xl bg-primary/15 flex items-center justify-center shrink-0">
                          <Building2 className="w-5 h-5 text-primary" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h3 className="font-semibold">{t("businessUpgrade")}</h3>
                          <p className="text-sm text-muted-foreground mt-1 mb-4">{t("businessUpgradeDesc")}</p>
                          {upgradeRequest?.status === "pending" ? (
                            <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 px-4 py-3 text-sm">
                              <p className="font-medium text-amber-700 dark:text-amber-400">{t("businessUpgradePending")}</p>
                              {upgradeRequest.business_name && (
                                <p className="text-muted-foreground mt-1">{upgradeRequest.business_name}</p>
                              )}
                            </div>
                          ) : upgradeRequest?.status === "rejected" ? (
                            <div className="space-y-3">
                              <div className="rounded-xl bg-destructive/10 border border-destructive/20 px-4 py-3 text-sm">
                                <p className="font-medium text-destructive">{t("businessUpgradeRejected")}</p>
                                {upgradeRequest.rejection_reason && (
                                  <p className="text-muted-foreground mt-1">{upgradeRequest.rejection_reason}</p>
                                )}
                              </div>
                              <Button size="sm" onClick={() => setShowUpgradeForm(true)}>{t("businessUpgradeResubmit")}</Button>
                            </div>
                          ) : (
                            <Button size="sm" onClick={() => setShowUpgradeForm(true)}>{t("requestBusinessUpgrade")}</Button>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )}
              </>
            )}

            {activeTab === "preferences" && (
              <>
                <Card>
                  <CardContent className="pt-5 pb-2">
                    <div className="flex items-center gap-2 mb-3">
                      <Bell className="w-4 h-4 text-primary" />
                      <h3 className="font-semibold">{t("notifications.title")}</h3>
                    </div>
                    <h4 className="text-sm font-semibold">{t("push.settingsTitle")}</h4>
                    <p className="mb-1 text-xs text-muted-foreground">{t("push.settingsDesc")}</p>
                    {IS_APP && <PhonePushStatus />}
                    <Toggle label={t("push.messages")} checked={settings.push_messages !== false} onChange={(v) => handleToggle("push_messages", v)} />
                    <Toggle label={t("push.comments")} checked={settings.push_comments !== false} onChange={(v) => handleToggle("push_comments", v)} />
                    <Toggle label={t("push.follows")} checked={settings.push_follows !== false} onChange={(v) => handleToggle("push_follows", v)} />
                    <Toggle label={t("push.vehicleReminders")} checked={settings.push_vehicle_reminders !== false} onChange={(v) => handleToggle("push_vehicle_reminders", v)} />
                    <Toggle label={t("passport.reminderEmails")} checked={settings.vehicle_reminder_emails !== false} onChange={(v) => handleToggle("vehicle_reminder_emails", v)} description={t("passport.reminderEmailsDesc")} />
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="pt-5 pb-2">
                    <div className="flex items-center gap-2 mb-3">
                      <Eye className="w-4 h-4 text-primary" />
                      <h3 className="font-semibold">{t("privacy")}</h3>
                    </div>
                    <Toggle
                      label={t("profile.privateAccount")}
                      checked={!settings.profile_public}
                      onChange={(v) => handleToggle("profile_public", !v)}
                      description={t("settingsProfilePrivateDesc")}
                    />
                  </CardContent>
                </Card>

                <BlockedMembers />

                <Card>
                  <CardContent className="pt-5 pb-5 space-y-3">
                    <div className="flex items-center gap-2">
                      <Palette className="w-4 h-4 text-primary" />
                      <h3 className="font-semibold">{t("appearance")}</h3>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {(["dark", "light"] as const).map((theme) => (
                        <button
                          key={theme}
                          type="button"
                          onClick={() => handleTheme(theme)}
                          className={cn(
                            "flex items-center justify-center gap-2 px-3 py-3 rounded-xl border text-sm font-medium transition-colors",
                            settings.theme === theme ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-muted/50 text-muted-foreground"
                          )}
                        >
                          {theme === "dark" ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
                          {t(theme)}
                        </button>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="pt-5 pb-5 space-y-3">
                    <div className="flex items-center gap-2">
                      <Globe className="w-4 h-4 text-primary" />
                      <h3 className="font-semibold">{t("language")}</h3>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {APP_LANGUAGES.map((lang) => (
                        <button
                          key={lang}
                          type="button"
                          onClick={() => handleLanguage(lang)}
                          aria-pressed={settings.language === lang}
                          className={cn(
                            "px-3 py-3 rounded-xl border text-sm font-medium transition-colors",
                            settings.language === lang ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-muted/50 text-muted-foreground"
                          )}
                        >
                          <span lang={lang}>{t(LANGUAGE_LABEL_KEYS[lang])}</span>
                        </button>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </>
            )}

            {activeTab === "business" && user?.account_type === "business" && (
              <Card>
                <CardContent className="pt-5 pb-6">
                  <div className="flex items-center gap-2 mb-5">
                    <Building2 className="w-4 h-4 text-primary" />
                    <h3 className="font-semibold text-lg">{t("settingsTabs.business")}</h3>
                  </div>
                  <BusinessSettingsSection />
                </CardContent>
              </Card>
            )}

            {activeTab === "account" && (
              <Card>
                <CardContent className="pt-5 pb-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-primary" />
                    <h3 className="font-semibold">{t("account")}</h3>
                  </div>
                  <p className="text-sm text-muted-foreground">{user?.email}</p>
                  <ChangePasswordSection />
                </CardContent>
              </Card>
            )}

            {activeTab === "account" && user && (
              <Card>
                <CardContent className="pt-5 pb-5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <LogOut className="w-4 h-4 text-primary" aria-hidden />
                    <h3 className="font-semibold">{t("logoutTitle")}</h3>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      // A full load of the home page: no bounce to the login screen, and nothing from the session stays in memory.
                      void logout().then(() => window.location.replace("/"));
                    }}
                  >
                    {t("logout")}
                  </Button>
                </CardContent>
              </Card>
            )}

            {activeTab === "account" && user && (
              <Card className="border-destructive/40">
                <CardContent className="pt-5 pb-5 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <h3 className="font-semibold text-destructive">{t("accountDeletion.title")}</h3>
                    <p className="text-sm text-muted-foreground">{t("accountDeletion.settingsHint")}</p>
                  </div>
                  <Link
                    to="/settings/delete-account"
                    className={cn(buttonClassName({ variant: "outline", size: "sm" }), "shrink-0 border-destructive/50 text-destructive hover:text-destructive")}
                  >
                    {t("accountDeletion.open")}
                  </Link>
                </CardContent>
              </Card>
            )}

            {activeTab === "admin" && (user?.is_admin || user?.is_moderator) && (
              <Card>
                <CardContent className="pt-5 pb-5">
                  <div className="flex items-center gap-2 mb-3">
                    <Shield className="w-4 h-4 text-primary" />
                    <h3 className="font-semibold">{t("adminBusiness.nav")}</h3>
                  </div>
                  <p className="text-sm text-muted-foreground mb-4">{t("adminBusiness.subtitle")}</p>
                  <div className="flex flex-wrap gap-2">
                    <Link to="/admin"><Button variant="outline" size="sm">{t("moderation.title")}</Button></Link>
                    {user?.is_admin && (
                      <Link to="/admin/business">
                        <Button variant="outline" size="sm">{t("adminBusiness.title")}</Button>
                      </Link>
                    )}
                  </div>
                </CardContent>
              </Card>
            )}

            <div className="flex flex-wrap gap-2 text-sm text-muted-foreground pt-2">
              <Link to="/privacy-policy" className="inline-flex min-h-11 items-center rounded-lg px-2 hover:bg-foreground/[0.06] hover:text-foreground">{t("privacyPolicy")}</Link>
              <Link to="/terms-of-service" className="inline-flex min-h-11 items-center rounded-lg px-2 hover:bg-foreground/[0.06] hover:text-foreground">{t("termsOfService")}</Link>
            </div>
          </div>
        </div>
      </div>

      <BusinessUpgradeModal
        open={showUpgradeForm}
        onClose={() => setShowUpgradeForm(false)}
        onSubmit={(data) => businessUpgrade.mutate(data)}
        isSubmitting={businessUpgrade.isPending}
        defaultContactName={user?.full_name ?? ""}
      />
    </>
  );
}
