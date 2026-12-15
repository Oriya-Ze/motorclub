import { lazy, Suspense, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/lib/api";
import { buildGoogleAuthorizeUrl, clearGoogleStart, pendingGoogleStart } from "@/lib/cognitoOAuth";
import Layout from "@/components/Layout";
import ProtectedRoute from "@/components/ProtectedRoute";
import HomePage from "@/pages/HomePage";
import FeedPage from "@/pages/FeedPage";
import { pageLoaders, preloadAllPagesWhenIdle } from "@/lib/pageLoaders";
import LogoLoader from "@/components/LogoLoader";
import { GuestPromptProvider } from "@/components/GuestPrompt";

const AuthPage = lazy(pageLoaders.auth);
const OAuthCallbackPage = lazy(pageLoaders.oauthCallback);
const AccountSetupPage = lazy(pageLoaders.accountSetup);
const ForgotPasswordPage = lazy(pageLoaders.forgotPassword);
const ResetPasswordPage = lazy(pageLoaders.resetPassword);
const LegalPage = lazy(() => pageLoaders.legal().then((m) => ({ default: m.LegalPage })));
const VehiclePage = lazy(pageLoaders.vehicle);
const StoryViewerPage = lazy(pageLoaders.storyViewer);
const CreateStoryPage = lazy(pageLoaders.createStory);
const ExplorePage = lazy(pageLoaders.explore);
const PostPage = lazy(pageLoaders.post);
const BusinessProfilePage = lazy(pageLoaders.businessProfile);
const GaragePage = lazy(pageLoaders.garage);
const NotificationsPage = lazy(pageLoaders.notifications);
const CommunityPage = lazy(pageLoaders.community);
const GroupsPage = lazy(pageLoaders.groups);
const GroupDetailPage = lazy(pageLoaders.groupDetail);
const ForumsPage = lazy(pageLoaders.forums);
const ForumTopicsPage = lazy(pageLoaders.forumTopics);
const ForumTopicPage = lazy(pageLoaders.forumTopic);
const MessagesRedirect = lazy(pageLoaders.messages);
const EventsPage = lazy(pageLoaders.events);
const ServicesPage = lazy(pageLoaders.services);
const ProfilePage = lazy(pageLoaders.profile);
const SettingsPage = lazy(pageLoaders.settings);
const DeleteAccountPage = lazy(pageLoaders.deleteAccount);
const UnsubscribeRemindersPage = lazy(() => import("@/pages/UnsubscribeRemindersPage"));

// The admin console is a separate page with its own layout, loaded only when staff open it.
const AdminConsole = lazy(() => import("@/pages/admin/AdminConsole"));

/** A member who joined with Google finishes setup (username and terms) before anything else; the terms stay readable. */
const SETUP_OPEN_PATHS = ["/auth", "/privacy-policy", "/terms-of-service", "/unsubscribe/vehicle-reminders"];

/** The shop lives under Explore. Old /marketplace links (notifications, ?product=, ?mine=1, ?create=1) keep working. */
function ShopRedirect() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  params.set("tab", "shop");
  return <Navigate to={`/explore?${params.toString()}`} replace />;
}

/** The feed for visitors; a member's feed is the home page. */
function GuestFeedRoute() {
  const { user, loading } = useAuth();
  if (loading) return <LogoLoader fullScreen />;
  return user ? <Navigate to="/" replace /> : <FeedPage />;
}

function AccountSetupGate() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  if (!user?.account_setup_pending) return null;
  if (SETUP_OPEN_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) return null;
  return <Navigate to="/auth/welcome" replace />;
}

function WorkshopRedirect() {
  const { userId } = useParams();
  return <Navigate to={userId ? `/services/${userId}` : "/services"} replace />;
}

export default function App() {
  // Back from the Cognito sign-out on the way to Google: carry on to Google (see loginWithGoogle).
  const [googleStart] = useState(() => pendingGoogleStart());
  useEffect(() => {
    if (!googleStart) return;
    clearGoogleStart();
    api
      .getOAuthConfig()
      .then((config) => window.location.replace(buildGoogleAuthorizeUrl(config)))
      .catch(() => window.location.replace("/auth"));
  }, [googleStart]);

  useEffect(() => {
    preloadAllPagesWhenIdle();
  }, []);

  if (googleStart) return <LogoLoader fullScreen />;

  return (
    <BrowserRouter>
      <GuestPromptProvider>
      <Suspense fallback={<LogoLoader fullScreen />}>
      <AccountSetupGate />
      <Routes>
        <Route path="/auth" element={<AuthPage />} />
        <Route path="/auth/callback" element={<OAuthCallbackPage />} />
        <Route path="/auth/welcome" element={<AccountSetupPage />} />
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
          <Route path="services" element={<ServicesPage />} />
          <Route path="services/:userId" element={<BusinessProfilePage />} />
          <Route path="workshops" element={<Navigate to="/services" replace />} />
          <Route path="workshops/:userId" element={<WorkshopRedirect />} />
          <Route path="marketplace" element={<ShopRedirect />} />
          <Route path="events" element={<EventsPage />} />
          <Route path="forums" element={<ForumsPage />} />
          <Route path="forums/:forumId" element={<ForumTopicsPage />} />
          <Route path="forums/topic/:topicId" element={<ForumTopicPage />} />
        </Route>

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
          <Route element={<Layout />}>
            <Route path="garage" element={<GaragePage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="stories/create" element={<CreateStoryPage />} />
            <Route path="community" element={<CommunityPage />} />
            <Route path="groups" element={<GroupsPage />} />
            <Route path="groups/:groupId" element={<GroupDetailPage />} />
            <Route path="messages" element={<MessagesRedirect />} />
            <Route path="messages/:conversationId" element={<MessagesRedirect />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="settings/delete-account" element={<DeleteAccountPage />} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
      </GuestPromptProvider>
    </BrowserRouter>
  );
}
