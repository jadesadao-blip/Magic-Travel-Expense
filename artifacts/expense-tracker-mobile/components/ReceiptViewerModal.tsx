import { useGetStorageObject, getGetStorageObjectQueryKey } from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useI18n } from "@/i18n";
import { showAlert } from "@/utils/alert";
import { importFileSystem, importSharing } from "@/utils/lazyNativeModules";

interface Props {
  objectPath: string | null;
  /** MIME type (or extension-ish string) of the attachment; used to detect PDFs. */
  fileType?: string | null;
  onClose: () => void;
}

/**
 * Opens a fetched PDF blob with the platform-appropriate mechanism:
 * - web: object URL in a new browser tab (mirrors the web app's target=_blank link)
 * - native: written to the cache directory, then handed to the OS share/open sheet
 */
async function openPdfBlob(blob: Blob, dataUri: string | null): Promise<void> {
  if (Platform.OS === "web") {
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank", "noopener,noreferrer");
    // Give the new tab time to load the blob before revoking.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }
  if (!dataUri) throw new Error("PDF data not ready");
  const base64 = dataUri.split(",")[1];
  if (!base64) throw new Error("PDF data not ready");
  const FileSystem = await importFileSystem();
  const Sharing = await importSharing();
  const fileUri = `${FileSystem.cacheDirectory}receipt-${Date.now()}.pdf`;
  await FileSystem.writeAsStringAsync(fileUri, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });
  await Sharing.shareAsync(fileUri, { mimeType: "application/pdf" });
}

export function ReceiptViewerModal({ objectPath, fileType, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const [dataUri, setDataUri] = useState<string | null>(null);
  const [isOpeningPdf, setIsOpeningPdf] = useState(false);

  const isPdf = (fileType ?? "").toLowerCase().includes("pdf");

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

  async function handleOpenPdf() {
    if (!blob || isOpeningPdf) return;
    setIsOpeningPdf(true);
    try {
      await openPdfBlob(blob, dataUri);
    } catch {
      showAlert(t.external.openFile, t.tripDetail.receiptLoadError);
    } finally {
      setIsOpeningPdf(false);
    }
  }

  // Intentionally scheme-independent. This is a full-screen media viewer, not a
  // scrim over app chrome: the near-opaque black canvas is what makes a receipt
  // photo legible, and every label/icon below is white *because* it sits on that
  // canvas. Swapping these for light-mode tokens would put black ink on black.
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
    pdfBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: "rgba(255,255,255,0.15)",
      borderRadius: 24,
      paddingVertical: 12,
      paddingHorizontal: 24,
    },
    pdfBtnText: {
      color: "#fff",
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 15,
    },
  });

  // Native PDF opening needs the base64 dataUri (written to disk), so keep the
  // spinner until the FileReader conversion finishes; web only needs the blob.
  const contentReady = isPdf
    ? Platform.OS === "web"
      ? !!blob
      : !!dataUri
    : !!dataUri;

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

        {isLoading || (!contentReady && !isError) ? (
          <View style={s.centerContent}>
            <ActivityIndicator size="large" color="#fff" />
          </View>
        ) : isError ? (
          <View style={s.centerContent}>
            <Feather name="alert-circle" size={40} color="rgba(255,255,255,0.5)" />
            <Text style={s.errorText}>{t.tripDetail.receiptLoadError}</Text>
          </View>
        ) : isPdf ? (
          <View style={s.centerContent}>
            <Feather name="file-text" size={48} color="rgba(255,255,255,0.7)" />
            <Pressable
              style={({ pressed }) => [s.pdfBtn, pressed && { opacity: 0.7 }]}
              onPress={handleOpenPdf}
              disabled={isOpeningPdf}
              testID="receipt-viewer-open-pdf"
            >
              {isOpeningPdf ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Feather name="external-link" size={18} color="#fff" />
              )}
              <Text style={s.pdfBtnText}>{t.external.openFile}</Text>
            </Pressable>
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
