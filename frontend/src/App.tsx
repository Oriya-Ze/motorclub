import { lazy, Suspense, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/lib/api";
import { buildAuthorizeUrl, clearOAuthStart, pendingOAuthStart } from "@/lib/cognitoOAuth";
import Layout from "@/components/Layout";
import ProtectedRoute from "@/components/ProtectedRoute";
import HomePage from "@/pages/HomePage";
import FeedPage from "@/pages/FeedPage";
import { pageLoaders, preloadAllPagesWhenIdle } from "@/lib/pageLoaders";
import { APP_SIGN_IN_DONE_PATH, APP_SIGN_IN_PATH, appSignIn } from "@/lib/appSignIn";
import LogoLoader, { PageLoader } from "@/components/LogoLoader";
import RouteTitle from "@/components/RouteTitle";
import ScrollToTop from "@/components/ScrollToTop";
import { GuestPromptProvider } from "@/components/GuestPrompt";
import { IS_APP } from "@/lib/appShell";

// The iPhone app's pushes. A constant per build, so the website's files never include the plugin.
const AppPush = IS_APP ? lazy(() => import("@/components/AppPush")) : null;
const AppLinks = IS_APP ? lazy(() => import("@/components/AppLinks")) : null;
const AuthPage = lazy(pageLoaders.auth);
const AppSignInStart = lazy(() => pageLoaders.appSignIn().then((m) => ({ default: m.AppSignInStart })));
const AppSignInDone = lazy(() => pageLoaders.appSignIn().then((m) => ({ default: m.AppSignInDone })));
const OAuthCallbackPage = lazy(pageLoaders.oauthCallback);
const AccountSetupPage = lazy(pageLoaders.accountSetup);
const ConnectSignInPage = lazy(pageLoaders.connectSignIn);
const ForgotPasswordPage = lazy(pageLoaders.forgotPassword);
const ResetPasswordPage = lazy(pageLoaders.resetPassword);
const LegalPage = lazy(() => pageLoaders.legal().then((m) => ({ default: m.LegalPage })));
const VehiclePage = lazy(pageLoaders.vehicle);
const StoryViewerPage = lazy(pageLoaders.storyViewer);
const CreateStoryPage = lazy(pageLoaders.createStory);
const ExplorePage = lazy(pageLoaders.explore);
const PostPage = lazy(pageLoaders.post);
const BusinessProfilePage = lazy(pageLoaders.businessProfile);
const NotificationsPage = lazy(pageLoaders.notifications);
const GroupsPage = lazy(pageLoaders.groups);
const GroupDetailPage = lazy(pageLoaders.groupDetail);
const ForumsPage = lazy(pageLoaders.forums);
const ForumTopicsPage = lazy(pageLoaders.forumTopics);
const ForumTopicPage = lazy(pageLoaders.forumTopic);
const MessagesRedirect = lazy(pageLoaders.messages);
const EventsPage = lazy(pageLoaders.events);
const ShopPage = lazy(pageLoaders.shop);
const ProfilePage = lazy(pageLoaders.profile);
const SettingsPage = lazy(pageLoaders.settings);
const DeleteAccountPage = lazy(pageLoaders.deleteAccount);
const UnsubscribeRemindersPage = lazy(() => import("@/pages/UnsubscribeRemindersPage"));

// The admin console is a separate page with its own layout, loaded only when staff open it.
const AdminConsole = lazy(() => import("@/pages/admin/AdminConsole"));

/** A member who joined with Google or Apple finishes setup (username and terms) before anything else; the terms stay readable. */
const SETUP_OPEN_PATHS = ["/auth", "/privacy-policy", "/terms-of-service", "/unsubscribe/vehicle-reminders"];

/** The shop has its own page. Old /marketplace links (notifications, ?product=, ?mine=1, ?create=1) keep working. */
function ShopRedirect() {
  const { search } = useLocation();
  return <Navigate to={`/shop${search}`} replace />;
}

/** The business directory is the shop's second tab. */
function ServicesRedirect() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  params.set("tab", "businesses");
  return <Navigate to={`/shop?${params.toString()}`} replace />;
}

/** Groups, forums and events are reached from Explore's community tab. */
function CommunityRedirect() {
  return <Navigate to="/explore?tab=community" replace />;
}

/** The feed for visitors; a member's feed is the home page. */
function GuestFeedRoute() {
  const { user, loading } = useAuth();
  if (loading) return <PageLoader />;
  return user ? <Navigate to="/" replace /> : <FeedPage />;
}

function AccountSetupGate() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  if (!user?.account_setup_pending) return null;
  if (SETUP_OPEN_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) return null;
  return <Navigate to="/auth/welcome" replace />;
}

