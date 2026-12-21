/**
 * The iPhone app is this same code, built with "--mode app" and bundled inside it (capacitor.config.ts). The flag is
 * fixed at build time, so nothing of the app reaches the website's files.
 */
export const IS_APP = import.meta.env.VITE_APP === "ios";

/** The website's address, for links people share or open outside. Inside the app the page's own address is internal. */
export const SITE_URL: string = IS_APP ? import.meta.env.VITE_SITE_URL : window.location.origin;

/** The address that ends the sign-in sheet and returns to the app. It is not registered in Xcode: iOS watches for it only
 *  while the sheet is open and gives it to the app that opened the sheet, so no other app can claim it. */
export const APP_SCHEME = "il.co.motorclub.app";
