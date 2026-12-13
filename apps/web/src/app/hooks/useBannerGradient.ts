import { useQuery } from '@tanstack/react-query';
import type { WizardClient } from '@wizardchat/core';
import { avatarColor } from '@/app/components/Avatar';

export function useBannerGradient(
  client: WizardClient | null | undefined,
  avatarMxc: string | null | undefined,
  displayName: string,
  id?: string | null
): string {
  const { data: color } = useQuery({
    queryKey: ['avatar-color', avatarMxc],
    queryFn: () => client!.avatarColor(avatarMxc!),
    enabled: !!client && !!avatarMxc,
    staleTime: Infinity,
    gcTime: Infinity,
  });

  if (avatarMxc && color) {
    return `linear-gradient(135deg, color-mix(in srgb, ${color} 55%, #000), color-mix(in srgb, ${color} 80%, #fff))`;
  }

  const fallback = avatarColor(id, displayName);
  return `linear-gradient(135deg, color-mix(in srgb, ${fallback} 85%, #000), color-mix(in srgb, ${fallback} 75%, #fff))`;
}
