import { Redirect } from "expo-router";
import { Showcase } from "../ui/Showcase";

/** Development only: every building block in a real sheet, to check on a phone. */
export default function LookRoute() {
  return __DEV__ ? <Showcase /> : <Redirect href="/" />;
}
