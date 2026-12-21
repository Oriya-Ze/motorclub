import { useEffect } from "react";
import i18n from "@/i18n";

/** The title in index.html: the home page, and any page without a name of its own. */
const SITE_TITLE = document.title;

/** The name of each section, by the start of its address. The first match wins. */
const SECTIONS: [string, string][] = [
  ["/feed", "feed"],
  ["/explore", "explore"],
  ["/shop", "marketplace"],
  ["/profile", "profile.nav"],
  ["/notifications", "notifications.title"],
  ["/events", "events"],
  ["/forums", "forums"],
  ["/groups", "groups"],
  ["/settings", "settingsTitle"],
  ["/stories/create", "createStory"],
  ["/stories", "pageTitle.story"],
  ["/privacy-policy", "privacyPolicy"],
  ["/terms-of-service", "termsOfService"],
  ["/auth/forgot-password", "pageTitle.forgotPassword"],
  ["/auth/reset-password", "pageTitle.forgotPassword"],
  ["/auth/welcome", "pageTitle.welcome"],
  ["/auth/connect", "pageTitle.connectSignIn"],
  ["/auth/app", "pageTitle.auth"],
  ["/auth", "pageTitle.auth"],
  ["/admin", "pageTitle.admin"],
];

/** The translation key of the section an address belongs to. */
export function sectionTitleKey(pathname: string): string | undefined {
  return SECTIONS.find(([path]) => pathname === path || pathname.startsWith(`${path}/`))?.[1];
}

let section: string | undefined;
let own: string | undefined;

function show() {
  const name = own || section;
  document.title = name ? `${name} · ${i18n.t("appName")}` : SITE_TITLE;
}

export function setSectionTitle(name: string | undefined) {
  section = name;
  show();
}

/** Names the tab after what the page shows: a post, a vehicle, a member. Until it is known, the section's name stands. */
export function usePageTitle(name: string | null | undefined) {
  const title = name?.replace(/\s+/g, " ").trim().slice(0, 70) || undefined;
  useEffect(() => {
    if (!title) return;
    own = title;
    show();
    return () => {
      own = undefined;
      show();
    };
  }, [title]);
}
