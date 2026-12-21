import { IS_APP } from "@/lib/appShell";
import { appSignIn } from "@/lib/appSignIn";

export type Theme = "dark" | "light";

const STORAGE_KEY = "motorclub_theme";

const THEME_COLORS: Record<Theme, string> = {
  dark: "#0D0C10",
  light: "#F7F5FA",
};

function updateThemeColorMeta(theme: Theme) {
  let meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
  }
  meta.content = THEME_COLORS[theme];
}

export function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  // In the iPhone app's sign-in sheet the theme is the app's, and the site keeps its own.
  if (!appSignIn) localStorage.setItem(STORAGE_KEY, theme);
  updateThemeColorMeta(theme);
  if (IS_APP) void import("@/lib/nativeBars").then((m) => m.matchSystemBars(theme));
}

export function getStoredTheme(): Theme | null {
  const value = appSignIn ? appSignIn.theme : localStorage.getItem(STORAGE_KEY);
  return value === "light" || value === "dark" ? value : null;
}

export function initTheme() {
  // Turns on the room for the notch in index.css; in a browser the page starts below the browser's own bar.
  if (IS_APP) document.documentElement.classList.add("in-app");
  applyTheme(getStoredTheme() ?? "dark");
}
