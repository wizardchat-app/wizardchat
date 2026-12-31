import { WizardClient, type IdentityProvider } from '@wizardchat/core';
import { appInfo, loadCore, loginWithPopup } from '@/client/initMatrix';
import type { MatrixCredentials } from '@/client/types';
import { matrixErrcode } from '@/app/features/auth/matrixError';
import { errorCode, knownOAuthClients } from '@/core/client';
import { isDesktop, type SignInPage } from '@/bridge/desktop';

export type { IdentityProvider };

export enum RegisterStatus {
  Available = 'available',
  Disabled = 'disabled',
  RateLimited = 'rateLimited',
  Unavailable = 'unavailable',
}

export enum DiscoveryStatus {
  Ok = 'ok',
  Unreachable = 'unreachable',
  WellKnownInvalid = 'wellKnownInvalid',
}

export interface AuthCapabilities {
  resolvedBaseUrl: string;
  hasPasswordLogin: boolean;
  /** Identity providers for SSO (an entry with a null id is the server's generic SSO) */
  ssoProviders: IdentityProvider[];
  registerStatus: RegisterStatus;
  /** Steps of each registration flow the server offers */
  registerFlows: string[][];
  discoveryStatus: DiscoveryStatus;
  delegatedAuth: boolean;
  /** Signing in by scanning a QR code with another device works with this server */
  qrLogin: boolean;
  accountManagementUrl?: string;
}

function isRateLimited(err: unknown): boolean {
  return matrixErrcode(err) === 'M_LIMIT_EXCEEDED';
}

export async function discoverAuthCapabilities(homeserverUrl: string): Promise<AuthCapabilities> {
  await loadCore();
  const result: AuthCapabilities = {
    resolvedBaseUrl: homeserverUrl,
    hasPasswordLogin: false,
    ssoProviders: [],
    registerStatus: RegisterStatus.Unavailable,
    registerFlows: [],
    discoveryStatus: DiscoveryStatus.Ok,
    delegatedAuth: false,
    qrLogin: false,
    accountManagementUrl: undefined,
  };

  let info;
  try {
    info = await WizardClient.discover(homeserverUrl);
  } catch (err) {
    console.warn('[auth] login flow discovery failed for', homeserverUrl, err);
    result.discoveryStatus =
      errorCode(err) === 'wellKnownInvalid'
        ? DiscoveryStatus.WellKnownInvalid
        : DiscoveryStatus.Unreachable;
    return result;
  }

  result.resolvedBaseUrl = info.homeserverUrl;
  result.hasPasswordLogin = info.password;
  result.ssoProviders = info.sso;
  result.delegatedAuth = info.oauth;
  result.qrLogin = info.qrLogin;
  result.accountManagementUrl = info.accountManagementUrl ?? undefined;

  try {
    const registration = await WizardClient.registrationInfo(info.homeserverUrl);
    result.registerStatus = registration.enabled
      ? RegisterStatus.Available
      : RegisterStatus.Disabled;
    result.registerFlows = registration.flows;
  } catch (err) {
    if (isRateLimited(err)) result.registerStatus = RegisterStatus.RateLimited;
    else console.warn('[auth] register flow discovery failed for', info.homeserverUrl, err);
  }

  return result;
}

/** A new tab for the server's sign-in page; it reports back and closes itself */
function openSignInPopup(): Window | null {
  // The desktop app signs in through the system browser
  if (isDesktop) return null;
  return window.open('about:blank', 'wizardchat-sign-in');
}

/** A sign-in running on the server's own page */
export interface PendingSignIn {
  done: Promise<MatrixCredentials>;
  reopen(): void;
  cancel(): void;
}

function signInOnServerPage(start: Parameters<typeof loginWithPopup>[1]): PendingSignIn {
  const popup = openSignInPopup();
  const page: SignInPage = {};
  return {
    done: loginWithPopup(popup, start, page),
    reopen: () => (popup ? popup.focus() : page.reopen?.()),
    cancel: () => (popup ? popup.close() : page.cancel?.()),
  };
}

/** Signs in on the server's own page (OAuth). Call synchronously from the click handler. */
export function startOAuthLogin(homeserverUrl: string, createAccount = false): PendingSignIn {
  return signInOnServerPage((store, redirectUri) =>
    WizardClient.startOAuthLogin(
      homeserverUrl,
      store,
      redirectUri,
      appInfo(),
      createAccount,
      knownOAuthClients()
    )
  );
}

/** Signs in through SSO. Call synchronously from the click handler. */
export function startSsoLogin(homeserverUrl: string, idpId?: string | null): PendingSignIn {
  return signInOnServerPage((store, redirectUri) =>
    WizardClient.startSsoLogin(homeserverUrl, store, redirectUri, idpId ?? undefined)
  );
}

export function isPopupClosed(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 'popupClosed';
}

/** Opens the page in the system browser; done once the user comes back to the app */
function waitForBrowserReturn(url: string): Promise<void> {
  window.open(url, '_blank');
  return new Promise((resolve) => {
    const onFocus = () => {
      window.removeEventListener('focus', onFocus);
      resolve();
    };
    setTimeout(() => window.addEventListener('focus', onFocus), 500);
  });
}

export function waitForSsoFallback(fallbackUrl: string, homeserverUrl: string): Promise<void> {
  if (isDesktop) return waitForBrowserReturn(fallbackUrl);

  return new Promise((resolve, reject) => {
    const popup = window.open(fallbackUrl, '_blank');
    if (!popup) {
      reject(new Error('popup_blocked'));
      return;
    }

    let expectedOrigin: string | null = null;
    try {
      expectedOrigin = new URL(homeserverUrl).origin;
    } catch {
      expectedOrigin = null;
    }

    let settled = false;
    let closedCheckInterval: ReturnType<typeof setInterval> | undefined;

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      if (closedCheckInterval) clearInterval(closedCheckInterval);
    };

    const onMessage = (event: MessageEvent) => {
      if (settled) return;
      if (event.source !== popup) return;
      if (expectedOrigin && event.origin !== expectedOrigin) return;
      if (event.data !== 'authDone') return;

      settled = true;
      cleanup();
      try {
        popup.close();
      } catch {
        // best effort
      }
      resolve();
    };

    window.addEventListener('message', onMessage);

    closedCheckInterval = setInterval(() => {
      if (settled) return;
      if (popup.closed) {
        settled = true;
        cleanup();
        reject(new Error('sso_popup_closed'));
      }
    }, 500);
  });
}

export async function requestPasswordReset(
  homeserverUrl: string,
  email: string,
  clientSecret: string
): Promise<string> {
  await loadCore();
  return WizardClient.requestPasswordReset(homeserverUrl, email, clientSecret, 1);
}

export async function completePasswordReset(
  homeserverUrl: string,
  sid: string,
  clientSecret: string,
  newPassword: string,
  logoutDevices: boolean = true
): Promise<void> {
  await loadCore();
  await WizardClient.resetPassword(homeserverUrl, newPassword, clientSecret, sid, logoutDevices);
}
