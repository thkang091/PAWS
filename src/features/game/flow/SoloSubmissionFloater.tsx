import { useEffect, useState } from "react";
import { ActivityIndicator, Keyboard, Platform, ScrollView, StyleSheet, Text, View, useWindowDimensions, type KeyboardEvent } from "react-native";
import { Image } from "expo-image";
import Animated, { FadeInRight, useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ArrowRightIcon, ArrowClockwiseIcon, CaretRightIcon, XIcon } from "phosphor-react-native";
import { PressScale } from "@/components/ui/PressScale";
import { accent, border, pastel, text, type } from "@/constants/design";
import type { SoloSubmissionNoticePhase } from "./SoloSubmissionNotice";

export type SoloSubmissionFloaterProps = {
  phase: SoloSubmissionNoticePhase;
  gameTitle: string;
  error?: string;
  onOpen?: () => void;
  onRetry?: () => void;
  onDismiss?: () => void;
  /** Zero-based position in the current owner's pending/result notices. */
  index?: number;
  total?: number;
  onNext?: () => void;
  preview?: boolean;
};

/** A page-independent visual layer. Its transparent space never catches touches. */
export function SoloSubmissionFloater({ phase, gameTitle, error, onOpen, onRetry, onDismiss,
  index = 0, total = 1, onNext, preview = false }: SoloSubmissionFloaterProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const [measuredHeight, setMeasuredHeight] = useState(160);
  const [keyboardTop, setKeyboardTop] = useState<number | null>(null);
  useEffect(() => {
    const show = (event: KeyboardEvent) => {
      const top = event.endCoordinates.screenY;
      if (Number.isFinite(top)) setKeyboardTop(top);
    };
    const change = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillChangeFrame" : "keyboardDidShow", show);
    const hide = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () => setKeyboardTop(null));
    return () => { change.remove(); hide.remove(); };
  }, []);

  const ready = phase === "ready";
  const failed = phase === "error";
  const title = ready ? "Your result is ready!" : failed ? "Couldn’t finish the check"
    : phase === "preparing" || phase === "uploading" ? "Sending your video…" : "Analyzing the video";
  const detail = ready ? "Tap to see your result" : failed ? undefined
    : phase === "saving" ? "Finishing up…" : "You can keep browsing.";
  const widthLimit = Math.min(280, width - insets.left - insets.right - 12);
  // Anchor below the header; move up only when the keyboard or a short screen needs room.
  const bottom = keyboardTop === null ? height - insets.bottom - 112
    : Math.min(height - insets.bottom - 12, keyboardTop - 12);
  const availableHeight = Math.max(44, bottom - insets.top - 12);
  const shownHeight = Math.min(measuredHeight, availableHeight);
  const top = Math.min(insets.top + 64, Math.max(insets.top + 12, bottom - shownHeight));
  const bubble = <>
    {preview ? <Text style={styles.preview}>Display preview</Text> : null}
    <Text style={styles.game} numberOfLines={1}>{gameTitle}</Text>
    <Text style={styles.title}>{title}</Text>
    {detail ? <View style={styles.detailRow}>
      {!ready ? reduceMotion ? <View style={styles.dot} /> : <ActivityIndicator size="small" color={text.secondary} /> : null}
      <Text style={styles.detail}>{detail}</Text>
      {ready ? <ArrowRightIcon size={15} color={text.primary} weight="bold" /> : null}
    </View> : null}
    {failed ? <>
      {error ? <Text style={styles.error} numberOfLines={3}>{error}</Text> : null}
      <View style={styles.actions}>
        {onRetry ? <PressScale style={styles.action} accessibilityRole="button" accessibilityLabel={`Retry ${gameTitle} check`} onPress={onRetry}>
          <ArrowClockwiseIcon size={15} color={text.primary} /><Text style={styles.actionText}>Retry</Text>
        </PressScale> : null}
        {onDismiss ? <PressScale style={styles.dismiss} accessibilityRole="button" accessibilityLabel={`Dismiss ${gameTitle} check`} onPress={onDismiss}>
          <XIcon size={15} color={text.secondary} /><Text style={styles.dismissText}>Dismiss</Text>
        </PressScale> : null}
      </View>
    </> : null}
    <View style={[styles.tail, ready && styles.readyFill, failed && styles.failedFill]} pointerEvents="none" />
  </>;
  const dog = <>
    <Image source={require("../../../../assets/walk/lines.png")} style={styles.lines} contentFit="contain" accessible={false} />
    <Image source={require("../../../../assets/walk/dog.png")} style={styles.dog} contentFit="contain" accessible={false} />
  </>;

  return <Animated.View testID="solo-submission-floater" pointerEvents="box-none"
    entering={reduceMotion ? undefined : FadeInRight.duration(260)}
    style={[styles.root, { top, right: insets.right, width: widthLimit, height: shownHeight }]}>
    <ScrollView style={[styles.scroller, measuredHeight > availableHeight && styles.clippedScroller]} pointerEvents="box-none" bounces={false} showsVerticalScrollIndicator={measuredHeight > availableHeight}
      scrollEnabled={measuredHeight > availableHeight} keyboardShouldPersistTaps="handled">
    <View pointerEvents="box-none"
      onLayout={({ nativeEvent: { layout } }) => setMeasuredHeight(value => value === layout.height ? value : layout.height)}>
    {preview && onDismiss ? <View style={styles.previewControls} pointerEvents="box-none">
      <PressScale style={styles.closePreview} accessibilityRole="button" accessibilityLabel="Close display preview" onPress={onDismiss}>
        <XIcon size={18} color={text.primary} />
      </PressScale>
    </View> : null}
    <View style={styles.body} pointerEvents="box-none">
    <View style={styles.copy} pointerEvents="box-none">
      {ready && onOpen ? <PressScale style={[styles.bubble, styles.readyFill]} accessibilityRole="button" accessibilityLiveRegion="polite"
        accessibilityLabel={`${gameTitle}. Your result is ready! View result.`} onPress={onOpen}>{bubble}</PressScale>
        : <View style={[styles.bubble, failed && styles.failedFill]} accessibilityLiveRegion="polite"
          accessibilityRole={failed ? "alert" : undefined} accessibilityState={{ busy: !ready && !failed }}>{bubble}</View>}
      {total > 1 && onNext ? <PressScale accessibilityRole="button" accessibilityLabel={`Next video check. Showing ${index + 1} of ${total}.`}
        onPress={onNext} style={styles.next}>
        <Text style={styles.nextText}>{index + 1} / {total}</Text><CaretRightIcon size={16} color={text.primary} weight="bold" />
      </PressScale> : null}
    </View>
    {ready && onOpen ? <PressScale style={styles.art} accessibilityRole="button"
      accessibilityLabel="Open your ready result" onPress={onOpen}>{dog}</PressScale>
      : <View style={styles.art} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{dog}</View>}
    </View>
    </View>
    </ScrollView>
  </Animated.View>;
}

