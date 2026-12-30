import type { Move } from "@solitaire-clash/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { giveFeedback } from "../../lib/feedback";
import { haptic } from "../../lib/haptics";
import { preloadSounds } from "../../lib/sound";
import { Button } from "../../ui/Button";
import { colors, MAX_CONTENT_WIDTH, maxScale, radius, space, type } from "../../ui/theme";
import { Board } from "../board/Board";
import { feedbackForMove } from "../board/feedback";
import { Highlight } from "./Highlight";
import { MatchExample } from "./MatchExample";
import { detailOf, practiceView, pressButton, STEPS, startPractice, tryMove } from "./practice";
import { StepHeader } from "./StepHeader";
import { useAnnouncement, useScreenReader } from "./screenReader";

interface PracticeViewProps {
  /** The last button, for example "Start my first race". */
  readonly doneLabel: string;
  readonly onDone: () => void;
  readonly onSkip: () => void;
  readonly onBack?: () => void;
}

/** Cards fill the width of a phone if the board is this much higher than wide. */
const BOARD_RATIO = 1.25;
/** For an iPad, where the height limits the cards. */
const MAX_FIXED_HEIGHT = 640;
const DEAL_MS = 1000;
const MOVE_MS = 200;

/**
 * The introduction (CLAUDE.md §13): one short sentence at a time on a board the player really plays,
 * without a clock. Nothing here counts for the statistics.
 */
export function PracticeView({ doneLabel, onDone, onSkip, onBack }: PracticeViewProps) {
  const [practice, setPractice] = useState(startPractice);
  const latest = useRef(practice);
  latest.current = practice;
  const view = useMemo(() => practiceView(practice), [practice]);
  const screenReader = useScreenReader();
  const { width } = useWindowDimensions();
  useEffect(() => preloadSounds(), []);

  const play = useCallback((move: Move) => {
    const result = tryMove(latest.current, move);
    latest.current = result.practice;
    setPractice(result.practice);
    if (result.revealed === null) return false;
    giveFeedback(feedbackForMove(move, result.revealed.length, false));
    return true;
  }, []);

  const step = STEPS[practice.step];
  const detail = detailOf(practice);
  useAnnouncement(
    [step?.text, detail].filter(Boolean).join(" "),
    `${practice.step} ${practice.misses}`,
  );
  if (step === undefined) return null;
  const { does } = step;

  const press = () => {
    if (practice.step === STEPS.length - 1) {
      onDone();
      return;
    }
    if (does.type === "undo") haptic("undo");
    setPractice(pressButton(practice));
  };

  return (
    <SafeAreaView style={styles.screen}>
      <StepHeader
        title={`Step ${practice.step + 1} of ${STEPS.length}`}
        onBack={onBack}
        onSkip={onSkip}
      />
      {does.type === "look" && (
        <View style={styles.example}>
          <MatchExample part={does.at} />
        </View>
      )}
      <View style={styles.boardArea}>
        {/* These few moves use only the top of the board. The rest may lie below the panel, so the
            cards keep their size whatever the length of the text. */}
        <View
          style={[styles.board, { minHeight: Math.min(width * BOARD_RATIO, MAX_FIXED_HEIGHT) }]}
        >
          <Board state={view} dealKey="practice" onMove={play} disabled={does.type !== "move"} />
          {does.type === "move" && (
            <Highlight
              view={view}
              from={does.from}
              to={does.to}
              delayMs={practice.step === 0 ? DEAL_MS : MOVE_MS}
            />
          )}
        </View>
      </View>
      <View style={styles.panel}>
        <ScrollView style={styles.scroll} alwaysBounceVertical={false}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Image
              style={{ width: 60, height: 80 }}
              source={
                practice.step === STEPS.length - 1
                  ? require("../../../assets/club/cool.png")
                  : require("../../../assets/club/hearts.png")
              }
            />
            <View style={[styles.texts, { flex: 1 }]} accessible>
              <Text style={styles.text} maxFontSizeMultiplier={maxScale.label}>
                {step.text}
              </Text>
              {detail !== undefined && (
                <Text
                  style={[styles.detail, practice.misses > 0 && styles.missed]}
                  maxFontSizeMultiplier={maxScale.label}
                >
                  {detail}
                </Text>
              )}
            </View>
          </View>
        </ScrollView>
        {does.type === "undo" && <Button label="Undo" kind="primary" onPress={press} />}
        {does.type === "look" && (
          <Button
            label={practice.step === STEPS.length - 1 ? doneLabel : "Next"}
            kind="primary"
            onPress={press}
          />
        )}
        {/* Finding two cards on a board by ear takes long, so there is a button for it. */}
        {does.type === "move" && screenReader && (
          <Button kind="primary" label="Do it for me" onPress={() => play(does.move)} />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  example: { paddingHorizontal: 8, paddingBottom: 4 },
  boardArea: { flex: 1, overflow: "hidden" },
  board: { flexGrow: 1, flexShrink: 0 },
  panel: {
    minHeight: 168,
    maxHeight: "50%",
    width: "100%",
    maxWidth: MAX_CONTENT_WIDTH,
    alignSelf: "center",
    gap: 12,
    paddingHorizontal: space.side,
    paddingTop: 16,
    paddingBottom: 12,
    borderTopLeftRadius: radius.large,
    borderTopRightRadius: radius.large,
    borderCurve: "continuous",
    backgroundColor: "#f9e8d4",
    borderWidth: 2,
    borderColor: "#a87a3c",
  },
  scroll: { flexGrow: 1, flexShrink: 1 },
  texts: { gap: 6 },
  text: { ...type.heading, fontSize: 19, color: "#341b24" },
  detail: { ...type.body, color: "#684451" },
  missed: { color: "#98162d" },
});
