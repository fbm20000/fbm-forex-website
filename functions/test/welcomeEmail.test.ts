import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { UserRecord } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import {
  buildWelcomeEmailMessage,
  isEligibleGoogleAccount,
  isRetryableWelcomeError,
  processGoogleUserCreated,
  type WelcomeEmailDependencies,
} from '../src/welcomeEmail';
import { getWelcomeFirestore, WELCOME_DATABASE_ID } from '../src/firebaseAdmin';

const DELETE_FIELD = Symbol('delete-field');

interface DocumentReference {
  id: string;
  path: string;
}

interface MemorySnapshot {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
  get(field: string): unknown;
}

class MemoryFirestore {
  readonly documents = new Map<string, Record<string, unknown>>();
  private queue: Promise<void> = Promise.resolve();
  failNextUpdateStatus: string | undefined;

  collection(name: string) {
    return {
      doc: (id: string): DocumentReference => ({ id, path: `${name}/${id}` }),
    };
  }

  runTransaction<T>(
    callback: (transaction: {
      get(reference: DocumentReference): Promise<MemorySnapshot>;
      create(reference: DocumentReference, value: Record<string, unknown>): void;
      set(
        reference: DocumentReference,
        value: Record<string, unknown>,
        options?: { merge?: boolean }
      ): void;
      update(reference: DocumentReference, value: Record<string, unknown>): void;
    }) => Promise<T>
  ): Promise<T> {
    const operation = this.queue.then(async () => {
      const writes: Array<{
        reference: DocumentReference;
        value: Record<string, unknown>;
        mode: 'create' | 'set' | 'merge' | 'update';
      }> = [];
      const transaction = {
        get: async (reference: DocumentReference): Promise<MemorySnapshot> => {
          const value = this.documents.get(reference.path);
          return {
            exists: value !== undefined,
            data: () => (value ? structuredClone(value) : undefined),
            get: (field: string) => value?.[field],
          };
        },
        create: (reference: DocumentReference, value: Record<string, unknown>) => {
          writes.push({ reference, value, mode: 'create' });
        },
        set: (
          reference: DocumentReference,
          value: Record<string, unknown>,
          options?: { merge?: boolean }
        ) => {
          writes.push({
            reference,
            value,
            mode: options?.merge ? 'merge' : 'set',
          });
        },
        update: (reference: DocumentReference, value: Record<string, unknown>) => {
          writes.push({ reference, value, mode: 'update' });
        },
      };
      const result = await callback(transaction);
      if (
        this.failNextUpdateStatus &&
        writes.some((write) => write.value.status === this.failNextUpdateStatus)
      ) {
        const failedStatus = this.failNextUpdateStatus;
        this.failNextUpdateStatus = undefined;
        throw new Error(`Simulated Firestore failure updating ${failedStatus}.`);
      }
      for (const write of writes) {
        const current = this.documents.get(write.reference.path);
        if (write.mode === 'create' && current) {
          throw new Error(`Document already exists: ${write.reference.path}`);
        }
        if ((write.mode === 'merge' || write.mode === 'update') && !current) {
          throw new Error(`Document does not exist: ${write.reference.path}`);
        }
        const next =
          write.mode === 'merge' || write.mode === 'update'
            ? { ...current }
            : {};
        for (const [key, value] of Object.entries(write.value)) {
          if (value === DELETE_FIELD) {
            delete next[key];
          } else {
            next[key] = structuredClone(value);
          }
        }
        this.documents.set(write.reference.path, next);
      }
      return result;
    });
    this.queue = operation.then(
      () => undefined,
      () => undefined
    );
    return operation;
  }

  get(path: string): Record<string, unknown> | undefined {
    const value = this.documents.get(path);
    return value ? structuredClone(value) : undefined;
  }
}

function user(overrides: Partial<UserRecord> = {}): UserRecord {
  return {
    uid: 'new-google-user',
    email: 'new.user@example.com',
    emailVerified: true,
    displayName: 'Jordan Trader',
    providerData: [{ providerId: 'google.com' }] as UserRecord['providerData'],
    ...overrides,
  } as UserRecord;
}

function dependencies(
  firestore: MemoryFirestore,
  overrides: Partial<WelcomeEmailDependencies> = {}
): WelcomeEmailDependencies {
  return {
    firestore: firestore as unknown as Firestore,
    enabled: true,
    apiKey: 'unit-test-resend-key',
    fromEmail: 'alerts@fbmforex.com',
    appUrl: 'https://fbmforex.example',
    deleteField: () => DELETE_FIELD,
    ...overrides,
  };
}

