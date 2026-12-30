import { isTemporary } from "../economy/index.ts";

const FIRST_PAUSE_MS = 250;
const LONGEST_PAUSE_MS = 5_000;
/** A broken connection can also hang without an error. */
const ATTEMPT_LIMIT_MS = 30_000;

export interface RetryOptions {
  /** Asked after each attempt that failed. Once this time is reached, there is no other one. */
  readonly givesUpAt: () => number;
  /** Called once, if the first attempt failed and there will be others. */
  readonly onDelay?: (error: unknown) => void;
}

/**
 * Runs `work` until it succeeds, with growing pauses, as long as only the connection to the database
 * is the problem. Every other error is passed on at once. `work` must be safe to repeat: it may have
 * succeeded without an answer, and an attempt that hangs may even still be running.
 */
export async function withRetries<T>(
  work: () => Promise<T>,
  { givesUpAt, onDelay }: RetryOptions,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await withLimit(work(), ATTEMPT_LIMIT_MS);
    } catch (error) {
      if (!isTemporary(error) || Date.now() >= givesUpAt()) throw error;
      if (attempt === 1) onDelay?.(error);
    }
    await pause(attempt);
  }
}

/** Partly random, so that all rooms do not come back at the same moment. */
function pause(attempt: number): Promise<void> {
  const limit = Math.min(FIRST_PAUSE_MS * 2 ** (attempt - 1), LONGEST_PAUSE_MS);
  return new Promise((resolve) => setTimeout(resolve, (limit * (1 + Math.random())) / 2));
}

/** Rejects if the work is not done in time. The work itself goes on. */
export async function withLimit<T>(work: Promise<T>, limitMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeLimitError(limitMs)), limitMs);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

class TimeLimitError extends Error {
  readonly isTemporary = true;

  constructor(limitMs: number) {
    super(`Not done after ${limitMs} ms`);
    this.name = "TimeLimitError";
  }
}
