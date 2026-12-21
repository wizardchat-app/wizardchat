import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { Member, MemberRef, MemberSummary, WizardClient } from '@wizardchat/core';
import { Avatar } from '@/app/components/Avatar';
import { useLoadedMembers } from './members';
import * as css from '../Timeline.css';

const MAX_AVATARS = 5;

function nameOf(user: MemberRef, members: ReadonlyMap<string, Member>): string {
  return members.get(user.userId)?.displayName ?? user.name ?? user.userId;
}

function joinItems(items: string[], t: TFunction): string {
  if (items.length <= 1) return items[0] ?? '';
  const last = items[items.length - 1];
  const head = items.slice(0, -1);
  const first = head.length === 1 ? head[0] : head.join(', ');
  return t('timeline.memberSummary.pair', { first, second: last });
}

export function memberSummaryText(
  summary: MemberSummary,
  members: ReadonlyMap<string, Member>,
  t: TFunction
): string {
  return summary.parts
    .map((part) => {
      const names = part.users.map((user) => nameOf(user, members));
      const namesText =
        names.length === 1
          ? names[0]
          : names.length === 2
            ? t('timeline.memberSummary.pair', { first: names[0], second: names[1] })
            : t('timeline.memberSummary.others', { name: names[0], count: names.length - 1 });
      const number = part.users.length === 1 ? 'one' : 'many';
      const changes = part.changes.map((change) =>
        t(`timeline.memberSummary.${number}.${change.kind}`, { count: change.count })
      );
      return t('timeline.memberSummary.part', { names: namesText, changes: joinItems(changes, t) });
    })
    .join(', ');
}

function uniqueUsers(summary: MemberSummary): MemberRef[] {
  const seen = new Set<string>();
  const users: MemberRef[] = [];
  for (const part of summary.parts) {
    for (const user of part.users) {
      if (seen.has(user.userId)) continue;
      seen.add(user.userId);
      users.push(user);
    }
  }
  return users;
}

interface MemberSummaryLineProps {
  summary: MemberSummary;
  client: WizardClient;
  roomId: string;
  onExpand: () => void;
}

export function MemberSummaryLine({ summary, client, roomId, onExpand }: MemberSummaryLineProps) {
  const { t } = useTranslation();
  const members = useLoadedMembers(roomId);
  const users = uniqueUsers(summary).slice(0, MAX_AVATARS);

  return (
    <div className={css.memberSummaryRowClickable} onClick={onExpand}>
      <span className={css.memberSummaryContent}>
        <span className={css.memberSummaryAvatars} aria-hidden>
          {users.map((user) => (
            <span key={user.userId} className={css.memberSummaryAvatar}>
              <Avatar
                name={nameOf(user, members)}
                id={user.userId}
                mxcUrl={members.get(user.userId)?.avatarUrl ?? user.avatarUrl}
                client={client}
                size="xs"
                placeholder="logo"
              />
            </span>
          ))}
        </span>
        {memberSummaryText(summary, members, t)}
      </span>
      <button
        type="button"
        className={css.memberSummaryToggle}
        aria-expanded={false}
        onClick={(e) => {
          e.stopPropagation();
          onExpand();
        }}
      >
        {t('timeline.memberSummary.expand')}
      </button>
    </div>
  );
}

export function MemberSummaryCollapse({ onCollapse }: { onCollapse: () => void }) {
  const { t } = useTranslation();
  return (
    <div className={css.memberSummaryRowClickable} onClick={onCollapse}>
      <button
        type="button"
        className={css.memberSummaryToggle}
        aria-expanded
        onClick={(e) => {
          e.stopPropagation();
          onCollapse();
        }}
      >
        {t('timeline.memberSummary.collapse')}
      </button>
    </div>
  );
}
