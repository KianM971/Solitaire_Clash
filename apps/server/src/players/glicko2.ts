/**
 * The Glicko-2 rating system, from "Example of the Glicko-2 system" by Mark E. Glickman
 * (http://www.glicko.net/glicko/glicko2.pdf). Step numbers and formulas are the paper's.
 */

export interface Glicko2Rating {
  readonly rating: number;
  /** How uncertain the rating is (the paper's RD). */
  readonly deviation: number;
  /** How erratic the player's results are (the paper's σ). */
  readonly volatility: number;
}

/** 1 for a win, 0.5 for a draw, 0 for a loss. */
export type Score = 0 | 0.5 | 1;

export interface GameResult {
  readonly opponent: Glicko2Rating;
  readonly score: Score;
}

/** The paper's values for an unrated player. */
export const GLICKO2_START: Glicko2Rating = { rating: 1500, deviation: 350, volatility: 0.06 };

/** The paper's τ, as in its example. It limits volatility changes; 0.3 to 1.2 is reasonable. */
export const GLICKO2_TAU = 0.5;

const SCALE = 173.7178;
const CONVERGENCE_TOLERANCE = 0.000001;

/** The player's rating after one rating period with these games. */
export function updateRating(
  player: Glicko2Rating,
  games: readonly [GameResult, ...GameResult[]],
  tau: number = GLICKO2_TAU,
): Glicko2Rating {
  // Step 2: convert to the Glicko-2 scale.
  const mu = (player.rating - GLICKO2_START.rating) / SCALE;
  const phi = player.deviation / SCALE;

  // Steps 3 and 4: the sums behind the variance v and the estimated improvement delta.
  let information = 0;
  let surprise = 0;
  for (const { opponent, score } of games) {
    const opponentMu = (opponent.rating - GLICKO2_START.rating) / SCALE;
    const opponentPhi = opponent.deviation / SCALE;
    const g = 1 / Math.sqrt(1 + (3 * opponentPhi ** 2) / Math.PI ** 2);
    const expected = 1 / (1 + Math.exp(-g * (mu - opponentMu)));
    information += g ** 2 * expected * (1 - expected);
    surprise += g * (score - expected);
  }
  const v = 1 / information;
  const delta = v * surprise;

  const volatility = newVolatility(player.volatility, phi, v, delta, tau);

  // Steps 6 and 7: the new deviation and rating. Step 8: convert back.
  const newPhi = 1 / Math.sqrt(1 / (phi ** 2 + volatility ** 2) + information);
  const newMu = mu + newPhi ** 2 * surprise;
  return {
    rating: SCALE * newMu + GLICKO2_START.rating,
    deviation: SCALE * newPhi,
    volatility,
  };
}

/** Step 5: finds where f crosses zero with the Illinois algorithm. */
function newVolatility(
  volatility: number,
  phi: number,
  v: number,
  delta: number,
  tau: number,
): number {
  const start = Math.log(volatility ** 2);
  const excess = delta ** 2 - phi ** 2 - v;
  const f = (x: number) => {
    const ex = Math.exp(x);
    return (ex * (excess - ex)) / (2 * (phi ** 2 + v + ex) ** 2) - (x - start) / tau ** 2;
  };

  let a = start;
  let b: number;
  if (excess > 0) {
    b = Math.log(excess);
  } else {
    let k = 1;
    while (f(start - k * tau) < 0) k++;
    b = start - k * tau;
  }

  let fa = f(a);
  let fb = f(b);
  while (Math.abs(b - a) > CONVERGENCE_TOLERANCE) {
    const c = a + ((a - b) * fa) / (fb - fa);
    const fc = f(c);
    if (fc * fb <= 0) {
      a = b;
      fa = fb;
    } else {
      fa /= 2;
    }
    b = c;
    fb = fc;
  }
  return Math.exp(a / 2);
}
