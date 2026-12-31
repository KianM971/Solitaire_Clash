/** Club Edition typefaces, bundled locally so Home also works offline. */
export const clubFonts = {
  Shrikhand: require("../../../assets/club/fonts/Shrikhand.ttf"),
  LilitaOne: require("../../../assets/club/fonts/LilitaOne.ttf"),
  FredokaMedium: require("../../../assets/club/fonts/Fredoka-Medium.ttf"),
  FredokaSemiBold: require("../../../assets/club/fonts/Fredoka-SemiBold.ttf"),
  FredokaBold: require("../../../assets/club/fonts/Fredoka-Bold.ttf"),
};

/** The ids are saved on phones (see lib/avatar.ts), so they must not change. */
export const portraits = [
  { id: "hearts", label: "Hearts", source: require("../../../assets/club/avatar.png") },
  { id: "crown", label: "Crown", source: require("../../../assets/club/lena.png") },
  { id: "shades", label: "Shades", source: require("../../../assets/club/sami.png") },
  { id: "spade", label: "Spade", source: require("../../../assets/club/jonas.png") },
  { id: "rival", label: "The rival", source: require("../../../assets/club/spades.png") },
  { id: "coolKing", label: "Cool king", source: require("../../../assets/club/cool.png") },
] as const;

export type Portrait = (typeof portraits)[number];
