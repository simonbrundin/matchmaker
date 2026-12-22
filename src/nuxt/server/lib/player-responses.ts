import type { PoolClient } from "pg";
import { postgresPool } from "./postgres";

export type PlayerResponse = "ja" | "nej" | "kanske";
export type PlayerBookedStatus = "confirmed" | "declined" | "waitlist";

export interface PlayerRecord {
  id: string;
  phone: string;
  first_name: string;
  last_name: string | null;
}

export interface IncomingReplyOutcome {
  messageId: string;
  response: PlayerResponse | null;
  target: {
    bookingId: string;
    scheduledDate: string;
    scheduledTime: string;
    role: "host" | "player";
  } | null;
  hostConfirmed: boolean;
  playerStatus: PlayerBookedStatus | null;
  bookingConfirmed: boolean;
  confirmedCount: number;
}

interface ReplyTargetRow {
  booking_id: string;
  scheduled_date: string;
  scheduled_time: string;
  is_host: boolean;
  host_confirmed: boolean;
  booked_player_id: string | null;
  booked_player_status: string | null;
  booked_player_response: string | null;
}

const TARGET_PLAYERS = 4;

const NEGATIVE_PATTERN =
  /\b(kan inte|kan ej|inte kan|jag kan inte|jag kan ej|passar inte|funkar inte)\b/;
const UNDECIDED_PATTERN = /\b(kanske|vet inte|eventuellt)\b/;
const AFFIRMATIVE_PREFIXES =
  /^(ja|japp|jajamän|yes|yep|absolut|självklart|gärna|visst|kör)(\s|$)/;
const AFFIRMATIVE_PHRASES = /^(jag kan|kan spela|kan imorgon)(\s|$)/;
const BARE_CAN = /^kan(?!\s+du\b)(\s|$)/;
const NEGATIVE_PREFIXES = /^(nej|nepp|no|nix|nope|inte|ej)(\s|$)/;

