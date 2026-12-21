import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { useAtom, useAtomValue } from 'jotai';
import { WarningIcon, XIcon } from '@phosphor-icons/react';
import { Avatar } from '@/app/components/Avatar';
import { Button, IconButton } from '@/app/components/Button';
import { Dialog } from '@/app/components/Dialog/Dialog';
import { Spinner } from '@/app/components/Spinner';
import { Toggle } from '@/app/components/Toggle';
import { ProfileNameLink } from '@/app/features/timeline/message/systemMessages';
import { confirmModalAtom, reportMessageAtom, userProfileAtom } from '@/app/store/atoms';
import { roomPreviewAtom, type RoomPreviewRequest } from './roomPreviewAtom';
import { useRoomPreview, type PreviewFinish, type RoomPreviewState } from './useRoomPreview';
import * as css from './RoomPreview.css';

const JOIN_RULE_KEY: Record<string, string> = {
  public: 'roomPreview.joinRulePublic',
  invite: 'roomPreview.joinRuleInvite',
  knock: 'roomPreview.joinRuleKnock',
  knock_restricted: 'roomPreview.joinRuleKnock',
  restricted: 'roomPreview.joinRuleRestricted',
};

const NAME_SLOT = '\u0000';

function InviterLine({
  state,
  inviter,
}: {
  state: RoomPreviewState;
  inviter: NonNullable<RoomPreviewState['inviter']>;
}) {
  const { t } = useTranslation();
  const showId = inviter.name !== inviter.id;
  const [beforeName, afterName = ''] = t('inbox.invitedBy', { name: NAME_SLOT }).split(NAME_SLOT);
  return (
    <div className={css.inviter}>
      {beforeName}
      <ProfileNameLink
        userId={inviter.id}
        roomId={null}
        client={state.client ?? undefined}
        avatarUrl={inviter.avatarUrl}
        showAvatar
      >
        {inviter.name}
      </ProfileNameLink>
      {showId && <span className={css.inviterId}> ({inviter.id})</span>}
      {afterName}
    </div>
  );
}

