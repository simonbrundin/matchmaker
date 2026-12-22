import { afterEach, describe, expect, test } from "bun:test";
import { postgresPool } from "../server/lib/postgres";
import {
  findPlayerByPhone,
  handleIncomingPlayerSms,
} from "../server/lib/player-responses";

const dbDescribe = process.env.DATABASE_URL ? describe : describe.skip;

dbDescribe("player responses (DB)", () => {
  const createdBookingIds: string[] = [];
  const createdPlayerIds: string[] = [];
  let phoneCounter = 0;

  function nextPhone(): string {
    phoneCounter += 1;
    return `+4670${String(Date.now() + phoneCounter).slice(-7)}`;
  }

  async function createPlayer(name = "Testspelare"): Promise<string> {
    const phone = nextPhone();
    const result = await postgresPool.query(
      `INSERT INTO players (phone, first_name, elo)
       VALUES ($1, $2, 1300)
       RETURNING id`,
      [phone, name],
    );
    const id = result.rows[0].id as string;
    createdPlayerIds.push(id);
    return id;
  }

  async function createBooking(options: {
    hostPlayerId: string;
    hostConfirmed?: boolean;
    status?: string;
    date?: string;
  }): Promise<string> {
    const date =
      options.date ??
      new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const result = await postgresPool.query(
      `INSERT INTO bookings
         (scheduled_date, scheduled_time, status, host_player_id, host_confirmed)
       VALUES ($1, '18:00', $2, $3, $4)
       RETURNING id`,
      [date, options.status ?? "pending", options.hostPlayerId, options.hostConfirmed ?? false],
    );
    const id = result.rows[0].id as string;
    createdBookingIds.push(id);
    return id;
  }

  async function addBookedPlayer(
    bookingId: string,
    playerId: string,
    status = "invited",
    response: string | null = null,
  ): Promise<string> {
    const result = await postgresPool.query(
      `INSERT INTO booked_players (booking_id, player_id, status, response)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [bookingId, playerId, status, response],
    );
    return result.rows[0].id as string;
  }

  async function addOutgoingMessage(
    bookingId: string,
    playerId: string,
    content = "Hej! Kan du spela? Svara ja/nej.",
    sentAt = new Date(),
  ): Promise<string> {
    const result = await postgresPool.query(
      `INSERT INTO messages
         (booking_id, player_id, direction, content, invite_round, sent_at)
       VALUES ($1, $2, 'outgoing', $3, 1, $4)
       RETURNING id`,
      [bookingId, playerId, content, sentAt],
    );
    return result.rows[0].id as string;
  }

  async function playerRow(playerId: string) {
    const result = await postgresPool.query(
      `SELECT phone FROM players WHERE id = $1`,
      [playerId],
    );
    return result.rows[0];
  }

  afterEach(async () => {
    if (createdBookingIds.length) {
      await postgresPool.query(`DELETE FROM bookings WHERE id = ANY($1)`, [
        createdBookingIds,
      ]);
      createdBookingIds.length = 0;
    }
    if (createdPlayerIds.length) {
      await postgresPool.query(`DELETE FROM players WHERE id = ANY($1)`, [
        createdPlayerIds,
      ]);
      createdPlayerIds.length = 0;
    }
  });


  test("findPlayerByPhone hittar spelare med annat telefonformat", async () => {
    const playerId = await createPlayer("Telefonformat");
    const row = await playerRow(playerId);
    const national = `0${row.phone.slice(3)}`;

    expect((await findPlayerByPhone(row.phone))?.id).toBe(playerId);
    expect((await findPlayerByPhone(national))?.id).toBe(playerId);
    expect(await findPlayerByPhone("+46799999999")).toBeNull();
  });

  test("värdens ja bekräftar bokningen och kopplar svaret", async () => {
    const hostId = await createPlayer("Värd");
    const hostPhone = (await playerRow(hostId)).phone;
    const bookingId = await createBooking({ hostPlayerId: hostId });
    const outgoingId = await addOutgoingMessage(bookingId, hostId);

    const outcome = await handleIncomingPlayerSms(hostId, "Ja!");

    expect(outcome.response).toBe("ja");
    expect(outcome.target?.bookingId).toBe(bookingId);
    expect(outcome.target?.role).toBe("host");
    expect(outcome.hostConfirmed).toBe(true);

    const booking = await postgresPool.query(
      `SELECT host_confirmed FROM bookings WHERE id = $1`,
      [bookingId],
    );
    expect(booking.rows[0].host_confirmed).toBe(true);

    const outgoing = await postgresPool.query(
      `SELECT response, response_received_at FROM messages WHERE id = $1`,
      [outgoingId],
    );
    expect(outgoing.rows[0].response).toBe("ja");
    expect(outgoing.rows[0].response_received_at).not.toBeNull();

    const incoming = await postgresPool.query(
      `SELECT booking_id, direction, content FROM messages WHERE id = $1`,
      [outcome.messageId],
    );
    expect(incoming.rows[0]).toEqual({
      booking_id: bookingId,
      direction: "incoming",
      content: "Ja!",
    });
    expect(hostPhone).toBeTruthy();
  });

  test("värdens nej bekräftar inte bokningen", async () => {
    const hostId = await createPlayer("Värd");
    const bookingId = await createBooking({ hostPlayerId: hostId });
    const outgoingId = await addOutgoingMessage(bookingId, hostId);

    const outcome = await handleIncomingPlayerSms(hostId, "nej");

    expect(outcome.response).toBe("nej");
    expect(outcome.hostConfirmed).toBe(false);

    const booking = await postgresPool.query(
      `SELECT host_confirmed FROM bookings WHERE id = $1`,
      [bookingId],
    );
    expect(booking.rows[0].host_confirmed).toBe(false);

    const outgoing = await postgresPool.query(
      `SELECT response FROM messages WHERE id = $1`,
      [outgoingId],
    );
    expect(outgoing.rows[0].response).toBe("nej");
  });

  test("inbjuden spelares ja bekräftar spelaren", async () => {
    const hostId = await createPlayer("Värd");
    const playerId = await createPlayer("Spelare");
    const bookingId = await createBooking({
      hostPlayerId: hostId,
      hostConfirmed: true,
    });
    const bookedPlayerId = await addBookedPlayer(bookingId, playerId);
    const outgoingId = await addOutgoingMessage(bookingId, playerId);

    const outcome = await handleIncomingPlayerSms(playerId, "Ja, jag kan");

    expect(outcome.response).toBe("ja");
    expect(outcome.target?.bookingId).toBe(bookingId);
    expect(outcome.target?.role).toBe("player");
    expect(outcome.playerStatus).toBe("confirmed");
    expect(outcome.bookingConfirmed).toBe(false);

    const bookedPlayer = await postgresPool.query(
      `SELECT status, response, responded_at FROM booked_players WHERE id = $1`,
      [bookedPlayerId],
    );
    expect(bookedPlayer.rows[0].status).toBe("confirmed");
    expect(bookedPlayer.rows[0].response).toBe("ja");
    expect(bookedPlayer.rows[0].responded_at).not.toBeNull();

    const outgoing = await postgresPool.query(
      `SELECT response, response_received_at FROM messages WHERE id = $1`,
      [outgoingId],
    );
    expect(outgoing.rows[0].response).toBe("ja");
    expect(outgoing.rows[0].response_received_at).not.toBeNull();
  });

  test("fjärde spelaren som svarar ja bekräftar hela bokningen", async () => {
    const hostId = await createPlayer("Värd");
    const bookingId = await createBooking({
      hostPlayerId: hostId,
      hostConfirmed: true,
    });

    for (let i = 0; i < 3; i++) {
      const confirmedId = await createPlayer(`Bekräftad ${i}`);
      await addBookedPlayer(bookingId, confirmedId, "confirmed", "ja");
    }

    const playerId = await createPlayer("Fjärde");
    await addBookedPlayer(bookingId, playerId);
    await addOutgoingMessage(bookingId, playerId);

    const outcome = await handleIncomingPlayerSms(playerId, "ja");

    expect(outcome.bookingConfirmed).toBe(true);
    expect(outcome.confirmedCount).toBe(4);

    const booking = await postgresPool.query(
      `SELECT status FROM bookings WHERE id = $1`,
      [bookingId],
    );
    expect(booking.rows[0].status).toBe("confirmed");
  });

  test("nej sätter declined och kanske sätter waitlist", async () => {
    const hostId = await createPlayer("Värd");
    const declinerId = await createPlayer("Avböjande");
    const undecidedId = await createPlayer("Tveksam");
    const bookingId = await createBooking({
      hostPlayerId: hostId,
      hostConfirmed: true,
    });
    const declinerBp = await addBookedPlayer(bookingId, declinerId);
    const undecidedBp = await addBookedPlayer(bookingId, undecidedId);
    await addOutgoingMessage(
      bookingId,
      declinerId,
      "Inbjudan",
      new Date(Date.now() - 60_000),
    );
    await addOutgoingMessage(bookingId, undecidedId, "Inbjudan");

    await handleIncomingPlayerSms(declinerId, "Nej tack");
    await handleIncomingPlayerSms(undecidedId, "kanske");

    const rows = await postgresPool.query(
      `SELECT id, status, response FROM booked_players
       WHERE id = ANY($1) ORDER BY id`,
      [[declinerBp, undecidedBp]],
    );
    const byId = new Map(rows.rows.map((r) => [r.id, r]));
    expect(byId.get(declinerBp).status).toBe("declined");
    expect(byId.get(declinerBp).response).toBe("nej");
    expect(byId.get(undecidedBp).status).toBe("waitlist");
    expect(byId.get(undecidedBp).response).toBe("kanske");
  });

  test("svar utan igenkännbart ja/nej sparas utan att ändra bokningen", async () => {
    const hostId = await createPlayer("Värd");
    const bookingId = await createBooking({ hostPlayerId: hostId });
    await addOutgoingMessage(bookingId, hostId);

    const outcome = await handleIncomingPlayerSms(hostId, "Hej!");

    expect(outcome.response).toBeNull();
    expect(outcome.target).toBeNull();

    const booking = await postgresPool.query(
      `SELECT host_confirmed FROM bookings WHERE id = $1`,
      [bookingId],
    );
    expect(booking.rows[0].host_confirmed).toBe(false);

    const incoming = await postgresPool.query(
      `SELECT booking_id, content FROM messages WHERE id = $1`,
      [outcome.messageId],
    );
    expect(incoming.rows[0]).toEqual({
      booking_id: null,
      content: "Hej!",
    });
  });

  test("senaste obesvarade inbjudan väljs när flera bokningar väntar", async () => {
    const hostId = await createPlayer("Värd");
    const playerId = await createPlayer("Spelare");
    const olderBookingId = await createBooking({
      hostPlayerId: hostId,
      hostConfirmed: true,
    });
    const newerBookingId = await createBooking({
      hostPlayerId: hostId,
      hostConfirmed: true,
    });
    const olderBp = await addBookedPlayer(olderBookingId, playerId);
    const newerBp = await addBookedPlayer(newerBookingId, playerId);
    await addOutgoingMessage(
      olderBookingId,
      playerId,
      "Äldre inbjudan",
      new Date(Date.now() - 60_000),
    );
    await addOutgoingMessage(newerBookingId, playerId, "Nyare inbjudan");

    const outcome = await handleIncomingPlayerSms(playerId, "ja");

    expect(outcome.target?.bookingId).toBe(newerBookingId);

    const rows = await postgresPool.query(
      `SELECT id, status FROM booked_players WHERE id = ANY($1)`,
      [[olderBp, newerBp]],
    );
    const byId = new Map(rows.rows.map((r) => [r.id, r]));
    expect(byId.get(olderBp).status).toBe("invited");
    expect(byId.get(newerBp).status).toBe("confirmed");
  });

  test("svar på obesvarad inbjudan markerar alla obesvarade utskick för bokningen", async () => {
    const hostId = await createPlayer("Värd");
    const playerId = await createPlayer("Spelare");
    const bookingId = await createBooking({
      hostPlayerId: hostId,
      hostConfirmed: true,
    });
    await addBookedPlayer(bookingId, playerId);
    const oldInvite = await addOutgoingMessage(
      bookingId,
      playerId,
      "Första inbjudan",
      new Date(Date.now() - 120_000),
    );
    const newInvite = await addOutgoingMessage(bookingId, playerId);

    await handleIncomingPlayerSms(playerId, "ja");

    const rows = await postgresPool.query(
      `SELECT id, response, response_received_at FROM messages WHERE id = ANY($1)`,
      [[oldInvite, newInvite]],
    );
    expect(rows.rows).toHaveLength(2);
    for (const row of rows.rows) {
      expect(row.response).toBe("ja");
      expect(row.response_received_at).not.toBeNull();
    }
  });
});
