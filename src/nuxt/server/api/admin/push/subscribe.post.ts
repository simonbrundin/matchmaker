import { createError, defineEventHandler, readBody } from "h3";
import {
  PushSubscriptionError,
  savePushSubscription,
  validatePushSubscription,
} from "~~/server/lib/push-notifications";

export default defineEventHandler(async (event) => {
  try {
    const body = await readBody(event);
    const subscription = validatePushSubscription(body);
    await savePushSubscription(subscription);
    return { success: true };
  } catch (error) {
    if (error instanceof PushSubscriptionError) {
      throw createError({
        statusCode: error.statusCode,
        message: error.message,
      });
    }
    throw error;
  }
});
