/** Club Edition palette. Gold circles mark the player and blue squares mark the opponent. */
export const colors = {
  /** Every full screen. */
  background: "#140E10",
  /** Quiet areas on the background: round buttons, the opponent panel, a toolbar. */
  surface: "#2A191E",
  surfaceRaised: "#56313A",
  sheet: "#21151B",
  tileTop: "#482531",
  tileBottom: "#301B24",
  line: "#865938",
  /** Behind a panel that covers the screen. */
  scrim: "rgba(0,0,0,0.72)",

  text: "#FFF0D9",
  textDim: "#E8CDB5",
  /** Text and icons on `primary`, `opponent`, `warning` and the other bright fills. */
  onBright: "#21161B",

  /** The one main button on a screen. */
  primary: "#F9E8D4",
  /** You, in matches only. */
  accent: "#E8BA64",
  /** The opponent, in matches only. */
  opponent: "#6BC2DA",
  /** Selected, claimable, won. */
  positive: "#88E7BC",
  negative: "#FF7A70",
  /** Coins, today's reward, and notices. */
  warning: "#FFCF77",
  badge: "#F84C42",

  ownedLine: "#3C6756",
  lockedLine: "#6D5435",
  lockedArt: "#38383A",
  lockedGlyph: "#646466",

  slot: "rgba(255,255,255,0.18)",
  slotText: "rgba(255,255,255,0.32)",
  cardFace: "#F9E8D4",
  cardEdge: "rgba(9,12,18,0.45)",
  cardBack: "#3B4A86",
  cardBackInner: "#2C3868",
  cardBackLine: "rgba(143,162,255,0.55)",
  suitRed: "#B82C3B",
  suitBlack: "#140E10",
} as const;

/** The round mode buttons. Their names stand below them, because white on them is too weak for text. */
export const modeColors = {
  oneVsOne: "#AB283D",
  bestOf3: "#8E2235",
  timeLimit: "#1D5459",
  solo: "#986326",
} as const;

export const radius = { small: 8, medium: 14, large: 26, sheet: 44 } as const;

/** Hierarchy comes from size, not from heavy weights. */
export const type = {
  display: { fontSize: 46, fontFamily: "FredokaBold" },
  title: { fontSize: 29, fontFamily: "FredokaBold" },
  heading: { fontSize: 18, fontFamily: "FredokaSemiBold" },
  body: { fontSize: 16, fontFamily: "FredokaMedium" },
  small: { fontSize: 14, fontFamily: "FredokaMedium" },
} as const;

/**
 * How far text follows the phone's text size (`maxFontSizeMultiplier`), which goes above 3. Running
 * text has no limit, because it can wrap and scroll. A single word cannot.
 */
export const maxScale = {
  /** Where the board needs the room: the clock, the opponent panel, bars. */
  tight: 1.4,
  /** Buttons that share one bar below the board. */
  bar: 1.2,
  /** Text that is large already. */
  large: 1.6,
  /** Buttons, tiles and other single words. */
  label: 2,
} as const;

/** Margins at the sides of a screen or sheet, and the gap between tiles. */
export const space = { side: 20, gap: 12 } as const;

/** On an iPad, content is no wider than this. */
export const MAX_CONTENT_WIDTH = 420;

/** The soft light from above on tiles and rows. */
export const tileFill = `linear-gradient(to bottom, ${colors.tileTop}, ${colors.tileBottom})`;
