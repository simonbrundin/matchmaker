import { createError, defineEventHandler, readBody } from "h3";
import { sendTopupCode, TopupError } from "~~/server/lib/cashcard-topup";

export default defineEventHandler(async (event) => {
  const body = await readBody(event);

  try {
    return await sendTopupCode(body?.code);
  } catch (error) {
    if (error instanceof TopupError) {
      throw createError({
        statusCode: error.statusCode,
        message: error.message,
      });
    }
    throw error;
  }
});
