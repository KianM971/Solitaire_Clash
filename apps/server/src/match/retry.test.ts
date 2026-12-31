import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { withLimit, withRetries } from "./retry.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const lost = () => Object.assign(new Error("Connection lost"), { isTemporary: true });
const never = () => new Promise<never>(() => {});

/** Fails this many times, and remembers when it was called. */
function failing(times: number, error: () => Error = lost) {
  const start = Date.now();
  const calls: number[] = [];
  const work = async () => {
    calls.push(Date.now() - start);
    if (calls.length <= times) throw error();
    return "done";
  };
  return { work, calls };
}

test("repeats after a lost connection, with pauses that grow up to 5 seconds", async () => {
  const { work, calls } = failing(9);
  const onDelay = vi.fn();
  const result = withRetries(work, { givesUpAt: () => Number.POSITIVE_INFINITY, onDelay });
  await vi.runAllTimersAsync();
  expect(await result).toBe("done");
  const pauses = calls.slice(1).map((time, index) => time - (calls[index] as number));
  const longest = [250, 500, 1_000, 2_000, 4_000, 5_000, 5_000, 5_000, 5_000];
  expect(pauses).toHaveLength(longest.length);
  for (const [index, limit] of longest.entries()) {
    expect(pauses[index]).toBeGreaterThanOrEqual(limit / 2);
    expect(pauses[index]).toBeLessThanOrEqual(limit);
  }
  expect(onDelay).toHaveBeenCalledTimes(1);
});

test("passes on every other error at once", async () => {
  const { work, calls } = failing(1, () => new Error("A broken rule"));
  const onDelay = vi.fn();
  const result = withRetries(work, { givesUpAt: () => Number.POSITIVE_INFINITY, onDelay });
  await expect(result).rejects.toThrow("A broken rule");
  expect(calls).toHaveLength(1);
  expect(onDelay).not.toHaveBeenCalled();
});

test("gives up at the given time, with one last attempt after the last pause", async () => {
  const { work, calls } = failing(1_000);
  const givesUpAt = Date.now() + 60_000;
  const result = withRetries(work, { givesUpAt: () => givesUpAt });
  const failed = expect(result).rejects.toThrow("Connection lost");
  await vi.advanceTimersByTimeAsync(65_000);
  await failed;
  expect(calls.at(-1)).toBeGreaterThanOrEqual(60_000);
  expect(vi.getTimerCount()).toBe(0);
});

test("does not wait for ever for an attempt that hangs", async () => {
  let calls = 0;
  const work = () => (++calls === 1 ? never() : Promise.resolve("done"));
  const result = withRetries(work, { givesUpAt: () => Number.POSITIVE_INFINITY });
  await vi.advanceTimersByTimeAsync(29_000);
  expect(calls).toBe(1);
  await vi.advanceTimersByTimeAsync(2_000);
  expect(await result).toBe("done");
});

test("withLimit rejects in time and leaves no timer behind", async () => {
  const result = expect(withLimit(never(), 100)).rejects.toThrow("Not done after 100 ms");
  await vi.advanceTimersByTimeAsync(100);
  await result;
  expect(await withLimit(Promise.resolve(1), 100)).toBe(1);
  expect(vi.getTimerCount()).toBe(0);
});
