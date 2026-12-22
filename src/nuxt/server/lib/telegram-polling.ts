import type { PoolClient } from "pg";
import { postgresPool } from "./postgres";
import {
  isTelegramConfigured,
  startTelegramPolling,
  stopTelegramPolling,
} from "./telegram";

// Produktion kör flera replikor och Telegram tillåter bara en getUpdates-pollare
// åt gången. En Postgres advisory lock utser vilken replika som pollar.
const TELEGRAM_POLLING_LOCK_ID = 852001;
const RETRY_INTERVAL_MS = 15_000;

let leaderClient: PoolClient | null = null;
let pollingActive = false;

async function tryAcquireLeaderLock(): Promise<PoolClient | null> {
  const client = await postgresPool.connect();
  try {
    const { rows } = await client.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock($1) AS locked",
      [TELEGRAM_POLLING_LOCK_ID],
    );
    if (!rows[0]?.locked) {
      client.release();
      return null;
    }
    return client;
  } catch (error) {
    client.release();
    throw error;
  }
}

async function releaseLeaderLock(client: PoolClient): Promise<void> {
  try {
    await client.query("SELECT pg_advisory_unlock($1)", [
      TELEGRAM_POLLING_LOCK_ID,
    ]);
  } catch (error) {
    console.error("[telegram-polling] kunde inte släppa låset:", error);
  } finally {
    client.release();
  }
}

async function tryStartPolling(): Promise<void> {
  if (pollingActive || leaderClient) return;

  const client = await tryAcquireLeaderLock();
  if (!client) return; // en annan replika pollar redan

  leaderClient = client;
  pollingActive = true;
  console.log("🤖 Telegram polling startad (ledare)");

  startTelegramPolling()
    .catch((error) => {
      console.error("[telegram-polling] polling stannade med fel:", error);
    })
    .finally(async () => {
      pollingActive = false;
      const held = leaderClient;
      leaderClient = null;
      if (held) await releaseLeaderLock(held);
    });
}

export function startTelegramPollingWithLeaderLock(): void {
  if (!isTelegramConfigured()) {
    console.log("🤖 Telegram polling hoppas över (bot ej konfigurerad)");
    return;
  }

  const tick = async () => {
    try {
      await tryStartPolling();
    } catch (error) {
      console.error("[telegram-polling] kunde inte starta:", error);
    }
  };

  void tick();
  setInterval(() => void tick(), RETRY_INTERVAL_MS);
}

export function stopTelegramPollingWithLeaderLock(): void {
  stopTelegramPolling();
}
