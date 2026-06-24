import { useAuth } from "@clerk/expo";
import { Redirect } from "expo-router";
import { ActivityIndicator, View, Text, StyleSheet } from "react-native";
import * as Linking from "expo-linking";
import { useEffect } from "react";

export default function Index() {
  const { isSignedIn, isLoaded } = useAuth();

  useEffect(() => {
    if (isLoaded && !isSignedIn) {
      const domain = process.env.EXPO_PUBLIC_DOMAIN;
      if (domain) {
        Linking.openURL(`https://${domain}`);
      }
    }
  }, [isLoaded, isSignedIn]);

  if (!isLoaded) {
    return (
      <View style={styles.container}>
        <ActivityIndicator color="#E8FF00" />
        <Text style={styles.label}>ກຳລັງກວດສອບ...</Text>
      </View>
    );
  }

  if (isSignedIn) {
    return <Redirect href="/(home)/(tabs)" />;
  }

  return (
    <View style={styles.container}>
      <ActivityIndicator color="#E8FF00" />
      <Text style={styles.label}>ກຳລັງເປີດໜ້າເຂົ້າສູ່ລະບົບ...</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#000000",
    alignItems: "center",
    justifyContent: "center",
  },
  label: {
    marginTop: 16,
    color: "#FFFFFF",
    fontSize: 14,
    opacity: 0.7,
  },
});
