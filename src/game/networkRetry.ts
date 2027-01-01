export type OnlineErrorKind =
  | 'retryable'
  | 'auth'
  | 'stale_turn'
  | 'match_ended'
  | 'room_closed'
  | 'permission'
  | 'offline'
  | 'unknown';

function extractErrorCodeAndMessage(err: unknown): { code: string; message: string } {
  if (!err) return { code: '', message: '' };
  const obj = err as { code?: unknown; message?: unknown };
  const directCode = typeof obj.code === 'string' ? obj.code.toLowerCase() : '';
  const rawMsg =
    err instanceof Error ? err.message : typeof obj.message === 'string' ? obj.message : String(err);

  // Unwrap JSON error info thrown by handleFirestoreError()
  if (rawMsg.startsWith('{') && rawMsg.includes('"error"')) {
    try {
      const parsed = JSON.parse(rawMsg) as { error?: string };
      const inner = typeof parsed.error === 'string' ? parsed.error : rawMsg;
      return { code: directCode, message: inner };
    } catch {
      // fall through
    }
  }
  return { code: directCode, message: rawMsg };
}

export function classifyOnlineError(err: unknown): {
  kind: OnlineErrorKind;
  userMessage: string;
  rawMessage: string;
} {
  const { code, message } = extractErrorCodeAndMessage(err);
  const lower = `${code} ${message}`.toLowerCase();

  if (message.startsWith('STALE_TURN:')) {
    return {
      kind: 'stale_turn',
      userMessage: message.replace('STALE_TURN:', '').trim() || 'Board updated — wait for your turn.',
      rawMessage: message,
    };
  }
  if (message.startsWith('MATCH_ENDED:')) {
    return {
      kind: 'match_ended',
      userMessage: message.replace('MATCH_ENDED:', '').trim() || 'This match has already ended.',
      rawMessage: message,
    };
  }
  if (message.startsWith('ROOM_CLOSED:')) {
    return {
      kind: 'room_closed',
      userMessage: message.replace('ROOM_CLOSED:', '').trim() || 'Match room was closed.',
      rawMessage: message,
    };
  }

  if (
    lower.includes('unauthenticated') ||
    lower.includes('token-expired') ||
    lower.includes('user-token-expired') ||
    lower.includes('sign in with google')
  ) {
    return {
      kind: 'auth',
      userMessage: 'Session refreshed — please try again or sign in again.',
      rawMessage: message,
    };
  }

  if (
    lower.includes('client is offline') ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network-request-failed') ||
    lower.includes('err_internet_disconnected') ||
    lower.includes('err_network_changed') ||
    lower.includes('err_connection_reset') ||
    lower.includes('err_connection_closed') ||
    lower.includes('err_name_not_resolved')
  ) {
    return {
      kind: 'offline',
      userMessage: 'Connection lost — check mobile data / Wi-Fi signal.',
      rawMessage: message,
    };
  }

  if (
    code === 'unavailable' ||
    code === 'aborted' ||
    code === 'deadline-exceeded' ||
    code === 'internal' ||
    code === 'resource-exhausted' ||
    lower.includes('unavailable') ||
    lower.includes('could not reach cloud firestore') ||
    lower.includes('deadline-exceeded') ||
    lower.includes('transaction lock') ||
    lower.includes('too much contention') ||
    lower.includes('aborted') ||
    lower.includes('timed out') ||
    lower.includes('network timeout')
  ) {
    return {
      kind: 'retryable',
      userMessage: 'Slow connection — could not reach server. Please try again.',
      rawMessage: message,
    };
  }

  if (
    code === 'permission-denied' ||
    lower.includes('permission-denied') ||
    lower.includes('missing or insufficient permissions')
  ) {
    return {
      kind: 'permission',
      userMessage: 'Move out of sync or rejected by room rules. Refreshing board...',
      rawMessage: message,
    };
  }

  return {
    kind: 'unknown',
    userMessage: 'Could not submit move right now. Please try again.',
    rawMessage: message,
  };
}

export function isRetryableOnlineError(err: unknown): boolean {
  const { kind } = classifyOnlineError(err);
  return kind === 'retryable' || kind === 'offline' || kind === 'auth';
}

export function getRetryDelayMs(attemptIndex: number, randomJitter: number = 0): number {
  const base = [450, 1100, 2200, 3500];
  const raw = base[Math.max(0, Math.min(base.length - 1, attemptIndex))];
  return Math.round(raw + Math.max(0, Math.min(250, randomJitter)));
}

export async function runWithRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: {
    maxAttempts?: number;
    sleep?: (ms: number) => Promise<void>;
    onRetry?: (nextAttempt: number, maxAttempts: number, kind: OnlineErrorKind, err: unknown) => Promise<void> | void;
  } = {},
): Promise<T> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 4);
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation(attempt);
    } catch (err) {
      lastError = err;
      const classified = classifyOnlineError(err);
      const canRetry =
        attempt < maxAttempts &&
        (classified.kind === 'retryable' || classified.kind === 'offline' || classified.kind === 'auth');
      if (!canRetry) {
        throw err;
      }
      if (options.onRetry) {
        await options.onRetry(attempt + 1, maxAttempts, classified.kind, err);
      }
      await sleep(getRetryDelayMs(attempt - 1, Math.random() * 180));
    }
  }
  throw lastError;
}