/** In the iPhone app's sign-in sheet the site is only for signing in: wherever that ends, the way on is to the app. */
function AppSignInGate() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  if (!appSignIn || !user || user.account_setup_pending) return null;
  if (SETUP_OPEN_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) return null;
  return <Navigate to={APP_SIGN_IN_DONE_PATH} replace />;
}

function WorkshopRedirect() {
  const { userId } = useParams();
  return <Navigate to={userId ? `/services/${userId}` : "/shop?tab=businesses"} replace />;
}

export default function App() {
  // Back from the Cognito sign-out on the way to Google or Apple: carry on there (see loginWithProvider).
  const [oauthStart] = useState(() => pendingOAuthStart());
  useEffect(() => {
    if (!oauthStart) return;
    clearOAuthStart();
    api
      .getOAuthConfig()
      .then((config) => window.location.replace(buildAuthorizeUrl(config, oauthStart)))
      .catch(() => window.location.replace("/auth"));
  }, [oauthStart]);

  useEffect(() => {
    preloadAllPagesWhenIdle();
  }, []);

  if (oauthStart) return <LogoLoader fullScreen />;

  return (
    <BrowserRouter>
      <GuestPromptProvider>
      <Suspense fallback={<LogoLoader fullScreen />}>
      <AccountSetupGate />
      <AppSignInGate />
      {AppPush && <AppPush />}
      {AppLinks && <AppLinks />}
      <RouteTitle />
      <ScrollToTop />
      <Routes>
        <Route path="/auth" element={<AuthPage />} />
        <Route path={APP_SIGN_IN_PATH} element={<AppSignInStart />} />
        <Route path={APP_SIGN_IN_DONE_PATH} element={<AppSignInDone />} />
        <Route path="/auth/callback" element={<OAuthCallbackPage />} />
        <Route path="/auth/welcome" element={<AccountSetupPage />} />
        <Route path="/auth/connect" element={<ConnectSignInPage />} />
        <Route path="/auth/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/auth/reset-password" element={<ResetPasswordPage />} />

        <Route element={<Layout />}>
          <Route index element={<HomePage />} />
          <Route path="/privacy-policy" element={<LegalPage type="privacy" />} />
          <Route path="/terms-of-service" element={<LegalPage type="terms" />} />
          <Route path="/unsubscribe/vehicle-reminders" element={<UnsubscribeRemindersPage />} />
          <Route path="/vehicles/:vehicleId" element={<VehiclePage />} />
          {/* Read-only for visitors without an account, as on Instagram: look around, sign up to take part. */}
          <Route path="feed" element={<GuestFeedRoute />} />
          <Route path="explore" element={<ExplorePage />} />
          <Route path="posts/:postId" element={<PostPage />} />
          <Route path="profile/:userId" element={<ProfilePage />} />
          <Route path="shop" element={<ShopPage />} />
          <Route path="services" element={<ServicesRedirect />} />
          <Route path="services/:userId" element={<BusinessProfilePage />} />
          <Route path="workshops" element={<Navigate to="/shop?tab=businesses" replace />} />
          <Route path="workshops/:userId" element={<WorkshopRedirect />} />
          <Route path="marketplace" element={<ShopRedirect />} />
          <Route path="events" element={<EventsPage />} />
          <Route path="forums" element={<ForumsPage />} />
          <Route path="forums/:forumId" element={<ForumTopicsPage />} />
          <Route path="forums/topic/:topicId" element={<ForumTopicPage />} />

          {/* Members only, under the same layout as the rest: with a layout of their own, going between the two would
              rebuild it and close whatever is open in it, such as the messages panel. */}
          <Route element={<ProtectedRoute />}>
            <Route path="garage" element={<Navigate to="/profile?tab=garage" replace />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="stories/create" element={<CreateStoryPage />} />
            <Route path="community" element={<CommunityRedirect />} />
            <Route path="groups" element={<GroupsPage />} />
            <Route path="groups/:groupId" element={<GroupDetailPage />} />
            <Route path="messages" element={<MessagesRedirect />} />
            <Route path="messages/:conversationId" element={<MessagesRedirect />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="settings/delete-account" element={<DeleteAccountPage />} />
          </Route>
        </Route>

        {/* Their own full-screen pages, outside the site's layout. */}
        <Route element={<ProtectedRoute />}>
          <Route
            path="admin/*"
            element={
              <Suspense fallback={<LogoLoader fullScreen />}>
                <AdminConsole />
              </Suspense>
            }
          />
          <Route path="stories/:storyId" element={<StoryViewerPage />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
      </GuestPromptProvider>
    </BrowserRouter>
  );
}
