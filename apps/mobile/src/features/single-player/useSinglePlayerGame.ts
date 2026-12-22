import { isCleared, type Move, toVisibleState, type VisibleState } from "@solitaire-clash/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { giveFeedback } from "../../lib/feedback";
import { haptic } from "../../lib/haptics";
import { soloStats } from "../../lib/settingsStorage";
import { feedbackForMove } from "../board/feedback";
import { mayAutoComplete, nextAutoCompleteMove, planAutoComplete } from "./autoComplete";
import {
  canUndo,
  elapsedMs,
  isWon,
  playMove,
  type SinglePlayerGame,
  startGame,
  undo as undoGame,
} from "./game";
import { randomSeed } from "./seed";

const AUTO_STEP_MS = 95;

export interface SinglePlayerControls {
  readonly game: SinglePlayerGame;
  /** What the board renders. The full GameState never leaves this hook. */
  readonly view: VisibleState;
  readonly won: boolean;
  readonly canUndo: boolean;
  readonly canAutoComplete: boolean;
  readonly autoCompleting: boolean;
  /** For the board: plays a move and says whether it was taken. */
  readonly play: (move: Move) => boolean;
  readonly undo: () => void;
  readonly autoComplete: () => void;
  readonly newGame: () => void;
}

export function useSinglePlayerGame(): SinglePlayerControls {
  const [game, setGame] = useState(() => startGame(randomSeed()));
  const [autoCompleting, setAutoCompleting] = useState(false);
  const gameRef = useRef(game);
  gameRef.current = game;

  const view = useMemo(() => toVisibleState(game.state), [game.state]);
  const won = isWon(game);
  const canAutoComplete = useMemo(
    () => mayAutoComplete(view) && planAutoComplete(game.state) !== null,
    [view, game.state],
  );

  const play = useCallback((move: Move) => {
    const now = Date.now();
    const result = playMove(gameRef.current, move, now);
    if (!result.ok) return false;
    if (gameRef.current.startedAt === null) soloStats.getState().begin();
    if (isWon(result.game)) soloStats.getState().win(elapsedMs(result.game, now));
    gameRef.current = result.game;
    setGame(result.game);
    giveFeedback(feedbackForMove(move, result.revealed.length, isCleared(result.game.state)));
    return true;
  }, []);

  const undo = useCallback(() => {
    const previous = undoGame(gameRef.current);
    if (previous === null) return;
    gameRef.current = previous;
    setGame(previous);
    haptic("undo");
  }, []);

  const newGame = useCallback(() => {
    setAutoCompleting(false);
    soloStats.getState().giveUp();
    const next = startGame(randomSeed());
    gameRef.current = next;
    setGame(next);
  }, []);

  // The game is gone once the screen closes.
  useEffect(() => () => soloStats.getState().giveUp(), []);

  const autoComplete = useCallback(() => setAutoCompleting(true), []);

  // Auto-complete plays one move per tick so every card visibly flies home.
  useEffect(() => {
    if (!autoCompleting) return;
    if (isCleared(game.state)) {
      setAutoCompleting(false);
      return;
    }
    const timer = setTimeout(() => {
      const move = nextAutoCompleteMove(gameRef.current.state);
      if (move === null || !play(move)) setAutoCompleting(false);
    }, AUTO_STEP_MS);
    return () => clearTimeout(timer);
  }, [autoCompleting, game.state, play]);

  return {
    game,
    view,
    won,
    canUndo: canUndo(game) && !autoCompleting,
    canAutoComplete: canAutoComplete && !autoCompleting,
    autoCompleting,
    play,
    undo,
    autoComplete,
    newGame,
  };
}
