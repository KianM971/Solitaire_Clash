import { describe, expect, it } from "vitest";
import { createVoicePool, type Voice } from "./voicePool.ts";

/** A player that records what it was told. `seekTo` finishes when the test calls `settle`. */
function fakeVoice() {
  const log: string[] = [];
  const pending: (() => void)[] = [];
  const voice: Voice & { log: string[] } = {
    log,
    volume: 1,
    play: () => void log.push(`play ${voice.volume}`),
    pause: () => void log.push("pause"),
    seekTo: (seconds) => {
      log.push(`seek ${seconds}`);
      return new Promise((resolve) => pending.push(() => resolve()));
    },
  };
  const settle = async () => {
    for (const resolve of pending.splice(0)) resolve();
    await Promise.resolve();
    await Promise.resolve();
  };
  return { voice, settle };
}

function setup(count: number) {
  const fakes = Array.from({ length: count }, fakeVoice);
  let time = 0;
  const pool = createVoicePool(
    fakes.map((fake) => fake.voice),
    () => time,
  );
  const settle = async () => {
    for (const fake of fakes) await fake.settle();
  };
  return {
    pool,
    logs: () => fakes.map((fake) => fake.voice.log.join(", ")),
    settle,
    wait: (ms: number) => {
      time += ms;
    },
  };
}

describe("voice pool", () => {
  it("plays at once, without waiting for a rewind", () => {
    const { pool, logs } = setup(2);
    pool.play(0.7);
    expect(logs()).toEqual(["play 0.7", ""]);
  });

  it("plays a second tap on another voice while the first still plays", () => {
    const { pool, logs, wait } = setup(2);
    pool.play(0.7);
    wait(500);
    pool.play(0.7);
    expect(logs()).toEqual(["play 0.7", "play 0.7"]);
  });

  it("rewinds a voice that played to its end, so the next tap starts at once", async () => {
    const { pool, logs, settle, wait } = setup(1);
    pool.play(0.5);
    pool.finished(0);
    await settle();
    wait(500);
    pool.play(0.5);
    expect(logs()).toEqual(["play 0.5, seek 0, play 0.5"]);
  });

  it("restarts the oldest voice from the start when all are busy", async () => {
    const { pool, logs, settle, wait } = setup(2);
    pool.play(1);
    wait(200);
    pool.play(1);
    wait(200);
    pool.play(1);
    await settle();
    expect(logs()).toEqual(["play 1, pause, seek 0, play 1", "play 1"]);
  });

  it("plays softer in a quick burst, like auto-complete", () => {
    const { pool, logs, wait } = setup(3);
    pool.play(1);
    wait(95);
    pool.play(1);
    wait(500);
    pool.play(1);
    expect(logs()).toEqual(["play 1", "play 0.6", "play 1"]);
  });

  it("covers auto-complete's pace without cutting a sound off", () => {
    // Foundation: 7 voices, 0.55 s long, one start every 95 ms.
    const { pool, logs, wait } = setup(7);
    for (let step = 0; step < 7; step++) {
      pool.play(1);
      wait(95);
    }
    expect(logs().every((log) => !log.includes("pause"))).toBe(true);
  });

  it("skips a sound rather than waiting when every voice is rewinding", async () => {
    const { pool, logs } = setup(1);
    pool.play(1);
    pool.finished(0);
    pool.play(1);
    expect(logs()).toEqual(["play 1, seek 0"]);
  });

  it("keeps working after a failed rewind", async () => {
    const voice: Voice = {
      volume: 1,
      play: () => {},
      pause: () => {},
      seekTo: () => Promise.reject(new Error("no")),
    };
    const played: number[] = [];
    voice.play = () => void played.push(voice.volume);
    const pool = createVoicePool([voice], () => 0);
    pool.play(1);
    pool.finished(0);
    await Promise.resolve();
    await Promise.resolve();
    pool.play(1);
    expect(played).toHaveLength(2);
  });

  it("does nothing without voices", () => {
    expect(() => createVoicePool([], () => 0).play(1)).not.toThrow();
  });
});
