import { useEffect, useState, type ReactNode, type RefObject } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";

import { OnboardingHeader } from "@/features/onboarding/components/OnboardingHeader";
import { PrimaryCta } from "@/features/onboarding/components/PrimaryCta";
import { Reveal } from "@/features/onboarding/components/Reveal";
import { bg, layout, space, text, type } from "@/constants/design";

type OnboardingScreenProps = {
  stage: number;
  /** Stages in this flow (defaults to first-run onboarding's three). */
  total?: number;
  /** Room under the button, when the screen sits above a tab bar. */
  bottomInset?: number;
  onBack: () => void;
  canGoBack?: boolean;
  fraction?: number;
  scrollRef?: RefObject<ScrollView | null>;
  ctaLabel?: string;
  onContinue?: () => void;
  ctaDisabled?: boolean;
  ctaLoading?: boolean;
  /** One line under the button. While it is off, say what is still missing. */
  ctaFootnote?: string;
  children: ReactNode;
};

export const OnboardingScreen = ({
  stage,
  total,
  bottomInset = 0,
  onBack,
  canGoBack,
  fraction,
  scrollRef,
  ctaLabel,
  onContinue,
  ctaDisabled,
  ctaLoading,
  ctaFootnote,
  children,
}: OnboardingScreenProps) => (
  <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={styles.flex}
    >
      <ScrollView
        ref={scrollRef}
        style={styles.flex}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        <Reveal index={0}>
          <OnboardingHeader
            stage={stage}
            total={total}
            onBack={onBack}
            canGoBack={canGoBack}
            fraction={fraction}
          />
        </Reveal>

        {children}

      </ScrollView>

      {ctaLabel && onContinue ? (
        <Footer bottomInset={bottomInset}>
          <PrimaryCta label={ctaLabel} onPress={onContinue} disabled={ctaDisabled} loading={ctaLoading} />
          {ctaFootnote ? (
            <Text style={[styles.footnote, ctaDisabled && styles.footnoteNeeded]} accessibilityLiveRegion="polite">
              {ctaFootnote}
            </Text>
          ) : null}
        </Footer>
      ) : null}
    </KeyboardAvoidingView>
  </SafeAreaView>
);

/** The main button stays on screen, below the scrolling answers. The fade shows when there is more to scroll to. */
const Footer = ({ bottomInset, children }: { bottomInset: number; children: ReactNode }) => {
  // The tab bar sits behind the keyboard, so its room isn't needed while typing.
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const ios = Platform.OS === "ios";
    const show = Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", () => setTyping(true));
    const hide = Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", () => setTyping(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return (
    <View style={[styles.footer, bottomInset && !typing ? { paddingBottom: bottomInset } : null]}>
      <LinearGradient pointerEvents="none" colors={["rgba(255,255,255,0)", bg.canvas]} style={styles.fade} />
      {children}
    </View>
  );
};

export const OnboardingSection = ({
  children,
  index,
}: {
  children: ReactNode;
  index: number;
}) => (
  <Reveal index={index} style={styles.section}>
    {children}
  </Reveal>
);

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: bg.canvas,
  },
  flex: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: layout.gutter,
    paddingTop: space.sm,
    paddingBottom: space.section,
  },
  section: {
    marginTop: space.section,
  },
  footer: {
    paddingHorizontal: layout.gutter,
    paddingTop: space.sm,
    paddingBottom: space.md,
    backgroundColor: bg.canvas,
  },
  fade: {
    position: "absolute",
    left: 0,
    right: 0,
    top: -space.xxl,
    height: space.xxl,
  },
  footnote: {
    ...type.caption,
    color: text.tertiary,
    textAlign: "center",
    marginTop: space.md,
  },
  footnoteNeeded: { color: text.secondary },
});
