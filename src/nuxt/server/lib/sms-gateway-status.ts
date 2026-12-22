export interface SMSDevice {
  id?: string;
  name?: string;
  state?: string;
  lastSeen?: string;
}

export interface GatewayDeviceStatus {
  name: string | null;
  state: string | null;
  lastSeen: string | null;
  online: boolean;
}

export interface GatewaySummary {
  online: boolean;
  device: GatewayDeviceStatus | null;
}

export interface SmsMessageState {
  state?: string;
  status?: string;
  createdAt?: string;
}

export interface GatewayHealth {
  gatewayOnline: boolean;
  device: GatewayDeviceStatus | null;
  pendingMessages: number;
  oldestPendingAt: string | null;
  stalePending: boolean;
}

export const DEVICE_ONLINE_MAX_AGE_MS = 5 * 60 * 1000;
export const PENDING_STALE_MS = 15_000;

function parseLastSeen(lastSeen: string | null): number {
  if (!lastSeen) return Number.NaN;
  return Date.parse(lastSeen);
}

/**
 * Sammanfattar SMS-gateway-enheter och väljer enheten med senaste lastSeen.
 */
export function summarizeGatewayDevices(
  devices: SMSDevice[],
  nowMs: number = Date.now(),
  maxAgeMs: number = DEVICE_ONLINE_MAX_AGE_MS,
): GatewaySummary {
  const statuses: GatewayDeviceStatus[] = devices.map((device) => {
    const lastSeen = device.lastSeen ?? null;
    const seenAt = parseLastSeen(lastSeen);
    return {
      name: device.name ?? null,
      state: device.state ?? null,
      lastSeen,
      online: Number.isFinite(seenAt) && nowMs - seenAt <= maxAgeMs,
    };
  });

  statuses.sort((a, b) => {
    const aTime = parseLastSeen(a.lastSeen);
    const bTime = parseLastSeen(b.lastSeen);
    const safeA = Number.isFinite(aTime) ? aTime : -Infinity;
    const safeB = Number.isFinite(bTime) ? bTime : -Infinity;
    return safeB - safeA;
  });

  return {
    online: statuses.some((status) => status.online),
    device: statuses[0] ?? null,
  };
}

/**
 * Hälsostatus för SMS-gatewayen. lastSeen uppdateras bara när enheten hanterar
 * SMS, så en online telefon som varit tyst en stund har gammal lastSeen. Vi
 * räknar därför som offline först när SMS ligger kvar som Pending längre än
 * PENDING_STALE_MS.
 */
export function summarizeGatewayHealth(
  devices: SMSDevice[],
  messages: SmsMessageState[],
  nowMs: number = Date.now(),
): GatewayHealth {
  const pending = messages.filter((message) => {
    const state = String(message.state ?? message.status ?? "").toLowerCase();
    return state === "pending" || state === "queued";
  });

  let oldestMs: number | null = null;
  for (const message of pending) {
    const time = message.createdAt ? Date.parse(message.createdAt) : Number.NaN;
    if (!Number.isFinite(time)) continue;
    if (oldestMs === null || time < oldestMs) oldestMs = time;
  }

  const oldestPendingAt = oldestMs === null ? null : new Date(oldestMs).toISOString();
  const stalePending = oldestMs !== null && nowMs - oldestMs > PENDING_STALE_MS;

  const summary = summarizeGatewayDevices(devices, nowMs);
  const hasActiveDevice =
    summary.device !== null &&
    String(summary.device.state ?? "").toLowerCase() === "active";

  return {
    gatewayOnline: hasActiveDevice && !stalePending,
    device: summary.device,
    pendingMessages: pending.length,
    oldestPendingAt,
    stalePending,
  };
}
