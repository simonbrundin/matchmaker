import { startCronJobs } from "../lib/scheduler/index";

export default () => {
  // The scheduler runs in the production process. Starting it in the Bun-based
  // dev server causes node-cron to fail during SSR and prevents pages from loading.
  if (process.env.NODE_ENV === "development") return;
  // Under `nuxt build` kor prerenderern med NODE_ENV=production. Om cronen
  // startar dar hanger bygget kvar (oppna timers) och schemalagda jobb kan
  // koras mot produktionsdata under bygget.
  if (import.meta.prerender) return;

  startCronJobs();
  console.log("📅 Cron jobs started");
};
