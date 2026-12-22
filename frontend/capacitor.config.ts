import type { CapacitorConfig } from "@capacitor/cli";

// The iPhone app: the site's own build ("npm run build:app"), bundled inside. After a change: npm run sync:ios.
const config: CapacitorConfig = {
  appId: "il.co.motorclub.app",
  appName: "MotorClub",
  webDir: "dist-app",
  // The dark theme's ground, seen for a moment before the first page is drawn.
  backgroundColor: "#0D0C10",
  ios: {
    // The pages lay themselves out around the notch and the home bar (env(safe-area-inset-*)).
    contentInset: "never",
  },
  plugins: {
    // The page shrinks above the keyboard, so message and comment fields stay in view.
    Keyboard: { resize: "native" },
    // A push that arrives while the app is open shows as a banner too, and stays in the notification centre.
    PushNotifications: { presentationOptions: ["banner", "list", "sound"] },
  },
};

export default config;
