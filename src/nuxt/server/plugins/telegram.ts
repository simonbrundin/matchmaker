import { startTelegramPollingWithLeaderLock } from "../lib/telegram-polling";

export default () => {
  // Samma skydd som cron-plugin: polling ska bara köras i produktionsprocessen,
  // inte i dev-servern eller under Nuxt-prerender.
  if (process.env.NODE_ENV === "development") return;
  if (import.meta.prerender) return;

  startTelegramPollingWithLeaderLock();
};
