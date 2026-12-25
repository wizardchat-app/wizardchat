import { useAtomValue } from 'jotai';
import { useRoomField, useRoomSettings } from '@/app/data';
import { mediaVisibilityAtom } from '@/app/store/atoms';
import { joinRuleToAccess } from '@/util/matrix';

export function useMediaCoveredByPreference(roomId: string | null | undefined): boolean {
  const mediaVisibility = useAtomValue(mediaVisibilityAtom);
  const isDirect = useRoomField(roomId, 'isDirect');
  const needsSettings = mediaVisibility === 'private' && isDirect === false;
  const { data: settings } = useRoomSettings(needsSettings ? roomId : null);

  if (mediaVisibility === 'never') return true;
  if (mediaVisibility !== 'private') return false;
  if (isDirect === undefined) return true;
  if (isDirect) return false;
  if (!settings || settings.isSpace) return true;
  return joinRuleToAccess(settings.joinRule) === 'public';
}
