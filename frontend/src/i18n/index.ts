import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { appSignIn } from "@/lib/appSignIn";
import he from "./he";

// Only Hebrew ships with the first load. English and Arabic are separate chunks, fetched when chosen.
const resources = {
  he: { translation: he },
};

export const LANGUAGE_STORAGE_KEY = "motorclub_language";

export type AppLanguage = "he" | "en" | "ar";

export const APP_LANGUAGES: AppLanguage[] = ["he", "ar", "en"];

/** Each language names itself, so a reader finds theirs whatever language the page is in. */
export const LANGUAGE_LABEL_KEYS: Record<AppLanguage, "hebrew" | "english" | "arabic"> = {
  he: "hebrew",
  en: "english",
  ar: "arabic",
};

const RTL_LANGUAGES = new Set<AppLanguage>(["he", "ar"]);

function asAppLanguage(value: string | null | undefined): AppLanguage | null {
  if (!value) return null;
  const base = value.toLowerCase().split("-")[0];
  return base === "he" || base === "en" || base === "ar" ? base : null;
}

function readStoredLanguage(): AppLanguage | null {
  // In the iPhone app's sign-in sheet, the app's language, without changing what the person chose on the site.
  if (appSignIn) return asAppLanguage(appSignIn.language);
  try {
    return asAppLanguage(localStorage.getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** First visit: an Arabic-speaking browser opens in Arabic; otherwise the page's own language (Hebrew). */
function readDocumentLanguage(): AppLanguage {
  if (typeof navigator !== "undefined" && asAppLanguage(navigator.language) === "ar") return "ar";
  return document.documentElement.lang === "en" ? "en" : "he";
}

export function resolveAppLanguage(): AppLanguage {
  return asAppLanguage(i18n.language || i18n.resolvedLanguage) ?? readStoredLanguage() ?? readDocumentLanguage();
}

/** Locale for dates and numbers. Arabic keeps Western digits, as written in Israel. */
export function dateLocale(language: string | undefined): string {
  const lang = asAppLanguage(language) ?? "he";
  if (lang === "ar") return "ar-u-nu-latn";
  return lang === "he" ? "he-IL" : "en-US";
}

export function applyAppLanguage(language: AppLanguage) {
  try {
    if (!appSignIn) localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {
    // ignore storage failures (private mode, etc.)
  }
  document.documentElement.lang = language;
  document.documentElement.dir = RTL_LANGUAGES.has(language) ? "rtl" : "ltr";
}

const LANGUAGE_LOADERS: Record<Exclude<AppLanguage, "he">, () => Promise<{ default: object }>> = {
  en: () => import("./en"),
  ar: () => import("./ar"),
};

/** Fetches a language's strings once. Hebrew is always present. */
export async function loadAppLanguage(language: AppLanguage): Promise<void> {
  if (language === "he" || i18n.hasResourceBundle(language, "translation")) return;
  const strings = await LANGUAGE_LOADERS[language]();
  i18n.addResourceBundle(language, "translation", strings.default, true, true);
}

/** Switches the interface language: loads its strings, then sets direction and storage, then re-renders. */
export async function switchAppLanguage(language: AppLanguage): Promise<void> {
  await loadAppLanguage(language);
  applyAppLanguage(language);
  await i18n.changeLanguage(language);
}

const initialLanguage = readStoredLanguage() ?? readDocumentLanguage();
applyAppLanguage(initialLanguage);

i18n.use(initReactI18next).init({
  resources,
  lng: initialLanguage,
  fallbackLng: "he",
  supportedLngs: ["he", "en", "ar"],
  nonExplicitSupportedLngs: true,
  interpolation: { escapeValue: false },
});

/** Resolves when the starting language's strings are in place; the app renders after it. */
export const i18nReady: Promise<void> = loadAppLanguage(initialLanguage)
  .then(() => i18n.changeLanguage(initialLanguage))
  .then(() => undefined)
  .catch(() => undefined);

export default i18n;
