import { createError, defineEventHandler, readBody } from "h3";
import {
  applySuggestionDecision,
  SuggestionError,
} from "~~/server/lib/ai-suggestions";

export default defineEventHandler(async (event) => {
  const body = await readBody(event);
  const { suggestionId, approved, customResponse } = body;

  if (!suggestionId) {
    throw createError({ statusCode: 400, message: "suggestionId required" });
  }

  try {
    const result = await applySuggestionDecision({
      suggestionId,
      approved: Boolean(approved),
      customResponse:
        typeof customResponse === "string" ? customResponse : undefined,
    });
    return { success: true, approved: result.approved };
  } catch (error) {
    if (error instanceof SuggestionError) {
      throw createError({
        statusCode: error.statusCode,
        message: error.message,
      });
    }
    throw error;
  }
});
