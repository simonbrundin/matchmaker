import { describe, expect, test } from "bun:test";
import {
  summarizeGatewayDevices,
  summarizeGatewayHealth,
} from "../server/lib/sms-gateway-status";

const NOW = Date.parse("2026-12-22T20:12:00Z");

describe("summarizeGatewayDevices", () => {
  test("online när senaste lastSeen är färsk", () => {
    const summary = summarizeGatewayDevices(
      [
        {
          name: "HUAWEI/FIG-LX1",
          state: "Active",
          lastSeen: "2026-12-22T20:11:00Z",
        },
      ],
      NOW,
    );

    expect(summary.online).toBe(true);
    expect(summary.device).toMatchObject({
      name: "HUAWEI/FIG-LX1",
      state: "Active",
      online: true,
    });
  });

  test("offline när state säger Active men lastSeen är gammal", () => {
    const summary = summarizeGatewayDevices(
      [
        {
          name: "HUAWEI/FIG-LX1",
          state: "Active",
          lastSeen: "2026-12-22T19:44:40Z",
        },
      ],
      NOW,
    );

    expect(summary.online).toBe(false);
    expect(summary.device?.online).toBe(false);
  });

  test("väljer enheten med senaste lastSeen", () => {
    const summary = summarizeGatewayDevices(
      [
        {
          name: "Gammal telefon",
          state: "Active",
          lastSeen: "2026-12-22T19:00:00Z",
        },
        {
          name: "Ny telefon",
          state: "Active",
          lastSeen: "2026-12-22T20:10:00Z",
        },
      ],
      NOW,
    );

    expect(summary.online).toBe(true);
    expect(summary.device?.name).toBe("Ny telefon");
  });

  test("offline utan lastSeen eller ogiltigt datum", () => {
    const summary = summarizeGatewayDevices(
      [
        { name: "A", state: "Active" },
        { name: "B", state: "Active", lastSeen: "inte-ett-datum" },
      ],
      NOW,
    );

    expect(summary.online).toBe(false);
    expect(summary.device).not.toBeNull();
  });

  test("ingen enhet ger offline och device null", () => {
    expect(summarizeGatewayDevices([], NOW)).toEqual({
      online: false,
      device: null,
    });
  });
});

describe("summarizeGatewayHealth", () => {
  const devices = [
    {
      name: "HUAWEI/FIG-LX1",
      state: "Active",
      lastSeen: "2026-12-22T19:00:00Z",
    },
  ];

  test("online när senaste Pending är färsk", () => {
    const health = summarizeGatewayHealth(
      devices,
      [{ state: "Pending", createdAt: "2026-12-22T20:11:55Z" }],
      NOW,
    );

    expect(health.gatewayOnline).toBe(true);
    expect(health.pendingMessages).toBe(1);
    expect(health.stalePending).toBe(false);
  });

  test("offline när Pending är äldre än 15 sekunder", () => {
    const health = summarizeGatewayHealth(
      devices,
      [{ state: "Pending", createdAt: "2026-12-22T20:11:30Z" }],
      NOW,
    );

    expect(health.gatewayOnline).toBe(false);
    expect(health.stalePending).toBe(true);
    expect(health.oldestPendingAt).toBe("2026-12-22T20:11:30.000Z");
  });

  test("online med Active-enhet trots gammal lastSeen när kön är tom", () => {
    const health = summarizeGatewayHealth(devices, [], NOW);

    expect(health.gatewayOnline).toBe(true);
    expect(health.pendingMessages).toBe(0);
  });

  test("offline utan enheter", () => {
    const health = summarizeGatewayHealth([], [], NOW);
    expect(health.gatewayOnline).toBe(false);
    expect(health.device).toBeNull();
  });
});
