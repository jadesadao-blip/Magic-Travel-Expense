import { useGetStorageObject, getGetStorageObjectQueryKey } from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

interface Props {
  objectPath: string | null;
  onClose: () => void;
}

export function ReceiptViewerModal({ objectPath, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const [dataUri, setDataUri] = useState<string | null>(null);

  const { data: blob, isLoading, isError } = useGetStorageObject(objectPath ?? "", {
    query: {
      queryKey: getGetStorageObjectQueryKey(objectPath ?? ""),
      enabled: !!objectPath,
    },
  });

  useEffect(() => {
    if (!blob) {
      setDataUri(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setDataUri(reader.result as string);
    reader.readAsDataURL(blob);
  }, [blob]);

  const s = StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.92)",
      justifyContent: "center",
      alignItems: "center",
    },
    closeBtn: {
      position: "absolute",
      top: insets.top + 12,
      right: 16,
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: "rgba(255,255,255,0.15)",
      alignItems: "center",
      justifyContent: "center",
      zIndex: 10,
    },
    image: {
      width: "100%",
      height: "100%",
      resizeMode: "contain",
    },
    centerContent: {
      alignItems: "center",
      gap: 12,
    },
    errorText: {
      color: "#fff",
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      opacity: 0.7,
      textAlign: "center",
      paddingHorizontal: 32,
    },
  });

  return (
    <Modal
      visible={!!objectPath}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={s.overlay}>
        <Pressable
          style={({ pressed }) => [s.closeBtn, pressed && { opacity: 0.7 }]}
          onPress={onClose}
          testID="receipt-viewer-close"
        >
          <Feather name="x" size={24} color="#fff" />
        </Pressable>

        {isLoading || (!dataUri && !isError) ? (
          <View style={s.centerContent}>
            <ActivityIndicator size="large" color="#fff" />
          </View>
        ) : isError ? (
          <View style={s.centerContent}>
            <Feather name="alert-circle" size={40} color="rgba(255,255,255,0.5)" />
            <Text style={s.errorText}>ບໍ່ສາມາດໂຫຼດຮູບໃບເກັບເງິນໄດ້</Text>
          </View>
        ) : dataUri ? (
          <Image
            source={{ uri: dataUri }}
            style={s.image}
            testID="receipt-viewer-image"
          />
        ) : null}
      </View>
    </Modal>
  );
}
