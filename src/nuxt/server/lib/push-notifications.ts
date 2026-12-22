import { sendNotification, setVapidDetails } from "web-push";
import type { PushSubscription } from "web-push";
import { postgresPool } from "./postgres";

const DEFAULT_ADMIN_TITLE = "Matchmaker";
const DEFAULT_ADMIN_URL = "/admin";
const DEFAULT_VAPID_SUBJECT = "mailto:admin@simonbrundin.com";
const MAX_ENDPOINT_LENGTH = 2048;
const MAX_KEY_LENGTH = 512;
const PUSH_TTL_SECONDS = 24 * 60 * 60;

/** Längsta brödtext vi skickar i en notis (push-tjänsternas gräns är ~4 kB). */
export const MAX_NOTIFICATION_BODY_LENGTH = 1500;

export interface PushPayload {
  title: string;
  body: string;
  url: string;
}

export interface PushSubscriptionInput {
  endpoint?: unknown;
  keys?: { p256dh?: unknown; auth?: unknown } | null;
}

export interface ValidPushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushSubscriptionRow extends ValidPushSubscription {
  id: string;
  created_at: string;
  updated_at: string;
}

export interface AdminNotificationOptions {
  title?: string;
  url?: string;
}

export interface PushDeliveryResult {
  configured: boolean;
  total: number;
  delivered: number;
  failed: number;
  removed: number;
}

interface PushConfig {
  subject: string;
  publicKey: string;
  privateKey: string;
}

export class PushSubscriptionError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "PushSubscriptionError";
    this.statusCode = statusCode;
  }
}

function readEnv(name: string): string {
  return (
    process.env[`NUXT_${name}`]?.trim() ||
    process.env[name]?.trim() ||
    ""
  );
}

/**
 * VAPID-konfigurationen ur miljön. Nitro läser NUXT_*-variabler i prod; i
 * lokal dev räcker de vanliga namnen i .env. Null betyder att push inte är
 * satt upp - då skickas inga notiser, men resten av appen fungerar som vanligt.
 */
export function getPushConfig(): PushConfig | null {
  const publicKey = readEnv("PUSH_VAPID_PUBLIC_KEY");
  const privateKey = readEnv("PUSH_VAPID_PRIVATE_KEY");

  if (!publicKey || !privateKey) return null;

  return {
    subject: readEnv("PUSH_VAPID_SUBJECT") || DEFAULT_VAPID_SUBJECT,
    publicKey,
    privateKey,
  };
}

let configuredVapidFingerprint: string | null = null;

function configureVapid(config: PushConfig): void {
  const fingerprint = `${config.subject}|${config.publicKey}|${config.privateKey}`;
  if (configuredVapidFingerprint === fingerprint) return;

  setVapidDetails(config.subject, config.publicKey, config.privateKey);
  configuredVapidFingerprint = fingerprint;
}

export function truncateNotificationBody(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= MAX_NOTIFICATION_BODY_LENGTH) return trimmed;
  return `${trimmed.slice(0, MAX_NOTIFICATION_BODY_LENGTH - 1)}…`;
}

export function buildAdminPushPayload(
  text: string,
  options: AdminNotificationOptions = {},
): PushPayload {
  const bodyText = typeof text === "string" ? text : String(text ?? "");

  return {
    title: options.title?.trim() || DEFAULT_ADMIN_TITLE,
    body: truncateNotificationBody(bodyText) || "Ny händelse i Matchmaker",
    url: options.url?.trim() || DEFAULT_ADMIN_URL,
  };
}

export function validatePushSubscription(
  input: PushSubscriptionInput | null | undefined,
): ValidPushSubscription {
  const endpoint =
    typeof input?.endpoint === "string" ? input.endpoint.trim() : "";

  if (!endpoint) {
    throw new PushSubscriptionError(400, "endpoint krävs");
  }
  if (!endpoint.startsWith("https://")) {
    throw new PushSubscriptionError(400, "endpoint måste vara en https-adress");
  }
  if (endpoint.length > MAX_ENDPOINT_LENGTH) {
    throw new PushSubscriptionError(400, "endpoint är för lång");
  }

  const p256dh =
    typeof input?.keys?.p256dh === "string" ? input.keys.p256dh.trim() : "";
  const auth =
    typeof input?.keys?.auth === "string" ? input.keys.auth.trim() : "";

  if (!p256dh) {
    throw new PushSubscriptionError(400, "keys.p256dh krävs");
  }
  if (!auth) {
    throw new PushSubscriptionError(400, "keys.auth krävs");
  }
  if (p256dh.length > MAX_KEY_LENGTH || auth.length > MAX_KEY_LENGTH) {
    throw new PushSubscriptionError(400, "nycklarna är för långa");
  }

  return { endpoint, p256dh, auth };
}

