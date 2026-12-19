import { useInfiniteQuery } from "@tanstack/react-query";
import { Car } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import EmptyState from "@/components/EmptyState";
import FeedSidebar from "@/components/FeedSidebar";
import LoadError from "@/components/LoadError";
import LoadMore from "@/components/LoadMore";
import PostCard from "@/components/PostCard";
import StoriesBar from "@/components/StoriesBar";
import { PostSkeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui/Button";
import { allPosts, feedPosts } from "@/lib/pagedQueries";
import { useAuth } from "@/contexts/AuthContext";

export default function FeedPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const feed = useInfiniteQuery(feedPosts());
  const posts = allPosts(feed.data);

  return (
    <div className="flex flex-col lg:flex-row gap-6 lg:gap-8 justify-center">
      <div className="w-full lg:w-[min(100%,42rem)] space-y-0 pb-2">
        {user ? (
          <>
            <h1 className="sr-only">{t("feed")}</h1>
            <div className="px-4 md:px-0 empty:hidden [&:has(>*)]:pb-3">
              <StoriesBar />
            </div>
          </>
        ) : (
          <h1 className="px-4 md:px-0 pb-3 text-xl font-bold">{t("guest.feedTitle")}</h1>
        )}

        {feed.isPending ? (
          <>
            <PostSkeleton variant="feed" />
            <PostSkeleton variant="feed" />
          </>
        ) : feed.isError && posts.length === 0 ? (
          <LoadError onRetry={() => void feed.refetch()} />
        ) : posts.length === 0 ? (
          <div className="px-4 md:px-0">
          <EmptyState
            icon={Car}
            title={t("noPostsTitle")}
            description={t("noPostsDesc")}
            action={user ? (
              <div className="flex flex-col sm:flex-row gap-2 justify-center pt-2">
                <Button onClick={() => navigate("/", { state: { openCreatePost: true } })}>
                  {t("emptyFeedCtaPost")}
                </Button>
                <Button variant="outline" onClick={() => navigate("/profile?tab=garage")}>
                  {t("emptyFeedCtaGarage")}
                </Button>
              </div>
            ) : undefined}
          />
          </div>
        ) : (
          <>
            {posts.map((post) => (
              <PostCard key={post.id} post={post} variant="feed" />
            ))}
            <LoadMore list={feed} />
          </>
        )}
      </div>
      <FeedSidebar />
    </div>
  );
}
