import { afterEach, describe, expect, test } from "bun:test";
import { randomUUID } from "crypto";
import {
  countPushSubscriptions,
  deletePushSubscription,
  listPushSubscriptions,
  savePushSubscription,
} from "../server/lib/push-notifications";

const dbDescribe = process.env.DATABASE_URL ? describe : describe.skip;

dbDescribe("push subscriptions (DB)", () => {
  const createdEndpoints: string[] = [];

  afterEach(async () => {
    while (createdEndpoints.length > 0) {
      const endpoint = createdEndpoints.pop();
      if (endpoint) await deletePushSubscription(endpoint).catch(() => {});
    }
  });

  test("sparar, uppdaterar och raderar en prenumeration", async () => {
    const endpoint = `https://push.test/${randomUUID()}`;
    createdEndpoints.push(endpoint);
    const before = await countPushSubscriptions();

    await savePushSubscription({
      endpoint,
      p256dh: "p256dh-1",
      auth: "auth-1",
    });

    expect(await countPushSubscriptions()).toBe(before + 1);

    // Samma endpoint ska uppdatera raden, inte skapa en dubblett.
    await savePushSubscription({
      endpoint,
      p256dh: "p256dh-2",
      auth: "auth-2",
    });

    expect(await countPushSubscriptions()).toBe(before + 1);

    const rows = await listPushSubscriptions();
    const row = rows.find((candidate) => candidate.endpoint === endpoint);
    expect(row).toMatchObject({
      endpoint,
      p256dh: "p256dh-2",
      auth: "auth-2",
    });

    expect(await deletePushSubscription(endpoint)).toBe(true);
    expect(await deletePushSubscription(endpoint)).toBe(false);
    expect(await countPushSubscriptions()).toBe(before);
  });
});
