import { createError, defineEventHandler, readBody } from "h3";
import { deletePushSubscription } from "~~/server/lib/push-notifications";

export default defineEventHandler(async (event) => {
  const body = await readBody(event);
  const endpoint =
    typeof body?.endpoint === "string" ? body.endpoint.trim() : "";

  if (!endpoint) {
    throw createError({ statusCode: 400, message: "endpoint krävs" });
  }

  await deletePushSubscription(endpoint);
  return { success: true };
});
