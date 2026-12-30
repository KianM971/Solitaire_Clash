import { useRouter } from "expo-router";
import { useAccount } from "../../lib/accountHooks";
import { Button } from "../../ui/Button";
import { Sheet } from "../../ui/Sheet";
import { Tile, TileGrid } from "../../ui/Tile";
import { canClaim } from "../rewards/daily";
import { MenuIcon } from "./MenuIcon";
import { MENU_ITEMS } from "./menuItems";

/** Everything that is not a game. "More" in the player profile opens it. */
export function MenuScreen() {
  const router = useRouter();
  const rewardReady = useAccount(canClaim);
  return (
    <Sheet title="More">
      <TileGrid>
        {MENU_ITEMS.map(({ icon, label, href }) => (
          <Tile
            key={icon}
            label={label}
            icon={<MenuIcon name={icon} />}
            // Replaces the menu: iOS cannot push a full screen on top of a sheet.
            onPress={() => href !== null && router.replace(href)}
            badge={icon === "rewards" && rewardReady ? "Reward ready to claim" : undefined}
            disabledReason={href === null ? "Coming soon" : undefined}
          />
        ))}
      </TileGrid>
      <Button label="Solo" onPress={() => router.replace("/play")} />
    </Sheet>
  );
}
