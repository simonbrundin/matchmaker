import { defineEventHandler } from "h3";
import { postgresPool } from "~~/server/lib/postgres";
import { getPackageStatusView } from "~~/server/lib/cashcard-package";

export default defineEventHandler(async () => {
  const client = await postgresPool.connect();
  try {
    // Get the latest balance
    const balanceResult = await client.query(
      `SELECT * FROM cashcard_balances ORDER BY checked_at DESC LIMIT 1`,
    );
    const latestBalance = balanceResult.rows[0] ?? null;

    // Get config
    const configResult = await client.query(
      `SELECT * FROM cashcard_config LIMIT 1`,
    );
    const config = configResult.rows[0] ?? null;
    const packageStatus = await getPackageStatusView();

    return {
      balance: latestBalance,
      config,
      lastChecked: latestBalance?.checked_at || null,
      package: packageStatus,
    };
  } finally {
    client.release();
  }
});
