import { EyeOff, Heart, MessageCircle, Play } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import StoredImage from "@/components/StoredImage";
import type { Post } from "@/lib/api";
import { videoPosterKey } from "@/lib/mediaVariants";
import { pickStoredImageUrl } from "@/lib/postMedia";

/** The first picture of a post for a grid tile: an image's thumbnail, or a video's poster. */
function tileImage(post: Post): { source: string; preferred: string | null; video: boolean } | null {
  const image = post.image_urls?.find(Boolean);
  if (image) return { source: image, preferred: pickStoredImageUrl(image, post.image_media, "feed"), video: false };
  const video = post.video_urls?.find(Boolean);
  if (!video) return null;
  const media = post.video_media?.find((item) => item.source_key === video);
  const poster = media?.thumb_key ?? media?.poster_key ?? videoPosterKey(video);
  return poster ? { source: poster, preferred: poster, video: true } : null;
}

/** A profile's posts as a three-column grid, as in the design. Each tile opens the post. */
export default function ProfilePostGrid({ posts }: { posts: Post[] }) {
  const { t } = useTranslation();
  return (
    <ul className="grid grid-cols-3 gap-1.5">
      {posts.map((post) => {
        const image = tileImage(post);
        const pending = post.moderation_status && !["approved", "published", "unscanned"].includes(post.moderation_status);
        const label = post.content?.trim() || t("profile.posts");
        return (
          <li key={post.id}>
            <Link
              to={`/posts/${post.id}`}
              aria-label={label.slice(0, 80)}
              className="glass-card group relative block aspect-square overflow-hidden rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {image ? (
                <StoredImage
                  sourceKey={image.source}
                  preferredKey={image.preferred}
                  fit="cover"
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
              ) : (
                <p className="user-text line-clamp-5 p-2.5 text-[12px] leading-snug text-foreground/90">{post.content}</p>
              )}
              {image?.video && (
                <span className="absolute top-1.5 end-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white" aria-hidden>
                  <Play className="h-3 w-3 fill-white" />
                </span>
              )}
              {pending && (
                <span className="absolute top-1.5 start-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white" title={t("profile.notPublished")}>
                  <EyeOff className="h-3.5 w-3.5" aria-hidden />
                </span>
              )}
              <span className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/70 to-transparent px-2 pb-1.5 pt-4 text-[11px] font-bold text-white" aria-hidden>
                <span className="inline-flex items-center gap-0.5"><Heart className="h-3 w-3" />{post.likes_count}</span>
                <span className="inline-flex items-center gap-0.5"><MessageCircle className="h-3 w-3" />{post.comments_count}</span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
