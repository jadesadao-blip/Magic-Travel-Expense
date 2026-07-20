# Magic Travel Expense — ຕົວຢ່າງລະບົບ (Design Prototype)

ຕົວຢ່າງແອັບມືຖື ທີ່ **ບໍ່ຕ້ອງ login ແລະ ບໍ່ຕ້ອງມີຖານຂໍ້ມູນ** — ໃຊ້ຂໍ້ມູນຈຳລອງທັງໝົດ
ຈຶ່ງເປີດໃນມືຖືເຄື່ອງໃດກໍ່ໄດ້ ພຽງແຕ່ມີລິງ.

An interactive prototype of the redesigned mobile app. It runs entirely on
in-memory fixtures — no Clerk, no API server, no database — so anyone can open
the link on a phone and try the real flows.

> **ຄຳສັບ ແລະ ອັດຕາໃນຕົວຢ່າງນີ້ ຍັງບໍ່ທັນນຳໄປໃຊ້ໃນແອັບຈິງ** — ເປັນຂໍ້ສະເໜີ
> ເພື່ອໃຫ້ກວດເບິ່ງກ່ອນຕັດສິນໃຈ.

---

## ໜ້າຈໍ / Routes

| Route | ເນື້ອຫາ |
|---|---|
| `/proto` | ຕົວຢ່າງແອັບແບບກົດໃຊ້ໄດ້ (ຫຼັກ) |
| `/prototype` | ຄັງອົງປະກອບ — ສີ, ຕົວອັກສອນ, ປຸ່ມ, ໄລຍະຫ່າງ |

### `/proto` — 5 ແທັບ

1. **ພາບລວມ** — ຍອດລວມ, ບັດສະຖານະ (ມີທັງຈຳນວນລາຍການ ແລະ ຈຳນວນເງິນ),
   ກຣາຟລາຍເດືອນ, doughnut ຕາມປະເພດ, ຈັດອັນດັບຕາມປະເທດ, ແຍກພາຍໃນ/ຕ່າງປະເທດ
2. **ການເດີນທາງ** — ລວມ Travel list + Approval queue ເປັນໜ້າດຽວ ໃຊ້ filter ສະຖານະ;
   ອະນຸມັດ/ສົ່ງກັບໄດ້ຈາກ list ເລີຍ
3. **+ ເພີ່ມລາຍຈ່າຍ** (ປຸ່ມກາງ) — ຟອມທີ່ປ່ຽນຮູບຮ່າງຕາມໝວດ
4. **ລະບຽບ** — ອັດຕາເບ້ຍລ້ຽງ/ທີ່ພັກ ພາຍໃນ ແລະ ຕ່າງປະເທດ + ເງື່ອນໄຂ
5. **ໂປຣໄຟລ໌** — ຕັ້ງຄ່າ, ສະຫຼັບ ສະຫວ່າງ/ມືດ, ຄຳສັບທີ່ສະເໜີປ່ຽນ

ສະຫຼັບ **ສະຫວ່າງ / ມືດ** ໄດ້ທີ່ໜ້າ ໂປຣໄຟລ໌.

---

## ສ່ວນທີ່ມີ logic ຈິງ (ບໍ່ແມ່ນພຽງໜ້າຕາ)

ສາມໂມດູນນີ້ເປັນ pure TypeScript ແລະ **ມີ unit test** ເພາະຕົວເລກເຫຼົ່ານີ້
ກາຍເປັນເງິນຈິງ ແລະ ຜິດແລ້ວເບິ່ງດ້ວຍຕາບໍ່ເຫັນ:

| ໄຟລ໌ | ໜ້າທີ່ | Test |
|---|---|---|
| `components/proto/budgetEngine.ts` | ຄິດເບ້ຍລ້ຽງ (ຕາມລະດັບ × ວັນ, ກົດ 70% ເມື່ອປະທານຮ່ວມ), ຈັດຫ້ອງພັກ (L7+ ດ່ຽວ, L1–L6 ລວມແຍກເພດ, ຄິດຕາມລະດັບສູງສຸດ) | `proto-budget-engine.test.ts` |
| `components/proto/expenseRules.ts` | ແບ່ງຈ່າຍບໍ່ໃຫ້ເງິນຫາຍ/ເກີນ, ກວດອັດຕາທີ່ພັກຕໍ່ຄົນ, ຍອດເງິນເບີກລ່ວງໜ້າ, ກົດບັງຄັບໝາຍເຫດເມື່ອບໍ່ມີບິນ | `proto-expense-rules.test.ts` |
| `utils/calendar.ts` | ຕາຕະລາງເດືອນ, ເລືອກຊ່ວງວັນ, ນັບວັນ/ຄືນ | `proto-calendar.test.ts` |
| `components/proto/analytics.ts` | ຕົວເລກ Dashboard ທັງໝົດ (ຄິດຈາກຊຸດຂໍ້ມູນດຽວ) | `proto-analytics.test.ts` |

