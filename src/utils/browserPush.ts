import type { User } from 'firebase/auth';

interface PublicPushConfig {
  webPushConfigured?: boolean;
  webPushPublicKey?: string;
}

function decodeVapidKey(value: string): ArrayBuffer {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = window.atob(padded);
  const buffer = new ArrayBuffer(raw.length);
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < raw.length; index += 1) {
    bytes[index] = raw.charCodeAt(index);
  }
  return buffer;
}

async function getReadyRegistration(): Promise<ServiceWorkerRegistration> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('Background notifications are not supported in this browser.');
  }
  const registration = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) =>
      window.setTimeout(
        () => reject(new Error('The app is still preparing for notifications. Try again shortly.')),
        10_000
      )
    ),
  ]);
  return registration;
}

async function saveSubscription(
  user: User,
  action: 'subscribe' | 'unsubscribe',
  subscription: PushSubscription,
  timezone?: string
): Promise<void> {
  const token = await user.getIdToken();
  const response = await fetch('/api/telegram-reactions?handler=web-push', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      action,
      subscription: subscription.toJSON(),
      ...(timezone ? { timezone } : {}),
    }),
  });
  const result = (await response.json().catch(() => ({}))) as {
    error?: string;
  };
  if (!response.ok) {
    throw new Error(
      result.error || `Push subscription request failed (HTTP ${response.status}).`
    );
  }
}

export async function enableBrowserPush(user: User): Promise<void> {
  if (!window.isSecureContext) {
    throw new Error('Background notifications require a secure HTTPS connection.');
  }
  if (!('Notification' in window)) {
    throw new Error('Notifications are not supported in this browser.');
  }

  const isIos =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (
    isIos &&
    !window.matchMedia('(display-mode: standalone)').matches
  ) {
    throw new Error('On iPhone or iPad, add fbm forex to your Home Screen before enabling background alerts.');
  }

  if (Notification.permission === 'default') {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      throw new Error('Notification permission was not granted.');
    }
  } else if (Notification.permission === 'denied') {
    throw new Error('Notifications are blocked for this site. Allow them in browser settings and try again.');
  }

  const configResponse = await fetch('/api/media-config-status');
  const config = (await configResponse.json()) as PublicPushConfig;
  if (
    !configResponse.ok ||
    !config.webPushConfigured ||
    !config.webPushPublicKey
  ) {
    throw new Error('Background notifications are not configured on the server yet.');
  }

  const registration = await getReadyRegistration();
  const existing = await registration.pushManager.getSubscription();
  const subscription =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeVapidKey(config.webPushPublicKey),
    }));

  try {
    await saveSubscription(
      user,
      'subscribe',
      subscription,
      Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    );
  } catch (error) {
    if (!existing) await subscription.unsubscribe();
    throw error;
  }
}

export async function disableBrowserPush(user: User): Promise<void> {
  const registration = await getReadyRegistration();
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return;
  await saveSubscription(user, 'unsubscribe', subscription);
  const removed = await subscription.unsubscribe();
  if (!removed) {
    throw new Error('The server subscription was removed, but this browser did not unsubscribe. Try again from browser settings.');
  }
}
