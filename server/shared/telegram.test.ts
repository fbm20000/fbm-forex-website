import assert from 'node:assert/strict';
import test from 'node:test';
import { dispatchOwnerAlerts } from './telegram.js';

test('rejects direct macro alerts that bypass scheduler idempotency', async () => {
  const result = await dispatchOwnerAlerts({
    ownerUser: {
      uid: 'owner-uid',
      email: 'owner@example.com',
      emailVerified: true,
    },
    body: { alertType: 'mAcRo_eVeNt', title: 'US CPI' },
    requestOriginMeta: {},
  });

  assert.equal(result.status, 409);
  assert.equal(
    result.body.error,
    'Macro alerts must use the scheduled macro alert endpoint.'
  );
});
