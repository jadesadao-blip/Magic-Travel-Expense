---
name: RNW flex min-width horizontal overflow
description: Why long unbroken text causes horizontal scroll only on the Expo-web/canvas preview, and the minWidth:0 fix.
---

Long unbroken text (e.g. a trip name with no spaces) inside a `flex:1` container
pushes the card/row wider than the viewport and creates horizontal scroll — but
**only on react-native-web** (the Expo web dev shell / canvas iframe preview),
not on native.

**Why:** On native, a flex item's default `min-width` is `0`, so `numberOfLines={1}`
truncation shrinks the item. On react-native-web the flex item inherits CSS
`min-width: auto`, so it refuses to shrink below the text's intrinsic (nowrap)
width and overflows the screen. `numberOfLines={1}` alone is NOT enough on web.

**How to apply:** Add `minWidth: 0` to every flex container that wraps
truncatable Text (the `<View style={{ flex: 1 }}>` around a name/title). Harmless
on native, required on web. Pair with `numberOfLines={1}` on the Text. This is the
canonical fix for "native app scrolls horizontally / cards wider than screen" when
reproduced in the web preview.
