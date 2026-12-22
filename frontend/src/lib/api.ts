import type { MediaPurpose } from "@/lib/mediaUpload";
import { translateApiError } from "@/lib/apiErrors";
import { tokenStore } from "@/lib/appSignIn";
import {
  uploadMedia as uploadMediaImpl,
  uploadMediaFiles as uploadMediaFilesImpl,
} from "@/lib/mediaUpload";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:8000/api/v1";
/** The API's origin, for the few paths the server returns as "/api/v1/..." (local development file routes). */
const API_ORIGIN = API_URL.replace(/\/api\/v1\/?$/, "");

export interface User {
  id: string;
  /** Only present on the signed-in member's own profile. */
  email?: string;
  /** Joined with Google and still has to choose a username and accept the terms. Own profile only. */
  account_setup_pending?: boolean;
  username: string;
  full_name: string;
  profile_picture_url?: string | null;
  /** A line or two about the member, shown on their profile. */
  bio?: string | null;
  account_type: string;
  business_type?: string | null;
  business_types?: string[] | null;
  business_entity?: string | null;
  business_description?: string | null;
  business_phone?: string | null;
  business_address?: string | null;
  business_website?: string | null;
  business_registration_id?: string | null;
  business_hours?: import("@/lib/businessProfile").BusinessHours | null;
  gallery_urls?: string[] | null;
  certifications?: string[] | null;
  service_area?: { cities?: string[]; radius_km?: number } | null;
  cover_image_url?: string | null;
  is_verified: boolean;
  is_admin?: boolean;
  is_moderator?: boolean;
  profile_public?: boolean;
  /** The signed-in member blocked this one. Only on a member's own page (getUser). */
  blocked_by_me?: boolean;
}

export interface ExploreVehicleModPreview {
  name: string;
  shop_id?: string | null;
  shop_name?: string | null;
}

export interface BotQueueRow {
  key: string;
  username: string | null;
  text: string;
  published_at: string | null;
  expires_at: string | null;
  post_id: string | null;
  images?: number;
  missing_images?: string[];
}

export interface ProductFeedStatus {
  id: string;
  source: string;
  source_label: string;
  business: { id: string; username: string; full_name: string } | null;
  enabled: boolean;
  running: boolean;
  published: number;
  in_review: number;
  hidden: number;
  out_of_stock: number;
  waiting: number;
  failed: Array<{ id: string; reason: string | null }>;
  last_run_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
}

export interface ProductFeedSummary {
  created: number;
  updated: number;
  hidden: number;
  restored: number;
  failed: number;
  waiting: number;
  stopped_early: boolean;
  error: string | null;
}

export interface BotStatus {
  enabled: boolean;
  bots: Array<{ id: string; username: string; full_name: string; posts: number; replies: number; likes: number }>;
  posts: { total: number; published: number; expired: number };
  replies: { total: number; published: number; expired: number };
  /** Photo file names in the content file that were not uploaded yet (posts with photos wait for them). */
  missing_images: string[];
  upcoming: BotQueueRow[];
  recent: BotQueueRow[];
}

export interface ExploreSearchPost {
  id: string;
  kind: "image" | "video" | "text";
  thumbnail?: string | null;
  content?: string | null;
  author?: User | null;
}

export interface ExploreSearchResult {
  posts: ExploreSearchPost[];
  hashtags: Array<{ tag: string; count: number }>;
}

export interface ExploreVehicle {
  id: string;
  make: string;
  model: string;
  year?: number | null;
  nickname?: string | null;
  description?: string | null;
  thumbnail?: string | null;
  has_mods?: boolean;
  mod_preview?: ExploreVehicleModPreview | null;
  owner?: User | null;
}

export interface AuthResponse {
  /** A first Google or Apple sign-in: not a session; the member is created by completeGoogleSignup. */
  google_signup?: import("@/lib/googleSignup").GoogleSignupPending | null;
  user?: User | null;
  access_token?: string | null;
  refresh_token?: string | null;
  token_type?: string;
  expires_in?: number;
  confirmation_required?: boolean;
  message?: string | null;
}

export interface OAuthConfig {
  google_enabled: boolean;
  apple_enabled?: boolean;
  client_id?: string | null;
  cognito_domain?: string | null;
  region?: string | null;
  turnstile_enabled?: boolean;
  turnstile_site_key?: string | null;
}

export interface UsernameCheckResult {
  username: string;
  valid: boolean;
  available: boolean;
  reason: string | null;
}

export interface VideoMedia {
  source_key: string;
  status: "uploaded" | "processing" | "ready" | "failed";
  poster_key?: string | null;
  thumb_key?: string | null;
  url_480p?: string | null;
  url_720p?: string | null;
  url_1080p?: string | null;
  error_message?: string | null;
}

export interface ImageMedia {
  source_key: string;
  status: "uploaded" | "processing" | "ready" | "failed";
  thumb_key?: string | null;
  display_key?: string | null;
  error_message?: string | null;
}

export interface Post {
  id: string;
  user_id: string;
  content?: string | null;
  image_urls?: string[] | null;
  video_urls?: string[] | null;
  video_media?: VideoMedia[] | null;
  image_media?: ImageMedia[] | null;
  location?: string | null;
  vehicle_id?: string | null;
  hashtags?: string[] | null;
  created_at: string;
  author: User;
  likes_count: number;
  comments_count: number;
  is_liked: boolean;
  is_saved: boolean;
  moderation_status?: string | null;
  media_version?: string | null;
  moderation_blocks?: Array<{ storage_key: string; decision: string; reason_code?: string | null }> | null;
}

export interface UserPost {
  id: string;
  content?: string | null;
  created_at: string;
}

export interface Product {
  id: string;
  business_id: string;
  name: string;
  description?: string | null;
  price: number;
  category: string;
  image_urls?: string[] | null;
  condition?: string | null;
  fit_make?: string | null;
  fit_model?: string | null;
  fit_year_from?: number | null;
  fit_year_to?: number | null;
  brand?: string | null;
  sku?: string | null;
  pickup_area?: string | null;
  ships?: boolean | null;
  listing_status?: string;
  moderation_status?: string;
  /** Set when the listing sells a vehicle card; the shop then links to the card. */
  vehicle_id?: string | null;
  /** The listed vehicle was added by licence plate, so its make, model and year are verified. */
  vehicle_verified?: boolean;
  /** The lowest of several option prices: shown as "from". */
  price_from?: boolean;
  /** Hidden because it is out of stock on the seller's own website (a synced shop); it comes back by itself. */
  stock_hidden?: boolean;
  created_at: string;
  seller?: User | null;
}

export interface VehicleSaleListing {
  id: string;
  price: number;
  description?: string | null;
  listing_status: string;
}

export interface ProductPage {
  items: Product[];
  total: number;
}

export interface Comment {
  id: string;
  post_id: string;
  user_id: string;
  /** Set on a reply: the top-level comment it answers. Replies cannot be replied to. */
  parent_id?: string | null;
  content: string;
  created_at: string;
  author: User;
  /** Members named with @username in the text. */
  mentions?: User[];
}

