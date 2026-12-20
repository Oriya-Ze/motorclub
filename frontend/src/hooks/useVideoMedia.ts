import { useQueries } from "@tanstack/react-query";
import { useMemo } from "react";
import { api, ApiError, type VideoMedia } from "@/lib/api";
import { isProcessing } from "@/lib/postMedia";

interface VideoRef {
  sourceKey: string;
  video?: VideoMedia | null;
}

const OFTEN_MS = 3000;
const SELDOM_MS = 10_000;
const OFTEN_TIMES = 20;

/**
 * The current state of each video. A video shows only once it is processed, so one that came back as still
 * processing is asked about until it is ready or failed: a short one takes seconds, a long one minutes.
 */
export function useVideoMediaList(videos: VideoRef[]): (VideoMedia | null | undefined)[] {
  const states = useQueries({
    queries: videos.map(({ sourceKey, video }) => ({
      queryKey: ["video-media", sourceKey],
      queryFn: () => api.getVideoMedia(sourceKey),
      enabled: isProcessing(video),
      staleTime: (query: { state: { data?: VideoMedia } }) => (query.state.data && !isProcessing(query.state.data) ? Infinity : 0),
      retry: false,
      refetchInterval: (query: { state: { data?: VideoMedia; error: unknown; dataUpdateCount: number } }) => {
        const { data, error, dataUpdateCount } = query.state;
        if (data && !isProcessing(data)) return false;
        // The video was deleted meanwhile.
        if (error instanceof ApiError && error.status === 404) return false;
        return dataUpdateCount < OFTEN_TIMES ? OFTEN_MS : SELDOM_MS;
      },
    })),
  });
  return videos.map(({ video }, index) => (isProcessing(video) ? states[index]?.data ?? video : video));
}

export function useVideoMedia(sourceKey: string, video?: VideoMedia | null): VideoMedia | null | undefined {
  const refs = useMemo(() => [{ sourceKey, video }], [sourceKey, video]);
  return useVideoMediaList(refs)[0];
}
