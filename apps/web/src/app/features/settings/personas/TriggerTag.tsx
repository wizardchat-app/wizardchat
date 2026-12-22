import type { PersonaTrigger } from '@wizardchat/core';
import * as css from './Personas.css';

export function TriggerTag({ trigger }: { trigger: PersonaTrigger }) {
  return (
    <code className={css.triggerTag}>
      {trigger.prefix?.trim()}
      {trigger.suffix && <span className={css.triggerSample}>...</span>}
      {trigger.suffix?.trim()}
    </code>
  );
}
