import { useQuery } from '@tanstack/react-query';
import type { UrlPreview, WizardClient } from '@wizardchat/core';

export function useLinkPreview(
  client: WizardClient | null,
  url: string | null
): { data: UrlPreview | null | undefined; isLoading: boolean } {
  const enabled = !!client && !!url;
  const { data, isLoading } = useQuery<UrlPreview | null>({
    queryKey: ['linkPreview', url],
    queryFn: async () => {
      try {
        return await client!.urlPreview(url!);
      } catch {
        return null;
      }
    },
    enabled,
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    retry: false,
  });
  return { data: enabled ? data : undefined, isLoading: enabled && isLoading };
}
