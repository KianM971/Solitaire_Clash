type Tab = "Shop" | "Quests" | "Play" | "Vault" | "Social";
export type ClubPage = Tab | "Power-ups" | "Designs" | "coins" | "gems" | "Daily";

export function tabFor(page: ClubPage): Tab {
  switch (page) {
    case "Power-ups":
    case "Designs":
    case "coins":
    case "gems":
      return "Shop";
    case "Daily":
      return "Quests";
    default:
      return page;
  }
}

export function previousPage(page: ClubPage): Tab {
  const tab = tabFor(page);
  return tab === page ? "Play" : tab;
}
