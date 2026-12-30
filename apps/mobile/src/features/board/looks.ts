/** Native artwork by stable cosmetic ID. The default back and table use the Club Edition design. */
import { DEFAULT_COSMETICS } from "@solitaire-clash/shared";
import candyBack from "../../../assets/club/candy.png";
import midnightBack from "../../../assets/club/midnight.png";
import pirateBack from "../../../assets/club/pirate.png";
import royalBack from "../../../assets/club/royal.png";
import sakuraBack from "../../../assets/club/sakura.png";
import winterBack from "../../../assets/club/winter.png";
import lockedBurgundyBack from "../../../assets/cosmetics/back.burgundy.locked.png";
import burgundyBack from "../../../assets/cosmetics/back.burgundy.png";
import lockedFeltBack from "../../../assets/cosmetics/back.felt.locked.png";
import feltBack from "../../../assets/cosmetics/back.felt.png";
import lockedIvoryBack from "../../../assets/cosmetics/back.ivory.locked.png";
import ivoryBack from "../../../assets/cosmetics/back.ivory.png";
import { colors } from "../../ui/theme.ts";

const art = {
  felt: "#0E3B2E",
  deepFelt: "#08241C",
  burgundy: "#5A1420",
  burgundyTable: "#3A0D16",
  deepBurgundy: "#1F060B",
  /** Brass that has gone a little dull, for lines that must not shout. */
  dullBrass: "#9C8248",
  ivory: "#F3EBD8",
  ivoryEdge: "rgba(23,19,15,0.5)",
  lacquer: "#0B0B0D",
  cardRed: "#B3263C",
  cardInk: "#17130F",
} as const;

export interface FaceLook {
  readonly paper: string;
  readonly edge: string;
  readonly red: string;
  readonly black: string;
  /** Font of the ranks. The system font if missing. */
  readonly rankFont?: string;
}

export interface BackLook {
  readonly image: number;
  /**
   * The same in grey, for the shop. Missing for the default, which everyone has, and for the backs
   * of the SoliClash design, which are shown in color until their grey pictures are made.
   */
  readonly lockedImage?: number;
  /** Shown until the picture is there, so a card is never see-through. */
  readonly fill: string;
}

export interface TableLook {
  /** The brightest the table gets. */
  readonly color: string;
  /** Darker towards the edges. */
  readonly shade?: string;
  /** Outlines and symbols of the empty piles. */
  readonly slot: string;
}

export const FACE_LOOKS: Readonly<Record<string, FaceLook>> = {
  "face.modern": {
    paper: colors.cardFace,
    rankFont: "FredokaBold",
    edge: colors.cardEdge,
    red: colors.suitRed,
    black: colors.suitBlack,
  },
  "face.ivory": {
    paper: art.ivory,
    edge: art.ivoryEdge,
    red: art.cardRed,
    black: art.cardInk,
    rankFont: "Palatino",
  },
};

export const BACK_LOOKS: Readonly<Record<string, BackLook>> = {
  "back.brass": { image: royalBack, fill: art.lacquer },
  "back.candy": { image: candyBack, fill: "#FBD3DE" },
  "back.midnight": { image: midnightBack, fill: "#2A1150" },
  "back.sakura": { image: sakuraBack, fill: "#FFF3EC" },
  "back.winter": { image: winterBack, fill: "#1E5B80" },
  "back.pirate": { image: pirateBack, fill: "#E3C48E" },
  "back.burgundy": { image: burgundyBack, lockedImage: lockedBurgundyBack, fill: art.burgundy },
  "back.felt": { image: feltBack, lockedImage: lockedFeltBack, fill: art.deepFelt },
  "back.ivory": { image: ivoryBack, lockedImage: lockedIvoryBack, fill: art.ivory },
};

export const TABLE_LOOKS: Readonly<Record<string, TableLook>> = {
  "table.black": {
    color: "#22575A",
    slot: "#D5B997",
    shade: "radial-gradient(ellipse at 50% 43%, #22575a, #103436 68%, #0a262a)",
  },
  // The colors of assets/club/room-*.png, because a table cannot be a picture yet.
  "table.velvet": { color: "#8E1D2A", shade: shade("#8E1D2A", "#3A0A10"), slot: "#E8BA64" },
  "table.throne": { color: "#1B2435", shade: shade("#1B2435", "#0C1019"), slot: "#E8BA64" },
  "table.midnight": { color: "#2A3A86", shade: shade("#2A3A86", "#0E1538"), slot: "#E8BA64" },
  "table.lounge": { color: "#7A3358", shade: shade("#7A3358", "#2C0F20"), slot: "#E8BA64" },
  "table.harbour": { color: "#38546A", shade: shade("#38546A", "#152A38"), slot: "#E8D3A8" },
  "table.felt": {
    color: art.felt,
    shade: shade(art.felt, art.deepFelt),
    slot: art.dullBrass,
  },
  "table.burgundy": {
    color: art.burgundyTable,
    shade: shade(art.burgundyTable, art.deepBurgundy),
    slot: art.dullBrass,
  },
};

function shade(middle: string, edge: string): string {
  return `radial-gradient(ellipse farthest-corner at 50% 45%, ${middle} 25%, ${edge} 100%)`;
}

export function faceLook(itemId: string): FaceLook {
  return FACE_LOOKS[itemId] ?? (FACE_LOOKS[DEFAULT_COSMETICS.cardFace] as FaceLook);
}

export function backLook(itemId: string): BackLook {
  return BACK_LOOKS[itemId] ?? (BACK_LOOKS[DEFAULT_COSMETICS.cardBack] as BackLook);
}

export function tableLook(itemId: string): TableLook {
  return TABLE_LOOKS[itemId] ?? (TABLE_LOOKS[DEFAULT_COSMETICS.table] as TableLook);
}

/** In grey, for something the player does not have yet. */
export function lockedFace(look: FaceLook): FaceLook {
  return {
    ...look,
    paper: colors.lockedArt,
    edge: colors.lockedGlyph,
    red: colors.lockedGlyph,
    black: colors.lockedGlyph,
  };
}

export function lockedBack(look: BackLook): BackLook {
  return { image: look.lockedImage ?? look.image, fill: colors.lockedArt };
}

export const LOCKED_TABLE: TableLook = {
  color: colors.lockedArt,
  shade: shade(colors.lockedArt, colors.surface),
  slot: colors.lockedGlyph,
};
