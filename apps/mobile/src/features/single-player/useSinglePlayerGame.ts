import { useCallback, useEffect } from "react";
import { soloStats } from "../../lib/settingsStorage";
import { elapsedMs, isWon } from "./game";
import { type LocalGameControls, type LocalGameRules, useLocalGame } from "./useLocalGame";

const SOLO: LocalGameRules = {
  onPlayed: (after, before, now) => {
    if (before.startedAt === null) soloStats.getState().begin();
    if (isWon(after)) soloStats.getState().win(elapsedMs(after, now));
  },
};

/** Solo: no time limit, and every game counts in the solo stats. */
export function useSinglePlayerGame(): LocalGameControls {
  const controls = useLocalGame(SOLO);
  const deal = controls.newGame;
  const newGame = useCallback(() => {
    soloStats.getState().giveUp();
    deal();
  }, [deal]);

  // The game is gone once the screen closes.
  useEffect(() => () => soloStats.getState().giveUp(), []);

  return { ...controls, newGame };
}
