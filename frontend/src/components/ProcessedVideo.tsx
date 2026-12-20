import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useVideoMedia } from "@/hooks/useVideoMedia";
import type { VideoMedia } from "@/lib/api";
import { mediaUrl } from "@/lib/media";
import { isProcessing, pickVideoPlaybackUrl } from "@/lib/postMedia";
import { cn } from "@/lib/utils";

/** What stands in for a video that is being processed, or that could not be. */
export function VideoNotice({ processing, className }: { processing: boolean; className?: string }) {
  const { t } = useTranslation();
  return (
    <div
      className={cn("flex min-h-[200px] w-full flex-col items-center justify-center gap-2 bg-black px-4 text-center text-sm text-white", className)}
      role="status"
    >
      {processing ? <Loader2 className="h-8 w-8 animate-spin motion-reduce:animate-none" aria-hidden /> : null}
      {t(processing ? "videoProcessing" : "videoProcessingFailed")}
    </div>
  );
}

interface ProcessedVideoProps {
  /** The stored key of the upload. */
  sourceKey: string;
  video?: VideoMedia | null;
  autoPlay?: boolean;
  className?: string;
}

/** A video with its controls, shown once it is processed. Until then a notice, which turns into the video by itself. */
export default function ProcessedVideo({ sourceKey, video, autoPlay, className }: ProcessedVideoProps) {
  const current = useVideoMedia(sourceKey, video);
  const src = pickVideoPlaybackUrl({ type: "video", url: sourceKey, video: current }, "detail");
  if (!src) return <VideoNotice processing={isProcessing(current)} className={className} />;
  return (
    <video
      src={mediaUrl(src)}
      poster={current?.poster_key ? mediaUrl(current.poster_key) : undefined}
      controls
      autoPlay={autoPlay}
      playsInline
      preload="metadata"
      className={className}
    />
  );
}
