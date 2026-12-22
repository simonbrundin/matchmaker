import { createError, defineEventHandler } from "h3";
import {
  CashcardPackageError,
  requestPackageStatus,
} from "~~/server/lib/cashcard-package";

export default defineEventHandler(async () => {
  try {
    return await requestPackageStatus();
  } catch (error) {
    if (error instanceof CashcardPackageError) {
      throw createError({
        statusCode: error.statusCode,
        message: error.message,
      });
    }
    throw error;
  }
});
