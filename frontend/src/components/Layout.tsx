import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell, Calendar, Compass, Home, Mail, Menu, MessageSquare, Plus, Settings, ShoppingBag, Users, X,
} from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import BottomNav from "@/components/BottomNav";
import MobileHeaderActions from "@/components/MobileHeaderActions";
import { MessagesPanelProvider, useMessagesPanel } from "@/components/MessagesPanel";
import ThemeSync from "@/components/ThemeSync";
import { GuestJoinBar } from "@/components/GuestPrompt";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { conversationsQuery, LIVE_POLL_MS, unreadCountQuery } from "@/lib/liveQueries";
import UserSearch from "@/components/UserSearch";
import Avatar from "@/components/Avatar";
import { Button, buttonClassName } from "@/components/ui/Button";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/lib/api";
import { pageLoaders } from "@/lib/pageLoaders";
import { prefetchAppData, prefetchRoute } from "@/lib/prefetch";
import { useBootSettled } from "@/lib/bootGate";

// The composer and its cropper load with the first tap on "create", not with every page.
const CreatePostModal = lazy(pageLoaders.createPost);
import { cn, displayUsername } from "@/lib/utils";
import LogoLoader from "@/components/LogoLoader";

/** The desktop side rail. On phones the bottom bar and the header carry the same places. */
const sideItems = [
  { to: "/", label: "feed", icon: Home },
  { to: "/explore", label: "explore", icon: Compass },
  { to: "/shop", label: "marketplace", icon: ShoppingBag },
  { to: "/groups", label: "groups", icon: Users },
  { to: "/events", label: "events", icon: Calendar },
  { to: "/forums", label: "forums", icon: MessageSquare },
];

function railItemClass(active: boolean) {
  return cn(
    "relative flex w-[72px] min-h-[56px] flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-semibold transition-colors",
    active ? "bg-primary/90 text-primary-foreground shadow-glow" : "text-foreground/80 hover:bg-muted/60 hover:text-foreground",
  );
}

function CountBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="absolute top-1.5 end-3 min-w-[1.1rem] h-[1.1rem] px-1 rounded-full bg-primary text-[10px] font-bold text-white flex items-center justify-center ring-2 ring-background">
      {count > 9 ? "9+" : count}
    </span>
  );
}

function SideRail({ onCreate, unread }: { onCreate: () => void; unread: number }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { openMessages } = useMessagesPanel();
  const { data: conversations = [] } = useQuery(conversationsQuery);
  const messagesUnread = conversations.reduce((sum, c) => sum + (c.unread_count || 0), 0);

  return (
    <nav
      className="hidden md:flex fixed inset-y-3 start-3 z-50 w-[96px] flex-col items-center gap-1 rounded-[26px] glass-card py-4 overflow-y-auto scrollbar-hide"
      aria-label={t("mainNav")}
    >
      <Link to="/" className="mb-3 shrink-0" aria-label={t("appName")}>
        <img src="/logo-192.png" alt="" className="h-12 w-12 rounded-2xl object-cover" />
      </Link>
      {sideItems.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === "/"}
          onMouseEnter={() => prefetchRoute(queryClient, to)}
          className={({ isActive }) => railItemClass(isActive)}
        >
          <Icon className="h-[22px] w-[22px]" aria-hidden />
          {t(label)}
        </NavLink>
      ))}
      <button type="button" onClick={() => openMessages()} className={railItemClass(false)}>
        <Mail className="h-[22px] w-[22px]" aria-hidden />
        {t("messages")}
        <CountBadge count={messagesUnread} />
      </button>
      <NavLink to="/notifications" className={({ isActive }) => railItemClass(isActive)}>
        <Bell className="h-[22px] w-[22px]" aria-hidden />
        {t("notifications.title")}
        <CountBadge count={unread} />
      </NavLink>
      <span className="flex-1" />
      <button
        type="button"
        onClick={onCreate}
        aria-label={t("create")}
        className="my-2 flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-glow transition-transform hover:scale-105"
      >
        <Plus className="h-6 w-6" strokeWidth={2.5} aria-hidden />
      </button>
      <NavLink to="/profile" aria-label={t("profile.nav")} className="shrink-0 rounded-full p-0.5 hover:ring-2 hover:ring-primary/50">
        <Avatar user={user!} size="md" />
      </NavLink>
    </nav>
  );
}

