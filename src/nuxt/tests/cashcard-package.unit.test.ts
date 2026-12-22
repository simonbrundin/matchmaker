import { describe, expect, test } from "bun:test";
import {
  daysRemaining,
  parseLycaPackageStatus,
} from "../server/lib/cashcard-package";

const SAMPLE = `Paketnamn: National Unlimited 
Nationella minuter & SMS: Unlimited  
Giltig till : 20-01-2027 .`;

describe("parseLycaPackageStatus", () => {
  test("tolkar paketnamn, kvot och giltighetsdatum", () => {
    expect(
      parseLycaPackageStatus(SAMPLE, "2026-12-22T20:42:00.000Z"),
    ).toEqual({
      packageName: "National Unlimited",
      minutesSms: "Unlimited",
      validUntil: "2027-01-20",
      raw: SAMPLE,
      receivedAt: "2026-12-22T20:42:00.000Z",
    });
  });

  test("klarar giltighetsdatum utan mellanslag kring kolon", () => {
    expect(parseLycaPackageStatus("Giltig till:05-02-2027")).toMatchObject({
      packageName: null,
      validUntil: "2027-02-05",
    });
  });

  test.each([
    "",
    "Paketnamn: National Unlimited",
    "Giltig till : 32-13-2027 .",
    "Giltig till : 29-02-2027 .",
    "hej",
  ])("returnerar null för %p", (text) => {
    expect(parseLycaPackageStatus(text)).toBeNull();
  });
});

describe("daysRemaining", () => {
  test("räknar dagar inklusive idag och aldrig negativt", () => {
    expect(daysRemaining("2027-01-20", new Date("2026-12-22T20:45:00Z"))).toBe(
      30,
    );
    expect(daysRemaining("2027-01-20", new Date("2027-01-20T10:00:00Z"))).toBe(
      1,
    );
    expect(daysRemaining("2027-01-20", new Date("2027-01-21T10:00:00Z"))).toBe(
      0,
    );
  });
});