function PreviewBody({ state }: { state: RoomPreviewState }) {
  const { t } = useTranslation();
  if (state.loading) {
    return (
      <div className={css.loading}>
        <Spinner size="lg" />
      </div>
    );
  }
  const joinRuleKey = state.joinRule ? JOIN_RULE_KEY[state.joinRule] : undefined;
  return (
    <>
      <div className={css.header}>
        <Avatar
          name={state.name}
          mxcUrl={state.avatarUrl}
          client={state.client ?? undefined}
          size="xl"
        />
        <h2 className={css.name}>
          <bdi>{state.name}</bdi>
        </h2>
        {state.alias && <div className={css.alias}>{state.alias}</div>}
        {!state.failed && state.membership === 'invited' && state.inviter ? (
          <>
            {state.memberCount > 0 && (
              <div className={css.memberCount}>
                {t('roomPreview.memberCount', { count: state.memberCount })}
              </div>
            )}
            <InviterLine state={state} inviter={state.inviter} />
            {state.noMutualRooms && (
              <div className={css.noMutualRooms}>
                <WarningIcon size={14} weight="bold" aria-hidden />
                {t('roomPreview.noMutualRooms')}
              </div>
            )}
          </>
        ) : (
          !state.failed && (
            <div className={css.chips}>
              <span className={css.chipAccent}>
                {state.isDirect
                  ? t('roomPreview.directMessage')
                  : state.isSpace
                    ? t('explore.typeSpace')
                    : t('explore.typeRoom')}
              </span>
              {joinRuleKey && <span className={css.chip}>{t(joinRuleKey)}</span>}
              {state.memberCount > 0 && (
                <span className={css.chip}>
                  {t('explore.memberCount', { count: state.memberCount })}
                </span>
              )}
            </div>
          )
        )}
      </div>
      {state.failed && <p className={css.notice}>{t('roomPreview.noPreview')}</p>}
      {state.membership === 'invited' && state.inviter?.reason && (
        <div className={css.inviteMessage}>
          <span className={css.inviteMessageLabel}>
            {t('roomPreview.inviteMessage', { name: state.inviter.name })}
          </span>
          <p dir="auto" className={css.inviteMessageText}>
            {state.inviter.reason}
          </p>
        </div>
      )}
      {state.topic && (
        <p dir="auto" className={css.topic}>
          {state.topic}
        </p>
      )}
      {state.isSpace && state.children !== null && (
        <>
          <h3 className={css.sectionTitle}>{t('roomPreview.spaceRooms')}</h3>
          {state.children.length === 0 ? (
            <p className={css.notice}>{t('roomPreview.noRooms')}</p>
          ) : (
            <ul className={css.childList}>
              {state.children.map((child) => (
                <li key={child.id} className={css.childRow}>
                  <Avatar
                    name={child.name}
                    id={child.id}
                    mxcUrl={child.avatarUrl}
                    client={state.client ?? undefined}
                    size="sm"
                  />
                  <div className={css.childInfo}>
                    <span className={css.childName}>
                      <bdi>{child.name}</bdi>
                    </span>
                    {child.memberCount > 0 && (
                      <span className={css.childMeta}>
                        {t('explore.memberCount', { count: child.memberCount })}
                      </span>
                    )}
                  </div>
                  {child.joined && <span className={css.joinedLabel}>{t('explore.joined')}</span>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {state.isSpace && state.childrenLoading && (
        <div className={css.loading}>
          <Spinner size="md" />
        </div>
      )}
    </>
  );
}

function DeclineBlockDialog({ state, onClose }: { state: RoomPreviewState; onClose: () => void }) {
  const { t } = useTranslation();
  const [ignore, setIgnore] = useState(true);
  const [reportUser, setReportUser] = useState(false);
  const [reportRoom, setReportRoom] = useState(false);
  const [reason, setReason] = useState('');
  const title = t('roomPreview.declineInvite');
  return (
    <Dialog open onClose={onClose} zIndex={8200} title={title} ariaLabel={title}>
      <div className={css.declineOptions}>
        <div className={css.declineOption}>
          <span className={css.declineOptionText}>
            <span className={css.declineOptionTitle}>{t('roomPreview.declineIgnore')}</span>
            <span className={css.declineOptionDesc}>
              {t('roomPreview.declineIgnoreDesc', { name: state.inviter?.name ?? '' })}
            </span>
          </span>
          <Toggle
            checked={ignore}
            onChange={setIgnore}
            disabled={reportUser}
            ariaLabel={t('roomPreview.declineIgnore')}
          />
        </div>
        <div className={css.declineOption}>
          <span className={css.declineOptionText}>
            <span className={css.declineOptionTitle}>{t('profile.reportUser')}</span>
            <span className={css.declineOptionDesc}>{t('profile.reportUserDesc')}</span>
          </span>
          <Toggle
            checked={reportUser}
            onChange={(on) => {
              setReportUser(on);
              if (on) setIgnore(true);
            }}
            ariaLabel={t('profile.reportUser')}
          />
        </div>
        <div className={css.declineOption}>
          <span className={css.declineOptionText}>
            <span className={css.declineOptionTitle}>{t('room.reportRoom')}</span>
            <span className={css.declineOptionDesc}>{t('room.reportRoomDesc')}</span>
          </span>
          <Toggle checked={reportRoom} onChange={setReportRoom} ariaLabel={t('room.reportRoom')} />
        </div>
        {(reportUser || reportRoom) && (
          <textarea
            className={css.reasonInput}
            placeholder={t('common.reasonOptional')}
            aria-label={t('timeline.reportReasonLabel')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
          />
        )}
      </div>
      <div className={css.declineFooter}>
        <Button variant="secondary" size="sm" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button
          variant="danger"
          size="sm"
          loading={state.busy === 'block'}
          disabled={!!state.busy}
          onClick={() =>
            void state.declineAndBlock({ ignore, reportUser, reportRoom, reason: reason.trim() })
          }
        >
          {title}
        </Button>
      </div>
    </Dialog>
  );
}

function PreviewActions({ state }: { state: RoomPreviewState }) {
  const { t } = useTranslation();
  const [blockOpen, setBlockOpen] = useState(false);
  if (state.loading) return null;

  if (state.membership === 'joined') {
    return (
      <div className={css.actions}>
        <p className={css.hint}>{t('roomPreview.alreadyJoined')}</p>
        <Button fullWidth onClick={state.open}>
          {t('roomPreview.open')}
        </Button>
      </div>
    );
  }

  if (state.membership === 'invited') {
    return (
      <div className={css.actions}>
        <Button
          fullWidth
          loading={state.busy === 'accept'}
          spinnerWhileLoading
          disabled={!!state.busy}
          onClick={state.accept}
        >
          {t('roomPreview.accept')}
        </Button>
        <Button
          variant="secondary"
          fullWidth
          loading={state.busy === 'decline'}
          disabled={!!state.busy}
          onClick={state.decline}
        >
          {t('roomPreview.decline')}
        </Button>
        {state.inviter && (
          <Button
            variant="danger"
            fullWidth
            disabled={!!state.busy}
            onClick={() => setBlockOpen(true)}
          >
            {t('roomPreview.declineAndBlock')}
          </Button>
        )}
        {blockOpen && <DeclineBlockDialog state={state} onClose={() => setBlockOpen(false)} />}
      </div>
    );
  }

  if (state.membership === 'knocked') {
    return (
      <div className={css.actions}>
        <p className={css.hint}>{t('explore.knockBody')}</p>
        <Button fullWidth disabled>
          {t('explore.knocking')}
        </Button>
      </div>
    );
  }

  if (state.canKnock) {
    return (
      <div className={css.actions}>
        <p className={css.hint}>{t('explore.knockBody')}</p>
        <Button
          fullWidth
          loading={state.busy === 'knock'}
          disabled={!!state.busy}
          onClick={state.knock}
        >
          {t('explore.knock')}
        </Button>
      </div>
    );
  }

  return (
    <div className={css.actions}>
      <Button
        fullWidth
        loading={state.busy === 'join'}
        spinnerWhileLoading
        disabled={!!state.busy}
        onClick={state.join}
      >
        {state.busy === 'join' ? t('explore.joining') : t('common.join')}
      </Button>
    </div>
  );
}

function RoomPreviewDialog({
  request,
  onClose,
}: {
  request: RoomPreviewRequest;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const state = useRoomPreview(request, onClose);
  const profileOpen = useAtomValue(userProfileAtom) !== null;
  const reportOpen = useAtomValue(reportMessageAtom).open;
  const confirmOpen = useAtomValue(confirmModalAtom).open;
  return (
    <Dialog
      open
      onClose={onClose}
      ariaLabel={state.name}
      zIndex={profileOpen || reportOpen || confirmOpen ? 6900 : 8100}
      className={css.dialog}
      bodyClassName={css.dialogBody}
      footer={<PreviewActions state={state} />}
    >
      <IconButton
        size="sm"
        className={css.closeButton}
        onClick={onClose}
        aria-label={t('common.close')}
      >
        <XIcon size={16} />
      </IconButton>
      <PreviewBody state={state} />
    </Dialog>
  );
}

export function RoomPreviewModal() {
  const [request, setRequest] = useAtom(roomPreviewAtom);
  if (!request) return null;
  return (
    <RoomPreviewDialog key={request.idOrAlias} request={request} onClose={() => setRequest(null)} />
  );
}

export function RoomPreviewPage({ roomId }: { roomId: string }) {
  const navigate = useNavigate();
  const state = useRoomPreview({ idOrAlias: roomId }, (reason: PreviewFinish) => {
    if (reason === 'declined') navigate('/');
  });
  return (
    <div className={css.page}>
      <div className={css.pageCard}>
        <PreviewBody state={state} />
        <PreviewActions state={state} />
      </div>
    </div>
  );
}
