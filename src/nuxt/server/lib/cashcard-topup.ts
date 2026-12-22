import { postgresPool } from "./postgres";
import { getSMSClient } from "./sms-gateway";

export class TopupError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "TopupError";
    this.statusCode = statusCode;
  }
}

export interface TopupDeps {
  sendSms?: (phoneNumber: string, text: string) => Promise<void>;
}

export interface TopupResult {
  success: true;
  shortcode: string;
  message: string;
}

export function normalizeVoucherCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();

  if (/^[0-9]+(?: [0-9]+)*$/.test(trimmed)) {
    const digits = trimmed.replace(/ /g, "");
    return digits.length >= 4 && digits.length <= 64 ? digits : null;
  }

  return /^[A-Za-z0-9-]{4,64}$/.test(trimmed) ? trimmed : null;
}

export function buildTopupCommand(code: string): string {
  return `TOPUP ${code}`;
}

function maskVoucherCode(code: string): string {
  return code.length <= 4 ? "****" : `****${code.slice(-4)}`;
}

async function resolveShortcode(): Promise<string> {
  const result = await postgresPool.query<{ shortcode: string }>(
    `SELECT shortcode FROM cashcard_config LIMIT 1`,
  );
  return result.rows[0]?.shortcode || "3535";
}

/**
 * Skickar Lycas påfyllningskommando "TOPUP <PIN>" till shortcode 3535 från
 * SMS-gatewayens telefon (samma Lyca-nummer som ska fyllas på).
 */
export async function sendTopupCode(
  rawCode: unknown,
  deps: TopupDeps = {},
): Promise<TopupResult> {
  const code = normalizeVoucherCode(rawCode);
  if (!code) {
    throw new TopupError(
      400,
      "Giltig värdekod krävs (4–64 tecken, bokstäver/siffror/bindestreck).",
    );
  }

  const shortcode = await resolveShortcode();
  const command = buildTopupCommand(code);

  try {
    if (deps.sendSms) {
      await deps.sendSms(shortcode, command);
    } else {
      const smsClient = await getSMSClient();
      await smsClient.sendMessage(shortcode, command, {
        skipPhoneValidation: true,
      });
    }
  } catch (error) {
    console.error(
      `[cashcard-topup] Kunde inte skicka TOPUP ${maskVoucherCode(code)} till ${shortcode}:`,
      error instanceof Error ? error.message : error,
    );
    throw new TopupError(500, "Kunde inte skicka TOPUP-SMS till Lyca.");
  }

  console.log(
    `[cashcard-topup] TOPUP ${maskVoucherCode(code)} skickat till ${shortcode}`,
  );

  return {
    success: true,
    shortcode,
    message: `Värdekoden skickad som TOPUP till ${shortcode}. Kontrollera saldot om en liten stund.`,
  };
}