**ກົດສຳຄັນ 2 ຂໍ້ທີ່ test ລັອກໄວ້:**
- ເດີນທາງ 3 ວັນ = **ພັກ 2 ຄືນ** (ຜິດແລ້ວງົບບວມທຸກແຜນ)
- ຫ້ອງລວມຄິດຕາມ**ລະດັບສູງສຸດ**ຂອງຜູ້ພັກ (ຜິດແລ້ວງົບຂາດ)

---

## ລອງໃນເຄື່ອງ / Run locally

```bash
pnpm install
pnpm --filter @workspace/expense-tracker-mobile run dev
# ເປີດ http://localhost:8082/proto
```

## Build ເປັນເວັບ static

```bash
cd artifacts/expense-tracker-mobile

# ເປີດຈາກ root ຂອງ domain
EXPO_PUBLIC_ENABLE_PROTOTYPE=1 pnpm run build:prototype

# ສຳລັບ GitHub Pages (ຕ້ອງໃສ່ຊື່ repo)
EXPO_BASE_URL=/<repo-name> EXPO_PUBLIC_ENABLE_PROTOTYPE=1 pnpm run build:prototype
```

ຜົນລັບຢູ່ `dist/` — static ລ້ວນໆ ວາງໃສ່ host ໃດກໍ່ໄດ້ (~6 MB).

## Publish ຂຶ້ນ GitHub Pages

1. Push ໄປ branch `main`
2. GitHub → **Settings → Pages → Source → GitHub Actions**
3. [`prototype-pages.yml`](../../.github/workflows/prototype-pages.yml) build ແລະ deploy ໃຫ້ອັດຕະໂນມັດ
4. ລິງ: `https://<owner>.github.io/<repo>/`

Workflow ອ່ານຊື່ repo ເອງ ຈຶ່ງບໍ່ຕ້ອງແກ້ຫຍັງເມື່ອປ່ຽນຊື່ repo.

---

## ໝາຍເຫດສຳລັບຄົນທີ່ຈະແກ້ຕໍ່

- **`PROTOTYPE_ENABLED`** (`constants/prototype.ts`) ຄວບຄຸມວ່າ route ເປີດບໍ.
  ເປີດໃນ dev ສະເໝີ; ໃນ build ຕ້ອງໃສ່ `EXPO_PUBLIC_ENABLE_PROTOTYPE=1`.
  Build ຂອງແອັບຈິງບໍ່ໄດ້ໃສ່ ຈຶ່ງບໍ່ມີ prototype ຕິດໄປ.
- **`EXPO_BASE_URL`** (`app.config.js`) ຄວບຄຸມ base path. ຕັ້ງຜິດ → ໜ້າຂາວເປົ່າ
  ເພາະ asset 404 ໝົດ, **ບໍ່ມີ error message**.
- **`babel-preset-expo`** ຖືກປະກາດເປັນ devDependency ໂດຍເຈດຕະນາ ເຖິງວ່າມາກັບ
  `expo` ຢູ່ແລ້ວ — Metro export workers ຫາມັນຈາກ workspace root ບໍ່ພົບ
  (dev ແລ່ນໄດ້ບັງເອີນ, `expo export` ພັງ). ຢ່າລຶບອອກ.
- ຂໍ້ມູນຈຳລອງ: `components/proto/mockData.ts`, `newTripData.ts`
- ຄຳສັບທີ່ສະເໜີປ່ຽນ: `mockData.ts` → `GLOSSARY`

## ຍັງບໍ່ທັນເຮັດ

- ຟອມແຜນພາຍນອກ (ສ່ວນຕົວ) — ຫຼາຍສະກຸນເງິນ, ເງິນສົດ/ບັດແຕ່ລະສະກຸນ
- ເລືອກແຂກພາຍນອກ (engine ຮອງຮັບ `isGuest` ແລ້ວ ລໍແຕ່ UI)
- ຕໍ່ API ຈິງ — ຕົວເລກ Dashboard ຄິດຝັ່ງ client ຈາກ trip list
