import { describe, expect, test } from "bun:test";
import {
  buildSuggestionKeyboard,
  parseSuggestionCallback,
} from "../server/lib/ai-suggestions";

describe("parseSuggestionCallback", () => {
  test("tolkar godkänn-knapp", () => {
    expect(
      parseSuggestionCallback("suggestion:approve:abc-123"),
    ).toEqual({ action: "approve", suggestionId: "abc-123" });
  });

  test("tolkar avvisa-knapp", () => {
    expect(
      parseSuggestionCallback("suggestion:reject:abc-123"),
    ).toEqual({ action: "reject", suggestionId: "abc-123" });
  });

  test.each([
    "",
    "något annat",
    "suggestion:approve:",
    "suggestion:vetinte:abc-123",
    "suggestion:approve:abc:extra",
  ])("avvisar ogiltig callback-data %p", (data) => {
    expect(parseSuggestionCallback(data)).toBeNull();
  });
});

describe("buildSuggestionKeyboard", () => {
  test("bygger godkänn- och avvisa-knappar för förslaget", () => {
    expect(buildSuggestionKeyboard("abc-123")).toEqual({
      inline_keyboard: [
        [
          {
            text: "✅ Godkänn",
            callback_data: "suggestion:approve:abc-123",
          },
          {
            text: "❌ Avvisa",
            callback_data: "suggestion:reject:abc-123",
          },
        ],
      ],
    });
  });
});
