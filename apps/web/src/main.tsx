import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@wizardchat/design-tokens/tokens.css';
import { App } from './App';
import { SessionProvider } from '@/app/SessionProvider';
import { handleAuthCallbackPopup, loadCore } from '@/core/client';
import { loadClientConfig } from '@/client/config';
import { registerNotificationServiceWorker } from '@/app/hooks/useNotifications';
import { installDesktopHooks } from '@/bridge/desktop';
import { installContextMenuGuard } from '@/util/contextMenuGuard';
import { installFileDropGuard } from '@/app/features/timeline/useFileDrop';
import { printConsoleWelcome } from '@/util/consoleWelcome';
import { installLogCapture } from '@/util/appLog';

// Fonts (must be in .tsx, not in .css.ts - VE esbuild can't handle woff2)
import '@fontsource/roboto/400.css';
import '@fontsource/roboto/500.css';
import '@fontsource/roboto/700.css';

import '@/theme/reset.css';
import '@/theme/global.css';

import '@/i18n';

window.addEventListener('vite:preloadError', () => {
  if (!sessionStorage.getItem('chunk_reload_attempted')) {
    sessionStorage.setItem('chunk_reload_attempted', '1');
    window.location.reload();
  }
});
window.addEventListener('load', () => sessionStorage.removeItem('chunk_reload_attempted'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 2,
      refetchOnWindowFocus: false,
    },
  },
});

const windowKind = new URLSearchParams(location.search).get('window');
const sharePicker = import.meta.env.DESKTOP && windowKind === 'share-picker';
const callWindow =
  import.meta.env.DESKTOP && windowKind === 'call' && !('__TAURI_INTERNALS__' in window);

// The share picker window shows only the picker; the sign-in popup only hands its URL back and closes
if (sharePicker) {
  void Promise.all([
    import('@/bridge/desktopApi'),
    import('@/app/features/calls/desktopPicker/SharePickerWindow'),
  ]).then(([{ desktopApi }, { SharePickerWindow }]) => {
    window.desktopAPI = desktopApi;
    const root = document.getElementById('root');
    if (!root) throw new Error('Root element not found');
    createRoot(root).render(
      <StrictMode>
        <SharePickerWindow />
      </StrictMode>
    );
  });
} else if (callWindow) {
  void import('@/app/features/calls/callWindow/CallWindow').then(({ startCallWindow }) =>
    startCallWindow()
  );
} else if (!handleAuthCallbackPopup()) {
  installLogCapture();
  void loadCore();
  void registerNotificationServiceWorker();
  installDesktopHooks();
  installContextMenuGuard();
  installFileDropGuard();
  printConsoleWelcome();

  const root = document.getElementById('root');
  if (!root) throw new Error('Root element not found');
  void loadClientConfig().then(() =>
    createRoot(root).render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <BrowserRouter>
            <SessionProvider>
              <App />
            </SessionProvider>
          </BrowserRouter>
        </QueryClientProvider>
      </StrictMode>
    )
  );
}
