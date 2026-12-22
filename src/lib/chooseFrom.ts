import { ActionSheetIOS, Alert, Platform } from "react-native";

type Choice<K extends string> = readonly [key: K, label: string];

/** A native list of choices: the action sheet on iOS, an alert elsewhere. "Cancel" is always the last one. */
export const chooseFrom = <K extends string>(
  title: string,
  options: readonly Choice<K>[],
  onPick: (key: K) => void,
  { message, destructive = false }: { message?: string; destructive?: boolean } = {},
) => {
  const labels = options.map(([, label]) => label);
  if (Platform.OS === "ios") {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title,
        message,
        options: [...labels, "Cancel"],
        cancelButtonIndex: labels.length,
        destructiveButtonIndex: destructive ? labels.map((_, i) => i) : undefined,
      },
      (i) => i < options.length && onPick(options[i][0]),
    );
    return;
  }
  Alert.alert(title, message, [
    ...options.map(([key, label]) => ({ text: label, onPress: () => onPick(key) })),
    { text: "Cancel", style: "cancel" as const },
  ]);
};
