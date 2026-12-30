import { type NativeStackNavigationOptions, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { ScrollView, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SheetHeader } from "./SheetHeader";
import { colors, MAX_CONTENT_WIDTH, radius, space } from "./theme";

/**
 * Makes a route a sheet: `<Stack.Screen name="…" options={sheetOptions} />` in app/_layout.tsx.
 * The system draws and moves it. Wrap the route's content in `<Sheet>`.
 */
export const sheetOptions: NativeStackNavigationOptions = {
  presentation: "formSheet",
  sheetGrabberVisible: true,
  sheetCornerRadius: radius.sheet,
  // Starts about 70 points below the top of an iPhone.
  sheetAllowedDetents: [0.92],
  contentStyle: { backgroundColor: colors.sheet },
};

interface SheetProps {
  /** Leave it out for a sheet without a header, like the preview of an item. */
  readonly title?: string;
  readonly headerRight?: ReactNode;
  readonly children: ReactNode;
}

export function Sheet({ title, headerRight, children }: SheetProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={styles.sheet}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
      alwaysBounceVertical={false}
    >
      {title !== undefined && (
        <SheetHeader
          title={title}
          right={headerRight}
          onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
        />
      )}
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  sheet: {
    flex: 1,
    backgroundColor: colors.sheet,
    backgroundImage: "radial-gradient(ellipse at 50% 0%, #482531, #1f1219 72%)",
  },
  content: {
    width: "100%",
    maxWidth: MAX_CONTENT_WIDTH,
    alignSelf: "center",
    paddingHorizontal: space.side,
    paddingTop: 24,
    gap: 24,
  },
});
