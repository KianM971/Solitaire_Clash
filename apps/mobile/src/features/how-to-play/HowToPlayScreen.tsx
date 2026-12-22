import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { ModePages } from "./ModePages";
import { PracticeView } from "./PracticeView";

/** "How to play" in the menu: the introduction again, then a page for each mode. */
export function HowToPlayScreen() {
  const router = useRouter();
  const [practiced, setPracticed] = useState(false);
  const close = () => (router.canGoBack() ? router.back() : router.replace("/"));
  const showModes = () => setPracticed(true);
  return (
    <>
      {/* On the board, a swipe from the edge is a card being dragged. */}
      <Stack.Screen options={{ gestureEnabled: practiced }} />
      {practiced ? (
        <ModePages onClose={close} />
      ) : (
        <PracticeView
          doneLabel="See the modes"
          onDone={showModes}
          onSkip={showModes}
          onBack={close}
        />
      )}
    </>
  );
}
