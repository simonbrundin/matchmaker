/**
 * GET /api/admin/players/:id/image
 *
 * Returnerar spelarens sparade profilbild (bytes). 404 om spelaren saknar bild.
 */
import {
  defineEventHandler,
  getRouterParam,
  createError,
  setResponseHeader,
} from "h3";
import { postgresPool } from "~~/server/lib/postgres";

export default defineEventHandler(async (event) => {
  const playerId = getRouterParam(event, "id");
  if (!playerId) {
    throw createError({ statusCode: 400, message: "id required" });
  }

  const result = await postgresPool.query<{
    content_type: string;
    data: Buffer;
  }>("SELECT content_type, data FROM player_images WHERE player_id = $1", [
    playerId,
  ]);
  const row = result.rows[0];
  if (!row) {
    throw createError({ statusCode: 404, message: "Player has no image" });
  }

  setResponseHeader(event, "Content-Type", row.content_type);
  setResponseHeader(event, "Cache-Control", "private, max-age=300");
  return row.data;
});
