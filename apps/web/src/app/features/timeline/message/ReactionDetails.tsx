import type { WizardClient as MatrixClient } from '@wizardchat/core';
import { Avatar } from '@/app/components/Avatar';
import * as css from '../Timeline.css';

export interface Reactor {
  userId: string;
  name: string;
  avatarUrl: string | null;
}

interface ReactionDetailsProps {
  client: MatrixClient;
  emoji: React.ReactNode | null;
  shortcode: string;
  reactors: Reactor[];
}

export function ReactionDetails({ client, emoji, shortcode, reactors }: ReactionDetailsProps) {
  return (
    <div className={css.reactionDetails}>
      <div className={css.reactionDetailsHeader}>
        {emoji && <span className={css.reactionDetailsEmoji}>{emoji}</span>}
        <span className={css.reactionDetailsShortcode} title={shortcode}>
          {shortcode}
        </span>
      </div>
      <ul className={css.reactionDetailsList}>
        {reactors.map((reactor) => (
          <li key={reactor.userId} className={css.reactionDetailsRow}>
            <Avatar
              name={reactor.name}
              id={reactor.userId}
              mxcUrl={reactor.avatarUrl}
              client={client}
              size="sm"
              placeholder="logo"
            />
            <span className={css.reactionDetailsName} title={reactor.name}>
              {reactor.name}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