function response(status: number, body: unknown = { id: 're_test_123' }): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function idempotentResendMock() {
  const requests: Array<{ key: string; body: string }> = [];
  const acceptedMessages = new Map<string, string>();
  const fetchImpl: NonNullable<WelcomeEmailDependencies['fetchImpl']> = async (
    _input,
    init
  ) => {
    const key = new Headers(init?.headers).get('Idempotency-Key');
    assert.ok(key);
    const body = String(init?.body);
    requests.push({ key, body });
    const acceptedBody = acceptedMessages.get(key);
    if (acceptedBody === undefined) {
      acceptedMessages.set(key, body);
    } else {
      assert.equal(body, acceptedBody);
    }
    return response(200);
  };
  return {
    fetchImpl,
    requests,
    acceptedCount: () => acceptedMessages.size,
  };
}

test('only verified Google-provider Auth users are eligible', () => {
  assert.equal(isEligibleGoogleAccount(user()), true);
  assert.equal(
    isEligibleGoogleAccount(
      user({ providerData: [{ providerId: 'password' }] as UserRecord['providerData'] })
    ),
    false
  );
  assert.equal(isEligibleGoogleAccount(user({ emailVerified: false })), false);
  assert.equal(isEligibleGoogleAccount(user({ email: undefined })), false);
});

test('ineligible accounts never create an outbox record or call Resend', async () => {
  const firestore = new MemoryFirestore();
  let fetchCount = 0;
  const deps = dependencies(firestore, {
    fetchImpl: async () => {
      fetchCount += 1;
      return response(200);
    },
  });
  assert.equal(
    await processGoogleUserCreated(user({ emailVerified: false }), deps),
    'skipped'
  );
  assert.equal(
    await processGoogleUserCreated(
      user({ providerData: [{ providerId: 'password' }] as UserRecord['providerData'] }),
      deps
    ),
    'skipped'
  );
  assert.equal(fetchCount, 0);
  assert.equal(firestore.documents.size, 0);
});

test('welcome email is friendly, personalized, escaped, and responsible', () => {
  const message = buildWelcomeEmailMessage(
    user({ displayName: '<Jordan & Alex>' }),
    'alerts@fbmforex.com',
    'https://fbmforex.example'
  );
  assert.deepEqual(message.to, ['new.user@example.com']);
  assert.match(message.html, /Welcome, &lt;Jordan &amp; Alex&gt;!/);
  assert.match(message.text, /XAUUSD trade setups/);
  assert.match(message.text, /market outlooks/);
  assert.match(message.text, /trade results/);
  assert.match(message.text, /VIP access/);
  assert.match(message.text, /educational resources/);
  assert.match(message.text, /does not guarantee profits/);
  assert.match(message.html, /not financial advice/);
});

test('named Firestore helper rejects default and unexpected databases', () => {
  assert.equal(
    WELCOME_DATABASE_ID,
    'ai-studio-fbmforex-3537127e-86b0-450f-bc16-4caca9550980'
  );
  assert.throws(
    () => getWelcomeFirestore('demo-fbm-rules', '(default)', 'unit-invalid-db'),
    /configured named Firestore database/
  );
  assert.throws(
    () => getWelcomeFirestore('demo-fbm-rules', 'another-db', 'unit-invalid-db'),
    /configured named Firestore database/
  );
});

test('disabled welcome email records a skip and never calls Resend', async () => {
  const firestore = new MemoryFirestore();
  let fetchCount = 0;
  const result = await processGoogleUserCreated(
    user(),
    dependencies(firestore, {
      enabled: false,
      fetchImpl: async () => {
        fetchCount += 1;
        return response(200);
      },
    })
  );
  assert.equal(result, 'skipped');
  assert.equal(fetchCount, 0);
  assert.equal(firestore.get('welcomeEmailOutbox/new-google-user')?.status, 'SKIPPED');
});

test('disabling welcome email stops a pending retry without retaining its payload', async () => {
  const firestore = new MemoryFirestore();
  const account = user();
  firestore.documents.set('welcomeEmailOutbox/new-google-user', {
    status: 'PENDING',
    attemptCount: 1,
    message: buildWelcomeEmailMessage(
      account,
      'alerts@fbmforex.com',
      'https://fbmforex.example'
    ),
  });
  const result = await processGoogleUserCreated(
    account,
    dependencies(firestore, { enabled: false })
  );
  assert.equal(result, 'skipped');
  const record = firestore.get('welcomeEmailOutbox/new-google-user');
  assert.equal(record?.status, 'SKIPPED');
  assert.equal(record?.message, undefined);
});

