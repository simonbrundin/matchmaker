import { afterEach, describe, expect, test } from "bun:test";
import {
  buildAdminPushPayload,
  getPushConfig,
  isExpiredSubscriptionError,
  MAX_NOTIFICATION_BODY_LENGTH,
  PushSubscriptionError,
  validatePushSubscription,
} from "../server/lib/push-notifications";

describe("validatePushSubscription", () => {
  test("accepterar en giltig HTTPS-prenumeration och trimsar värden", () => {
    const result = validatePushSubscription({
      endpoint: " https://web.push.apple.com/abc ",
      keys: { p256dh: " p256dh-key ", auth: " auth-key " },
    });

    expect(result).toEqual({
      endpoint: "https://web.push.apple.com/abc",
      p256dh: "p256dh-key",
      auth: "auth-key",
    });
  });

  test("avvisar endpoint utan https", () => {
    expect(() =>
      validatePushSubscription({
        endpoint: "http://example.com/push",
        keys: { p256dh: "p256dh-key", auth: "auth-key" },
      }),
    ).toThrow(PushSubscriptionError);
  });

  test("avvisar saknade nycklar", () => {
    expect(() =>
      validatePushSubscription({
        endpoint: "https://example.com/push",
        keys: {},
      }),
    ).toThrow("keys.p256dh krävs");
  });

  test("avvisar tom endpoint", () => {
    expect(() =>
      validatePushSubscription({
        endpoint: "   ",
        keys: { p256dh: "p256dh-key", auth: "auth-key" },
      }),
    ).toThrow("endpoint krävs");
  });
});

describe("buildAdminPushPayload", () => {
  test("använder standardvärden för titel och url", () => {
    const payload = buildAdminPushPayload("  Nytt SMS från spelare  ");

    expect(payload).toEqual({
      title: "Matchmaker",
      body: "Nytt SMS från spelare",
      url: "/admin",
    });
  });

  test("behåller egna titel- och urlvärden", () => {
    const payload = buildAdminPushPayload("Nytt SMS", {
      title: "Nytt SMS från Emma",
      url: "/admin/inbox",
    });

    expect(payload.title).toBe("Nytt SMS från Emma");
    expect(payload.url).toBe("/admin/inbox");
  });

  test("kortar av mycket långa meddelanden", () => {
    const payload = buildAdminPushPayload("a".repeat(5000));

    expect(payload.body.length).toBe(MAX_NOTIFICATION_BODY_LENGTH);
    expect(payload.body.endsWith("…")).toBe(true);
  });

  test("tom text ger en rimlig brödtext", () => {
    expect(buildAdminPushPayload("   ").body).toBe("Ny händelse i Matchmaker");
  });
});

describe("getPushConfig", () => {
  const envNames = [
    "NUXT_PUSH_VAPID_PUBLIC_KEY",
    "NUXT_PUSH_VAPID_PRIVATE_KEY",
    "NUXT_PUSH_VAPID_SUBJECT",
    "PUSH_VAPID_PUBLIC_KEY",
    "PUSH_VAPID_PRIVATE_KEY",
    "PUSH_VAPID_SUBJECT",
  ];
  const original = Object.fromEntries(
    envNames.map((name) => [name, process.env[name]]),
  );

  function setEnv(values: Record<string, string>) {
    for (const name of envNames) delete process.env[name];
    Object.assign(process.env, values);
  }

  afterEach(() => {
    for (const name of envNames) {
      const value = original[name];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  test("null när VAPID-nycklarna saknas", () => {
    setEnv({});
    expect(getPushConfig()).toBeNull();
  });

  test("läser NUXT_*-variabler och standardsubject", () => {
    setEnv({
      NUXT_PUSH_VAPID_PUBLIC_KEY: " pub ",
      NUXT_PUSH_VAPID_PRIVATE_KEY: " priv ",
    });

    expect(getPushConfig()).toEqual({
      publicKey: "pub",
      privateKey: "priv",
      subject: "mailto:admin@simonbrundin.com",
    });
  });

  test("vanliga namn fungerar i lokal .env när NUXT_ saknas", () => {
    setEnv({
      PUSH_VAPID_PUBLIC_KEY: "dev-pub",
      PUSH_VAPID_PRIVATE_KEY: "dev-priv",
      PUSH_VAPID_SUBJECT: "mailto:dev@example.com",
    });

    expect(getPushConfig()).toEqual({
      publicKey: "dev-pub",
      privateKey: "dev-priv",
      subject: "mailto:dev@example.com",
    });
  });
});

describe("isExpiredSubscriptionError", () => {
  test("404 och 410 betyder att prenumerationen är död", () => {
    expect(isExpiredSubscriptionError({ statusCode: 404 })).toBe(true);
    expect(isExpiredSubscriptionError({ statusCode: 410 })).toBe(true);
  });

  test("andra fel är inte döda prenumerationer", () => {
    expect(isExpiredSubscriptionError({ statusCode: 500 })).toBe(false);
    expect(isExpiredSubscriptionError(new Error("nätverk"))).toBe(false);
    expect(isExpiredSubscriptionError(null)).toBe(false);
  });
});