function AuthenticatedLayout() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  // Stays mounted after the first open, as it did before, so a closed composer keeps its state.
  const [createMounted, setCreateMounted] = useState(false);
  if (showCreate && !createMounted) setCreateMounted(true);
  const [createVehicleId, setCreateVehicleId] = useState<string | undefined>();
  const [createReturnTo, setCreateReturnTo] = useState<string | undefined>();

  useEffect(() => {
    const state = location.state as { openCreatePost?: boolean; vehicleId?: string; returnTo?: string } | null;
    if (!state?.openCreatePost) return;
    setShowCreate(true);
    setCreateVehicleId(state.vehicleId);
    setCreateReturnTo(state.returnTo);
    navigate(location.pathname, { replace: true, state: {} });
  }, [location.state, location.pathname, navigate]);

  useEffect(() => {
    if (user) prefetchAppData(queryClient);
  }, [user, queryClient]);

  const bootSettled = useBootSettled();
  const { data: unread } = useQuery({ ...unreadCountQuery, refetchInterval: LIVE_POLL_MS, enabled: bootSettled });
  useQuery({ ...conversationsQuery, refetchInterval: LIVE_POLL_MS, enabled: bootSettled });

  const edgeToEdge =
    location.pathname === "/" || /^\/posts\/[^/]+$/.test(location.pathname);

  return (
    <>
      <SideRail onCreate={() => setShowCreate(true)} unread={unread?.count ?? 0} />
      <header className="sticky top-0 z-50 px-3 pt-3 md:ps-[120px] md:pe-4">
        <div className="max-w-7xl mx-auto h-14 glass-card rounded-[20px] flex items-center justify-between gap-2 ps-2 pe-1.5 min-w-0">
          <Link to="/" className="flex items-center gap-2 shrink-0 md:hidden">
            <img src="/logo-192.png" alt={t("appName")} className="w-10 h-10 rounded-xl object-cover" />
            <span className="font-bold text-lg hidden sm:block font-display tracking-wide">{t("appName")}</span>
          </Link>
          <div className="hidden md:block flex-1 min-w-0 max-w-md">
            <UserSearch />
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <MobileHeaderActions />
            <Link to="/profile" className="hidden md:flex items-center gap-2 px-2 py-1 rounded-xl hover:bg-muted/50">
              <span className="text-sm font-medium">{displayUsername(user!)}</span>
            </Link>
            <Link to="/settings" aria-label={t("settings")} className="p-2.5 rounded-xl hover:bg-muted/50">
              <Settings className="w-5 h-5" />
            </Link>
          </div>
        </div>
      </header>

      <div className="md:ps-[120px]">
        <main
          className={cn(
            "feed-scroll max-w-7xl mx-auto py-4 md:py-6 page-enter pb-28 md:pb-6",
            edgeToEdge ? "px-0 md:px-4" : "px-4",
          )}
        >
          <Suspense fallback={<div className="flex min-h-[50vh] items-center justify-center"><LogoLoader delayed /></div>}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <ThemeSync />
      <BottomNav onCreate={() => setShowCreate(true)} />
      {createMounted ? (
        <Suspense fallback={null}>
          <CreatePostModal
            open={showCreate}
            onClose={() => {
              setShowCreate(false);
              setCreateVehicleId(undefined);
              setCreateReturnTo(undefined);
            }}
            initialVehicleId={createVehicleId}
            onPublished={() => {
              if (createReturnTo) navigate(createReturnTo);
            }}
          />
        </Suspense>
      ) : null}
    </>
  );
}

