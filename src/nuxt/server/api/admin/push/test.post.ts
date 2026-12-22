import { createError, defineEventHandler, readBody } from "h3";
import {
  buildAdminPushPayload,
  sendPushToAll,
} from "~~/server/lib/push-notifications";

export default defineEventHandler(async (event) => {
  const body = await readBody(event).catch(() => ({}));
  const message =
    typeof body?.message === "string" && body.message.trim()
      ? body.message.trim()
      : "Testnotis från Matchmaker";

  const result = await sendPushToAll(
    buildAdminPushPayload(message, { url: "/admin/notiser" }),
  );

  if (!result.configured) {
    throw createError({
      statusCode: 503,
      message: "Push är inte konfigurerat (VAPID-nycklar saknas)",
    });
  }

  return {
    success: result.delivered > 0,
    ...result,
  };
});
