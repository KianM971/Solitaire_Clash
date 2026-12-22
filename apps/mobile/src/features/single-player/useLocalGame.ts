import { isCleared, type Move, toVisibleState, type VisibleState } from "@solitaire-clash/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { giveFeedback } from "../../lib/feedback";
import { haptic } from "../../lib/haptics";
import { feedbackForMove } from "../board/feedback";
import { mayAutoComplete, nextAutoCompleteMove, planAutoComplete } from "./autoComplete";
import {
  canUndo,
  isWon,
  playMove,
  type SinglePlayerGame,
  startGame,
  undo as undoGame,
} from "./game";
import { randomSeed } from "./seed";

const AUTO_STEP_MS = 95;

export interface LocalGameRules {
  /** Whether a move or an undo counts at this time, in ms. Always, if left out. */
  readonly mayPlay?: (now: number) => boolean;
  /** After every move that was taken, before it is shown. */
  readonly onPlayed?: (after: SinglePlayerGame, before: SinglePlayerGame, now: number) => void;
}

export interface LocalGameControls {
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
  /** The game right now, also before the next render. */
  readonly latest: () => SinglePlayerGame;
}

/** An offline game on this phone, for solo and for 2 minutes alone. */
export function useLocalGame(rules: LocalGameRules): LocalGameControls {
  const [game, setGame] = useState(() => startGame(randomSeed()));
  const [autoCompleting, setAutoCompleting] = useState(false);
  const gameRef = useRef(game);
  gameRef.current = game;
  const rulesRef = useRef(rules);
  rulesRef.current = rules;

  const view = useMemo(() => toVisibleState(game.state), [game.state]);
  const canAutoComplete = useMemo(
    () => mayAutoComplete(view) && planAutoComplete(game.state) !== null,
    [view, game.state],
  );

  const play = useCallback((move: Move) => {
    const now = Date.now();
    const { mayPlay, onPlayed } = rulesRef.current;
    if (mayPlay?.(now) === false) return false;
    const before = gameRef.current;
    const result = playMove(before, move, now);
    if (!result.ok) return false;
    gameRef.current = result.game;
    onPlayed?.(result.game, before, now);
    setGame(result.game);
    giveFeedback(feedbackForMove(move, result.revealed.length, isCleared(result.game.state)));
    return true;
  }, []);

  const undo = useCallback(() => {
    if (rulesRef.current.mayPlay?.(Date.now()) === false) return;
    const previous = undoGame(gameRef.current);
    if (previous === null) return;
    gameRef.current = previous;
    setGame(previous);
    haptic("undo");
  }, []);

  const newGame = useCallback(() => {
    setAutoCompleting(false);
    const next = startGame(randomSeed());
    gameRef.current = next;
    setGame(next);
  }, []);

  const autoComplete = useCallback(() => setAutoCompleting(true), []);
  const latest = useCallback(() => gameRef.current, []);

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
    won: isWon(game),
    canUndo: canUndo(game) && !autoCompleting,
    canAutoComplete: canAutoComplete && !autoCompleting,
    autoCompleting,
    play,
    undo,
    autoComplete,
    newGame,
    latest,
  };
}