export interface ConversationSummary {
  id: string;
  other_user: User;
  last_message: string | null;
  last_message_at: string | null;
  unread_count: number;
}

export interface DirectMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string | null;
  image_url: string | null;
  video_url: string | null;
  is_read: boolean;
  created_at: string;
}

export interface ForumTopic {
  id: string;
  forum_id: string;
  user_id: string;
  title: string;
  content: string;
  is_pinned: boolean;
  is_solved: boolean;
  views_count: number;
  replies_count: number;
  created_at: string;
  author: User;
}

export interface ForumReply {
  id: string;
  topic_id: string;
  user_id: string;
  content: string;
  is_best_answer: boolean;
  created_at: string;
  author: User;
}

export interface GroupMessage {
  id: string;
  group_id: string;
  user_id: string;
  content: string | null;
  image_url: string | null;
  video_url: string | null;
  created_at: string;
  author: User;
}

export interface VehicleModShop {
  id: string;
  full_name: string;
  username?: string | null;
  account_type?: string | null;
  business_type?: string | null;
  profile_picture_url?: string | null;
}

export type VehicleModCategory = "engine" | "suspension" | "exterior" | "audio" | "other";

export interface VehicleModItem {
  id?: string;
  category: VehicleModCategory;
  name: string;
  brand?: string | null;
  shop_id?: string | null;
  shop?: VehicleModShop | null;
}

export interface BusinessTaggedWork {
  vehicle_id: string;
  title: string;
  catalog: string;
  image_url?: string | null;
  mod_name: string;
  mod_category: string;
  owner_name?: string | null;
}

export interface Vehicle {
  id: string;
  user_id: string;
  make: string;
  model: string;
  year?: number | null;
  trim?: string | null;
  color?: string | null;
  engine?: string | null;
  description?: string | null;
  mods?: string | null;
  nickname?: string | null;
  walkaround_url?: string | null;
  sound_url?: string | null;
  video_media?: VideoMedia[] | null;
  mod_items?: VehicleModItem[] | null;
  image_urls?: string[] | null;
  image_media?: ImageMedia[] | null;
  is_primary: boolean;
  /** Added by licence plate: make, model, year, trim, engine and colour are locked. */
  registry_verified?: boolean;
  created_at: string;
  owner?: User;
  follower_count?: number;
  is_following?: boolean;
  sale_listing?: VehicleSaleListing | null;
}

export type PassportDueKind = "recall" | "test" | "insurance_mandatory" | "insurance_comprehensive";

export interface VehicleRecall {
  recall_id: number;
  recall_type: string | null;
  category: string | null;
  description: string | null;
  opened_on: string | null;
  resolved_at: string | null;
}

export interface VehiclePassport {
  has_plate: boolean;
  plate: string | null;
  registry_checked_at: string | null;
  license_valid_until: string | null;
  license_source: "registry" | "owner" | null;
  last_test_on: string | null;
  insurance_mandatory_until: string | null;
  insurance_comprehensive_until: string | null;
  recalls: VehicleRecall[];
  due: { kind: PassportDueKind; state: "now" | "soon" | "ok"; due_on: string | null; days_left: number | null }[];
  reminder_emails: boolean;
}

export type VehicleDocumentKind = "license" | "insurance" | "receipt" | "other";

export interface VehicleDocument {
  id: string;
  kind: VehicleDocumentKind;
  title: string | null;
  content_type: string;
  size_bytes: number;
  created_at: string;
}

export interface VehicleCatalogMake {
  id: string;
  name: string;
}

export interface VehicleCatalogModel {
  id: string;
  name: string;
  code: string;
}

export interface VehiclePlateLookup {
  kind: "car" | "motorcycle" | "heavy" | string;
  make: string;
  model: string;
  year?: number | null;
  trim?: string | null;
  color?: string | null;
  engine?: string | null;
  fuel?: string | null;
}

export interface VehicleCatalogVariant {
  id: string;
  trim: string;
  engine: string;
  fuel?: string | null;
  engine_cc?: number | null;
  horsepower?: number | null;
  year_from?: number | null;
  year_to?: number | null;
}

export interface Notification {
  id: string;
  user_id: string;
  actor_id?: string | null;
  actor_name?: string | null;
  /** Who did it, for the avatar beside social notifications. */
  actor?: User | null;
  type: string;
  title: string;
  body?: string | null;
  link?: string | null;
  is_read: boolean;
  created_at: string;
}

export interface FollowStatus {
  following: boolean;
  status: "none" | "pending" | "accepted" | "cancelled" | string;
}

export interface FollowRequest {
  user_id: string;
  created_at: string;
  user: User;
}

export interface Group {
  id: string;
  name: string;
  description?: string | null;
  privacy?: "public" | "closed";
  category?: string | null;
  members_count: number;
  is_member: boolean;
  my_status?: string | null;
  my_role?: string | null;
  can_manage?: boolean;
  pending_count?: number;
  creator_id: string;
  created_at?: string;
}

export interface Story {
  id: string;
  user_id: string;
  media_url: string;
  media_type: string;
  video_media?: VideoMedia | null;
  caption?: string | null;
  expires_at: string;
  created_at: string;
  author: User;
}

export class ApiError extends Error {
  detail: string;
  /** The HTTP status, or 0 when no answer came back (no network, or the server could not be reached). */
  status: number;

  constructor(detail: string, status = 0) {
    super(translateApiError(detail));
    this.detail = detail;
    this.status = status;
  }
}

/** fetch, with "no answer" as an ApiError of its own (status 0) instead of the browser's English "Failed to fetch". */
async function fetchOrOffline(url: string, options: RequestInit): Promise<Response> {
  try {
    return await fetch(url, options);
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError("connection_failed");
  }
}

/** Answers to a refresh that mean the session is over. Anything else (busy, down, no network) says nothing about it. */
const SESSION_REFUSED = new Set([400, 401, 403, 422]);
type RefreshResult = "renewed" | "refused" | "unavailable";

/** Auth endpoints answer for themselves: a 401 there is the answer, not a sign that the session needs refreshing. */
const NO_REFRESH_PATHS = new Set([
  "/auth/google/complete",
  "/auth/app/exchange",
  "/auth/login",
  "/auth/register",
  "/auth/confirm",
  "/auth/refresh",
  "/auth/logout",
  "/auth/forgot-password",
  "/auth/reset-password",
  "/auth/oauth/callback",
  "/auth/resend-confirmation",
]);

/** Refresh this long before the access token expires, so a request never leaves with a token about to lapse. */
const REFRESH_MARGIN_SECONDS = 60;

/** Seconds since the epoch at which a JWT expires, or null when it cannot be read. */
function tokenExpiry(token: string): number | null {
  try {
    const payload = token.split(".")[1];
    if (!payload) return null;
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(payload.length / 4) * 4, "="));
    const exp = (JSON.parse(json) as { exp?: unknown }).exp;
    return typeof exp === "number" ? exp : null;
  } catch {
    return null;
  }
}

class ApiClient {
  private token: string | null = tokenStore.getItem("access_token");
  private refreshToken: string | null = tokenStore.getItem("refresh_token");
  private refreshInFlight: Promise<RefreshResult> | null = null;