test('existing outbox record prevents duplicate delivery on duplicate Auth events', async () => {
  const firestore = new MemoryFirestore();
  let fetchCount = 0;
  const deps = dependencies(firestore, {
    fetchImpl: async () => {
      fetchCount += 1;
      return response(200);
    },
  });
  assert.equal(await processGoogleUserCreated(user(), deps), 'sent');
  assert.equal(await processGoogleUserCreated(user(), deps), 'already_processed');
  assert.equal(fetchCount, 1);
});

test('concurrent duplicate events share a single active sending lease', async () => {
  const firestore = new MemoryFirestore();
  let releaseSend: (() => void) | undefined;
  let markStarted: (() => void) | undefined;
  const sendStarted = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const waitForRelease = new Promise<void>((resolve) => {
    releaseSend = resolve;
  });
  let fetchCount = 0;
  const deps = dependencies(firestore, {
    fetchImpl: async () => {
      fetchCount += 1;
      markStarted?.();
      await waitForRelease;
      return response(200);
    },
  });
  const first = processGoogleUserCreated(user(), deps);
  await sendStarted;
  await assert.rejects(
    processGoogleUserCreated(user(), deps),
    (error: unknown) => isRetryableWelcomeError(error)
  );
  releaseSend?.();
  assert.equal(await first, 'sent');
  assert.equal(fetchCount, 1);
});

test('an expired sending lease is reclaimed safely', async () => {
  const firestore = new MemoryFirestore();
  const now = 1_800_000_000_000;
  const account = user();
  firestore.documents.set('welcomeEmailOutbox/new-google-user', {
    status: 'SENDING',
    attemptCount: 1,
    firstAttemptAtMs: now - 60_000,
    leaseToken: 'stale-lease',
    leaseUntilMs: now - 1,
    message: buildWelcomeEmailMessage(
      account,
      'alerts@fbmforex.com',
      'https://fbmforex.example'
    ),
  });
  let fetchCount = 0;
  const result = await processGoogleUserCreated(
    account,
    dependencies(firestore, {
      now: () => now,
      fetchImpl: async () => {
        fetchCount += 1;
        return response(200);
      },
    })
  );
  assert.equal(result, 'sent');
  assert.equal(fetchCount, 1);
  assert.equal(
    firestore.get('welcomeEmailOutbox/new-google-user')?.attemptCount,
    2
  );
});

test('an exhausted stale lease becomes ambiguous instead of being called failed', async () => {
  const firestore = new MemoryFirestore();
  const now = 1_800_000_000_000;
  const account = user();
  firestore.documents.set('welcomeEmailOutbox/new-google-user', {
    status: 'SENDING',
    attemptCount: 8,
    firstAttemptAtMs: now - 60_000,
    leaseToken: 'stale-lease',
    leaseUntilMs: now - 1,
    message: buildWelcomeEmailMessage(
      account,
      'alerts@fbmforex.com',
      'https://fbmforex.example'
    ),
  });
  let fetchCount = 0;
  const result = await processGoogleUserCreated(
    account,
    dependencies(firestore, {
      now: () => now,
      fetchImpl: async () => {
        fetchCount += 1;
        return response(200);
      },
    })
  );
  assert.equal(result, 'ambiguous');
  assert.equal(fetchCount, 0);
  assert.equal(
    firestore.get('welcomeEmailOutbox/new-google-user')?.status,
    'AMBIGUOUS'
  );
  assert.equal(
    firestore.get('welcomeEmailOutbox/new-google-user')?.message,
    undefined
  );
});

test('Resend acceptance followed by Firestore failure preserves a recoverable lease', async () => {
  const firestore = new MemoryFirestore();
  const resend = idempotentResendMock();
  firestore.failNextUpdateStatus = 'SENT';
  await assert.rejects(
    processGoogleUserCreated(
      user(),
      dependencies(firestore, { fetchImpl: resend.fetchImpl })
    ),
    /Simulated Firestore failure updating SENT/
  );
  const record = firestore.get('welcomeEmailOutbox/new-google-user');
  assert.equal(record?.status, 'SENDING');
  assert.ok(record?.message);
  assert.equal(resend.acceptedCount(), 1);
});

