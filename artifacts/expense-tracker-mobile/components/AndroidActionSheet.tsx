import React, { useCallback, useEffect, useRef } from "react";
import {
  Animated,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";

const SHEET_HEIGHT = 300;
const DISMISS_THRESHOLD = 60;
const ANIM_DURATION = 260;

interface AndroidActionSheetProps {
  visible: boolean;
  title?: string;
  options: string[];
  cancelButtonIndex?: number;
  destructiveButtonIndex?: number;
  onPress: (index: number) => void;
}

export function AndroidActionSheet({
  visible,
  title,
  options,
  cancelButtonIndex,
  destructiveButtonIndex,
  onPress,
}: AndroidActionSheetProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();

  const slideAnim = useRef(new Animated.Value(SHEET_HEIGHT)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;

  const isAnimatingOut = useRef(false);

  const animateIn = useCallback(() => {
    isAnimatingOut.current = false;
    slideAnim.setValue(SHEET_HEIGHT);
    backdropOpacity.setValue(0);
    Animated.parallel([
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: ANIM_DURATION,
        useNativeDriver: true,
      }),
      Animated.timing(backdropOpacity, {
        toValue: 1,
        duration: ANIM_DURATION,
        useNativeDriver: true,
      }),
    ]).start();
  }, [slideAnim, backdropOpacity]);

  const animateOut = useCallback(
    (callback: () => void) => {
      if (isAnimatingOut.current) return;
      isAnimatingOut.current = true;
      Animated.parallel([
        Animated.timing(slideAnim, {
          toValue: SHEET_HEIGHT,
          duration: ANIM_DURATION,
          useNativeDriver: true,
        }),
        Animated.timing(backdropOpacity, {
          toValue: 0,
          duration: ANIM_DURATION,
          useNativeDriver: true,
        }),
      ]).start(() => callback());
    },
    [slideAnim, backdropOpacity]
  );

  useEffect(() => {
    if (visible) {
      animateIn();
    }
  }, [visible, animateIn]);

  const handleSelect = useCallback(
    (index: number) => {
      animateOut(() => onPress(index));
    },
    [animateOut, onPress]
  );

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gestureState) =>
        gestureState.dy > 5 && Math.abs(gestureState.dx) < Math.abs(gestureState.dy),
      onPanResponderMove: (_, gestureState) => {
        if (gestureState.dy > 0) {
          slideAnim.setValue(gestureState.dy);
          const progress = Math.min(gestureState.dy / SHEET_HEIGHT, 1);
          backdropOpacity.setValue(1 - progress);
        }
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dy > DISMISS_THRESHOLD) {
          if (cancelButtonIndex !== undefined) {
            handleSelect(cancelButtonIndex);
          } else {
            handleSelect(options.length - 1);
          }
        } else {
          Animated.parallel([
            Animated.spring(slideAnim, {
              toValue: 0,
              useNativeDriver: true,
              tension: 80,
              friction: 10,
            }),
            Animated.timing(backdropOpacity, {
              toValue: 1,
              duration: 150,
              useNativeDriver: true,
            }),
          ]).start(() => {
            isAnimatingOut.current = false;
          });
        }
      },
    })
  ).current;

  if (!visible) return null;

  return (
    <Modal transparent visible animationType="none" statusBarTranslucent>
      <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
        <Animated.View
          style={[styles.backdrop, { opacity: backdropOpacity }]}
          pointerEvents="auto"
        >
          <Pressable style={StyleSheet.absoluteFill} onPress={() => handleSelect(cancelButtonIndex ?? options.length - 1)} />
        </Animated.View>

        <Animated.View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              paddingBottom: insets.bottom + 8,
              transform: [{ translateY: slideAnim }],
            },
          ]}
          {...panResponder.panHandlers}
        >
          <View style={[styles.handle, { backgroundColor: colors.border }]} />

          {title ? (
            <Text
              style={[
                styles.title,
                { color: colors.mutedForeground },
              ]}
              numberOfLines={1}
            >
              {title}
            </Text>
          ) : null}

          {options.map((option, index) => {
            const isCancel = index === cancelButtonIndex;
            const isDestructive = index === destructiveButtonIndex;

            if (isCancel) return null;

            return (
              <Pressable
                key={index}
                accessibilityRole="button"
                accessibilityLabel={option}
                style={({ pressed }) => [
                  styles.option,
                  { borderTopColor: colors.border },
                  pressed && { backgroundColor: colors.accent },
                ]}
                onPress={() => handleSelect(index)}
              >
                <Text
                  style={[
                    styles.optionText,
                    { color: isDestructive ? colors.destructive : colors.foreground },
                  ]}
                >
                  {option}
                </Text>
              </Pressable>
            );
          })}

          {cancelButtonIndex !== undefined && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={options[cancelButtonIndex]}
              style={({ pressed }) => [
                styles.cancelOption,
                { borderTopColor: colors.border },
                pressed && { backgroundColor: colors.accent },
              ]}
              onPress={() => handleSelect(cancelButtonIndex)}
            >
              <Text style={[styles.cancelText, { color: colors.mutedForeground }]}>
                {options[cancelButtonIndex]}
              </Text>
            </Pressable>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  sheet: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    paddingTop: 8,
    elevation: 24,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
  },
  handle: {
    alignSelf: "center",
    width: 36,
    height: 4,
    borderRadius: 2,
    marginBottom: 8,
    marginTop: 4,
  },
  title: {
    fontFamily: "NotoSansLao_400Regular",
    fontSize: 12,
    paddingHorizontal: 20,
    paddingBottom: 8,
    textAlign: "center",
  },
  option: {
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  optionText: {
    fontFamily: "NotoSansLao_500Medium",
    fontSize: 16,
    textAlign: "center",
  },
  cancelOption: {
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderTopWidth: 6,
    marginTop: 4,
  },
  cancelText: {
    fontFamily: "NotoSansLao_500Medium",
    fontSize: 16,
    textAlign: "center",
  },
});
