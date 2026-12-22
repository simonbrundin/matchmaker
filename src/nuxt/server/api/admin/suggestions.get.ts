import { defineEventHandler, getQuery } from "h3";
import { listSuggestions } from "~~/server/lib/ai-suggestions";

export default defineEventHandler(async (event) => {
  const query = getQuery(event);
  const rawLimit = Number.parseInt(String(query.limit ?? "100"), 10);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(rawLimit, 1), 200)
    : 100;

  return { suggestions: await listSuggestions(limit) };
});
