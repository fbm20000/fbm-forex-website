import assert from 'node:assert/strict';
import test from 'node:test';
import { countFirebaseAuthenticationUsers } from './registeredUsers.js';

test('requests and returns only the Firebase Authentication account count', async () => {
  let requestUrl = '';
  let requestInit: RequestInit | undefined;
  const count = await countFirebaseAuthenticationUsers(
    'fbm-forex',
    'server-access-token',
    async (input, init) => {
      requestUrl = String(input);
      requestInit = init;
      return new Response(JSON.stringify({ recordsCount: '42' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  );

  assert.equal(count, 42);
  assert.equal(
    requestUrl,
    'https://identitytoolkit.googleapis.com/v1/projects/fbm-forex/accounts:query'
  );
  assert.equal(requestInit?.method, 'POST');
  assert.equal(
    new Headers(requestInit?.headers).get('authorization'),
    'Bearer server-access-token'
  );
  assert.deepEqual(JSON.parse(String(requestInit?.body)), {
    returnUserInfo: false,
  });
});

test('rejects invalid counts and failed Identity Platform requests', async () => {
  await assert.rejects(
    countFirebaseAuthenticationUsers('fbm-forex', 'token', async () =>
      new Response(JSON.stringify({ recordsCount: 'not-a-count' }), {
        status: 200,
      })
    ),
    /invalid account count/
  );
  await assert.rejects(
    countFirebaseAuthenticationUsers('fbm-forex', 'token', async () =>
      new Response(null, { status: 403 })
    ),
    /HTTP 403/
  );
});

test('passes x-goog-user-project header when quotaProjectId is specified', async () => {
  let capturedHeaders: Headers | undefined;
  const count = await countFirebaseAuthenticationUsers(
    'fbm-forex',
    'adc-token',
    async (_input, init) => {
      capturedHeaders = new Headers(init?.headers);
      return new Response(JSON.stringify({ recordsCount: 7 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
    { quotaProjectId: 'fbm-forex' }
  );

  assert.equal(count, 7);
  assert.equal(capturedHeaders?.get('x-goog-user-project'), 'fbm-forex');
});
