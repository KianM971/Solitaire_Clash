import type { Href } from "expo-router";

export type MenuIconName =
  "rewards" | "faces" | "backs" | "tables" | "stats" | "howToPlay" | "settings";

export interface MenuItem {
  readonly icon: MenuIconName;
  readonly label: string;
  /** Null shows "Coming soon". Set it once the screen exists. */
  readonly href: Href | null;
}

export const MENU_ITEMS: readonly MenuItem[] = [
  { icon: "rewards", label: "Rewards", href: "/rewards" },
  { icon: "faces", label: "Faces", href: "/customise/faces" },
  { icon: "backs", label: "Backs", href: "/customise/backs" },
  { icon: "tables", label: "Tables", href: "/customise/tables" },
  { icon: "stats", label: "Stats", href: "/stats" },
  { icon: "howToPlay", label: "How to play", href: "/how-to-play" },
  { icon: "settings", label: "Settings", href: "/settings" },
];
