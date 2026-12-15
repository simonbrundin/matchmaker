import {
  defineEventHandler,
  getRouterParam,
  readBody,
  createError,
} from "h3";
import { postgresPool } from "~~/server/lib/postgres";
import {
  deletePlayerImage,
  savePlayerImageFromUrl,
} from "~~/server/lib/player-images";

export default defineEventHandler(async (event) => {
  const playerId = getRouterParam(event, "id");
  if (!playerId) {
    throw createError({ statusCode: 400, message: "id required" });
  }

  const body = await readBody(event);
  const current = await postgresPool.query<{ profile_image_url: string | null }>(
    "SELECT profile_image_url FROM players WHERE id = $1",
    [playerId],
  );
  if (current.rowCount === 0) {
    throw createError({ statusCode: 404, message: "Player not found" });
  }
  const currentImageUrl = current.rows[0]?.profile_image_url ?? null;

  const result = await postgresPool.query(
    `UPDATE players
     SET first_name = COALESCE($1, first_name),
         last_name = $2,
         phone = COALESCE($3, phone),
         elo = COALESCE($4, elo),
         is_active = COALESCE($5, is_active),
         profile_image_url = CASE WHEN $6 THEN $7 ELSE profile_image_url END
     WHERE id = $8
     RETURNING *`,
    [
      body.first_name ?? body.name ?? null,
      body.last_name ?? null,
      body.phone ?? null,
      body.elo ?? null,
      body.is_active ?? null,
      body.profile_image_url !== undefined,
      body.profile_image_url || null,
      playerId,
    ],
  );

  if (body.profile_image_url !== undefined) {
    if (!body.profile_image_url) {
      await deletePlayerImage(playerId);
    } else if (body.profile_image_url !== currentImageUrl) {
      // Ny bild-URL: ta bort gamla bilden och hämta den nya.
      await deletePlayerImage(playerId);
      await savePlayerImageFromUrl(playerId, body.profile_image_url);
    }
  }

  return { success: true, player: result.rows[0] };
});
