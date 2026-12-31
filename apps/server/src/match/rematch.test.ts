import { expect, test } from "vitest";
import { Rematch } from "./rematch.ts";

const EXPIRES = 60_000;
const create = () =>
  new Rematch({ matchId: "match", playerIds: ["anna", "ben"], expiresAt: EXPIRES });
const yes = { matchId: "match", wanted: true };
const no = { matchId: "match", wanted: false };

test("it is agreed once both want it, and asking twice changes nothing", () => {
  const rematch = create();
  expect(rematch.state).toEqual({
    matchId: "match",
    wantedBy: [],
    expiresAt: EXPIRES,
    closed: null,
  });
  expect(rematch.answer("ben", yes, 0)).toBe(true);
  expect(rematch.answer("ben", yes, 1)).toBe(false);
  expect(rematch.isAgreed).toBe(false);
  expect(rematch.answer("anna", yes, EXPIRES - 1)).toBe(true);
  expect(rematch.isAgreed).toBe(true);
  expect(rematch.state).toMatchObject({ wantedBy: ["ben", "anna"], expiresAt: EXPIRES });
  // It can wait for a disconnected player for longer than that, and either can still give up.
  expect(rematch.answer("anna", yes, EXPIRES + 1)).toBe(false);
  expect(rematch.isAgreed).toBe(true);
  expect(rematch.answer("ben", no, EXPIRES + 2)).toBe(true);
  expect(rematch.isAgreed).toBe(false);
  expect(rematch.state.closed).toBe("declined");
});

test("a no is final, from either player", () => {
  for (const player of ["anna", "ben"]) {
    const rematch = create();
    rematch.answer("anna", yes, 0);
    expect(rematch.answer(player, no, 1)).toBe(true);
    const { state } = rematch;
    expect(state).toMatchObject({ wantedBy: ["anna"], closed: "declined" });
    for (const again of ["anna", "ben"]) expect(rematch.answer(again, yes, 2)).toBe(false);
    expect(rematch.close("left")).toBe(false);
    expect(rematch.state).toEqual(state);
  }
});

test("an answer after the time is too late, even if the timer is late as well", () => {
  for (const answer of [yes, no]) {
    const rematch = create();
    rematch.answer("anna", yes, 0);
    expect(rematch.answer("ben", answer, EXPIRES)).toBe(true);
    expect(rematch.state).toMatchObject({ wantedBy: ["anna"], closed: "expired" });
  }
});

test("anything that is not an answer from one of the players to this match is ignored", () => {
  const rematch = create();
  const { state } = rematch;
  const garbage = [
    ...[undefined, null, 0, "match", true, [], {}, { wanted: true }, { matchId: "match" }],
    ...["other", "", null, 1, ["match"], {}].map((matchId) => ({ matchId, wanted: false })),
    ...["true", "", 1, 0, null, {}, []].map((wanted) => ({ matchId: "match", wanted })),
  ];
  for (const payload of garbage) {
    expect(rematch.answer("anna", payload, 0)).toBe(false);
    expect(rematch.answer("anna", payload, EXPIRES)).toBe(false);
  }
  expect(rematch.answer("carl", yes, 0)).toBe(false);
  expect(rematch.answer("carl", no, 0)).toBe(false);
  expect(rematch.state).toEqual(state);
});
