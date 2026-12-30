/** Club Edition typefaces, bundled locally so Home also works offline. */
export const clubFonts = {
  Shrikhand: require("../../../assets/club/fonts/Shrikhand.ttf"),
  LilitaOne: require("../../../assets/club/fonts/LilitaOne.ttf"),
  FredokaMedium: require("../../../assets/club/fonts/Fredoka-Medium.ttf"),
  FredokaSemiBold: require("../../../assets/club/fonts/Fredoka-SemiBold.ttf"),
  FredokaBold: require("../../../assets/club/fonts/Fredoka-Bold.ttf"),
};

export const portraits = [
  { label: "Hearts", source: require("../../../assets/club/avatar.png") },
  { label: "Crown", source: require("../../../assets/club/lena.png") },
  { label: "Shades", source: require("../../../assets/club/sami.png") },
  { label: "Spade", source: require("../../../assets/club/jonas.png") },
  { label: "The rival", source: require("../../../assets/club/spades.png") },
  { label: "Cool king", source: require("../../../assets/club/cool.png") },
] as const;

export type Portrait = (typeof portraits)[number];
