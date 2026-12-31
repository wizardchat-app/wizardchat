import { useTranslation } from 'react-i18next';
import { Button } from '@/app/components/Button';
import { Spinner } from '@/app/components/Spinner';
import { DiscoveryStatus, type AuthCapabilities } from '@/app/features/sso/sso';
import type { IdentityProvider } from '@/app/features/sso/sso';
import * as css from '@/app/features/setup/Setup.css';

export interface ServerChoice {
  /** What the server field holds */
  address: string;
  name: string;
  url: string;
  /** Null while the server is being checked */
  capabilities: AuthCapabilities | null;
  onEdit: (address: string) => void;
  /** Checks an edited address right away */
  onCommit: () => void;
  onSelect: (address: string) => void;
  onRetry: () => void;
}

/** What shows instead of the form while the server is checked or can't be used */
export function ServerProblem({ server }: { server: ServerChoice }) {
  const { t } = useTranslation();
  if (!server.name) return null;
  if (!server.capabilities)
    return (
      <div className={css.waiting}>
        <Spinner size="sm" />
        {t('auth.checkingServer')}
      </div>
    );
  return (
    <Button variant="secondary" size="lg" onClick={server.onRetry}>
      {t('common.retry')}
    </Button>
  );
}

export const serverUsable = (
  server: ServerChoice
): server is ServerChoice & { capabilities: AuthCapabilities } =>
  server.capabilities?.discoveryStatus === DiscoveryStatus.Ok;

export function IdentityProviders({
  providers,
  onSelect,
}: {
  providers: IdentityProvider[];
  onSelect: (idpId?: string) => void;
}) {
  const { t } = useTranslation();
  const named = providers.flatMap((idp) => (idp.id ? [{ ...idp, id: idp.id }] : []));
  if (named.length === 0)
    return (
      <Button size="lg" variant="secondary" onClick={() => onSelect()}>
        {t('common.continueWithSso')}
      </Button>
    );
  return named.map((idp) => (
    <Button key={idp.id} size="lg" variant="secondary" onClick={() => onSelect(idp.id)}>
      {idp.iconUrl && <img src={idp.iconUrl} alt="" className={css.idpIcon} />}
      {t('auth.continueWithIdp', { name: idp.name })}
    </Button>
  ));
}
