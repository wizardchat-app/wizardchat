import { useRef } from 'react';
import { useSetAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SmileyIcon } from '@phosphor-icons/react';
import type { Reaction, WizardClient } from '@wizardchat/core';
import { Tooltip } from '@/app/components/Tooltip';
import { ReactionKey } from '@/app/features/timeline/message/ReactionKey';
import { useNearViewport } from '@/app/features/timeline/message/nearViewport';
import { emojiPickerAtom } from '@/app/store/atoms';
import { useToast } from '@/app/hooks/useToast';
import { getErrorMessage } from '@/util/error';
import * as timelineCss from '@/app/features/timeline/Timeline.css';
import * as css from './ThreadListPanel.css';

const MAX_SHOWN = 4;

function withOwn(reactions: Reaction[], key: string, on: boolean, myId: string): Reaction[] {
  if (on && !reactions.some((r) => r.key === key)) {
    return [...reactions, { key, count: 1, mine: true, senders: [myId] }];
  }
  return reactions
    .map((r) => {
      if (r.key !== key || r.mine === on) return r;
      const others = r.senders.filter((sender) => sender !== myId);
      const senders = on ? [...others, myId] : others;
      return { ...r, mine: on, senders, count: senders.length };
    })
    .filter((r) => r.count > 0);
}

const queryKeyOf = (roomId: string, rootEventId: string) => [
  'messageReactions',
  roomId,
  rootEventId,
];

export function useThreadReact(client: WizardClient, roomId: string) {
  const { t } = useTranslation();
  const setEmojiPicker = useSetAtom(emojiPickerAtom);
  const toast = useToast();
  const queryClient = useQueryClient();
  const pendingRef = useRef(new Set<string>());

  const toggle = async (rootEventId: string, key: string) => {
    const pending = `${rootEventId}|${key}`;
    if (pendingRef.current.has(pending)) return;
    pendingRef.current.add(pending);
    const queryKey = queryKeyOf(roomId, rootEventId);
    try {
      const current = await queryClient.query({
        queryKey,
        queryFn: () => client.messageReactions(roomId, rootEventId),
        staleTime: 'static',
      });
      const on = !current.some((r) => r.key === key && r.mine);
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<Reaction[]>(
        queryKey,
        (shown) => shown && withOwn(shown, key, on, client.userId() ?? '')
      );
      await client.setMessageReaction(roomId, rootEventId, key, on);
    } catch (err) {
      toast.error(t('common.error', { error: getErrorMessage(err) }));
      void queryClient.invalidateQueries({ queryKey });
    } finally {
      pendingRef.current.delete(pending);
    }
  };

  const pick = (rootEventId: string, anchor: HTMLElement) => {
    const { x, y, width, height } = anchor.getBoundingClientRect();
    setEmojiPicker({
      anchor,
      anchorRect: { x, y, width, height },
      client,
      roomId,
      onPick: (emoji, mxcUrl) => void toggle(rootEventId, mxcUrl ?? emoji),
    });
  };

  return { toggle, pick };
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
  const ref = useRef<HTMLDivElement>(null);
  const near = useNearViewport(ref, true);
  const { toggle, pick } = useThreadReact(client, roomId);
  const { data: reactions = [] } = useQuery({
    queryKey: queryKeyOf(roomId, rootEventId),
    queryFn: () => client.messageReactions(roomId, rootEventId),
    enabled: near,
    staleTime: 0,
    retry: false,
  });

  const shown = reactions.filter((r, index) => index < MAX_SHOWN || r.mine);
  const hidden = reactions.length - shown.length;
  const moreLabel = t('timeline.moreReactions', { count: hidden });

  return (
    <div
      ref={ref}
      className={reactions.length > 0 ? css.threadReactions : undefined}
      role={reactions.length > 0 ? 'group' : undefined}
      aria-label={reactions.length > 0 ? t('timeline.reactions') : undefined}
    >
      {shown.map((r) => (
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
            void toggle(rootEventId, r.key);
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
      {canReact && reactions.length > 0 && (
        <button
          type="button"
          className={css.threadReactionAdd}
          aria-label={t('timeline.react')}
          onClick={(e) => {
            e.stopPropagation();
            pick(rootEventId, e.currentTarget);
          }}
        >
          <span className={timelineCss.reactionQuickAddIconWrap}>
            <SmileyIcon size={16} />
            <span className={timelineCss.reactionQuickAddPlus}>+</span>
          </span>
        </button>
      )}
    </div>
  );
}
