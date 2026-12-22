import type { Move } from "@solitaire-clash/shared";
import { useEffect, useRef, useState } from "react";
import { autoCompleteStep, canAutoComplete } from "./autoComplete.ts";
import { type MatchSession, useMatchState } from "./useMatch.ts";

/** The same pace as in a solo game, so every card visibly flies home. */
const STEP_MS = 95;

export interface MatchAutoComplete {
  readonly available: boolean;
  readonly running: boolean;
  readonly start: () => void;
}

/**
 * Plays the rest of the deal once the player asks for it, never by itself (CLAUDE.md §6). It pauses
 * while the match is not playable, for example without a connection, and stops if the server
 * rejects a move or the next game of a series starts.
 */
export function useMatchAutoComplete(
  session: MatchSession,
  playable: boolean,
  play: (move: Move) => boolean,
): MatchAutoComplete {
  const [running, setRunning] = useState(false);
  const available = useMatchState(
    session,
    ({ game }) => game !== null && canAutoComplete(game.history.state),
  );
  const waiting = useMatchState(
    session,
    ({ game }) => game !== null && autoCompleteStep(game) === "wait",
  );
  const moveCount = useMatchState(session, ({ game }) => game?.history.state.moveCount ?? 0);
  const matchId = useMatchState(session, (state) => state.info?.matchId);
  const rejectionId = useMatchState(session, (state) => state.lastRejection?.id ?? 0);
  const latestPlay = useRef(play);
  latestPlay.current = play;

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs for every new rejection and game
  useEffect(() => setRunning(false), [rejectionId, matchId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: one step for every move count
  useEffect(() => {
    if (!running) return;
    if (!available) {
      setRunning(false);
      return;
    }
    if (!playable || waiting) return;
    const timer = setTimeout(() => {
      const { game } = session.client.store.getState();
      const move = game === null ? null : autoCompleteStep(game);
      if (move !== null && move !== "wait") latestPlay.current(move);
    }, STEP_MS);
    return () => clearTimeout(timer);
  }, [running, available, playable, waiting, moveCount, session]);

  return { available, running, start: () => setRunning(true) };
}