const styles = StyleSheet.create({
  root: { position: "absolute" },
  scroller: { flex: 1, overflow: "visible" },
  clippedScroller: { overflow: "hidden" },
  body: { minHeight: 154 },
  previewControls: { height: 44, alignItems: "flex-end", paddingRight: 8 },
  closePreview: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFDFA", borderWidth: 1, borderColor: border.soft },
  copy: { paddingRight: 66, paddingBottom: 8 },
  bubble: { gap: 5, paddingHorizontal: 13, paddingVertical: 12, borderRadius: 18,
    borderWidth: 1, borderColor: "#E4D8BD", backgroundColor: "#FFFDFA",
    shadowColor: "#273127", shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 6 },
  readyFill: { backgroundColor: pastel.mint },
  failedFill: { backgroundColor: pastel.peach },
  tail: { position: "absolute", right: -6, top: 39, width: 11, height: 11, backgroundColor: "#FFFDFA",
    borderRightWidth: 1, borderTopWidth: 1, borderColor: "#E4D8BD", transform: [{ rotate: "45deg" }] },
  preview: { ...type.caption, color: text.secondary, fontSize: 10, lineHeight: 13 },
  game: { ...type.caption, color: text.secondary, fontSize: 11, lineHeight: 15 },
  title: { ...type.cardTitle, color: text.primary, fontWeight: "600", fontSize: 15, lineHeight: 19 },
  detailRow: { flexDirection: "row", gap: 5, alignItems: "center", flexWrap: "wrap", marginTop: 3 },
  detail: { ...type.caption, color: text.secondary, flexShrink: 1, fontSize: 11, lineHeight: 15 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: accent.band },
  error: { ...type.caption, color: text.secondary, fontSize: 11, lineHeight: 15 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 2 },
  action: { minHeight: 44, flexDirection: "row", gap: 4, alignItems: "center", paddingHorizontal: 8, borderRadius: 22, backgroundColor: accent.primary },
  actionText: { ...type.caption, color: text.primary, fontWeight: "600" },
  dismiss: { minHeight: 44, flexDirection: "row", gap: 3, alignItems: "center", paddingHorizontal: 5 },
  dismissText: { ...type.caption, color: text.secondary },
  next: { minHeight: 44, alignSelf: "flex-end", flexDirection: "row", alignItems: "center", gap: 5,
    paddingHorizontal: 12, marginTop: 6, borderRadius: 22, backgroundColor: "#FFFDFA", borderWidth: 1, borderColor: border.soft },
  nextText: { ...type.caption, color: text.primary, fontVariant: ["tabular-nums"] },
  art: { position: "absolute", right: -9, top: 12, width: 72, height: 142 },
  dog: { width: 72, height: 142 },
  lines: { position: "absolute", left: -13, top: 20, width: 14, height: 32 },
});
