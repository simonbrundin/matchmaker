import { describe, expect, test } from "bun:test";
import {
  buildTopupCommand,
  normalizeVoucherCode,
} from "../server/lib/cashcard-topup";

describe("normalizeVoucherCode", () => {
  test("tar bort mellanslag och behåller giltig kod", () => {
    expect(normalizeVoucherCode(" 1234 5678 9012 ")).toBe("123456789012");
  });

  test("behåller bindestreck och bokstäver", () => {
    expect(normalizeVoucherCode("ab12-cd34-ef56")).toBe("ab12-cd34-ef56");
  });

  test.each([
    "",
    "   ",
    "123",
    "abc",
    "TOPUP 1234",
    "1234;5678",
    "1234\n5678",
    "1234/5678",
    null,
    undefined,
    123456,
  ])("avvisar ogiltig kod %p", (code) => {
    expect(normalizeVoucherCode(code)).toBeNull();
  });
});

describe("buildTopupCommand", () => {
  test("bygger TOPUP-kommandot med PIN-koden", () => {
    expect(buildTopupCommand("123456789012")).toBe(
      "TOPUP 123456789012",
    );
  });
});
