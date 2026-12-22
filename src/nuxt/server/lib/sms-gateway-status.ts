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

export const DEVICE_ONLINE_MAX_AGE_MS = 5 * 60 * 1000;

function parseLastSeen(lastSeen: string | null): number {
  if (!lastSeen) return Number.NaN;
  return Date.parse(lastSeen);
}

/**
 * Sammanfattar SMS-gateway-enheter. En enhet räknas som online om dess
 * lastSeen är högst maxAgeMs gammal - state kan stå kvar som "Active" långt
 * efter att appen tappat kontakten.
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
