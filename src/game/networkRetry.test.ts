import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyOnlineError,
  getRetryDelayMs,
  isRetryableOnlineError,
  runWithRetry,
} from './networkRetry';

test('classifyOnlineError accurately categorizes Firestore errors including wrapped JSON', () => {
  const unavailable = classifyOnlineError({ code: 'unavailable', message: 'The service is unavailable.' });
  assert.equal(unavailable.kind, 'retryable');
  assert.equal(isRetryableOnlineError({ code: 'unavailable', message: 'down' }), true);

  const wrappedPerm = new Error(
    JSON.stringify({
      error: 'Missing or insufficient permissions.',
      operationType: 'update',
      path: 'rooms/ABC123',
    }),
  );
  const perm = classifyOnlineError(wrappedPerm);
  assert.equal(perm.kind, 'permission');
  assert.equal(isRetryableOnlineError(wrappedPerm), false);

  const offline = classifyOnlineError(new Error('Failed to get document because the client is offline.'));
  assert.equal(offline.kind, 'offline');
  assert.equal(isRetryableOnlineError(new Error('Failed to get document because the client is offline.')), true);
  assert.equal(isRetryableOnlineError(new Error('Unexpected invalid state')), false);

  const stale = classifyOnlineError(new Error('STALE_TURN:Board updated — please wait for your turn.'));
  assert.equal(stale.kind, 'stale_turn');
  assert.equal(stale.userMessage, 'Board updated — please wait for your turn.');

  const authErr = classifyOnlineError({ code: 'unauthenticated', message: 'Token expired' });
  assert.equal(authErr.kind, 'auth');
});

test('runWithRetry succeeds after transient hotspot failure and does not retry permission errors', async () => {
  let calls = 0;
  const delays: number[] = [];
  const res = await runWithRetry(
    async () => {
      calls++;
      if (calls < 3) throw { code: 'unavailable', message: 'Transient hotspot drop' };
      return 'ok';
    },
    {
      maxAttempts: 4,
      sleep: async (ms) => {
        delays.push(ms);
      },
    },
  );
  assert.equal(res, 'ok');
  assert.equal(calls, 3);
  assert.equal(delays.length, 2);

  let permCalls = 0;
  await assert.rejects(() =>
    runWithRetry(
      async () => {
        permCalls++;
        throw { code: 'permission-denied', message: 'Missing or insufficient permissions.' };
      },
      { maxAttempts: 4, sleep: async () => {} },
    ),
  );
  assert.equal(permCalls, 1);
});

test('getRetryDelayMs increases monotonically', () => {
  assert.ok(getRetryDelayMs(0) < getRetryDelayMs(1));
  assert.ok(getRetryDelayMs(1) < getRetryDelayMs(2));
});
