import { useQuery } from '@tanstack/react-query';
import { fetchVideoInfo } from './youtube';
import { trackInfo } from './watchTogether';

export function useVideoInfo(videoId: string) {
  return useQuery({
    queryKey: ['youtubeVideoInfo', videoId],
    queryFn: () => fetchVideoInfo(videoId),
    enabled: !!videoId,
    staleTime: Infinity,
    gcTime: 60 * 60_000,
    retry: 1,
  });
}

export function useTrack(videoId: string) {
  const { data } = useVideoInfo(videoId);
  return data ? trackInfo(data.title, data.author) : null;
}
