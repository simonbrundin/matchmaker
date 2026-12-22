import { createHash } from "node:crypto";
import { createError, defineEventHandler, readBody } from "h3";
import { postgresPool } from "~~/server/lib/postgres";
import { getSMSClient } from "~~/server/lib/sms-gateway";
import { sendToAdmin } from "~~/server/lib/telegram";
import { analyzeIncomingMessage } from "~~/server/lib/ai";
import { getBookingService } from "~~/server/lib/booking";
import { buildSuggestionKeyboard } from "~~/server/lib/ai-suggestions";
import {
  isLycaBundleMenu,
  parseLycaPackageStatus,
  savePackageStatus,
} from "~~/server/lib/cashcard-package";
import {
  findPlayerByPhone,
  handleIncomingPlayerSms,
  type IncomingReplyOutcome,
} from "~~/server/lib/player-responses";
import { playerFullName } from "~/utils";

// ─── Balance parsing ─────────────────────────────────────────────────────────

function normalizeCurrency(currency?: string): string {
  switch ((currency || "SEK").toUpperCase()) {
    case "SEK":
    case "KR":
      return "SEK";
    case "EUR":
    case "€":
      return "EUR";
    case "USD":
    case "$":
      return "USD";
    default:
      return (currency || "SEK").toUpperCase();
  }
}

function parseLycaBalance(
  text: string,
): { balance: number; currency: string } | null {
  // Klarar "Saldo: 150.50 SEK", "Ditt saldo är 0 kr" och "0,00 SEK".
  const saldoMatch = text.match(
    /(?:Saldo|Balance)[^\d]{0,40}(\d+(?:[.,]\d{1,2})?)\s*(SEK|kr|EUR|€|USD|\$)?/i,
  );
  if (saldoMatch?.[1]) {
    return {
      balance: parseFloat(saldoMatch[1].replace(",", ".")),
      currency: normalizeCurrency(saldoMatch[2]),
    };
  }

  const genericMatch = text.match(
    /(\d+(?:[.,]\d{1,2})?)\s*(SEK|kr|EUR|€|USD|\$)/i,
  );
  if (genericMatch?.[1] && genericMatch[2]) {
    return {
      balance: parseFloat(genericMatch[1].replace(",", ".")),
      currency: normalizeCurrency(genericMatch[2]),
    };
  }

  return null;
}

function normalizePhone(phone: string): string {
  return phone.replace(/[^\d]/g, "");
}

async function handleCashcardBalance(
  text: string,
  phoneNumber: string,
): Promise<boolean> {
  const configResult = await postgresPool.query(
    `SELECT * FROM cashcard_config LIMIT 1`,
  );
  const config = configResult.rows[0];

  if (
    !config ||
    normalizePhone(phoneNumber) !== normalizePhone(config.shortcode)
  ) {
    return false;
  }

  const parsed = parseLycaBalance(text);
  if (!parsed) {
    const packageStatus = parseLycaPackageStatus(text);
    if (packageStatus) {
      await savePackageStatus(packageStatus);
      sendToAdmin(
        `📦 Paketstatus uppdaterad: ${packageStatus.packageName ?? "Paket"} – giltigt t.o.m. ${packageStatus.validUntil}`,
      ).catch(() => {});
      return true;
    }
    if (isLycaBundleMenu(text)) {
      try {
        const smsClient = await getSMSClient();
        await smsClient.sendMessage(config.shortcode, "2", {
          skipPhoneValidation: true,
        });
        console.log("[sms-webhook] Lyca-paketmeny mottagen – skickade '2'");
      } catch (error) {
        console.error(
          "[sms-webhook] Kunde inte skicka '2' som svar på Lyca-paketmenyn:",
          error,
        );
      }
      return true;
    }
    return false;
  }

  await postgresPool.query(
    `INSERT INTO cashcard_balances (balance, currency, raw_response)
     VALUES ($1, $2, $3)`,
    [parsed.balance, parsed.currency, text],
  );

  sendToAdmin(
    `💳 Cashcard-saldo uppdaterat: ${parsed.balance.toFixed(2)} ${parsed.currency}\n\`${text}\``,
  ).catch(() => {});

  return true;
}

