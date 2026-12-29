import {
  ChatsIcon,
  HashStraightIcon,
  SpeakerHighIcon,
  type IconWeight,
} from '@phosphor-icons/react';

interface Props {
  isVoice?: boolean;
  isForum?: boolean;
  size: number;
  weight?: IconWeight;
}

export function RoomTypeIcon({ isVoice, isForum, size, weight = 'bold' }: Props) {
  if (isVoice) return <SpeakerHighIcon size={size} weight="fill" />;
  const Icon = isForum ? ChatsIcon : HashStraightIcon;
  return <Icon size={size} weight={weight} />;
}
