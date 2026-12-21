/**
 * The app's one palette: modern and dark, not classic casino (CLAUDE.md §6). Every screen takes its
 * colors from here. You are always `accent` and the opponent is always `opponent`, so a glance at
 * a color says whose progress it is.
 */
export const colors = {
  background: "#0F131A",
  surface: "#181E28",
  surfaceRaised: "#242C3A",
  line: "rgba(255,255,255,0.10)",
  /** Behind a panel that covers the screen. */
  scrim: "rgba(6,8,12,0.72)",

  text: "#F1F4F9",
  textDim: "#9FABBD",
  /** Text and icons on `accent`, `opponent`, `warning` and the other bright fills. */
  onBright: "#10141C",

  accent: "#8FA2FF",
  opponent: "#FF9F70",
  positive: "#62D9AB",
  negative: "#FF8088",
  warning: "#FFCB6B",

  slot: "rgba(255,255,255,0.12)",
  slotText: "rgba(255,255,255,0.28)",
  cardFace: "#F6F7FA",
  cardEdge: "rgba(9,12,18,0.45)",
  cardBack: "#3B4A86",
  cardBackInner: "#2C3868",
  cardBackLine: "rgba(143,162,255,0.55)",
  suitRed: "#D42F4C",
  suitBlack: "#1A2130",
} as const;

export const radius = { small: 8, medium: 14, large: 20 } as const;