function normalizeText(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[!?.,;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Tolkar ett SMS-svar från en spelare/värd som ja, nej eller kanske.
 * Returnerar null när texten inte går att tolka som ett svar.
 */
export function parsePlayerResponse(text: string): PlayerResponse | null {
  const normalized = normalizeText(text);
  if (!normalized) return null;

  if (NEGATIVE_PREFIXES.test(normalized) || NEGATIVE_PATTERN.test(normalized)) {
    return "nej";
  }
  if (UNDECIDED_PATTERN.test(normalized)) {
    return "kanske";
  }
  if (
    AFFIRMATIVE_PREFIXES.test(normalized) ||
    AFFIRMATIVE_PHRASES.test(normalized) ||
    BARE_CAN.test(normalized)
  ) {
    return "ja";
  }
  return null;
}

function bookedStatusForResponse(
  response: PlayerResponse,
): PlayerBookedStatus {
  if (response === "ja") return "confirmed";
  if (response === "nej") return "declined";
  return "waitlist";
}

/**
 * Normaliserar ett telefonnummer till rena siffror och gör om svenska
 * nationella nummer (07.../00 46...) till internationell form utan +.
 */
export function normalizePhoneDigits(phone: string): string {
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (/^0[1-9]\d{7,8}$/.test(digits)) digits = `46${digits.slice(1)}`;
  return digits;
}

/**
 * Slår upp spelare på telefonnummer. Först exakt matchning, sedan jämförelse
 * av normaliserade nummer så att t.ex. 070... och +4670... matchar samma rad.
 */
export async function findPlayerByPhone(
  phone: string,
): Promise<PlayerRecord | null> {
  const exact = await postgresPool.query<PlayerRecord>(
    `SELECT * FROM players WHERE phone = $1 LIMIT 1`,
    [phone],
  );
  if (exact.rows[0]) return exact.rows[0];

  const normalized = normalizePhoneDigits(phone);
  if (normalized.length < 7) return null;

  const all = await postgresPool.query<PlayerRecord>(
    `SELECT * FROM players WHERE phone IS NOT NULL`,
  );
  return (
    all.rows.find((p) => normalizePhoneDigits(p.phone) === normalized) ?? null
  );
}

/**
 * Hittar den senaste obesvarade utgående inbjudan (värd- eller
 * spelarinbjudan) som spelaren kan svara på.
 */
async function findReplyTarget(
  client: PoolClient,
  playerId: string,
): Promise<ReplyTargetRow | null> {
  const result = await client.query<ReplyTargetRow>(
    `SELECT
       b.id AS booking_id,
       b.scheduled_date::text AS scheduled_date,
       b.scheduled_time::text AS scheduled_time,
       (b.host_player_id = $1) AS is_host,
       b.host_confirmed,
       bp.id AS booked_player_id,
       bp.status AS booked_player_status,
       bp.response AS booked_player_response
     FROM messages m
     JOIN bookings b ON b.id = m.booking_id
     LEFT JOIN booked_players bp
       ON bp.booking_id = b.id AND bp.player_id = $1
     WHERE m.player_id = $1
       AND m.direction = 'outgoing'
       AND m.booking_id IS NOT NULL
       AND m.response IS NULL
       AND b.status = 'pending'
       AND b.scheduled_date >= CURRENT_DATE
       AND (
         (b.host_player_id = $1 AND b.host_confirmed = FALSE)
         OR (bp.id IS NOT NULL AND bp.status = 'invited' AND bp.response IS NULL)
       )
     ORDER BY m.sent_at DESC
     LIMIT 1`,
    [playerId],
  );
  return result.rows[0] ?? null;
}

/**
 * Sparar ett inkommande SMS och applicerar ett tolkat svar på bokningen:
 * - värdens "ja" sätter bookings.host_confirmed
 * - inbjuden spelares svar uppdaterar booked_players och bekräftar bokningen
 *   när fyra spelare har tackat ja
 * - utgående inbjudningar markeras med response/response_received_at
 */
export async function handleIncomingPlayerSms(
  playerId: string,
  text: string,
): Promise<IncomingReplyOutcome> {
  const response = parsePlayerResponse(text);
  const client = await postgresPool.connect();

  try {
    await client.query("BEGIN");

    const target = response ? await findReplyTarget(client, playerId) : null;

    const inserted = await client.query(
      `INSERT INTO messages (booking_id, player_id, direction, content)
       VALUES ($1, $2, 'incoming', $3)
       RETURNING id`,
      [target?.booking_id ?? null, playerId, text],
    );
    const messageId = inserted.rows[0].id as string;

    let hostConfirmed = false;
    let playerStatus: PlayerBookedStatus | null = null;
    let bookingConfirmed = false;
    let confirmedCount = 0;
    let role: "host" | "player" | null = null;

    if (response && target) {
      await client.query(
        `UPDATE messages
         SET response = $1, response_received_at = NOW()
         WHERE booking_id = $2 AND player_id = $3
           AND direction = 'outgoing' AND response IS NULL`,
        [response, target.booking_id, playerId],
      );

      const hostActionable = target.is_host && !target.host_confirmed;
      const bookedPlayerActionable =
        target.booked_player_id !== null &&
        target.booked_player_status === "invited" &&
        target.booked_player_response === null;

      if (hostActionable) {
        role = "host";
        if (response === "ja") {
          await client.query(
            `UPDATE bookings SET host_confirmed = TRUE WHERE id = $1`,
            [target.booking_id],
          );
          hostConfirmed = true;
        }
      }

      if (bookedPlayerActionable && target.booked_player_id) {
        role = role ?? "player";
        playerStatus = bookedStatusForResponse(response);
        await client.query(
          `UPDATE booked_players
           SET response = $1, status = $2, responded_at = NOW()
           WHERE id = $3`,
          [response, playerStatus, target.booked_player_id],
        );

        const countResult = await client.query<{ count: number }>(
          `SELECT COUNT(*)::int AS count FROM booked_players
           WHERE booking_id = $1 AND status = 'confirmed'`,
          [target.booking_id],
        );
        confirmedCount = countResult.rows[0]?.count ?? 0;

        if (confirmedCount >= TARGET_PLAYERS) {
          await client.query(
            `UPDATE bookings SET status = 'confirmed'
             WHERE id = $1 AND status = 'pending'`,
            [target.booking_id],
          );
          bookingConfirmed = true;
        }
      }
    }

    await client.query("COMMIT");

    return {
      messageId,
      response,
      target:
        target && role
          ? {
              bookingId: target.booking_id,
              scheduledDate: target.scheduled_date,
              scheduledTime: target.scheduled_time,
              role,
            }
          : null,
      hostConfirmed,
      playerStatus,
      bookingConfirmed,
      confirmedCount,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
