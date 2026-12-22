import { useQueryClient } from "@tanstack/react-query";
import { Compass, Home, Plus, ShoppingBag, User } from "lucide-react";
import { useTranslation } from "react-i18next";
import { NavLink, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { prefetchRoute } from "@/lib/prefetch";
import { cn } from "@/lib/utils";

type NavItem = {
  to: string;
  icon: typeof Home;
  labelKey: string;
  end?: boolean;
  /** Other pages that belong to this tab. */
  alsoActive?: string[];
};

const START: NavItem[] = [
  { to: "/", icon: Home, labelKey: "feed", end: true },
  { to: "/explore", icon: Compass, labelKey: "explore", alsoActive: ["/groups", "/forums", "/events"] },
];
const END: NavItem[] = [
  { to: "/shop", icon: ShoppingBag, labelKey: "marketplace", alsoActive: ["/services/"] },
  { to: "/profile", icon: User, labelKey: "profile.nav", alsoActive: ["/vehicles/"] },
];

/** The phone's bottom bar: feed, explore, publish in the middle, shop and profile. It floats over the page. */
export default function BottomNav({ onCreate }: { onCreate: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { pathname } = useLocation();
  const { user } = useAuth();
  // A business account's own profile is its business page, under /services/ like the shop's businesses.
  const ownPage = user ? `/services/${user.id}` : null;
  const onOwnPage = ownPage !== null && (pathname === ownPage || pathname.startsWith(`${ownPage}/`));

  const item = ({ to, icon: Icon, labelKey, end, alsoActive }: NavItem) => (
    <NavLink
      key={to}
      to={to}
      end={end}
      onTouchStart={() => prefetchRoute(queryClient, to)}
      className={({ isActive }) => {
        const listed = alsoActive?.some((prefix) => pathname === prefix || pathname.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`)) ?? false;
        const active = to === "/profile" ? isActive || listed || onOwnPage : isActive || (listed && !onOwnPage);
        return cn(
          "flex flex-1 flex-col items-center justify-center gap-0.5 min-h-[48px] min-w-[44px] rounded-2xl transition-colors",
          active ? "text-primary" : "text-foreground/75 hover:text-foreground",
        );
      }}
    >
      <Icon className="w-[22px] h-[22px] shrink-0" aria-hidden />
      <span className="text-xs font-semibold leading-none">{t(labelKey)}</span>
    </NavLink>
  );

  return (
    <nav
      className="md:hidden fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-50 h-16 rounded-2xl glass-card"
      aria-label={t("mainNav")}
    >
      <div className="mx-auto flex h-full max-w-lg items-center gap-1 px-2">
        {START.map(item)}
        <button
          type="button"
          onClick={onCreate}
          aria-label={t("create")}
          className="create-button flex h-12 w-14 shrink-0 items-center justify-center rounded-2xl active:scale-95 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="h-6 w-6" strokeWidth={2.5} aria-hidden />
        </button>
        {END.map(item)}
      </div>
    </nav>
  );
}
