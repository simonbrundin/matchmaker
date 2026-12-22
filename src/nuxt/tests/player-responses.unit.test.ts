import { describe, expect, test } from "bun:test";
import {
  normalizePhoneDigits,
  parsePlayerResponse,
} from "../server/lib/player-responses";

describe("parsePlayerResponse", () => {
  test.each([
    "ja",
    "Ja!",
    "japp",
    "Jag kan!",
    "kan",
    "Kan spela imorgon",
    "absolut",
    "yes",
    "kör",
  ])("tolkar %p som ja", (text) => {
    expect(parsePlayerResponse(text)).toBe("ja");
  });

  test.each([
    "nej",
    "Nej tack",
    "jag kan inte",
    "Kan ej imorgon",
    "nix",
    "Kan inte komma",
  ])("tolkar %p som nej", (text) => {
    expect(parsePlayerResponse(text)).toBe("nej");
  });

  test.each(["kanske", "Kanske, hör av dig", "vet inte", "eventuellt"])(
    "tolkar %p som kanske",
    (text) => {
      expect(parsePlayerResponse(text)).toBe("kanske");
    },
  );

  test.each([
    "",
    "   ",
    "Hej!",
    "Vad gäller nästa vecka?",
    "kan du spela torsdag?",
    "jag kommer senare",
  ])("tolkar %p som inget svar", (text) => {
    expect(parsePlayerResponse(text)).toBeNull();
  });
});

describe("normalizePhoneDigits", () => {
  test.each([
    ["+46 70 123 45 67", "46701234567"],
    ["070-123 45 67", "46701234567"],
    ["0046701234567", "46701234567"],
    ["+0", "0"],
    ["0", "0"],
  ])("normaliserar %p till %p", (phone, expected) => {
    expect(normalizePhoneDigits(phone)).toBe(expected);
  });
});
