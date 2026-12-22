import { postgresPool } from "./postgres";
import { getSMSClient } from "./sms-gateway";

export class SuggestionError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "SuggestionError";
    this.statusCode = statusCode;
  }
}

export interface SuggestionDecision {
  suggestionId: string;
  approved: boolean;
  customResponse?: string;
}

export interface SuggestionDecisionResult {
  suggestionId: string;
  approved: boolean;
  responseText?: string;
}

export interface SuggestionDecisionDeps {
  sendSms?: (phone: string, text: string) => Promise<void>;
}

export interface SuggestionKeyboard {
  inline_keyboard: Array<Array<{ text: string; callback_data: string }>>;
}

export interface SuggestionListRow {
  id: string;
  player_id: string;
  incoming_message: string;
  ai_suggested_response: string;
  ai_confidence: number;
  approved: boolean | null;
  created_at: string;
  telegram_message_id: number | null;
  player: {
    id: string;
    first_name: string;
    last_name: string | null;
    phone: string;
  };
}

interface SuggestionWithPlayer {
  id: string;
  player_id: string;
  ai_suggested_response: string;
  approved: boolean | null;
  player_phone: string;
  player_first_name: string;
}

/**
 * Tolkar callback_data från AI-förslagets Telegram-knappar.
 */
export function parseSuggestionCallback(
  data: string,
): { action: "approve" | "reject"; suggestionId: string } | null {
  const match = /^suggestion:(approve|reject):(.+)$/.exec(data);
  if (!match) return null;

  const suggestionId = match[2]?.trim() ?? "";
  if (!suggestionId || suggestionId.includes(":")) return null;

  return {
    action: match[1] === "approve" ? "approve" : "reject",
    suggestionId,
  };
}

export function buildSuggestionKeyboard(
  suggestionId: string,
): SuggestionKeyboard {
  return {
    inline_keyboard: [
      [
        {
          text: "✅ Godkänn",
          callback_data: `suggestion:approve:${suggestionId}`,
        },
        {
          text: "❌ Avvisa",
          callback_data: `suggestion:reject:${suggestionId}`,
        },
      ],
    ],
  };
}

/**
 * Listar AI-förslag med spelarinformation. Väntande förslag (approved IS NULL)
 * visas först, därefter senast skapade.
 */
export async function listSuggestions(
  limit = 100,
): Promise<SuggestionListRow[]> {
  const result = await postgresPool.query<SuggestionListRow>(
    `SELECT
       s.id,
       s.player_id,
       s.incoming_message,
       s.ai_suggested_response,
       s.ai_confidence,
       s.approved,
       s.created_at,
       s.telegram_message_id,
       json_build_object(
         'id', p.id,
         'first_name', p.first_name,
         'last_name', p.last_name,
         'phone', p.phone
       ) AS player
     FROM ai_response_suggestions s
     JOIN players p ON p.id = s.player_id
     ORDER BY (s.approved IS NULL) DESC, s.created_at DESC
     LIMIT $1`,
    [limit],
  );
  return result.rows;
}

/**
 * Godkänner eller avvisar ett AI-förslag. Ett godkänt förslag skickas som SMS
 * till spelaren och sparas som ett utgående meddelande. Raden låses under
 * transaktionen så att samma förslag inte kan hanteras två gånger.
 */
export async function applySuggestionDecision(
  decision: SuggestionDecision,
  deps: SuggestionDecisionDeps = {},
): Promise<SuggestionDecisionResult> {
  const client = await postgresPool.connect();

  try {
    await client.query("BEGIN");

    const result = await client.query<SuggestionWithPlayer>(
      `SELECT s.id, s.player_id, s.ai_suggested_response, s.approved,
              p.phone AS player_phone, p.first_name AS player_first_name
       FROM ai_response_suggestions s
       JOIN players p ON p.id = s.player_id
       WHERE s.id = $1
       FOR UPDATE OF s`,
      [decision.suggestionId],
    );
    const suggestion = result.rows[0];

    if (!suggestion) {
      throw new SuggestionError(404, "Suggestion not found");
    }
    if (suggestion.approved !== null) {
      throw new SuggestionError(409, "Suggestion already handled");
    }

    const responseText =
      decision.customResponse?.trim() || suggestion.ai_suggested_response;

    if (decision.approved) {
      try {
        if (deps.sendSms) {
          await deps.sendSms(suggestion.player_phone, responseText);
        } else {
          const smsClient = await getSMSClient();
          await smsClient.sendMessage(suggestion.player_phone, responseText);
        }
      } catch (error) {
        console.error(
          `[ai-suggestions] Failed to send response to ${suggestion.player_first_name}:`,
          error,
        );
        throw new SuggestionError(500, "Failed to send SMS response");
      }
    }

    await client.query(
      `UPDATE ai_response_suggestions SET approved = $1 WHERE id = $2`,
      [decision.approved, decision.suggestionId],
    );

    if (decision.approved) {
      await client.query(
        `INSERT INTO messages (player_id, direction, content)
         VALUES ($1, 'outgoing', $2)`,
        [suggestion.player_id, responseText],
      );
    }

    await client.query("COMMIT");

    return {
      suggestionId: decision.suggestionId,
      approved: decision.approved,
      responseText: decision.approved ? responseText : undefined,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
