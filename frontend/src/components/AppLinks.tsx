import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { App as NativeApp } from "@capacitor/app";

const OUR_HOSTS = new Set(["www.motorclub.co.il", "motorclub.co.il"]);

/** The page inside the app for a link of ours, or null for anything else (the sign-in's own scheme, other sites). */
export function pageOfLink(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !OUR_HOSTS.has(url.hostname.toLowerCase())) return null;
  return `${url.pathname || "/"}${url.search}${url.hash}`;
}

/**
 * The iPhone app: a motorclub.co.il link tapped elsewhere on the phone (Messages, WhatsApp, mail) opens its page here
 * instead of in Safari. Which links do is listed in public/.well-known/apple-app-site-association; a link that opened
 * the app is kept by Capacitor until this listens.
 */
export default function AppLinks() {
  const navigate = useNavigate();
  const go = useRef(navigate);
  go.current = navigate;

  useEffect(() => {
    const listening = NativeApp.addListener("appUrlOpen", ({ url }) => {
      const page = pageOfLink(url);
      if (page) go.current(page);
    });
    return () => {
      void listening.then((handle) => handle.remove());
    };
  }, []);

  return null;
}