test('retry during the active lease remains retryable after a successful Resend send', async () => {
  const firestore = new MemoryFirestore();
  const resend = idempotentResendMock();
  firestore.failNextUpdateStatus = 'SENT';
  const deps = dependencies(firestore, { fetchImpl: resend.fetchImpl });
  await assert.rejects(processGoogleUserCreated(user(), deps));

  await assert.rejects(
    processGoogleUserCreated(user(), deps),
    (error: unknown) => isRetryableWelcomeError(error)
  );
  assert.equal(resend.requests.length, 1);
  assert.equal(resend.acceptedCount(), 1);
  assert.equal(
    firestore.get('welcomeEmailOutbox/new-google-user')?.status,
    'SENDING'
  );
});

test('retry after lease expiry reuses the idempotency key without a duplicate send', async () => {
  const firestore = new MemoryFirestore();
  const resend = idempotentResendMock();
  let now = 1_800_000_000_000;
  firestore.failNextUpdateStatus = 'SENT';
  const deps = dependencies(firestore, {
    fetchImpl: resend.fetchImpl,
    now: () => now,
  });
  await assert.rejects(processGoogleUserCreated(user(), deps));
  await assert.rejects(
    processGoogleUserCreated(user(), deps),
    (error: unknown) => isRetryableWelcomeError(error)
  );
  now += 2 * 60 * 1000 + 1;

  assert.equal(await processGoogleUserCreated(user(), deps), 'sent');
  assert.equal(resend.requests.length, 2);
  assert.equal(resend.acceptedCount(), 1);
  assert.equal(resend.requests[1].key, resend.requests[0].key);
  assert.equal(resend.requests[1].body, resend.requests[0].body);
  assert.equal(
    firestore.get('welcomeEmailOutbox/new-google-user')?.status,
    'SENT'
  );
});

test('transient Resend failure retries with the same idempotency key and payload', async () => {
  const firestore = new MemoryFirestore();
  let now = 1_800_000_000_000;
  const requests: Array<{ headers: HeadersInit; body: string }> = [];
  let callCount = 0;
  const deps = dependencies(firestore, {
    now: () => now,
    fetchImpl: async (_input, init) => {
      requests.push({ headers: init?.headers ?? {}, body: String(init?.body) });
      callCount += 1;
      return callCount === 1 ? response(503) : response(200);
    },
  });
  await assert.rejects(
    processGoogleUserCreated(user(), deps),
    (error: unknown) => isRetryableWelcomeError(error)
  );
  now += 60_000;
  assert.equal(
    await processGoogleUserCreated(user({ displayName: 'Changed Name' }), deps),
    'sent'
  );
  assert.equal(requests.length, 2);
  const firstHeaders = new Headers(requests[0].headers);
  const secondHeaders = new Headers(requests[1].headers);
  assert.equal(firstHeaders.get('Idempotency-Key'), 'welcome-new-google-user');
  assert.equal(
    secondHeaders.get('Idempotency-Key'),
    firstHeaders.get('Idempotency-Key')
  );
  assert.equal(requests[1].body, requests[0].body);
  const record = firestore.get('welcomeEmailOutbox/new-google-user');
  assert.equal(record?.status, 'SENT');
  assert.equal(record?.message, undefined);
});

test('permanent Resend rejection is terminal and does not retry', async () => {
  const firestore = new MemoryFirestore();
  let fetchCount = 0;
  const result = await processGoogleUserCreated(
    user(),
    dependencies(firestore, {
      fetchImpl: async () => {
        fetchCount += 1;
        return response(400);
      },
    })
  );
  assert.equal(result, 'failed');
  assert.equal(fetchCount, 1);
  const record = firestore.get('welcomeEmailOutbox/new-google-user');
  assert.equal(record?.status, 'FAILED');
  assert.equal(record?.message, undefined);
});

test('ambiguous delivery is not retried after the Resend idempotency window', async () => {
  const firestore = new MemoryFirestore();
  let now = 1_800_000_000_000;
  let fetchCount = 0;
  const deps = dependencies(firestore, {
    now: () => now,
    fetchImpl: async () => {
      fetchCount += 1;
      return response(503);
    },
  });
  await assert.rejects(processGoogleUserCreated(user(), deps));
  now += 23 * 60 * 60 * 1000;
  assert.equal(await processGoogleUserCreated(user(), deps), 'ambiguous');
  assert.equal(fetchCount, 1);
  assert.equal(
    firestore.get('welcomeEmailOutbox/new-google-user')?.status,
    'AMBIGUOUS'
  );
  assert.equal(
    firestore.get('welcomeEmailOutbox/new-google-user')?.message,
    undefined
  );
});
