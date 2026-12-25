import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Reaction, WizardClient } from '@wizardchat/core';
import { Tooltip } from '@/app/components/Tooltip';
import { ReactionKey } from '@/app/features/timeline/message/ReactionKey';
import { useNearViewport } from '@/app/features/timeline/message/nearViewport';
import { useToast } from '@/app/hooks/useToast';
import { getErrorMessage } from '@/util/error';
import * as timelineCss from '@/app/features/timeline/Timeline.css';
import * as css from './ThreadListPanel.css';

const MAX_SHOWN = 4;

function withOwn(reactions: Reaction[], key: string, on: boolean, myId: string): Reaction[] {
  return reactions
    .map((r) => {
      if (r.key !== key || r.mine === on) return r;
      const others = r.senders.filter((sender) => sender !== myId);
      const senders = on ? [...others, myId] : others;
      return { ...r, mine: on, senders, count: senders.length };
    })
    .filter((r) => r.count > 0);
}

interface ThreadReactionsProps {
  client: WizardClient;
  roomId: string;
  rootEventId: string;
  canReact: boolean;
  nameOf: (userId: string) => string;
}

export function ThreadReactions({
  client,
  roomId,
  rootEventId,
  canReact,
  nameOf,
}: ThreadReactionsProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const ref = useRef<HTMLDivElement>(null);
  const near = useNearViewport(ref, true);
  const pendingRef = useRef(new Set<string>());
  const queryKey = ['messageReactions', roomId, rootEventId];
  const { data: reactions = [] } = useQuery({
    queryKey,
    queryFn: () => client.messageReactions(roomId, rootEventId),
    enabled: near,
    staleTime: 0,
    retry: false,
  });

  const toggle = async ({ key, mine }: Reaction) => {
    if (pendingRef.current.has(key)) return;
    pendingRef.current.add(key);
    try {
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<Reaction[]>(
        queryKey,
        (current) => current && withOwn(current, key, !mine, client.userId() ?? '')
      );
      await client.setMessageReaction(roomId, rootEventId, key, !mine);
    } catch (err) {
      toast.error(t('common.error', { error: getErrorMessage(err) }));
      void queryClient.invalidateQueries({ queryKey });
    } finally {
      pendingRef.current.delete(key);
    }
  };

  const hidden = reactions.length - MAX_SHOWN;
  const moreLabel = t('timeline.moreReactions', { count: hidden });

  return (
    <div
      ref={ref}
      className={reactions.length > 0 ? css.threadReactions : undefined}
      role={reactions.length > 0 ? 'group' : undefined}
      aria-label={reactions.length > 0 ? t('timeline.reactions') : undefined}
    >
      {reactions.slice(0, MAX_SHOWN).map((r) => (
        <button
          key={r.key}
          type="button"
          className={r.mine ? timelineCss.reactionChipOwn : css.threadReactionChip}
          disabled={!canReact}
          aria-pressed={r.mine}
          aria-label={t('timeline.reactedWith', {
            emoji: r.key,
            names: r.senders.map(nameOf).join(', '),
            count: r.count,
          })}
          onClick={(e) => {
            e.stopPropagation();
            void toggle(r);
          }}
        >
          <span className={timelineCss.reactionChipLabel}>
            <ReactionKey client={client} value={r.key} />
          </span>
          {r.count}
        </button>
      ))}
      {hidden > 0 && (
        <Tooltip content={moreLabel}>
          <span className={css.threadReactionsMore} aria-label={moreLabel}>
            +{hidden}
          </span>
        </Tooltip>
      )}
    </div>
  );
}
