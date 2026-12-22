import { Redirect } from "expo-router";
import { HomeScreen } from "../features/home/HomeScreen";
import { firstRun } from "../lib/settingsStorage";

export default function HomeRoute() {
  // Only here: a friend's invite link opens the match, not the welcome screen.
  return firstRun.isFirst() ? <Redirect href="/welcome" /> : <HomeScreen />;
}
