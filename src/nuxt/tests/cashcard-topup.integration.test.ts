import { describe, expect, test } from "bun:test";
import { sendTopupCode, TopupError } from "../server/lib/cashcard-topup";

const dbDescribe = process.env.DATABASE_URL ? describe : describe.skip;

async function expectTopupError(
  promise: Promise<unknown>,
  statusCode: number,
): Promise<TopupError> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(TopupError);
  const topupError = caught as TopupError;
  expect(topupError.statusCode).toBe(statusCode);
  return topupError;
}

dbDescribe("cashcard topup (DB)", () => {
  test("skickar TOPUP <PIN> till konfigurerad shortcode", async () => {
    const sent: Array<{ number: string; text: string }> = [];

    const result = await sendTopupCode(" 1234 5678 9012 ", {
      sendSms: async (number, text) => {
        sent.push({ number, text });
      },
    });

    expect(result.success).toBe(true);
    expect(result.shortcode).toBe("3535");
    expect(sent).toEqual([{ number: "3535", text: "TOPUP 123456789012" }]);
    expect(result.message).toContain("3535");
  });

  test("ogiltig kod ger 400 och skickar inget SMS", async () => {
    const sent: string[] = [];

    await expectTopupError(
      sendTopupCode("abc", {
        sendSms: async (_number, text) => {
          sent.push(text);
        },
      }),
      400,
    );

    expect(sent).toEqual([]);
  });

  test("SMS-fel ger 500", async () => {
    await expectTopupError(
      sendTopupCode("1234567890", {
        sendSms: async () => {
          throw new Error("SMS Gateway error: 500");
        },
      }),
      500,
    );
  });
});
