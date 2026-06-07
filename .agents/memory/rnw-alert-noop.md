---
name: React Native Web Alert no-op
description: react-native-web ships Alert as a no-op stub; use Platform.OS guards with globalThis.confirm/alert for dialogs on web.
---

## The Rule
Never rely on `Alert.alert()` to show a dialog in the Expo web build. The `react-native-web` package ships `Alert` as a complete stub (`static alert() {}`), so any call to `Alert.alert(...)` silently does nothing in the browser.

## Why
In the Expo web bundle `react-native` is aliased to `react-native-web`. The dist cjs build at `node_modules/react-native-web/dist/cjs/exports/Alert/index.js` contains only `class Alert { static alert() {} }`. This means confirmation dialogs, error alerts, and success alerts never appear on web — and mutations gated behind those confirms never fire.

## How to Apply
Use a `Platform.OS` guard and call `globalThis.confirm` / `globalThis.alert` directly on web:

```typescript
function handleDeletePress(expense: Expense) {
  if (Platform.OS === "web") {
    const confirmed = (globalThis as unknown as { confirm: (msg: string) => boolean })
      .confirm(`Delete "${expense.description}"?`);
    if (confirmed) deleteExpense({ expenseId: expense.id });
    return;
  }
  Alert.alert("Delete", `Delete "${expense.description}"?`, [
    { text: "Cancel", style: "cancel" },
    { text: "Delete", style: "destructive", onPress: () => deleteExpense({ expenseId: expense.id }) },
  ]);
}
```

And for callbacks:
```typescript
onError: () => {
  if (Platform.OS === "web") {
    (globalThis as unknown as { alert: (msg: string) => void }).alert("Cannot delete expense");
  } else {
    Alert.alert("Error", "Cannot delete expense");
  }
},
```

## Playwright Implication
Playwright `page.on("dialog", ...)` intercepts `window.confirm` and `window.alert` natively. If you use `Alert.alert` on web, no dialog event fires, the mutation never runs, and the test hangs. The fix above makes dialogs visible to Playwright.

## Expo e2e base URL
Run mobile e2e with `E2E_BASE_URL=http://localhost:8082` (Metro's localhost port). The `REPLIT_EXPO_DEV_DOMAIN` public tunnel returns 502 during development — Playwright must hit Metro directly on localhost.

## Two-confirm Edit/Delete web pattern in handleLongPressMenu
On web, `handleLongPressMenu` fires two sequential `globalThis.confirm()` calls:
1. "…ແກ້ໄຂລາຍຈ່າຍນີ້?" — OK → `setEditingExpense` (Edit); Cancel → skip to (2)
2. "…ລຶບລາຍຈ່າຍນີ້?" — OK → `handleDeletePress` (Delete)

**Playwright**: `page.on("dialog", d => d.accept())` on long-press accepts the first confirm → Edit form opens. Dismiss then accept → Delete fires. Only one confirm fires per path (not both).