function formatBookingReplyNote(outcome: IncomingReplyOutcome): string {
  const target = outcome.target;
  if (!target || !outcome.response) return "";

  const time = target.scheduledTime.slice(0, 5);
  const roleLabel = target.role === "host" ? "värd" : "spelare";
  const lines = [
    `🗓️ Svar på bokning ${target.scheduledDate} ${time} (${roleLabel}):`,
  ];

  if (target.role === "host") {
    lines.push(
      outcome.hostConfirmed
        ? "✅ Värden har bekräftat"
        : `Värden svarade ${outcome.response}`,
    );
  } else {
    lines.push(`Spelaren svarade ${outcome.response} → ${outcome.playerStatus}`);
  }

  if (outcome.bookingConfirmed) {
    lines.push(
      `🎉 Bokningen är nu fullbemannad (${outcome.confirmedCount}/4)`,
    );
  }

  return lines.join("\n");
}

async function notifyBookingConfirmed(
  outcome: IncomingReplyOutcome,
): Promise<void> {
  if (!outcome.bookingConfirmed || !outcome.target) return;

  try {
    const bookingService = getBookingService();
    const booking = await bookingService.getBookingWithPlayers(
      outcome.target.bookingId,
    );
    if (booking) await bookingService.notifyAllPlayers(booking);
  } catch (error) {
    console.error(
      `[sms-webhook] Kunde inte skicka bekräftelse för bokning ${outcome.target.bookingId}:`,
      error,
    );
  }
}

