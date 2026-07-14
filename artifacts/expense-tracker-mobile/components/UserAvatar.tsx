import { customFetch } from "@workspace/api-client-react";
import React, { useEffect, useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { useColors } from "@/hooks/useColors";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

type Props = {
  /** App user id whose avatar is fetched from `/users/:id/avatar` (bearer-authed). */
  userId?: number | null;
  name: string;
  /** Whether the server reports an avatar exists; skips the fetch when false. */
  hasAvatar?: boolean;
  /** Local preview URI (e.g. just-picked image) that overrides the remote fetch. */
  previewUri?: string | null;
  size?: number;
};

/**
 * Circular user avatar. Photos live behind an authed endpoint, so the raw
 * <Image src> cannot carry the bearer token — we fetch the blob via customFetch
 * and convert to a data URI (works on native + web, mirrors ReceiptViewerModal).
 * Falls back to initials on a muted disc.
 */
export default function UserAvatar({
  userId,
  name,
  hasAvatar,
  previewUri,
  size = 40,
}: Props) {
  const colors = useColors();
  const [uri, setUri] = useState<string | null>(previewUri ?? null);

  useEffect(() => {
    if (previewUri) {
      setUri(previewUri);
      return;
    }
    let cancelled = false;
    if (hasAvatar && userId != null) {
      customFetch<Blob>(`/users/${userId}/avatar`, {
        method: "GET",
        responseType: "blob",
      })
        .then((blob) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            if (!cancelled) setUri(reader.result as string);
          };
          reader.readAsDataURL(blob);
        })
        .catch(() => {
          if (!cancelled) setUri(null);
        });
    } else {
      setUri(null);
    }
    return () => {
      cancelled = true;
    };
  }, [userId, hasAvatar, previewUri]);

  const dim = { width: size, height: size, borderRadius: size / 2 };

  if (uri) {
    return (
      <View style={[dim, styles.clip, { backgroundColor: colors.muted }]}>
        <Image
          source={{ uri }}
          style={{ width: size, height: size }}
          resizeMode="cover"
          accessibilityLabel={name}
        />
      </View>
    );
  }

  return (
    <View
      style={[
        styles.fallback,
        dim,
        { backgroundColor: colors.muted, borderColor: colors.border },
      ]}
    >
      <Text
        style={[styles.initials, { color: colors.foreground, fontSize: size * 0.4 }]}
        numberOfLines={1}
        allowFontScaling={false}
      >
        {initials(name)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  clip: {
    overflow: "hidden",
  },
  fallback: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    overflow: "hidden",
  },
  initials: {
    fontFamily: "NotoSansLao_700Bold",
  },
});
