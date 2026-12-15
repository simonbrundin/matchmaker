/**
 * Main cron scheduler entry point.
 * Wires up all scheduled jobs using the extracted modules.
 */

import cron from "node-cron";
import type { PoolClient } from "pg";
import { getSMSClient, type SMSGatewayClient } from "../sms-gateway";
import { postgresPool } from "../postgres";
import { HOST_DAYS_AHEAD, PLAYER_DAYS_AHEAD } from "../config";
import { sendHostConfirmations, sendHostReminders } from "./host-confirmations";
import { sendPlayerInvites } from "./player-invites";

// Cron-uttrycken nedan är svensk lokaltid.
const CRON_TIMEZONE = "Europe/Stockholm";
// Produktion kör flera replikor och varje pod startar cron-planeraren. En
// Postgres advisory lock gör att bara en replika kör ett jobb åt gången.
const CRON_LOCK_ID = 851236;

let smsClientPromise: Promise<SMSGatewayClient> | null = null;
let isRunning = false;

async function runJob(name: string, fn: () => Promise<void>): Promise<void> {
  if (isRunning) {
    console.log(`⏭ ${name}: ett annat jobb kör redan i denna process`);
    return;
  }
  isRunning = true;
  let client: PoolClient | null = null;
  try {
    client = await postgresPool.connect();
    const { rows } = await client.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock($1) AS locked",
      [CRON_LOCK_ID],
    );
    if (!rows[0]?.locked) {
      console.log(`⏭ ${name}: en annan replika kör redan jobbet`);
      return;
    }
    try {
      await fn();
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [CRON_LOCK_ID]);
    }
  } catch (err) {
    console.error(`❌ ${name} misslyckades`, err);
  } finally {
    client?.release();
    isRunning = false;
  }
}

async function getSMSClientWithCache(): Promise<SMSGatewayClient> {
  if (!smsClientPromise) {
    smsClientPromise = getSMSClient();
  }
  return smsClientPromise;
}

function getRound(): number {
  const hour = new Date().getHours();
  if (hour < 10) return 3;
  if (hour < 13) return 4;
  if (hour < 18) return 5;
  return 6;
}

export function startCronJobs(): void {
  console.log("📅 Starting cron jobs...");

  const options = { timezone: CRON_TIMEZONE };

  // 08:00 - Host confirmations and player invites
  cron.schedule("0 8 * * *", () => {
    console.log("📅 Running 08:00...");
    return runJob("08:00", runHostAndPlayerJobs);
  }, options);

  // 12:30 - Player invites (Mon-Thu)
  cron.schedule("30 12 * * *", () => {
    const day = new Date().getDay();
    if (day < 1 || day > 4) return;
    console.log("📨 Running 12:30...");
    return runJob("12:30", runPlayerInviteJobs);
  }, options);

  // 17:00 - Player invites (Mon-Thu)
  cron.schedule("0 17 * * *", () => {
    const day = new Date().getDay();
    if (day < 1 || day > 4) return;
    console.log("📨 Running 17:00...");
    return runJob("17:00", runPlayerInviteJobs);
  }, options);

  // 13:00 - Host reminders
  cron.schedule("0 13 * * *", () => {
    console.log("📨 Running 13:00 host reminders...");
    return runJob("13:00", runHostReminderJobs);
  }, options);

  console.log(
    "✅ Cron: 08:00 (hosts+players), 12:30 & 17:00 (mon-thu), 13:00 (host reminders)",
  );
}

async function runHostAndPlayerJobs(): Promise<void> {
  const smsClient = await getSMSClientWithCache();

  // Host confirmations
  const hostDate = new Date();
  hostDate.setDate(hostDate.getDate() + HOST_DAYS_AHEAD);
  const hostDateStr = hostDate.toISOString().slice(0, 10);
  const hostDayNum = hostDate.getDay();

  await sendHostConfirmations(smsClient, hostDateStr, hostDayNum);

  // Player invites
  await runPlayerInviteJobs();
}

async function runPlayerInviteJobs(): Promise<void> {
  const smsClient = await getSMSClientWithCache();
  const round = getRound();

  for (let days = PLAYER_DAYS_AHEAD; days >= 1; days--) {
    const target = new Date();
    target.setDate(target.getDate() + days);
    const dateStr = target.toISOString().slice(0, 10);
    const dayNum = target.getDay();

    await sendPlayerInvites(smsClient, dateStr, dayNum, round);
  }
}

async function runHostReminderJobs(): Promise<void> {
  const smsClient = await getSMSClientWithCache();
  const targetDates: Date[] = [];
  const dayNums: number[] = [];

  for (let days = 5; days >= 1; days--) {
    const target = new Date();
    target.setDate(target.getDate() + days);
    targetDates.push(target);
    dayNums.push(target.getDay());
  }

  await sendHostReminders(smsClient, targetDates, dayNums);
}
