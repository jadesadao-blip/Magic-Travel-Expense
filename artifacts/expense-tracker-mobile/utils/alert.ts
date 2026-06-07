import { Alert, Platform } from "react-native";

type WebGlobal = {
  alert: (msg: string) => void;
  confirm: (msg: string) => boolean;
};

function webGlobal(): WebGlobal {
  return globalThis as unknown as WebGlobal;
}

export function showAlert(title: string, message?: string): void {
  if (Platform.OS === "web") {
    const text = message ? `${title}: ${message}` : title;
    webGlobal().alert(text);
  } else {
    Alert.alert(title, message);
  }
}

export function showConfirm(
  title: string,
  message: string | undefined,
  onConfirm: () => void,
  options?: {
    cancelText?: string;
    confirmText?: string;
    destructive?: boolean;
  }
): void {
  if (Platform.OS === "web") {
    const text = message ? `${title}\n${message}` : title;
    const confirmed = webGlobal().confirm(text);
    if (confirmed) onConfirm();
  } else {
    Alert.alert(title, message, [
      { text: options?.cancelText ?? "ຍົກເລີກ", style: "cancel" },
      {
        text: options?.confirmText ?? "ຕົກລົງ",
        style: options?.destructive ? "destructive" : "default",
        onPress: onConfirm,
      },
    ]);
  }
}

export function showMenu(
  title: string,
  message: string | undefined,
  buttons: Array<{
    text: string;
    style?: "cancel" | "destructive" | "default";
    onPress?: () => void;
  }>
): void {
  if (Platform.OS === "web") {
    const nonCancel = buttons.filter((b) => b.style !== "cancel");
    for (const btn of nonCancel) {
      const label = btn.style === "destructive" ? `⚠ ${btn.text}` : btn.text;
      const question = message
        ? `${title}\n${message}\n\n${label}?`
        : `${title}\n\n${label}?`;
      if (webGlobal().confirm(question)) {
        btn.onPress?.();
        return;
      }
    }
  } else {
    Alert.alert(title, message, buttons);
  }
}
