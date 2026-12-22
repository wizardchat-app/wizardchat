import { useEffect, useState } from 'react';
import type { PersonaCatalog, WizardClient } from '@wizardchat/core';

export function usePersonas(client: WizardClient | null | undefined): PersonaCatalog | null {
  const [catalog, setCatalog] = useState<PersonaCatalog | null>(null);
  useEffect(() => {
    if (!client) return undefined;
    const subscription = client.watchPersonas(setCatalog);
    return () => subscription.cancel();
  }, [client]);
  return catalog;
}
