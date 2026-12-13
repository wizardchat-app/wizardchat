import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useAtom } from 'jotai';
import { XIcon } from '@phosphor-icons/react';
import { Avatar } from '@/app/components/Avatar';
import { Button, IconButton } from '@/app/components/Button';
import { Dialog } from '@/app/components/Dialog/Dialog';
import { Spinner } from '@/app/components/Spinner';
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
        {!state.failed && (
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
        )}
        {state.membership === 'invited' && state.inviterName && (
          <div className={css.inviter}>
            {t('roomPreview.invitedBy', { name: state.inviterName })}
          </div>
        )}
      </div>
      {state.failed && <p className={css.notice}>{t('roomPreview.noPreview')}</p>}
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

function PreviewActions({ state }: { state: RoomPreviewState }) {
  const { t } = useTranslation();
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
      <div className={css.actionRow}>
        <Button
          variant="secondary"
          className={css.rowButton}
          loading={state.busy === 'decline'}
          disabled={!!state.busy}
          onClick={state.decline}
        >
          {t('roomPreview.decline')}
        </Button>
        <Button
          className={css.rowButton}
          loading={state.busy === 'accept'}
          spinnerWhileLoading
          disabled={!!state.busy}
          onClick={state.accept}
        >
          {t('roomPreview.accept')}
        </Button>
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
  return (
    <Dialog
      open
      onClose={onClose}
      ariaLabel={state.name}
      zIndex={8100}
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