export function isExpiredSubscriptionError(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("statusCode" in error)) {
    return false;
  }

  const statusCode = (error as { statusCode?: unknown }).statusCode;
  return statusCode === 404 || statusCode === 410;
}

export async function savePushSubscription(
  subscription: ValidPushSubscription,
): Promise<void> {
  await postgresPool.query(
    `INSERT INTO push_subscriptions (endpoint, p256dh, auth)
     VALUES ($1, $2, $3)
     ON CONFLICT (endpoint) DO UPDATE
       SET p256dh = EXCLUDED.p256dh,
           auth = EXCLUDED.auth,
           updated_at = NOW()`,
    [subscription.endpoint, subscription.p256dh, subscription.auth],
  );
}

export async function deletePushSubscription(endpoint: string): Promise<boolean> {
  const result = await postgresPool.query(
    `DELETE FROM push_subscriptions WHERE endpoint = $1`,
    [endpoint],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function countPushSubscriptions(): Promise<number> {
  const result = await postgresPool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM push_subscriptions`,
  );
  return Number.parseInt(result.rows[0]?.count ?? "0", 10);
}

export async function listPushSubscriptions(): Promise<PushSubscriptionRow[]> {
  const result = await postgresPool.query<PushSubscriptionRow>(
    `SELECT id, endpoint, p256dh, auth, created_at, updated_at
     FROM push_subscriptions
     ORDER BY created_at ASC`,
  );
  return result.rows;
}

function toWebPushSubscription(
  subscription: ValidPushSubscription,
): PushSubscription {
  return {
    endpoint: subscription.endpoint,
    keys: {
      p256dh: subscription.p256dh,
      auth: subscription.auth,
    },
  };
}

/**
 * Skickar en notis till alla prenumererade enheter. Prenumerationer som
 * push-tjänsten inte längre känner igen (404/410) tas bort.
 */
export async function sendPushToAll(
  payload: PushPayload,
): Promise<PushDeliveryResult> {
  const config = getPushConfig();

  if (!config) {
    return {
      configured: false,
      total: 0,
      delivered: 0,
      failed: 0,
      removed: 0,
    };
  }

  configureVapid(config);

  const subscriptions = await listPushSubscriptions();
  let delivered = 0;
  let failed = 0;
  let removed = 0;

  for (const subscription of subscriptions) {
    try {
      await sendNotification(
        toWebPushSubscription(subscription),
        JSON.stringify(payload),
        { TTL: PUSH_TTL_SECONDS },
      );
      delivered += 1;
    } catch (error) {
      if (isExpiredSubscriptionError(error)) {
        removed += 1;
        try {
          await deletePushSubscription(subscription.endpoint);
        } catch (deleteError) {
          console.error("[push] kunde inte ta bort död prenumeration:", deleteError);
        }
      } else {
        failed += 1;
        const message =
          error instanceof Error ? error.message : String(error);
        console.error(`[push] kunde inte skicka notis: ${message}`);
      }
    }
  }

  return {
    configured: true,
    total: subscriptions.length,
    delivered,
    failed,
    removed,
  };
}

/**
 * Skickar en admin-notis via Web Push. Fel sväljs och loggas så att
 * SMS-flöden och schemaläggaren aldrig stannar för att en notis misslyckas.
 */
export async function notifyAdmin(
  text: string,
  options: AdminNotificationOptions = {},
): Promise<PushDeliveryResult> {
  try {
    return await sendPushToAll(buildAdminPushPayload(text, options));
  } catch (error) {
    console.error("[push] kunde inte skicka admin-notis:", error);
    return {
      configured: false,
      total: 0,
      delivered: 0,
      failed: 1,
      removed: 0,
    };
  }
}
