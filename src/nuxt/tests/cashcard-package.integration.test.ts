import { afterEach, describe, expect, test } from "bun:test";
import { postgresPool } from "../server/lib/postgres";
import {
  CashcardPackageError,
  getPackageStatusView,
  getStoredPackageStatus,
  PACKAGE_STATUS_SETTING_KEY,
  requestPackageStatus,
  savePackageStatus,
} from "../server/lib/cashcard-package";

const dbDescribe = process.env.DATABASE_URL ? describe : describe.skip;

dbDescribe("cashcard package (DB)", () => {
  afterEach(async () => {
    await postgresPool.query(`DELETE FROM app_settings WHERE key = $1`, [
      PACKAGE_STATUS_SETTING_KEY,
    ]);
  });

  test("sparar och läser paketstatus med dagar kvar", async () => {
    await savePackageStatus({
      packageName: "National Unlimited",
      minutesSms: "Unlimited",
      validUntil: "2027-01-20",
      raw: "Giltig till : 20-01-2027 .",
      receivedAt: "2026-12-22T20:42:00.000Z",
    });

    const stored = await getStoredPackageStatus();
    expect(stored).toMatchObject({
      packageName: "National Unlimited",
      minutesSms: "Unlimited",
      validUntil: "2027-01-20",
    });

    const view = await getPackageStatusView(new Date("2026-12-22T20:45:00Z"));
    expect(view?.daysRemaining).toBe(30);
  });

  test("requestPackageStatus skickar Paket till shortcode", async () => {
    const sent: Array<{ number: string; text: string }> = [];

    const result = await requestPackageStatus({
      sendSms: async (number, text) => {
        sent.push({ number, text });
      },
    });

    expect(result.success).toBe(true);
    expect(sent).toEqual([{ number: "3535", text: "Paket" }]);
  });

  test("SMS-fel ger 500", async () => {
    let caught: unknown;
    try {
      await requestPackageStatus({
        sendSms: async () => {
          throw new Error("SMS Gateway error");
        },
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(CashcardPackageError);
    expect((caught as CashcardPackageError).statusCode).toBe(500);
  });
});
