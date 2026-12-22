/**
 * The app's one palette and type scale: black, quiet, one bright thing at a time. Every screen takes
 * its colors from here. In a match you are always `accent` and the opponent is always `opponent`, so
 * a glance at a color says whose progress it is. Nothing else uses those two.
 */
export const colors = {
  /** Every full screen. */
  background: "#000000",
  /** Quiet areas on the background: round buttons, the opponent panel, a toolbar. */
  surface: "#141414",
  surfaceRaised: "#333237",
  sheet: "#242328",
  tileTop: "#353439",
  tileBottom: "#313035",
  line: "rgba(255,255,255,0.08)",
  /** Behind a panel that covers the screen. */
  scrim: "rgba(0,0,0,0.72)",

  text: "#FBFBFB",
  textDim: "#9BA1A6",
  /** Text and icons on `primary`, `opponent`, `warning` and the other bright fills. */
  onBright: "#101114",

  /** The one main button on a screen. */
  primary: "#F7F7F9",
  /** You, in matches only. */
  accent: "#8FA2FF",
  /** The opponent, in matches only. */
  opponent: "#FF9F70",
  /** Selected, claimable, won. */
  positive: "#57EEA7",
  negative: "#FF7A70",
  /** Coins, today's reward, and notices. */
  warning: "#F5BA60",
  badge: "#F84C42",

  ownedLine: "#3C6756",
  lockedLine: "#6D5435",
  lockedArt: "#38383A",
  lockedGlyph: "#646466",

  slot: "rgba(255,255,255,0.18)",
  slotText: "rgba(255,255,255,0.32)",
  cardFace: "#F6F7FA",
  cardEdge: "rgba(9,12,18,0.45)",
  cardBack: "#3B4A86",
  cardBackInner: "#2C3868",
  cardBackLine: "rgba(143,162,255,0.55)",
  suitRed: "#D42F4C",
  suitBlack: "#1A2130",
} as const;

/** The round mode buttons. Their names stand below them, because white on them is too weak for text. */
export const modeColors = {
  oneVsOne: "#C46F2B",
  bestOf3: "#D44386",
  timeLimit: "#2F8F65",
  solo: "#5A5FF9",
} as const;

export const radius = { small: 8, medium: 14, large: 26, sheet: 44 } as const;

/** Hierarchy comes from size, not from heavy weights. */
export const type = {
  display: { fontSize: 48, fontWeight: "400", letterSpacing: -1 },
  title: { fontSize: 24, fontWeight: "400" },
  heading: { fontSize: 17, fontWeight: "500" },
  body: { fontSize: 15, fontWeight: "400" },
  small: { fontSize: 13, fontWeight: "500" },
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
