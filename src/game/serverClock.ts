// Estimates the offset between Firestore server timestamps and the device's local clock
// (`serverNowMs ≈ localNowMs + offsetMs`) so clock-skewed phones never cause premature
// timeouts or falsely mark matchmaking waiting rooms as stale.

let serverClockOffsetMs = 0;
let hasCalibratedOffset = false;

export function getServerClockOffsetMs(): number {
  return serverClockOffsetMs;
}

export function hasServerClockCalibration(): boolean {
  return hasCalibratedOffset;
}

export function getEstimatedServerNowMs(localNowMs: number = Date.now()): number {
  return localNowMs + serverClockOffsetMs;
}

/**
 * Calibrates clock offset from a fresh server write or getDocFromServer/getDocsFromServer round-trip.
 * Uses the midpoint between request start and end to cancel symmetric network latency.
 */
export function recordServerClockSample(
  serverTimestampMs: number,
  localStartMs: number,
  localEndMs: number = Date.now(),
): void {
  if (!Number.isFinite(serverTimestampMs) || !Number.isFinite(localStartMs) || !Number.isFinite(localEndMs)) {
    return;
  }
  const rtt = Math.max(0, localEndMs - localStartMs);
  // Ignore samples from severely stalled requests once calibrated (> 8s),
  // but allow up to 15s on initial mobile hotspot calibration
  const maxRtt = hasCalibratedOffset ? 8000 : 15000;
  if (rtt > maxRtt) return;

  const midpointLocal = localStartMs + rtt / 2;
  const sampleOffset = serverTimestampMs - midpointLocal;

  if (!hasCalibratedOffset) {
    serverClockOffsetMs = Math.round(sampleOffset);
    hasCalibratedOffset = true;
    return;
  }

  // Jump immediately on large (> 5s) real clock shifts, smooth small network jitter
  if (Math.abs(sampleOffset - serverClockOffsetMs) > 5000) {
    serverClockOffsetMs = Math.round(sampleOffset);
  } else {
    serverClockOffsetMs = Math.round(serverClockOffsetMs * 0.65 + sampleOffset * 0.35);
  }
}

export function resetServerClockOffset(): void {
  serverClockOffsetMs = 0;
  hasCalibratedOffset = false;
}
