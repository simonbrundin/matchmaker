import { defineEventHandler } from "h3";
import {
  countPushSubscriptions,
  getPushConfig,
} from "~~/server/lib/push-notifications";

export default defineEventHandler(async () => {
  const config = getPushConfig();
  let subscriptionCount = 0;
  let databaseReady = true;

  try {
    subscriptionCount = await countPushSubscriptions();
  } catch (error) {
    databaseReady = false;
    console.error("[push] kunde inte räkna prenumerationer:", error);
  }

  return {
    configured: Boolean(config),
    publicKey: config?.publicKey ?? null,
    subscriptionCount,
    databaseReady,
  };
});
