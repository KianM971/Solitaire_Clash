import { foundationCount } from "@solitaire-clash/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import type { TimeLimitResult } from "../../lib/timeLimitStats";
import { timeLimitStats } from "../../lib/timeLimitStatsStorage";
import { isWon } from "../single-player/game";
import { type LocalGameControls, useLocalGame } from "../single-player/useLocalGame";
import { type RunPhase, type RunTimes, runPhase, startRun, untilNextPhase } from "./clock";

export interface TimeLimitEnding {
  readonly result: TimeLimitResult;
  readonly isBest: boolean;
  /** The best result before this game. */
  readonly bestBefore: TimeLimitResult | null;
}

export interface TimeLimitControls extends LocalGameControls {
  readonly run: RunTimes;
  readonly phase: RunPhase;
  /** Null until the time is up or the deal is cleared. */
  readonly ending: TimeLimitEnding | null;
}

/** A solo game against the clock. The best result is saved, but nothing goes into the solo stats. */
export function useTimeLimitGame(): TimeLimitControls {
  const [run, setRun] = useState(() => startRun(Date.now()));
  const [phase, setPhase] = useState<RunPhase>("countdown");
  const [ending, setEnding] = useState<TimeLimitEnding | null>(null);
  const ended = useRef(false);

  const end = useCallback((result: TimeLimitResult) => {
    if (ended.current) return;
    ended.current = true;
    const { best, record } = timeLimitStats.getState();
    setEnding({ result, isBest: record(result), bestBefore: best });
  }, []);

  const controls = useLocalGame({
    mayPlay: (now) => runPhase(run, now) === "running",
    onPlayed: (after, _before, now) => {
      if (isWon(after)) end({ cleared: true, timeMs: now - run.startsAt });
    },
  });

  const { latest } = controls;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      clearTimeout(timer);
      const now = Date.now();
      const wait = untilNextPhase(run, now);
      setPhase(runPhase(run, now));
      if (wait !== null) timer = setTimeout(update, wait);
      // No move counts from here on, so this is the final position.
      else end({ cleared: false, cards: foundationCount(latest().state) });
    };
    update();
    // Timers stand still in the background.
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") update();
    });
    return () => {
      clearTimeout(timer);
      appState.remove();
    };
  }, [run, end, latest]);

  const deal = controls.newGame;
  const newGame = useCallback(() => {
    ended.current = false;
    setEnding(null);
    setPhase("countdown");
    setRun(startRun(Date.now()));
    deal();
  }, [deal]);

  const running = phase === "running" && ending === null;
  return {
    ...controls,
    canUndo: controls.canUndo && running,
    canAutoComplete: controls.canAutoComplete && running,
    newGame,
    run,
    phase,
    ending,
  };
}
