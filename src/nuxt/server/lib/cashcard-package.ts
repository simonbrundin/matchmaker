import { getSetting } from "./app-settings";
import { postgresPool } from "./postgres";
import { getSMSClient } from "./sms-gateway";

export const PACKAGE_STATUS_SETTING_KEY = "cashcard_package_status";
const PACKAGE_STATUS_DESCRIPTION =
  "Senaste paketstatus från Lyca (SMS Paket→2)";
const MENU_DELAY_MS = 5000;
const SHORTCODE_FALLBACK = "3535";

export class CashcardPackageError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "CashcardPackageError";
    this.statusCode = statusCode;
  }
}

export interface StoredPackageStatus {
  packageName: string | null;
  minutesSms: string | null;
  validUntil: string;
  raw: string;
  receivedAt: string;
}

export interface PackageStatusView extends StoredPackageStatus {
  daysRemaining: number;
}

export interface PackageRequestDeps {
  sendSms?: (phoneNumber: string, text: string) => Promise<void>;
  delay?: (ms: number) => Promise<void>;
}

export function parseLycaPackageStatus(
  text: string,
  receivedAt: string = new Date().toISOString(),
): StoredPackageStatus | null {
  const validityMatch = text.match(
    /Giltig\s+till\s*:\s*(\d{2})-(\d{2})-(\d{4})/i,
  );
  if (!validityMatch) return null;

  const [, day, month, year] = validityMatch;
  const iso = `${year}-${month}-${day}`;
  const parsed = new Date(`${iso}T00:00:00Z`);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== iso
  ) {
    return null;
  }

  const nameMatch = text.match(/Paketnamn:\s*([^\r\n]+)/i);
  const quotaMatch =
    text.match(
      /Nationella minuter(?:\s*&\s*SMS)?\s*:\s*([^\r\n]+)/i,
    ) ?? text.match(/(?:minuter|minutes)[^\r\n:]*:\s*([^\r\n]+)/i);

  return {
    packageName: nameMatch?.[1]?.trim() || null,
    minutesSms: quotaMatch?.[1]?.trim() || null,
    validUntil: iso,
    raw: text,
    receivedAt,
  };
}

function dateStringInStockholm(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Stockholm",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const value = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

/**
 * Antal dagar som återstår till och med validUntil (svensk kalenderdag),
 * räknat inklusive idag. Aldrig negativt.
 */
export function daysRemaining(
  validUntil: string,
  now: Date = new Date(),
): number {
  const today = dateStringInStockholm(now);
  const todayUtc = Date.parse(`${today}T00:00:00Z`);
  const expiryUtc = Date.parse(`${validUntil}T00:00:00Z`);
  if (!Number.isFinite(todayUtc) || !Number.isFinite(expiryUtc)) return 0;
  return Math.max(0, Math.round((expiryUtc - todayUtc) / 86_400_000) + 1);
}

export async function savePackageStatus(
  status: StoredPackageStatus,
): Promise<void> {
  await postgresPool.query(
    `INSERT INTO app_settings (key, value, description)
     VALUES ($1, $2, $3)
     ON CONFLICT (key) DO UPDATE
       SET value = $2, description = $3, updated_at = NOW()`,
    [
      PACKAGE_STATUS_SETTING_KEY,
      JSON.stringify(status),
      PACKAGE_STATUS_DESCRIPTION,
    ],
  );
}

export async function getStoredPackageStatus(): Promise<StoredPackageStatus | null> {
  const value = await getSetting(PACKAGE_STATUS_SETTING_KEY);
  if (!value) return null;

  try {
    const parsed = JSON.parse(value) as Partial<StoredPackageStatus>;
    if (
      typeof parsed.validUntil !== "string" ||
      typeof parsed.receivedAt !== "string"
    ) {
      return null;
    }
    return {
      packageName:
        typeof parsed.packageName === "string" ? parsed.packageName : null,
      minutesSms:
        typeof parsed.minutesSms === "string" ? parsed.minutesSms : null,
      validUntil: parsed.validUntil,
      raw: typeof parsed.raw === "string" ? parsed.raw : "",
      receivedAt: parsed.receivedAt,
    };
  } catch {
    return null;
  }
}

export async function getPackageStatusView(
  now: Date = new Date(),
): Promise<PackageStatusView | null> {
  const status = await getStoredPackageStatus();
  if (!status) return null;
  return { ...status, daysRemaining: daysRemaining(status.validUntil, now) };
}

async function resolveShortcode(): Promise<string> {
  const result = await postgresPool.query<{ shortcode: string }>(
    `SELECT shortcode FROM cashcard_config LIMIT 1`,
  );
  return result.rows[0]?.shortcode || SHORTCODE_FALLBACK;
}

/**
 * Hämtar paketstatus från Lyca: skickar "Paket" (meny) och efter några
 * sekunder "2" (National Unlimited). Svaret kommer via SMS-webhooken och
 * sparas med parseLycaPackageStatus().
 */
export async function requestPackageStatus(
  deps: PackageRequestDeps = {},
): Promise<{ success: true; message: string }> {
  const shortcode = await resolveShortcode();
  const delay =
    deps.delay ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  const send = async (text: string): Promise<void> => {
    if (deps.sendSms) {
      await deps.sendSms(shortcode, text);
      return;
    }
    const smsClient = await getSMSClient();
    await smsClient.sendMessage(shortcode, text, {
      skipPhoneValidation: true,
    });
  };

  try {
    await send("Paket");
    await delay(MENU_DELAY_MS);
    await send("2");
  } catch (error) {
    console.error(
      "[cashcard-package] Kunde inte skicka paketförfrågan:",
      error instanceof Error ? error.message : error,
    );
    throw new CashcardPackageError(
      500,
      "Kunde inte skicka paketförfrågan till Lyca.",
    );
  }

  return {
    success: true,
    message: "Paketstatus begärd – uppdateras när Lyca svarar.",
  };
}
