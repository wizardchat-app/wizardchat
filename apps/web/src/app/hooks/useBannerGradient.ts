import { useQuery } from '@tanstack/react-query';
import type { WizardClient } from '@wizardchat/core';
import { getInitialAndHue } from '@/app/components/Avatar';

export function useBannerGradient(
  client: WizardClient | null | undefined,
  avatarMxc: string | null | undefined,
  displayName: string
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

  const { hue } = getInitialAndHue(displayName || '?');
  return `linear-gradient(135deg, hsl(${hue}, 60%, 38%), hsl(${hue}, 45%, 55%))`;
}
