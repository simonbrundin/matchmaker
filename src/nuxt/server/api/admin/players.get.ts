import { defineEventHandler, getQuery } from "h3";
import { postgresPool } from "~~/server/lib/postgres";

export default defineEventHandler(async (event) => {
  const query = getQuery(event);
  const searchTerm =
    typeof query.search === "string" ? query.search.trim() : "";
  const onlyActive = query.active === "true";
  const searchPattern = `%${searchTerm}%`;
  const result = await postgresPool.query(
    `SELECT p.*,
            EXISTS (SELECT 1 FROM player_images pi WHERE pi.player_id = p.id) AS has_profile_image
     FROM players p
     WHERE ($1 = false OR p.is_active = true)
       AND ($2 = '' OR p.first_name ILIKE $3 OR p.last_name ILIKE $3 OR p.phone ILIKE $3)
     ORDER BY p.last_name NULLS LAST, p.first_name`,
    [onlyActive, searchTerm, searchPattern],
  );

  return { players: result.rows };
});