  setToken(token: string | null) {
    this.token = token;
    if (token) tokenStore.setItem("access_token", token);
    else {
      tokenStore.removeItem("access_token");
      this.setRefreshToken(null);
    }
  }

  setRefreshToken(token: string | null) {
    this.refreshToken = token;
    if (token) tokenStore.setItem("refresh_token", token);
    else tokenStore.removeItem("refresh_token");
  }

  applyAuthResponse(res: Pick<AuthResponse, "access_token" | "refresh_token">) {
    if (res.access_token) this.setToken(res.access_token);
    if (res.refresh_token) this.setRefreshToken(res.refresh_token);
  }

  getToken() {
    return this.token;
  }

  private errorMessageFromBody(body: unknown, fallback: string): string {
    if (!body || typeof body !== "object" || !("detail" in body)) return fallback;
    const { detail } = body as { detail?: unknown };
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail)) {
      return detail
        .map((item) => (typeof item === "object" && item && "msg" in item ? String(item.msg) : String(item)))
        .join(", ");
    }
    return fallback;
  }

  private async refreshAccess(): Promise<RefreshResult> {
    if (!this.refreshToken) return "refused";
    if (this.refreshInFlight) return this.refreshInFlight;

    this.refreshInFlight = (async (): Promise<RefreshResult> => {
      try {
        const response = await fetch(`${API_URL}/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            refresh_token: this.refreshToken,
            access_token: this.token,
          }),
        });
        if (!response.ok) return SESSION_REFUSED.has(response.status) ? "refused" : "unavailable";
        const data = (await response.json()) as AuthResponse;
        if (!data.access_token) return "refused";
        this.token = data.access_token;
        tokenStore.setItem("access_token", data.access_token);
        if (data.refresh_token) this.setRefreshToken(data.refresh_token);
        return "renewed";
      } catch {
        return "unavailable";
      }
    })();

    try {
      return await this.refreshInFlight;
    } finally {
      this.refreshInFlight = null;
    }
  }

  private async request<T>(path: string, options: RequestInit = {}, skipRefresh = false): Promise<T> {
    const isForm = options.body instanceof FormData;
    const headers: Record<string, string> = {
      ...(isForm ? {} : { "Content-Type": "application/json" }),
      ...(options.headers as Record<string, string>),
    };
    const pathOnly = path.split("?")[0];
    const canRefresh = !skipRefresh && Boolean(this.refreshToken) && !NO_REFRESH_PATHS.has(pathOnly);

    // A member coming back after the access token lapsed would otherwise send every first request, get a 401,
    // refresh, and send it again. Refreshing first (once, shared by all requests) saves that round trip.
    if (canRefresh && this.token) {
      const exp = tokenExpiry(this.token);
      const secondsLeft = exp === null ? Infinity : exp - Date.now() / 1000;
      if (secondsLeft < REFRESH_MARGIN_SECONDS) {
        const result = await this.refreshAccess();
        // Sending an expired token would be answered as if a guest had asked, so say there is no connection instead.
        if (result === "unavailable" && secondsLeft <= 0) throw new ApiError("connection_failed");
      }
    }
    if (this.token) headers.Authorization = `Bearer ${this.token}`;

    const response = await fetchOrOffline(`${API_URL}${path}`, { ...options, headers });

    if (response.status === 401) {
      if (canRefresh) {
        const result = await this.refreshAccess();
        if (result === "renewed") return this.request<T>(path, options, true);
        // The session was not refused, only not renewed yet. The member stays signed in and can try again.
        if (result === "unavailable") throw new ApiError("connection_failed");
      }
      const errorBody = await response.json().catch(() => null);
      const message = this.errorMessageFromBody(errorBody, "Unauthorized");
      // A session that ended goes back to sign-in. A guest browsing without one stays on the page.
      const hadSession = Boolean(this.token || this.refreshToken);
      this.setToken(null);
      if (hadSession && !window.location.pathname.startsWith("/auth")) {
        window.location.href = "/auth";
      }
      throw new ApiError(message, 401);
    }

    if (response.status === 429) {
      await response.json().catch(() => null);
      throw new ApiError("Too many requests. Please try again later.", 429);
    }

    if (!response.ok) {
      const error = await response.json().catch(() => ({ detail: "Request failed" }));
      throw new ApiError(this.errorMessageFromBody(error, "Request failed"), response.status);
    }

    if (response.status === 204) return {} as T;
    return response.json();
  }

  register(data: {
    email: string;
    username: string;
    full_name: string;
    password: string;
    captcha_token?: string;
  }) {
    return this.request<AuthResponse>("/auth/register", { method: "POST", body: JSON.stringify(data) });
  }

  confirmSignUp(data: { email: string; code: string; password: string }) {
    return this.request<AuthResponse>("/auth/confirm", { method: "POST", body: JSON.stringify(data) });
  }

  resendConfirmation(email: string) {
    return this.request<{ message: string }>("/auth/resend-confirmation", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  }

  login(data: { email: string; password: string; captcha_token?: string }) {
    return this.request<AuthResponse>("/auth/login", { method: "POST", body: JSON.stringify(data) });
  }

  checkUsername(username: string, email?: string) {
    const q = encodeURIComponent(username.trim());
    const byEmail = email ? `&email=${encodeURIComponent(email)}` : "";
    return this.request<UsernameCheckResult>(`/auth/check-username?username=${q}${byEmail}`);
  }

  getOAuthConfig() {
    return this.request<OAuthConfig>("/auth/oauth/config");
  }

  completeGoogleSignup(data: {
    access_token: string;
    id_token: string;
    refresh_token?: string | null;
    expires_in?: number | null;
    username: string;
    full_name?: string;
    accept_terms: boolean;
  }) {
    return this.request<AuthResponse>("/auth/google/complete", { method: "POST", body: JSON.stringify(data) });
  }

  connectSignIn(data: { access_token: string; id_token: string }) {
    return this.request<{ connected: boolean }>("/auth/oauth/connect", { method: "POST", body: JSON.stringify(data) });
  }

  /** The website, in the iPhone app's sign-in sheet: a one-time code for the session of this tab. */
  createAppSignInCode(challenge: string) {
    return this.request<{ code: string }>("/auth/app/code", {
      method: "POST",
      body: JSON.stringify({ challenge, refresh_token: this.refreshToken }),
    });
  }

  /** The iPhone app: this phone may receive pushes for the signed-in member (backend: app/services/push.py). */
  registerPushDevice(token: string) {
    return this.request<{ registered: boolean }>("/users/me/push-devices", {
      method: "PUT",
      body: JSON.stringify({ token, platform: "ios" }),
    });
  }

  /** Signing out of the app: this phone stops receiving the member's pushes. */
  removePushDevice(token: string) {
    return this.request<{ removed: boolean }>(`/users/me/push-devices/${encodeURIComponent(token)}`, { method: "DELETE" });
  }

  /** The iPhone app: the code back into a session. */
  exchangeAppSignInCode(data: { code: string; verifier: string }) {
    return this.request<AuthResponse>("/auth/app/exchange", { method: "POST", body: JSON.stringify(data) });
  }

  accountSetup(data: { username: string; accept_terms: boolean }) {
    return this.request<User>("/auth/account-setup", { method: "POST", body: JSON.stringify(data) });
  }

  oauthCallback(data: { code: string; redirect_uri: string }) {
    return this.request<AuthResponse>("/auth/oauth/callback", { method: "POST", body: JSON.stringify(data) });
  }

  async logoutSession() {
    const refreshToken = this.refreshToken;
    try {
      if (refreshToken) {
        await fetch(`${API_URL}/auth/logout`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: refreshToken }),
        });
      }
    } finally {
      this.setToken(null);
    }
  }

  me() {
    return this.request<User>("/auth/me");
  }

  forgotPassword(email: string) {
    return this.request<{ message: string }>("/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  }

  resetPassword(data: { email: string; code: string; new_password: string }) {
    return this.request<{ message: string }>("/auth/reset-password", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  getPosts(opts?: string | { hashtag?: string; userId?: string; vehicleId?: string; skip?: number; limit?: number }) {
    const params = new URLSearchParams();
    if (typeof opts === "string") {
      params.set("hashtag", opts);
    } else if (opts) {
      if (opts.hashtag) params.set("hashtag", opts.hashtag);
      if (opts.userId) params.set("user_id", opts.userId);
      if (opts.vehicleId) params.set("vehicle_id", opts.vehicleId);
      if (opts.skip != null) params.set("skip", String(opts.skip));
      if (opts.limit != null) params.set("limit", String(opts.limit));
    }
    const q = params.toString() ? `?${params}` : "";
    return this.request<Post[]>(`/posts${q}`);
  }

  getPost(postId: string) {
    return this.request<Post>(`/posts/${postId}`);
  }

  getSavedPosts() {
    return this.request<Post[]>("/posts/saved");
  }

  createPost(data: {
    content?: string;
    image_urls?: string[];
    video_urls?: string[];
    location?: string;
    vehicle_id?: string;
    hashtags?: string[];
  }, postId?: string) {
    const headers = import.meta.env.DEV && sessionStorage.getItem("mockScanDecisions")
      ? { "X-Motorclub-Mock-Decisions": sessionStorage.getItem("mockScanDecisions") || "" }
      : undefined;
    const path = postId ? `/posts/${postId}/publication` : "/posts";
    const method = postId ? "PUT" : "POST";
    return this.request<Post>(path, { method, body: JSON.stringify(data), headers });
  }

  appealPost(postId: string, note?: string) {
    return this.request<{ id: string; status: string; duplicate: boolean }>(`/posts/${postId}/appeal`, {
      method: "POST",
      body: JSON.stringify({ note }),
    });
  }

  toggleSave(postId: string) {
    return this.request<{ saved: boolean }>(`/posts/${postId}/save`, { method: "POST" });
  }

  uploadMedia(file: File, purpose: MediaPurpose, onProgress?: (percent: number) => void) {
    return uploadMediaImpl(file, purpose, {
      request: this.request.bind(this),
      getToken: () => this.getToken(),
    }, onProgress);
  }

  uploadMediaFiles(files: File[], purpose: MediaPurpose) {
    return uploadMediaFilesImpl(files, purpose, {
      request: this.request.bind(this),
      getToken: () => this.getToken(),
    });
  }

  /** @deprecated Use uploadMedia / uploadMediaFiles instead */
  uploadFiles(files: File[]) {
    const form = new FormData();
    files.forEach((f) => form.append("files", f));
    return this.request<{ files: Array<{ url: string; type: string }> }>("/uploads/multiple", {
      method: "POST",
      body: form,
    });
  }

  /** @deprecated Use uploadMedia instead */
  uploadFile(file: File) {
    const form = new FormData();
    form.append("file", file);
    return this.request<{ url: string; type: string }>("/uploads", { method: "POST", body: form });
  }

  // Garage
  getMyGarage() {
    return this.request<Vehicle[]>("/garage/my");
  }

  getUserGarage(userId: string) {
    return this.request<Vehicle[]>(`/garage/user/${userId}`);
  }

  getVehicle(vehicleId: string) {
    return this.request<Vehicle>(`/garage/${vehicleId}`);
  }

  getVehiclePosts(vehicleId: string) {
    return this.request<Post[]>(`/garage/${vehicleId}/posts`);
  }

  getSimilarVehicles(vehicleId: string) {
    return this.request<Vehicle[]>(`/garage/${vehicleId}/similar`);
  }

  followVehicle(vehicleId: string) {
    return this.request<{ following: boolean; follower_count: number }>(`/garage/${vehicleId}/follow`, {
      method: "POST",
    });
  }

  unfollowVehicle(vehicleId: string) {
    return this.request<{ following: boolean; follower_count: number }>(`/garage/${vehicleId}/follow`, {
      method: "DELETE",
    });
  }

  searchVehicles(q: string) {
    return this.request<Vehicle[]>(`/garage/search?q=${encodeURIComponent(q)}`);
  }

  createVehicle(data: Partial<Vehicle> & { plate?: string; save_plate?: boolean }) {
    return this.request<Vehicle>("/garage", { method: "POST", body: JSON.stringify(data) });
  }

  deleteVehicle(id: string) {
    return this.request<{ deleted: boolean }>(`/garage/${id}`, { method: "DELETE" });
  }

  updateVehicle(id: string, data: Partial<Vehicle>) {
    return this.request<Vehicle>(`/garage/${id}`, { method: "PATCH", body: JSON.stringify(data) });
  }

  getVehicleCatalogMakes() {
    return this.request<VehicleCatalogMake[]>("/vehicle-catalog/makes");
  }

  getVehicleCatalogModels(makeId: string) {
    return this.request<VehicleCatalogModel[]>(`/vehicle-catalog/makes/${makeId}/models`);
  }

  getVehiclePassport(vehicleId: string) {
    return this.request<VehiclePassport>(`/garage/${vehicleId}/passport`);
  }

  /** Keep the plate (encrypted) for the passport; the server reads the test date and open recalls right away. */
  setVehiclePlate(vehicleId: string, plate: string) {
    return this.request<VehiclePassport>(`/garage/${vehicleId}/plate`, {
      method: "PUT",
      body: JSON.stringify({ plate, consent: true }),
    });
  }

  removeVehiclePlate(vehicleId: string) {
    return this.request<VehiclePassport>(`/garage/${vehicleId}/plate`, { method: "DELETE" });
  }

  updateVehicleDates(
    vehicleId: string,
    dates: Partial<Pick<VehiclePassport, "license_valid_until" | "insurance_mandatory_until" | "insurance_comprehensive_until">>,
  ) {
    return this.request<VehiclePassport>(`/garage/${vehicleId}/dates`, { method: "PATCH", body: JSON.stringify(dates) });
  }

  getVehicleDocuments(vehicleId: string) {
    return this.request<VehicleDocument[]>(`/garage/${vehicleId}/documents`);
  }

  /** A private document: the file goes straight to private storage, then the server checks it arrived. */
  async uploadVehicleDocument(vehicleId: string, file: File, kind: VehicleDocumentKind, title: string) {
    const created = await this.request<{ document: VehicleDocument; upload_url: string; headers: Record<string, string> }>(
      `/garage/${vehicleId}/documents`,
      {
        method: "POST",
        body: JSON.stringify({ kind, title: title.trim() || null, content_type: file.type, size_bytes: file.size, filename: file.name }),
      },
    );
    const target = created.upload_url.startsWith("/") ? `${API_ORIGIN}${created.upload_url}` : created.upload_url;
    const uploaded = await fetchOrOffline(target, { method: "PUT", headers: created.headers, body: file });
    if (!uploaded.ok) throw new ApiError("document_upload_failed", uploaded.status);
    return this.request<VehicleDocument>(`/garage/${vehicleId}/documents/${created.document.id}/complete`, { method: "POST" });
  }

  async vehicleDocumentUrl(vehicleId: string, documentId: string) {
    const { url } = await this.request<{ url: string }>(`/garage/${vehicleId}/documents/${documentId}/url`);
    return url.startsWith("/") ? `${API_ORIGIN}${url}` : url;
  }

  deleteVehicleDocument(vehicleId: string, documentId: string) {
    return this.request<{ deleted: boolean }>(`/garage/${vehicleId}/documents/${documentId}`, { method: "DELETE" });
  }

  unsubscribeVehicleReminders(token: string) {
    return this.request<{ unsubscribed: boolean }>("/reminders/unsubscribe", {
      method: "POST",
      body: JSON.stringify({ token }),
    });
  }

  /** Vehicle details from the Ministry of Transport registry (for the add-vehicle form). */
  lookupVehiclePlate(plate: string) {
    return this.request<VehiclePlateLookup>(`/vehicle-catalog/plate/${encodeURIComponent(plate)}`);
  }

  getVehicleCatalogVariants(makeId: string, modelId: string) {
    return this.request<VehicleCatalogVariant[]>(
      `/vehicle-catalog/makes/${makeId}/models/${modelId}/variants`
    );
  }

  // Notifications
  getNotifications() {
    return this.request<Notification[]>("/notifications");
  }

  getUnreadCount() {
    return this.request<{ count: number }>("/notifications/unread-count");
  }

  markAllNotificationsRead() {
    return this.request<{ ok: boolean }>("/notifications/read-all", { method: "POST" });
  }

  // Stories
  getStories() {
    return this.request<Story[]>("/stories");
  }

  createStory(data: { media_url: string; media_type?: string; caption?: string }) {
    return this.request<Story>("/stories", { method: "POST", body: JSON.stringify(data) });
  }

  deleteStory(storyId: string) {
    return this.request<{ deleted: boolean }>(`/stories/${storyId}`, { method: "DELETE" });
  }

  // Explore
  explorePosts() {
    return this.request<Array<{ id: string; thumbnail?: string; content?: string; author?: User }>>("/explore/posts");
  }

  trendingHashtags() {
    return this.request<Array<{ tag: string; count: number }>>("/explore/hashtags");
  }

  /** Posts (photo, video or text) and hashtags matching q; the other result groups use their own search calls. */
  exploreSearch(q: string) {
    return this.request<ExploreSearchResult>(`/explore/search?q=${encodeURIComponent(q)}`);
  }

  exploreVehicles() {
    return this.request<ExploreVehicle[]>("/explore/vehicles");
  }

  toggleLike(postId: string) {
    return this.request<{ liked: boolean }>(`/posts/${postId}/like`, { method: "POST" });
  }

  getComments(postId: string) {
    return this.request<Comment[]>(`/posts/${postId}/comments`);
  }

  createComment(postId: string, content: string, parentId?: string | null) {
    return this.request<Comment>(`/posts/${postId}/comments`, {
      method: "POST",
      body: JSON.stringify({ content, parent_id: parentId ?? null }),
    });
  }

  deletePost(postId: string) {
    return this.request<{ deleted: boolean }>(`/posts/${postId}`, { method: "DELETE" });
  }

  deleteComment(postId: string, commentId: string) {
    return this.request<{ deleted: boolean }>(`/posts/${postId}/comments/${commentId}`, { method: "DELETE" });
  }

  searchUsers(q: string, opts?: { accountType?: string }) {
    const params = new URLSearchParams({ q });
    if (opts?.accountType) params.set("account_type", opts.accountType);
    return this.request<User[]>(`/users/search?${params}`);
  }

  getGroups() {
    return this.request<Group[]>("/groups");
  }

  getGroup(groupId: string) {
    return this.request<Group>(`/groups/${groupId}`);
  }

  getGroupMembers(groupId: string) {
    return this.request<Array<{ user_id: string; role: string; joined_at: string; user: User }>>(`/groups/${groupId}/members`);
  }

  createGroup(data: { name: string; description?: string; category?: string; privacy?: "public" | "closed" }) {
    return this.request<Group>("/groups", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  getForums() {
    return this.request<Array<{ id: string; name: string; name_en?: string | null; description?: string | null; description_en?: string | null; icon?: string; topics_count: number }>>("/forums");
  }

  getForumTopics(forumId: string) {
    return this.request<ForumTopic[]>(`/forums/${forumId}/topics`);
  }

  getForumTopic(topicId: string) {
    return this.request<ForumTopic>(`/forums/topics/${topicId}`);
  }

  getTopicReplies(topicId: string) {
    return this.request<ForumReply[]>(`/forums/topics/${topicId}/replies`);
  }

  createTopicReply(topicId: string, content: string) {
    return this.request<ForumReply>(`/forums/topics/${topicId}/replies`, {
      method: "POST",
      body: JSON.stringify({ content }),
    });
  }

  deleteForumTopic(topicId: string) {
    return this.request<{ deleted: boolean }>(`/forums/topics/${topicId}`, { method: "DELETE" });
  }

  deleteForumReply(replyId: string) {
    return this.request<{ deleted: boolean }>(`/forums/replies/${replyId}`, { method: "DELETE" });
  }

  createTopic(forumId: string, title: string, content: string) {
    return this.request<ForumTopic>("/forums/topics", {
      method: "POST",
      body: JSON.stringify({ forum_id: forumId, title, content }),
    });
  }

  joinGroup(groupId: string) {
    return this.request<{ status: string }>(`/groups/${groupId}/join`, { method: "POST" });
  }

  getGroupJoinRequests(groupId: string) {
    return this.request<Array<{ user_id: string; role: string; joined_at: string; user: User }>>(
      `/groups/${groupId}/join-requests`,
    );
  }

  approveGroupJoinRequest(groupId: string, userId: string) {
    return this.request<{ status: string }>(`/groups/${groupId}/join-requests/${userId}/approve`, { method: "POST" });
  }

  rejectGroupJoinRequest(groupId: string, userId: string) {
    return this.request<{ status: string }>(`/groups/${groupId}/join-requests/${userId}/reject`, { method: "POST" });
  }

  leaveGroup(groupId: string) {
    return this.request<{ status: string }>(`/groups/${groupId}/leave`, { method: "POST" });
  }

  deleteGroup(groupId: string) {
    return this.request<{ deleted: boolean }>(`/groups/${groupId}`, { method: "DELETE" });
  }

  removeGroupMember(groupId: string, userId: string) {
    return this.request<{ removed: boolean }>(`/groups/${groupId}/members/${userId}`, { method: "DELETE" });
  }

  updateGroupMemberRole(groupId: string, userId: string, role: "member" | "admin") {
    return this.request<{ user_id: string; role: string }>(`/groups/${groupId}/members/${userId}`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    });
  }

  getGroupMessages(groupId: string) {
    return this.request<GroupMessage[]>(`/groups/${groupId}/messages`);
  }

  sendGroupMessage(groupId: string, content: string) {
    return this.request<GroupMessage>(`/groups/${groupId}/messages`, {
      method: "POST",
      body: JSON.stringify({ content }),
    });
  }

  getConversations() {
    return this.request<ConversationSummary[]>("/messages/conversations");
  }

  startConversation(userId: string) {
    return this.request<ConversationSummary>("/messages/conversations", {
      method: "POST",
      body: JSON.stringify({ user_id: userId }),
    });
  }

  getConversationMessages(conversationId: string) {
    return this.request<DirectMessage[]>(`/messages/conversations/${conversationId}/messages`);
  }

  sendDirectMessage(conversationId: string, content: string) {
    return this.request<DirectMessage>(`/messages/conversations/${conversationId}/messages`, {
      method: "POST",
      body: JSON.stringify({ content }),
    });
  }

  verifyPassword(password: string) {
    return this.request<{ ok: boolean }>("/auth/verify-password", {
      method: "POST",
      body: JSON.stringify({ password }),
    });
  }

  changePassword(currentPassword: string, newPassword: string) {
    return this.request<{ message: string }>("/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
    });
  }

  /** Emails the code that confirms deleting the account; returns the masked address it went to. */
  requestAccountDeletionCode() {
    return this.request<{ sent: boolean; email: string; expires_minutes: number }>("/users/me/deletion-code", { method: "POST" });
  }

  deleteAccount(code: string) {
    return this.request<{ deleted: boolean }>("/users/me", {
      method: "DELETE",
      body: JSON.stringify({ code }),
    });
  }

  requestBusinessUpgrade(data: import("@/lib/businessTypes").BusinessUpgradeFormData) {
    return this.request<import("@/lib/businessTypes").BusinessUpgradeRequest>("/users/me/business-upgrade", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  getMyBusinessUpgrade() {
    return this.request<import("@/lib/businessTypes").BusinessUpgradeRequest | null>("/users/me/business-upgrade");
  }

  listBusinessUpgradeRequests(status = "pending") {
    return this.request<import("@/lib/businessTypes").BusinessUpgradeRequestAdmin[]>(
      `/admin/business-upgrade-requests?status=${encodeURIComponent(status)}`
    );
  }

  approveBusinessUpgrade(requestId: string, adminNotes?: string) {
    return this.request(`/admin/business-upgrade-requests/${requestId}/approve`, {
      method: "POST",
      body: JSON.stringify({ admin_notes: adminNotes ?? null }),
    });
  }

  rejectBusinessUpgrade(requestId: string, rejectionReason: string, adminNotes?: string) {
    return this.request(`/admin/business-upgrade-requests/${requestId}/reject`, {
      method: "POST",
      body: JSON.stringify({ rejection_reason: rejectionReason, admin_notes: adminNotes ?? null }),
    });
  }

  getEvents() {
    return this.request<Array<{
      id: string; creator_id: string; title: string; description?: string; event_type: string;
      location?: string; event_date: string; event_end_date?: string | null;
      max_participants?: number;
      participants_count: number; is_joined: boolean;
    }>>("/events");
  }

  joinEvent(eventId: string) {
    return this.request<{ joined: boolean }>(`/events/${eventId}/join`, { method: "POST" });
  }

  leaveEvent(eventId: string) {
    return this.request<{ joined: boolean }>(`/events/${eventId}/leave`, { method: "POST" });
  }

  deleteEvent(eventId: string) {
    return this.request<{ deleted: boolean }>(`/events/${eventId}`, { method: "DELETE" });
  }

  createEvent(data: {
    title: string;
    description?: string;
    event_type: string;
    location?: string;
    event_date: string;
    event_end_date?: string;
    max_participants?: number;
    image_url?: string;
  }) {
    return this.request<{
      id: string;
      title: string;
      description?: string;
      event_type: string;
      location?: string;
      event_date: string;
      event_end_date?: string | null;
      max_participants?: number;
      participants_count: number;
      is_joined: boolean;
    }>("/events", { method: "POST", body: JSON.stringify(data) });
  }

  getProducts(opts?: {
    category?: string;
    businessId?: string;
    q?: string;
    condition?: string;
    seller?: string;
    minPrice?: number;
    maxPrice?: number;
    sort?: string;
    skip?: number;
    limit?: number;
  }) {
    const params = new URLSearchParams();
    if (opts?.category) params.set("category", opts.category);
    if (opts?.businessId) params.set("business_id", opts.businessId);
    if (opts?.q) params.set("q", opts.q);
    if (opts?.condition) params.set("condition", opts.condition);
    if (opts?.seller) params.set("seller", opts.seller);
    if (opts?.minPrice != null) params.set("min_price", String(opts.minPrice));
    if (opts?.maxPrice != null) params.set("max_price", String(opts.maxPrice));
    if (opts?.sort) params.set("sort", opts.sort);
    if (opts?.skip != null) params.set("skip", String(opts.skip));
    if (opts?.limit != null) params.set("limit", String(opts.limit));
    const q = params.toString() ? `?${params}` : "";
    return this.request<ProductPage>(`/marketplace${q}`);
  }

  getProduct(productId: string) {
    return this.request<Product>(`/marketplace/${productId}`);
  }

  getMyProducts() {
    return this.request<Product[]>("/marketplace/mine");
  }

  getSavedProducts() {
    return this.request<Product[]>("/marketplace/saved");
  }

  saveProduct(productId: string) {
    return this.request<{ saved: boolean }>(`/marketplace/${productId}/save`, { method: "PUT" });
  }

  unsaveProduct(productId: string) {
    return this.request<{ saved: boolean }>(`/marketplace/${productId}/save`, { method: "DELETE" });
  }

  listVehicleForSale(data: { vehicle_id: string; price: number; description?: string | null }) {
    return this.request<Product>("/marketplace/vehicle-listings", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  createProduct(data: Record<string, unknown>) {
    return this.request<Product>("/marketplace", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  deleteProduct(productId: string) {
    return this.request<{ deleted: boolean }>(`/marketplace/${productId}`, { method: "DELETE" });
  }

  mediaAccessUrl(key: string) {
    return this.request<{ url: string }>(`/media/access-url?key=${encodeURIComponent(key)}`);
  }

  keepDraftUploads(keys: string[]) {
    return this.request<{ missing: string[] }>("/media/drafts", { method: "PUT", body: JSON.stringify({ keys }) });
  }

  getVideoMedia(key: string) {
    return this.request<VideoMedia>(`/media/video?key=${encodeURIComponent(key)}`);
  }

  getMyReport(targetType: string, targetId: string) {
    const q = new URLSearchParams({ target_type: targetType, target_id: targetId });
    return this.request<{ reported: boolean; status?: string; created_at?: string; hidden: boolean }>(`/reports/mine?${q}`);
  }

  createReport(data: { target_type: string; target_id: string; reason: string; details?: string; hide_post?: boolean }) {
    return this.request<{ id: string; status: string; duplicate: boolean }>("/reports", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  // Admin console
  getBots() {
    return this.request<BotStatus>("/admin/bots");
  }

  uploadBotImage(file: Blob, name: string) {
    const form = new FormData();
    form.append("file", file, name);
    return this.request<{ file: string; used_by: string[] }>("/admin/bots/images", { method: "POST", body: form });
  }

  uploadBotContent(content: unknown) {
    return this.request<{ bots_created: number; bots: number; queued: number; updated: number }>("/admin/bots/content", {
      method: "PUT",
      body: JSON.stringify(content),
    });
  }

  setBotsEnabled(enabled: boolean) {
    return this.request<{ enabled: boolean }>("/admin/bots", { method: "PATCH", body: JSON.stringify({ enabled }) });
  }

  runBotTick(force: boolean) {
    return this.request<{ skipped?: string; post?: string | null; replies?: string[]; like?: string | null }>(
      "/admin/bots/tick",
      { method: "POST", body: JSON.stringify({ force }) },
    );
  }

  deleteAllBots(confirm: string) {
    return this.request<{ bots: number; items: number; notifications: number }>("/admin/bots", {
      method: "DELETE",
      body: JSON.stringify({ confirm }),
    });
  }

  getProductFeeds() {
    return this.request<{ feeds: ProductFeedStatus[]; sources: Array<{ key: string; label: string }> }>("/admin/feeds");
  }

  connectProductFeed(source: string, username: string) {
    return this.request<ProductFeedStatus>("/admin/feeds", { method: "POST", body: JSON.stringify({ source, username }) });
  }

  setProductFeedEnabled(id: string, enabled: boolean) {
    return this.request<ProductFeedStatus>(`/admin/feeds/${id}`, { method: "PATCH", body: JSON.stringify({ enabled }) });
  }

  syncProductFeed(id: string) {
    return this.request<{ summary: ProductFeedSummary; feed: ProductFeedStatus }>(`/admin/feeds/${id}/sync`, { method: "POST" });
  }

  disconnectProductFeed(id: string, confirm: string) {
    return this.request<{ products: number }>(`/admin/feeds/${id}`, { method: "DELETE", body: JSON.stringify({ confirm }) });
  }

  adminMe() {
    return this.request<{ is_admin: boolean; is_moderator: boolean }>("/admin/me");
  }

  getModerationOverview() {
    return this.request<import("@/lib/adminTypes").AdminOverview>("/admin/overview");
  }

  getReports(opts?: { status?: string; q?: string; skip?: number }) {
    const params = new URLSearchParams();
    if (opts?.status) params.set("status", opts.status);
    if (opts?.q) params.set("q", opts.q);
    if (opts?.skip != null) params.set("skip", String(opts.skip));
    const q = params.toString() ? `?${params}` : "";
    return this.request<{ items: import("@/lib/adminTypes").AdminReportGroup[]; total: number }>(`/admin/reports${q}`);
  }

  /** A reported comment, message, forum topic or reply, or review. */
  adminDeleteContent(targetType: string, targetId: string, reason: string) {
    return this.request<{ deleted: boolean }>(`/admin/content/${targetType}/${targetId}`, { method: "DELETE", body: JSON.stringify({ reason }) });
  }

  updateReport(reportId: string, data: { status: string; reason?: string }) {
    return this.request<{ id: string; status: string }>(`/admin/reports/${reportId}`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  getMediaScans(decision = "needs_review", kind: "image" | "video" | "all" = "all") {
    return this.request<import("@/lib/adminTypes").AdminMediaItem[]>(
      `/admin/media-scans?decision=${encodeURIComponent(decision)}&kind=${kind}`
    );
  }

  reviewMediaScan(scanId: string, decision: "approved" | "rejected", reason: string) {
    return this.request<{ id: string; decision: string }>(`/admin/media-scans/${scanId}`, {
      method: "POST",
      body: JSON.stringify({ decision, reason }),
    });
  }

  retryMediaScans() {
    return this.request<{ updated: number }>("/admin/media-scans-retry", { method: "POST" });
  }

  searchModerationUsers(q: string) {
    return this.request<import("@/lib/adminTypes").AdminUser[]>(`/admin/users?q=${encodeURIComponent(q)}`);
  }

  setUserSuspension(userId: string, days: number | null, reason: string) {
    return this.request<{ id: string; suspended_until: string | null }>(`/admin/users/${userId}/suspension`, {
      method: "POST",
      body: JSON.stringify({ days, reason }),
    });
  }

  setUserRoles(userId: string, roles: { is_moderator?: boolean; is_admin?: boolean }, reason: string) {
    return this.request<import("@/lib/adminTypes").AdminUser>(`/admin/users/${userId}/roles`, {
      method: "POST",
      body: JSON.stringify({ ...roles, reason }),
    });
  }

  setUserVerified(userId: string, verified: boolean, reason: string) {
    return this.request<{ id: string; is_verified: boolean }>(`/admin/users/${userId}/verified`, {
      method: "POST",
      body: JSON.stringify({ verified, reason }),
    });
  }

  adminDeleteUser(userId: string, confirmUsername: string, reason: string) {
    return this.request<{ id: string; deleted: boolean }>(`/admin/users/${userId}`, {
      method: "DELETE",
      body: JSON.stringify({ confirm_username: confirmUsername, reason }),
    });
  }

  getModerationActions(limit = 100) {
    return this.request<import("@/lib/adminTypes").AdminAction[]>(`/admin/actions?limit=${limit}`);
  }

  setPostVisibility(postId: string, hidden: boolean, reason: string) {
    return this.request(`/admin/posts/${postId}/visibility`, { method: "POST", body: JSON.stringify({ hidden, reason }) });
  }

  getAppeals() {
    return this.request<import("@/lib/adminTypes").AdminAppeal[]>("/admin/appeals");
  }

  reviewAppeal(appealId: string, decision: "approved" | "denied", reason: string) {
    return this.request<{ id: string; status: string; moderation_status: string }>(`/admin/appeals/${appealId}`, {
      method: "POST",
      body: JSON.stringify({ decision, reason }),
    });
  }

  setBusinessVisibility(userId: string, hidden: boolean, reason: string) {
    return this.request(`/admin/businesses/${userId}/visibility`, { method: "POST", body: JSON.stringify({ hidden, reason }) });
  }

  adminDeleteVehicle(vehicleId: string, reason: string) {
    return this.request<{ id: string; deleted: boolean }>(`/admin/vehicles/${vehicleId}`, {
      method: "DELETE",
      body: JSON.stringify({ reason }),
    });
  }

  setProductVisibility(productId: string, hidden: boolean, reason: string) {
    return this.request<{ id: string; listing_status: string }>(`/admin/products/${productId}/visibility`, {
      method: "POST",
      body: JSON.stringify({ hidden, reason }),
    });
  }

  updateProduct(productId: string, data: Record<string, unknown>) {
    return this.request<Product>(`/marketplace/${productId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  getBusinesses(opts?: { businessType?: string; q?: string }) {
    const params = new URLSearchParams();
    if (opts?.businessType) params.set("business_type", opts.businessType);
    if (opts?.q) params.set("q", opts.q);
    const q = params.toString() ? `?${params}` : "";
    return this.request<import("@/lib/businessProfile").BusinessPublic[]>(`/businesses${q}`);
  }

  getServices(opts?: { businessType?: string; q?: string }) {
    const params = new URLSearchParams();
    if (opts?.businessType) params.set("business_type", opts.businessType);
    if (opts?.q) params.set("q", opts.q);
    const q = params.toString() ? `?${params}` : "";
    return this.request<import("@/lib/businessProfile").BusinessPublic[]>(`/services${q}`);
  }

  getService(userId: string) {
    return this.request<import("@/lib/businessProfile").BusinessPublic>(`/services/${userId}`);
  }

  getWorkshops(opts?: { specialty?: string; q?: string }) {
    const params = new URLSearchParams();
    if (opts?.specialty) params.set("business_type", opts.specialty);
    if (opts?.q) params.set("q", opts.q);
    const q = params.toString() ? `?${params}` : "";
    return this.request<import("@/lib/businessProfile").BusinessPublic[]>(`/workshops${q}`);
  }

  getWorkshop(userId: string) {
    return this.request<import("@/lib/businessProfile").BusinessPublic>(`/workshops/${userId}`);
  }

  getBusiness(userId: string) {
    return this.request<import("@/lib/businessProfile").BusinessPublic>(`/business/${userId}`);
  }

  getBusinessServices(userId: string) {
    return this.request<import("@/lib/businessProfile").BusinessService[]>(`/business/${userId}/services`);
  }

  getBusinessWorks(userId: string) {
    return this.request<BusinessTaggedWork[]>(`/business/${userId}/works`);
  }

  getMyBusinessServices() {
    return this.request<import("@/lib/businessProfile").BusinessService[]>("/business/me/services");
  }

  createBusinessService(data: {
    name: string;
    description?: string;
    price_from?: number;
    duration_minutes?: number;
    sort_order?: number;
    is_active?: boolean;
  }) {
    return this.request<import("@/lib/businessProfile").BusinessService>("/business/me/services", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  updateBusinessService(
    serviceId: string,
    data: {
      name?: string;
      description?: string;
      price_from?: number;
      duration_minutes?: number;
      sort_order?: number;
      is_active?: boolean;
    }
  ) {
    return this.request<import("@/lib/businessProfile").BusinessService>(`/business/me/services/${serviceId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  }

  deleteBusinessService(serviceId: string) {
    return this.request<{ deleted: boolean }>(`/business/me/services/${serviceId}`, { method: "DELETE" });
  }

  getBusinessReviews(userId: string) {
    return this.request<import("@/lib/businessProfile").BusinessReview[]>(`/business/${userId}/reviews`);
  }

  createBusinessReview(userId: string, data: { rating: number; text?: string }) {
    return this.request<import("@/lib/businessProfile").BusinessReview>(`/business/${userId}/reviews`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  }

  recordBusinessEvent(userId: string, eventType: string) {
    return this.request<{ ok: boolean }>(`/business/${userId}/events`, {
      method: "POST",
      body: JSON.stringify({ event_type: eventType }),
    });
  }

  getBusinessAnalytics() {
    return this.request<import("@/lib/businessProfile").BusinessAnalytics>("/business/me/analytics");
  }

  updateProfile(data: {
    full_name?: string;
    bio?: string | null;
    username?: string;
    profile_picture_url?: string;
    cover_image_url?: string;
    business_type?: string;
    business_types?: string[];
    business_entity?: string;
    business_description?: string;
    business_phone?: string;
    business_address?: string;
    business_website?: string;
    business_registration_id?: string;
    business_hours?: import("@/lib/businessProfile").BusinessHours;
    gallery_urls?: string[];
    certifications?: string[];
    service_area?: { cities?: string[]; radius_km?: number };
  }) {
    return this.request<User>("/users/me", { method: "PATCH", body: JSON.stringify(data) });
  }

  getSettings() {
    return this.request<{
      profile_public: boolean;
      show_posts: boolean;
      show_groups: boolean;
      theme: string;
      language: string;
      post_notifications: boolean;
      comment_notifications: boolean;
      event_notifications: boolean;
      email_notifications: boolean;
      push_messages?: boolean;
      push_comments?: boolean;
      push_follows?: boolean;
      push_vehicle_reminders?: boolean;
      vehicle_reminder_emails: boolean;
    }>("/users/me/settings");
  }

  updateSettings(data: Record<string, unknown>) {
    return this.request("/users/me/settings", { method: "PATCH", body: JSON.stringify(data) });
  }

  getUser(userId: string) {
    return this.request<User>(`/users/${userId}`);
  }

  getUserPosts(userId: string) {
    return this.request<UserPost[]>(`/users/${userId}/posts`);
  }

  followUser(userId: string) {
    return this.request<FollowStatus>(`/users/${userId}/follow`, { method: "POST" });
  }

  getBlockedUsers() {
    return this.request<User[]>("/users/me/blocks");
  }

  blockUser(userId: string) {
    return this.request<{ blocked: boolean }>(`/users/${userId}/block`, { method: "PUT" });
  }

  unblockUser(userId: string) {
    return this.request<{ blocked: boolean }>(`/users/${userId}/block`, { method: "DELETE" });
  }

  getFollowStatus(userId: string) {
    return this.request<FollowStatus>(`/users/${userId}/follow/status`);
  }

  getFollowRequests() {
    return this.request<FollowRequest[]>("/users/me/follow-requests");
  }

  approveFollowRequest(followerId: string) {
    return this.request<{ status: string }>(`/users/me/follow-requests/${followerId}/approve`, { method: "POST" });
  }

  rejectFollowRequest(followerId: string) {
    return this.request<{ status: string }>(`/users/me/follow-requests/${followerId}/reject`, { method: "POST" });
  }

  getFollowersCount(userId: string) {
    return this.request<{ count: number }>(`/users/${userId}/followers/count`);
  }

  /** Posts the viewer can open on this profile. */
  getPostsCount(userId: string) {
    return this.request<{ count: number }>(`/users/${userId}/posts/count`);
  }

  getFollowingCount(userId: string) {
    return this.request<{ count: number }>(`/users/${userId}/following/count`);
  }

  getFollowers(userId: string) {
    return this.request<User[]>(`/users/${userId}/followers`);
  }

  getFollowing(userId: string) {
    return this.request<User[]>(`/users/${userId}/following`);
  }
}

export const api = new ApiClient();
export type { BusinessUpgradeFormData, BusinessUpgradeRequest, BusinessUpgradeRequestAdmin } from "@/lib/businessTypes";
