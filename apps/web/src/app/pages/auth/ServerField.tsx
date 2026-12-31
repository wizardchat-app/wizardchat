import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CaretDownIcon } from '@phosphor-icons/react';
import { clientConfig, CUSTOM_SERVER, homeserverOptions } from '@/client/config';
import { IconButton } from '@/app/components/Button';
import { Field } from '@/app/components/Field';
import { Input } from '@/app/components/Input';
import { Popover } from '@/app/components/Popover';
import { Select } from '@/app/components/Select';
import * as selectCss from '@/app/components/Select/Select.css';
import * as css from '@/app/features/setup/Setup.css';
import { DiscoveryStatus } from '@/app/features/sso/sso';
import type { ServerChoice } from './server';

interface Props {
  server: ServerChoice;
  disabled?: boolean;
}

export function ServerField({ server, disabled }: Props) {
  const { t } = useTranslation();
  const servers = homeserverOptions('')
    .filter((option) => option.value !== CUSTOM_SERVER)
    .map((option) => option.label);

  if (clientConfig().allowCustomHomeservers)
    return <ServerInput server={server} servers={servers} disabled={disabled} />;
  return (
    <Field label={t('setup.server')}>
      {servers.length > 1 ? (
        <Select
          value={server.address}
          options={servers.map((name) => ({ value: name, label: name }))}
          onChange={server.onSelect}
          disabled={disabled}
        />
      ) : (
        <span className={css.serverName}>{server.name}</span>
      )}
    </Field>
  );
}

function ServerInput({ server, servers, disabled }: Props & { servers: string[] }) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const close = () => {
    setOpen(false);
    setActive(-1);
  };
  const openList = () => {
    setActive(servers.indexOf(server.name));
    setOpen(true);
  };
  const select = (name: string) => {
    server.onSelect(name);
    close();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const count = servers.length;
      if (count === 0) return;
      if (!open) {
        openList();
        return;
      }
      setActive((i) => (e.key === 'ArrowDown' ? (i + 1) % count : i <= 0 ? count - 1 : i - 1));
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (open && active >= 0) select(servers[active]);
      else {
        server.onCommit();
        close();
      }
    }
  };

  const status = server.capabilities?.discoveryStatus;
  const error =
    !status || status === DiscoveryStatus.Ok
      ? undefined
      : t(
          status === DiscoveryStatus.WellKnownInvalid
            ? 'auth.notMatrixServer'
            : 'auth.serverUnreachable'
        );

  return (
    <>
      <Input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        label={t('setup.server')}
        placeholder={t('auth.serverUrl')}
        value={server.address}
        error={error}
        disabled={disabled}
        onChange={(e) => {
          server.onEdit(e.target.value);
          close();
        }}
        onBlur={() => {
          server.onCommit();
          close();
        }}
        onKeyDown={onKeyDown}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        trailingButton={
          servers.length > 0 && (
            <IconButton
              type="button"
              size="sm"
              tabIndex={-1}
              aria-label={t('setup.showServers')}
              disabled={disabled}
              // Keeps the focus in the field and the open list from closing before the click
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={() => {
                inputRef.current?.focus();
                if (open) close();
                else openList();
              }}
            >
              <CaretDownIcon size={16} />
            </IconButton>
          )
        }
      />
      <Popover
        open={open}
        onClose={close}
        anchorRef={inputRef}
        role="listbox"
        id={listId}
        matchAnchorWidth
        dense
      >
        {servers.map((name, index) => (
          <div
            key={name}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === active}
            tabIndex={-1}
            className={[selectCss.option, index === active && selectCss.optionHighlight]
              .filter(Boolean)
              .join(' ')}
            // Keeps the focus in the field, whose blur closes the list before the click
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => select(name)}
            onMouseEnter={() => setActive(index)}
          >
            <span className={selectCss.optionLabel}>{name}</span>
          </div>
        ))}
      </Popover>
    </>
  );
}
