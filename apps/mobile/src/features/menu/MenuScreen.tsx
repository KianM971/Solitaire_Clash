import { useRouter } from "expo-router";
import { Sheet } from "../../ui/Sheet";
import { Tile, TileGrid } from "../../ui/Tile";
import { MenuIcon } from "./MenuIcon";
import { MENU_ITEMS } from "./menuItems";

/** Everything that is not a game. A sheet without a header, like the reference. */
export function MenuScreen() {
  const router = useRouter();
  return (
    <Sheet>
      <TileGrid>
        {MENU_ITEMS.map(({ icon, label, href }) => (
          <Tile
            key={icon}
            label={label}
            icon={<MenuIcon name={icon} />}
            // Replaces the menu: iOS cannot push a full screen on top of a sheet.
            onPress={() => href !== null && router.replace(href)}
            disabledReason={href === null ? "Coming soon" : undefined}
          />
        ))}
      </TileGrid>
    </Sheet>
  );
}
