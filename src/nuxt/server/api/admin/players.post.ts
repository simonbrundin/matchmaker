import { defineEventHandler, readBody, createError } from "h3";
import { postgresPool } from "~~/server/lib/postgres";
import { savePlayerImageFromUrl } from "~~/server/lib/player-images";

export default defineEventHandler(async (event) => {
  const body = await readBody(event);
  const firstName = body.first_name || body.name;

  if (!body.phone) {
    throw createError({ statusCode: 400, message: "phone required" });
  }
  if (!firstName) {
    throw createError({
      statusCode: 400,
      message: "first_name or name required",
    });
  }

  try {
    const result = await postgresPool.query(
      `INSERT INTO players (phone, first_name, last_name, elo, profile_image_url)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [
        body.phone,
        firstName,
        body.last_name || null,
        body.elo || 1200,
        body.profile_image_url || null,
      ],
    );

    if (body.profile_image_url) {
      await savePlayerImageFromUrl(result.rows[0].id, body.profile_image_url);
    }

    return { success: true, player: result.rows[0] };
  } catch (error: any) {
    if (error.code === "23505") {
      throw createError({
        statusCode: 409,
        message: "Player with this phone already exists",
      });
    }
    throw createError({ statusCode: 400, message: error.message });
  }
});
