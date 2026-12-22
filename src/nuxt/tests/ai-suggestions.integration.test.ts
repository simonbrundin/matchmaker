import { afterEach, describe, expect, test } from "bun:test";
import { randomUUID } from "crypto";
import { postgresPool } from "../server/lib/postgres";
import {
  applySuggestionDecision,
  listSuggestions,
  SuggestionError,
} from "../server/lib/ai-suggestions";

const dbDescribe = process.env.DATABASE_URL ? describe : describe.skip;

dbDescribe("ai response suggestions (DB)", () => {
  const createdPlayerIds: string[] = [];
  let phoneCounter = 0;

  async function createPlayer(name = "Testspelare") {
    phoneCounter += 1;
    const phone = `+4670${String(Date.now() + phoneCounter).slice(-7)}`;
    const result = await postgresPool.query(
      `INSERT INTO players (phone, first_name, elo)
       VALUES ($1, $2, 1200)
       RETURNING id`,
      [phone, name],
    );
    const id = result.rows[0].id as string;
    createdPlayerIds.push(id);
    return { id, phone };
  }

  async function createSuggestion(
    playerId: string,
    options: {
      incomingMessage?: string;
      suggestedResponse?: string;
      approved?: boolean | null;
    } = {},
  ): Promise<string> {
    const result = await postgresPool.query(
      `INSERT INTO ai_response_suggestions
         (player_id, incoming_message, ai_suggested_response, ai_confidence, approved)
       VALUES ($1, $2, $3, 0.85, $4)
       RETURNING id`,
      [
        playerId,
        options.incomingMessage ?? "Kan du spela imorgon?",
        options.suggestedResponse ?? "Ja, det passar bra!",
        options.approved ?? null,
      ],
    );
    return result.rows[0].id as string;
  }

  async function getSuggestion(suggestionId: string) {
    const result = await postgresPool.query(
      `SELECT approved FROM ai_response_suggestions WHERE id = $1`,
      [suggestionId],
    );
    return result.rows[0];
  }

  async function outgoingMessages(playerId: string) {
    const result = await postgresPool.query(
      `SELECT direction, content FROM messages
       WHERE player_id = $1 AND direction = 'outgoing'`,
      [playerId],
    );
    return result.rows;
  }

  async function expectError(
    promise: Promise<unknown>,
    statusCode: number,
  ): Promise<SuggestionError> {
    let caught: unknown;
    try {
      await promise;
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(SuggestionError);
    const suggestionError = caught as SuggestionError;
    expect(suggestionError.statusCode).toBe(statusCode);
    return suggestionError;
  }

  afterEach(async () => {
    if (createdPlayerIds.length) {
      await postgresPool.query(`DELETE FROM players WHERE id = ANY($1)`, [
        createdPlayerIds,
      ]);
      createdPlayerIds.length = 0;
    }
  });


  test("godkännande skickar AI-förslaget som SMS och sparar utgående meddelande", async () => {
    const player = await createPlayer("Spelare");
    const suggestionId = await createSuggestion(player.id, {
      suggestedResponse: "Ja, det passar bra!",
    });
    const sent: Array<{ phone: string; text: string }> = [];

    const result = await applySuggestionDecision(
      { suggestionId, approved: true },
      {
        sendSms: async (phone, text) => {
          sent.push({ phone, text });
        },
      },
    );

    expect(result).toEqual({
      suggestionId,
      approved: true,
      responseText: "Ja, det passar bra!",
    });
    expect(sent).toEqual([
      { phone: player.phone, text: "Ja, det passar bra!" },
    ]);
    expect((await getSuggestion(suggestionId)).approved).toBe(true);
    expect(await outgoingMessages(player.id)).toEqual([
      { direction: "outgoing", content: "Ja, det passar bra!" },
    ]);
  });

  test("godkännande med eget svar använder customResponse", async () => {
    const player = await createPlayer("Spelare");
    const suggestionId = await createSuggestion(player.id);
    const sent: string[] = [];

    await applySuggestionDecision(
      {
        suggestionId,
        approved: true,
        customResponse: "  Eget svar från admin  ",
      },
      {
        sendSms: async (_phone, text) => {
          sent.push(text);
        },
      },
    );

    expect(sent).toEqual(["Eget svar från admin"]);
    expect(await outgoingMessages(player.id)).toEqual([
      { direction: "outgoing", content: "Eget svar från admin" },
    ]);
  });

  test("avvisande skickar inget SMS och sparar approved=false", async () => {
    const player = await createPlayer("Spelare");
    const suggestionId = await createSuggestion(player.id);
    const sent: string[] = [];

    const result = await applySuggestionDecision(
      { suggestionId, approved: false },
      {
        sendSms: async (_phone, text) => {
          sent.push(text);
        },
      },
    );

    expect(result.approved).toBe(false);
    expect(result.responseText).toBeUndefined();
    expect(sent).toEqual([]);
    expect((await getSuggestion(suggestionId)).approved).toBe(false);
    expect(await outgoingMessages(player.id)).toEqual([]);
  });

  test("okänt förslag ger 404", async () => {
    await expectError(
      applySuggestionDecision(
        { suggestionId: randomUUID(), approved: true },
        { sendSms: async () => {} },
      ),
      404,
    );
  });

  test("redan hanterat förslag ger 409 och skickar inte igen", async () => {
    const player = await createPlayer("Spelare");
    const suggestionId = await createSuggestion(player.id);
    const sent: string[] = [];
    const deps = {
      sendSms: async (_phone: string, text: string) => {
        sent.push(text);
      },
    };

    await applySuggestionDecision({ suggestionId, approved: true }, deps);
    await expectError(
      applySuggestionDecision({ suggestionId, approved: true }, deps),
      409,
    );

    expect(sent).toHaveLength(1);
    expect(await outgoingMessages(player.id)).toHaveLength(1);
  });

  test("SMS-fel ger 500 och lämnar förslaget obehandlat", async () => {
    const player = await createPlayer("Spelare");
    const suggestionId = await createSuggestion(player.id);

    await expectError(
      applySuggestionDecision(
        { suggestionId, approved: true },
        {
          sendSms: async () => {
            throw new Error("SMS Gateway error: 402");
          },
        },
      ),
      500,
    );

    expect((await getSuggestion(suggestionId)).approved).toBeNull();
    expect(await outgoingMessages(player.id)).toEqual([]);
  });

  test("listSuggestions returnerar väntande först med spelarinformation", async () => {
    const player = await createPlayer("Listspelare");
    const handledId = await createSuggestion(player.id, {
      incomingMessage: "Redan hanterad",
      approved: false,
    });
    const pendingId = await createSuggestion(player.id, {
      incomingMessage: "Väntar på beslut",
    });

    const rows = await listSuggestions(100);
    const ours = rows.filter((row) => row.player_id === player.id);
    const ids = ours.map((row) => row.id);

    expect(ids.indexOf(pendingId)).toBeLessThan(ids.indexOf(handledId));
    const pendingRow = ours.find((row) => row.id === pendingId);
    expect(pendingRow?.incoming_message).toBe("Väntar på beslut");
    expect(pendingRow?.player).toMatchObject({
      id: player.id,
      first_name: "Listspelare",
      phone: player.phone,
    });
  });
});
