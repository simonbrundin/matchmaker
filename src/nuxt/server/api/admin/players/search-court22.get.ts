/**
 * GET /api/admin/players/search-court22?q=Simon
 *
 * Söker spelare i Court22 (`POST /player/v2/users/query`) och returnerar namn,
 * profilbild, stad och kontaktfält. Cachar i 5 minuter.
 */
import { defineEventHandler, getQuery, createError } from "h3";
import {
  getCourt22Client,
  type Court22PlayerResult,
} from "~~/server/lib/court22";

const cache = new Map<
  string,
  { data: Court22PlayerResult[]; expires: number }
>();
const CACHE_TTL_MS = 5 * 60 * 1000;

export default defineEventHandler(async (event) => {
  const q = ((getQuery(event).q as string) ?? "").trim();
  if (q.length < 2) {
    return { results: [] };
  }

  const cached = cache.get(q);
  if (cached && cached.expires > Date.now()) {
    return { results: cached.data, cached: true };
  }

  try {
    const results = await getCourt22Client().searchUsers(q);
    cache.set(q, { data: results, expires: Date.now() + CACHE_TTL_MS });
    return { results, cached: false };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Court22-sökning misslyckades";
    throw createError({
      statusCode: 502,
      message,
    });
  }
});
