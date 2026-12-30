import { useLocalSearchParams } from "expo-router";
import { CustomiseScreen } from "../../features/customise/CustomiseScreen";

export default function BacksRoute() {
  const { filter } = useLocalSearchParams();
  return <CustomiseScreen slot="cardBack" initialFilter={filter === "owned" ? "owned" : "all"} />;
}
