import { Bot, Context } from "grammy";
import { useRuntimeConfig } from "#imports";
import {
  applySuggestionDecision,
  parseSuggestionCallback,
  type SuggestionKeyboard,
} from "./ai-suggestions";

export interface TelegramMessage {
  message_id: number;
  chat: { id: number; type: string };
  from?: {
    id: number;
    is_bot: boolean;
    first_name?: string;
    username?: string;
  };
  text?: string;
  date: number;
}

type SendExtra = { reply_markup?: SuggestionKeyboard };

let telegramBot: Bot | null = null;
let adminChatId: string | null = null;
let handlersRegistered = false;

export function initTelegramBot(): Bot {
  if (!telegramBot) {
    const config = useRuntimeConfig();
    if (!config.telegramBotToken) {
      throw new Error("Telegram bot token missing");
    }
    telegramBot = new Bot(config.telegramBotToken as string);
    adminChatId = config.adminTelegramChatId as string | null;
  }
  return telegramBot;
}

export function isTelegramConfigured(): boolean {
  const config = useRuntimeConfig();
  return Boolean(config.telegramBotToken && config.adminTelegramChatId);
}

export async function sendToAdmin(
  text: string,
  extra?: SendExtra,
): Promise<{ message_id: number } | undefined> {
  const bot = initTelegramBot();
  if (!adminChatId) return undefined;
  const sent = await bot.api.sendMessage(adminChatId, text, extra);
  return { message_id: sent.message_id };
}

export async function sendToChat(
  chatId: number | string,
  text: string,
  extra?: SendExtra,
): Promise<void> {
  const bot = initTelegramBot();
  await bot.api.sendMessage(chatId, text, extra);
}

export type MessageHandler = (ctx: Context) => void | Promise<void>;

export function onTextMessage(handler: MessageHandler): void {
  const bot = initTelegramBot();
  bot.on("message:text", handler);
}

function isAdminChat(chatId: number | undefined): boolean {
  if (chatId === undefined) return false;
  initTelegramBot();
  return adminChatId !== null && String(chatId) === String(adminChatId);
}

export function registerTelegramHandlers(): void {
  if (handlersRegistered) return;
  const bot = initTelegramBot();
  handlersRegistered = true;

  bot.on("callback_query:data", async (ctx) => {
    const parsed = parseSuggestionCallback(ctx.callbackQuery.data ?? "");
    if (!parsed) {
      await ctx.answerCallbackQuery("Okänd knapp").catch(() => {});
      return;
    }

    const chatId = ctx.callbackQuery.message?.chat.id;
    if (!isAdminChat(chatId)) {
      await ctx.answerCallbackQuery("Inte behörig").catch(() => {});
      return;
    }

    try {
      await applySuggestionDecision({
        suggestionId: parsed.suggestionId,
        approved: parsed.action === "approve",
      });

      await ctx.answerCallbackQuery(
        parsed.action === "approve"
          ? "✅ Godkänt – SMS skickat"
          : "❌ Avvisat",
      );
      await ctx
        .editMessageReplyMarkup({ reply_markup: { inline_keyboard: [] } })
        .catch(() => {});
    } catch (error) {
      console.error("[telegram] suggestion callback failed:", error);
      const message = error instanceof Error ? error.message : "Okänt fel";
      await ctx
        .answerCallbackQuery({ text: `Fel: ${message}`, show_alert: true })
        .catch(() => {});
    }
  });
}

export function startTelegramPolling(): Promise<void> {
  const bot = initTelegramBot();
  registerTelegramHandlers();
  return bot.start();
}

export function stopTelegramPolling(): void {
  if (telegramBot) {
    telegramBot.stop();
  }
}
