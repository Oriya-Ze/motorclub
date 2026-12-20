import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { VideoMedia } from "@/lib/api";
import { mediaUrl } from "@/lib/media";
import { pickVideoPlaybackUrl } from "@/lib/postMedia";
import { cn } from "@/lib/utils";

const CHECK_EVERY_MS = 3000;

interface ProcessedVideoProps {
  sourceKey: string;
  video?: VideoMedia | null;
  /** Loads the record again, to learn whether the processed copies are ready. */
  refresh: () => unknown;
  autoPlay?: boolean;
  className?: string;
}

/**
 * A video that was uploaded a moment ago plays from the uploaded file. Processing then replaces that file with
 * copies every browser can play and deletes it. So the player keeps the file it opened with for as long as it plays,
 * and moves to a processed copy once that file is gone or shows no picture (an iPhone video in a browser that
 * cannot decode it).
 */
export default function ProcessedVideo({ sourceKey, video, refresh, autoPlay, className }: ProcessedVideoProps) {
  const { t } = useTranslation();
  const best = pickVideoPlaybackUrl({ type: "video", url: sourceKey, video }, "detail");
  const [playing, setPlaying] = useState(best);
  const [unplayable, setUnplayable] = useState(false);
  const processing = video?.status === "uploaded" || video?.status === "processing";
  const replaced = unplayable && best !== null && best !== playing;

  useEffect(() => {
    if (!replaced) return;
    setPlaying(best);
    setUnplayable(false);
  }, [replaced, best]);

  // The record may still say "processing" from before, or already be out of date: ask once, then while it processes.
  useEffect(() => {
    if (!unplayable) return;
    refresh();
    const timer = window.setInterval(() => refresh(), CHECK_EVERY_MS);
    // A video that stays unplayable after processing ended is not asked about forever.
    const stop = processing ? undefined : window.setTimeout(() => window.clearInterval(timer), CHECK_EVERY_MS * 3);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(stop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unplayable, processing]);

  if (playing === null || unplayable) {
    return (
      <div className={cn("flex min-h-[160px] flex-col items-center justify-center gap-2 px-4 text-center text-sm text-white", className)} role="status">
        {unplayable && (processing || replaced) ? <Loader2 className="h-8 w-8 animate-spin" aria-hidden /> : null}
        {t(unplayable && (processing || replaced) ? "videoProcessing" : "videoProcessingFailed")}
      </div>
    );
  }

  return (
    <video
      src={mediaUrl(playing)}
      poster={video?.poster_key ? mediaUrl(video.poster_key) : undefined}
      controls
      autoPlay={autoPlay}
      playsInline
      preload="metadata"
      className={className}
      onError={() => setUnplayable(true)}
      onLoadedMetadata={(event) => {
        if (event.currentTarget.videoWidth === 0) setUnplayable(true);
      }}
    />
  );
}
