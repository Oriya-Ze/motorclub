/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL: string;
  readonly VITE_MEDIA_BASE_URL?: string;
  /** Set only in the iPhone app's build (.env.app). */
  readonly VITE_APP?: "ios";
  readonly VITE_SITE_URL: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
