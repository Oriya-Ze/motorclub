import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell, Building2, Calendar, Compass, Home, Menu, MessageSquare, Plus, Settings,
  UserCircle, Users, X,
} from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import BottomNav from "@/components/BottomNav";
import CreateFab from "@/components/CreateFab";
import MobileHeaderActions from "@/components/MobileHeaderActions";
import { MessagesPanelProvider, MessagesSideButton } from "@/components/MessagesPanel";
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

const navItems = [
  { to: "/", label: "feed", icon: Home },
  { to: "/explore", label: "explore", icon: Compass },
  { to: "/groups", label: "groups", icon: Users },
  { to: "/events", label: "events", icon: Calendar },
  { to: "/forums", label: "forums", icon: MessageSquare },
  { to: "/services", label: "services", icon: Building2 },
];

function AuthenticatedLayout() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [mobileOpen, setMobileOpen] = useState(false);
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
      <header className="sticky top-0 z-50 glass-card border-b border-border/50">
        <div className="max-w-7xl mx-auto px-4">
          <div className="h-16 flex items-center justify-between gap-3 min-w-0">
            <Link to="/" className="flex items-center gap-2 shrink-0">
              <img src="/logo-192.png" alt={t("appName")} className="w-9 h-9 rounded-xl object-cover" />
              <span className="font-bold text-lg hidden sm:block font-display tracking-wide">{t("appName")}</span>
            </Link>

            <div className="hidden md:block flex-1 min-w-0 max-w-sm lg:max-w-md mx-2">
              <UserSearch />
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <MobileHeaderActions />
              <Link to="/notifications" className="relative p-2 rounded-xl hover:bg-muted/50 hidden md:flex">
                <Bell className="w-5 h-5" />
                {(unread?.count ?? 0) > 0 && (
                  <span className="absolute top-1 right-1 w-4 h-4 bg-primary text-white text-[9px] rounded-full flex items-center justify-center">
                    {unread!.count > 9 ? "9+" : unread!.count}
                  </span>
                )}
              </Link>
              <Button
                variant="outline"
                size="sm"
                className="hidden md:flex gap-1.5"
                onClick={() => setShowCreate(true)}
              >
                <Plus className="w-4 h-4" />
                <span className="hidden lg:inline">{t("create")}</span>
              </Button>
              <Link to="/profile" className="hidden md:flex items-center gap-2 px-2 py-1 rounded-xl hover:bg-muted/50">
                <Avatar user={user!} size="sm" />
                <span className="text-sm font-medium hidden xl:inline">{displayUsername(user!)}</span>
              </Link>
              <Link to="/settings"><Button variant="ghost" size="icon"><Settings className="w-5 h-5" /></Button></Link>
              <Button variant="ghost" size="icon" className="xl:hidden" onClick={() => setMobileOpen(!mobileOpen)}>
                {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </Button>
            </div>
          </div>

          <nav className="hidden xl:flex flex-wrap items-center gap-1 pb-3 pt-0.5 border-t border-border/40">
            {navItems.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === "/"}
                onMouseEnter={() => prefetchRoute(queryClient, to)}
                className={({ isActive }) =>
                  cn(
                    "nav-link",
                    isActive ? "nav-link-active text-primary bg-primary/10" : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
                  )
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                {t(label)}
              </NavLink>
            ))}
          </nav>
        </div>

        {mobileOpen && (
          <nav className="xl:hidden border-t border-border/50 px-4 py-3 flex flex-col gap-1 max-h-[70vh] overflow-y-auto">
            <div className="pb-3 sm:hidden"><UserSearch /></div>
            {navItems.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === "/"}
                onClick={() => setMobileOpen(false)}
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
            <NavLink
              to="/profile"
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium",
                  isActive ? "text-primary bg-primary/10" : "text-muted-foreground",
                )
              }
            >
              <UserCircle className="w-4 h-4" />
              {t("profile.nav")}
            </NavLink>
          </nav>
        )}
      </header>

      <main
        className={cn(
          "feed-scroll max-w-7xl mx-auto py-4 md:py-6 page-enter pb-24 md:pb-6",
          edgeToEdge ? "px-0 md:px-4" : "px-4",
        )}
      >
        <Suspense fallback={<div className="flex min-h-[50vh] items-center justify-center"><LogoLoader delayed /></div>}>
          <Outlet />
        </Suspense>
      </main>
      <ThemeSync />
      <CreateFab onClick={() => setShowCreate(true)} />
      <MessagesSideButton />
      <BottomNav />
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
  { to: "/services", label: "services", icon: Building2 },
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
      <header className="sticky top-0 z-50 glass-card border-b border-border/50">
        <div className="max-w-7xl mx-auto px-4">
          <div className="h-16 flex items-center justify-between gap-3 min-w-0">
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