export default function Layout() {
  const { user } = useAuth();

  if (user) {
    return (
      <div className="min-h-screen gradient-bg">
        <MessagesPanelProvider>
          <AuthenticatedLayout />
        </MessagesPanelProvider>
      </div>
    );
  }

  return (
    <div className="min-h-screen gradient-bg">
      <GuestLayout />
    </div>
  );
}

/** What a visitor without an account can open: read only. Groups, messages and personal pages need an account. */
const guestNavItems = [
  { to: "/feed", label: "feed", icon: Home },
  { to: "/explore", label: "explore", icon: Compass },
  { to: "/events", label: "events", icon: Calendar },
  { to: "/forums", label: "forums", icon: MessageSquare },
  { to: "/shop", label: "marketplace", icon: ShoppingBag },
];

function GuestLayout() {
  const { t } = useTranslation();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  // The landing page carries its own call to join; everywhere else a bar at the bottom does.
  const onLanding = location.pathname === "/";
  const edgeToEdge = location.pathname === "/feed" || /^\/posts\/[^/]+$/.test(location.pathname);

  useEffect(() => setMobileOpen(false), [location.pathname]);

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "nav-link",
      isActive ? "nav-link-active text-primary bg-primary/10" : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
    );

  return (
    <>
      <header className="sticky top-0 z-50 px-3 pt-3">
        <div className="max-w-7xl mx-auto px-3 glass-card rounded-[20px]">
          <div className="h-14 flex items-center justify-between gap-3 min-w-0">
            <Link to="/" className="flex items-center gap-2 shrink-0">
              <img src="/logo-192.png" alt={t("appName")} className="w-9 h-9 rounded-xl object-cover" />
              <span className="font-bold text-lg hidden sm:block font-display tracking-wide">{t("appName")}</span>
            </Link>
            <div className="hidden md:block flex-1 min-w-0 max-w-sm lg:max-w-md mx-2">
              <UserSearch />
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <LanguageSwitcher className="hidden sm:inline-flex" />
              <Link to="/auth" className={buttonClassName({ variant: "outline", size: "sm" })}>{t("login")}</Link>
              <Link to="/auth?register=1" className={buttonClassName({ size: "sm" })}>{t("register")}</Link>
              <Button
                variant="ghost"
                size="icon"
                className="xl:hidden"
                aria-label={t("mainNav")}
                aria-expanded={mobileOpen}
                onClick={() => setMobileOpen(!mobileOpen)}
              >
                {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </Button>
            </div>
          </div>
          <nav className="hidden xl:flex flex-wrap items-center gap-1 pb-3 pt-0.5 border-t border-border/40" aria-label={t("mainNav")}>
            {guestNavItems.map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} className={navLinkClass}>
                <Icon className="w-4 h-4 shrink-0" />
                {t(label)}
              </NavLink>
            ))}
          </nav>
        </div>
        {mobileOpen && (
          <nav className="xl:hidden border-t border-border/50 px-4 py-3 flex flex-col gap-1 max-h-[70vh] overflow-y-auto" aria-label={t("mainNav")}>
            <div className="pb-3 md:hidden"><UserSearch /></div>
            <LanguageSwitcher className="mb-2 self-start sm:hidden" />
            {guestNavItems.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  cn(
                    "flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium",
                    isActive ? "text-primary bg-primary/10" : "text-muted-foreground",
                  )
                }
              >
                <Icon className="w-4 h-4" />
                {t(label)}
              </NavLink>
            ))}
          </nav>
        )}
      </header>
      <main
        className={cn(
          "feed-scroll max-w-7xl mx-auto py-4 md:py-6 page-enter",
          edgeToEdge ? "px-0 md:px-4" : "px-4",
          !onLanding && "pb-32",
        )}
      >
        <Suspense fallback={<div className="flex min-h-[50vh] items-center justify-center"><LogoLoader delayed /></div>}>
          <Outlet />
        </Suspense>
      </main>
      {!onLanding && <GuestJoinBar />}
    </>
  );
}