async function processPlayerMessage(
  phoneNumber: string,
  text: string,
): Promise<void> {
  const player = await findPlayerByPhone(phoneNumber);
  if (!player) return; // Don't notify for unknown numbers

  const outcome = await handleIncomingPlayerSms(player.id, text);
  await notifyBookingConfirmed(outcome);

  const bookingNote = formatBookingReplyNote(outcome);

  try {
    const aiResult = await analyzeIncomingMessage(text, playerFullName(player));

    const suggestionResult = await postgresPool.query<{ id: string }>(
      `INSERT INTO ai_response_suggestions (player_id, incoming_message, ai_suggested_response, ai_confidence)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [player.id, text, aiResult.response, aiResult.confidence],
    );
    const suggestionId = suggestionResult.rows[0]?.id;

    const messageForAdmin = [
      bookingNote,
      `
📱 Svar från ${playerFullName(player)} (${phoneNumber}):
"${text}"

🤖 AI-förslag: "${aiResult.response}"
Konfidens: ${(aiResult.confidence * 100).toFixed(0)}%
${aiResult.shouldCreateUnavailability ? "⚠️ Vill skapa ledighet!" : ""}
    `.trim(),
    ]
      .filter(Boolean)
      .join("\n\n");

    const sentMessage = await sendToAdmin(
      messageForAdmin,
      suggestionId
        ? { reply_markup: buildSuggestionKeyboard(suggestionId) }
        : undefined,
    );
    if (suggestionId && sentMessage) {
      await postgresPool.query(
        `UPDATE ai_response_suggestions SET telegram_message_id = $1 WHERE id = $2`,
        [sentMessage.message_id, suggestionId],
      );
    }

    if (aiResult.shouldCreateUnavailability && aiResult.unavailability) {
      const { startDate, endDate, reason } = aiResult.unavailability;

      await postgresPool.query(
        `INSERT INTO unavailabilities (player_id, start_date, end_date, reason, ai_parsed)
         VALUES ($1, $2, $3, $4, true)`,
        [player.id, startDate, endDate, reason || "AI-genererad"],
      );

      await sendToAdmin(
        `✅ Lade till ledighet för ${playerFullName(player)}: ${startDate} - ${endDate}`,
      );
    }
  } catch (error) {
    console.error(`[sms-webhook] AI analysis failed for ${phoneNumber}:`, error);
    await sendToAdmin(
      [
        `❌ AI-analys misslyckades för ${playerFullName(player)}: ${text}`,
        bookingNote,
      ]
        .filter(Boolean)
        .join("\n\n"),
    );
  }
}

// ─── Payload parsing ─────────────────────────────────────────────────────────

interface IncomingSms {
  phoneNumber: string;
  text: string;
}

// SMS Gateway for Android (sms-gate.app) skickar
// { event: "sms:received", payload: { sender, message } } per SMS. Batch- och
// äldre format har en messages-array; båda stöds.
function parseIncomingMessages(body: any): IncomingSms[] | "ignored" | null {
  const fromList = (list: any[]): IncomingSms[] =>
    list
      .map((m) => ({
        phoneNumber: (m?.phoneNumber ?? m?.sender) as string,
        text: (m?.text ?? m?.message) as string,
      }))
      .filter(
        (m) =>
          typeof m.phoneNumber === "string" && typeof m.text === "string",
      );

  if (Array.isArray(body?.messages)) return fromList(body.messages);
  if (Array.isArray(body?.payload?.messages)) {
    return fromList(body.payload.messages);
  }

  if (body?.event && body.event !== "sms:received") return "ignored";

  if (body?.event === "sms:received" && body.payload) {
    const phoneNumber = body.payload.sender ?? body.payload.phoneNumber;
    const text = body.payload.message ?? body.payload.text;
    if (typeof phoneNumber !== "string" || typeof text !== "string") {
      return [];
    }
    return [{ phoneNumber, text }];
  }

  return null;
}

// SMS Gateway-appen kan leverera samma SMS mer än en gång (observerat 0,4 s
// isär). Deduplicera på avsändare + textinnehåll inom ett kort fönster så att
// spelarsvar/AI-förslag och cashcard-saldo inte dubbellagras.
const WEBHOOK_DEDUPE_WINDOW_SECONDS = 60;

async function claimWebhookEvent(
  sender: string,
  text: string,
): Promise<boolean> {
  const textHash = createHash("sha256").update(text).digest("hex");
  const client = await postgresPool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [`${sender}:${textHash}`],
    );
    const existing = await client.query(
      `SELECT 1 FROM webhook_events
       WHERE sender = $1 AND text_hash = $2
         AND created_at > NOW() - make_interval(secs => $3)
       LIMIT 1`,
      [sender, textHash, WEBHOOK_DEDUPE_WINDOW_SECONDS],
    );
    if (existing.rowCount) {
      await client.query("ROLLBACK");
      return false;
    }
    await client.query(
      "INSERT INTO webhook_events (sender, text_hash) VALUES ($1, $2)",
      [sender, textHash],
    );
    await client.query("COMMIT");
    return true;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// ─── Handler ─────────────────────────────────────────────────────────────────

export default defineEventHandler(async (event) => {
  const body = await readBody(event);

  const messages = parseIncomingMessages(body);
  if (messages === null) {
    throw createError({ statusCode: 400, message: "Invalid payload" });
  }
  if (messages === "ignored") {
    return { success: true, ignored: true };
  }

  for (const msg of messages) {
    const { phoneNumber, text } = msg;

    console.log(`[sms-webhook] ${phoneNumber}: ${text}`);

    // Hoppa över dubbletter från SMS Gateway-appens dubbelleverans
    if (!(await claimWebhookEvent(phoneNumber, text))) continue;

    // Check if this is a cashcard balance response
    const handled = await handleCashcardBalance(text, phoneNumber);
    if (handled) continue;

    // Process as player message
    await processPlayerMessage(phoneNumber, text);
  }

  return { success: true };
});
