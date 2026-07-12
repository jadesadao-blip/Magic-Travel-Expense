---
name: Nested native Alert silently dropped on iOS/Android
description: Presenting a second Alert.alert while a previous one is dismissing silently fails; defer with setTimeout
---
On native (iOS/Android), calling `Alert.alert` from inside another Alert's button `onPress` (e.g. a showMenu action that opens a showConfirm) is silently dropped while the first alert is still dismissing. The action appears to do nothing — this is how external users "could not sign out" from the avatar menu.

**Why:** RN presents alerts on the native layer; a present call racing a dismiss animation is discarded without error.

**How to apply:** any menu→confirm chain built on Alert.alert must defer the second dialog on native (`setTimeout(confirm, ~500)`, timer cleared on unmount); web `window.confirm` is synchronous and unaffected. Alternatively give the action a dedicated on-screen button (external profile screen now has a sign-out button like internal settings).
