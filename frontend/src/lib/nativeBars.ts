import { SystemBars, SystemBarsStyle } from "@capacitor/core";

/** The clock and battery in a colour that reads on the app's theme, whatever the phone's own theme is. */
export function matchSystemBars(theme: "dark" | "light") {
  void SystemBars.setStyle({ style: theme === "dark" ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => undefined);
}
