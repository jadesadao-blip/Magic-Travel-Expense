# ເອກະສານລະບົບ Magic Travel Expense Manager

> ພາສາ: ລາວ | ວັນທີ: 10 ມິຖຸນາ 2026 | ສະບັບ: 1.0

---

## ສາລະບານ

1. [ພາບລວມລະບົບ (Architecture Overview)](#1-ພາບລວມລະບົບ)
2. [ໂຄງສ້າງລະບົບ (Technology Stack)](#2-ໂຄງສ້າງລະບົບ)
3. [Role & Permissions Matrix](#3-role--permissions-matrix)
4. [Database Schema](#4-database-schema)
5. [ER Diagram](#5-er-diagram)
6. [Trip Status Flow](#6-trip-status-flow)
7. [User Flows A–G](#7-user-flows)
8. [API Endpoints Reference](#8-api-endpoints-reference)
9. [Currency & Exchange Rate Flow](#9-currency--exchange-rate-flow)
10. [Security & Access Control](#10-security--access-control)

---

## 1. ພາບລວມລະບົບ

Magic Travel Expense Manager ແມ່ນລະບົບຕິດຕາມຄ່າໃຊ້ຈ່າຍການເດີນທາງ ສຳລັບອົງການ ທີ່ຮອງຮັບຫຼາຍສະກຸນເງິນ, ການອະນຸມັດຫຼາຍຊັ້ນ, ແລະ AI ສ້ວານໃບບິນ. ລະບົບແລ່ນເທິງ monorepo (pnpm workspaces) ປະກອບດ້ວຍ Web App, Mobile App, ແລະ API Server.

```
┌─────────────────────────────────────────────────────────────────┐
│                        CLIENT LAYER                             │
│                                                                 │
│   ┌─────────────────────┐    ┌──────────────────────────┐      │
│   │   Web App (React)   │    │  Mobile App (Expo/RN)    │      │
│   │  artifacts/expense- │    │ artifacts/expense-       │      │
│   │  tracker            │    │ tracker-mobile           │      │
│   │  path: /            │    │  path: /mobile           │      │
│   └──────────┬──────────┘    └────────────┬─────────────┘      │
└──────────────┼──────────────────────────── ┼───────────────────┘
               │  HTTP / REST                │
               ▼                             ▼
┌─────────────────────────────────────────────────────────────────┐
│                      API LAYER (Express)                        │
│                 artifacts/api-server   path: /api               │
│                                                                 │
│   ┌──────────┐ ┌──────────┐ ┌───────────┐ ┌─────────────────┐  │
│   │  /me     │ │ /trips   │ │ /expenses │ │  /ai  /storage  │  │
│   └──────────┘ └──────────┘ └───────────┘ └─────────────────┘  │
│                                                                 │
│   ┌──────────────────┐    ┌────────────────────────────────┐   │
│   │  Clerk Auth MW   │    │   Exchange Rate Service        │   │
│   └──────────────────┘    └────────────────────────────────┘   │
└─────────────────────────┬───────────────────────────────────────┘
                          │
               ┌──────────▼──────────┐
               │   PostgreSQL (DB)   │
               │   lib/db (Drizzle)  │
               └─────────────────────┘
                          │
          ┌───────────────┼────────────────┐
          ▼               ▼                ▼
   ┌─────────────┐ ┌────────────┐ ┌──────────────┐
   │  Clerk Auth │ │ GCS/Object │ │  AI (OCR /   │
   │  (SSO/JWT)  │ │  Storage   │ │  Plan Parse) │
   └─────────────┘ └────────────┘ └──────────────┘
```

### ໂຄງສ້າງ Monorepo

```
workspace/
├── artifacts/
│   ├── api-server/          API Express server
│   ├── expense-tracker/     Web React app
│   ├── expense-tracker-mobile/  Expo React Native app
│   └── mockup-sandbox/      Design canvas
├── lib/
│   ├── db/                  Drizzle ORM schema + migrations
│   ├── api-spec/            OpenAPI 3.1 spec (openapi.yaml)
│   ├── api-client-react/    Generated React Query hooks
│   └── api-zod/             Generated Zod validators
└── docs/                    ເອກະສານ (ໄດເລກທໍລີນີ້)
```

---

## 2. ໂຄງສ້າງລະບົບ

| ຊັ້ນ | ເຕັກໂນໂລຊີ | ໜ້າທີ່ |
|------|-----------|--------|
| **Frontend Web** | React 18, Vite, TypeScript | UI ຫຼັກ ສຳລັບ browser |
| **Frontend Mobile** | Expo (React Native), TypeScript | UI ສຳລັບ iOS/Android |
| **UI Components** | shadcn/ui, Tailwind CSS | Design system |
| **State / Data** | TanStack Query (React Query) | Server state & caching |
| **API Server** | Express.js, TypeScript, Node.js | REST API |
| **Authentication** | Clerk (JWT + SSO) | Identity & session |
| **Database** | PostgreSQL | ຂໍ້ມູນຫຼັກ |
| **ORM** | Drizzle ORM | Schema, migrations, queries |
| **Code Gen** | Orval + OpenAPI 3.1 | ສ້າງ client types & hooks |
| **Object Storage** | GCS / Replit Object Storage | ໄຟລ໌ ແລະ ໃບບິນ |
| **AI / OCR** | OpenAI Vision API | ສ້ວານໃບບິນ, parse plan |
| **Package Manager** | pnpm workspaces | Monorepo dependency mgmt |
| **Runtime** | Node.js (NixOS) | Server runtime |

---

## 3. Role & Permissions Matrix

ລະບົບມີ 5 ບົດບາດ (roles):

| ສິດທິ / ການກຳທ | EMPLOYEE | PRESIDENT | FINANCE | ADMIN | SUPER_ADMIN |
|----------------|:--------:|:---------:|:-------:|:-----:|:-----------:|
| ເບິ່ງ Trip ຕົນເອງ | ✓ | ✓ | ✓ | ✓ | ✓ |
| ເບິ່ງ Trip ທຸກຄົນ | ✗ | ✓ | ✓ | ✓ | ✓ |
| ສ້າງ Trip | ✓ | ✓ | ✓ | ✓ | ✓ |
| ແກ້ໄຂ Trip (PATCH) | owner ເທົ່ານັ້ນ | ✗¹ | ✗¹ | ✗¹ | ✓ |
| ລຶບ Trip (DELETE) | owner ເທົ່ານັ້ນ | ✗¹ | ✗¹ | ✗¹ | ✓ |
| Submit Trip (ACTIVE→SUBMITTED) | owner ເທົ່ານັ້ນ | ✗¹ | ✗¹ | ✗¹ | ✓ |
| Approve Trip | ✗ | ✓ | ✗ | ✓ | ✓ |
| Reject Trip | ✗ | ✓ | ✗ | ✓ | ✓ |
| Reset ກັບ DRAFT | ✗ | ✓ | ✗ | ✓ | ✓ |
| Mark CLEARED | ✗ | ✗ | ✓ | ✓ | ✓ |
| ຈັດການ master categories | ✗ | ✗ | ✗ | ✓ | ✓ |
| ແກ້ໄຂ role ຜູ້ໃຊ້ | ✗ | ✗ | ✗ | ✓ | ✓ |
| ເຂົ້າເຖິງ `/master-categories/all` | ✗ | ✗ | ✗ | ✓ | ✓ |

> **¹ ໝາຍເຫດ:** PATCH/DELETE trip ອະນຸຍາດສຳລັບ **owner ຂອງ trip ນັ້ນ** ຫຼື **SUPER_ADMIN** ເທົ່ານັ້ນ. PRESIDENT, FINANCE, ແລະ ADMIN ທີ່ **ບໍ່ແມ່ນ owner** ບໍ່ສາມາດ PATCH/DELETE trip ໄດ້. ສິດ Submit ກໍ ຈຳກັດໃຫ້ owner ຫຼື SUPER_ADMIN ເທົ່ານັ້ນ.
>
> **canSeeAllTrips:** PRESIDENT / FINANCE / ADMIN / SUPER_ADMIN ເຫັນ trips ທຸກຄົນ; EMPLOYEE ເຫັນສະເພາະ trips ຂອງຕົນ.

### Trip Status Transitions ຕາມ Role

ຕາຕະລາງນີ້ສະທ້ອນ logic ທີ່ code enforce ໂດຍກົງ (`POST /trips/{tripId}/status`):

| ຈາກ → ຫາ | EMPLOYEE (owner) | PRESIDENT | FINANCE | ADMIN | SUPER_ADMIN |
|-----------|:----------------:|:---------:|:-------:|:-----:|:-----------:|
| DRAFT → ACTIVE | ✓ (owner) | ✗ | ✗ | ✗ | ✓ |
| ACTIVE → SUBMITTED | ✓ (owner) | ✗ | ✗ | ✗ | ✓ |
| SUBMITTED → APPROVED | ✗ | ✓ | ✗ | ✓ | ✓ |
| SUBMITTED → REJECTED | ✗ | ✓ | ✗ | ✓ | ✓ |
| APPROVED → REJECTED | ✗ | ✓ | ✗ | ✓ | ✓ |
| SUBMITTED → DRAFT (reset) | ✗ | ✓ | ✗ | ✓ | ✓ |
| APPROVED → DRAFT (reset) | ✗ | ✓ | ✗ | ✓ | ✓ |
| APPROVED → CLEARED | ✗ | ✗ | ✓ | ✓ | ✓ |
| REJECTED → ACTIVE | ✓ (owner) | ✗ | ✗ | ✗ | ✓ |

> **isManager** = PRESIDENT / ADMIN / SUPER_ADMIN
> **isFinance** = FINANCE / ADMIN / SUPER_ADMIN
> SUPER_ADMIN ສາມາດ force transition ໄດ້ທຸກ status ໂດຍບໍ່ຕ້ອງ check rules

---

## 4. Database Schema

ລະບົບມີ **11 ຕາຕະລາງ** ໃນ PostgreSQL:

---

### 4.1 `users` — ຂໍ້ມູນຜູ້ໃຊ້

| Column | Type | Nullable | Default | ໝາຍເຫດ |
|--------|------|----------|---------|--------|
| `id` | SERIAL | NOT NULL | auto | Primary Key |
| `clerk_user_id` | TEXT | NOT NULL | — | UNIQUE; Clerk identity |
| `employee_code` | TEXT | NULL | — | ລະຫັດພະນັກງານ |
| `full_name` | TEXT | NOT NULL | — | ຊື່ເຕັມ |
| `email` | TEXT | NULL | — | ອີເມລ |
| `role` | TEXT | NOT NULL | `'EMPLOYEE'` | EMPLOYEE/PRESIDENT/FINANCE/ADMIN/SUPER_ADMIN |
| `department` | TEXT | NULL | — | ພະແນກ |
| `position` | TEXT | NULL | — | ຕຳແໜ່ງ |
| `phone` | TEXT | NULL | — | ເບີໂທ |
| `avatar_url` | TEXT | NULL | — | ຮູບໂປຣໄຟລ |
| `status` | TEXT | NOT NULL | `'ACTIVE'` | ACTIVE / INACTIVE |
| `language_preference` | TEXT | NULL | `'lo'` | ພາສາທີ່ໃຊ້ |
| `default_exchange_rates` | JSONB | NULL | — | `[{currency, rate}]` |
| `employee_level_id` | INTEGER | NULL | — | FK → `employee_levels.id` |
| `created_at` | TIMESTAMPTZ | NOT NULL | NOW() | |
| `updated_at` | TIMESTAMPTZ | NOT NULL | NOW() | auto-update |

**Indexes:** UNIQUE(`clerk_user_id`)
**Foreign Keys:** `employee_level_id` → `employee_levels(id)`

---

### 4.2 `trips` — ການເດີນທາງ

| Column | Type | Nullable | Default | ໝາຍເຫດ |
|--------|------|----------|---------|--------|
| `id` | SERIAL | NOT NULL | auto | Primary Key |
| `owner_id` | INTEGER | NOT NULL | — | ອ້າງອີງ `users.id` (ບໍ່ມີ FK constraint ໃນ schema) |
| `trip_name` | TEXT | NOT NULL | — | ຊື່ການເດີນທາງ |
| `destination` | TEXT | NULL | — | ປາຍທາງ |
| `start_date` | DATE | NOT NULL | — | ວັນເລີ່ມ |
| `end_date` | DATE | NOT NULL | — | ວັນສິ້ນສຸດ |
| `base_currency` | TEXT | NOT NULL | `'LAK'` | ສະກຸນເງິນຫຼັກ |
| `status` | TEXT | NOT NULL | `'DRAFT'` | DRAFT/ACTIVE/SUBMITTED/APPROVED/CLEARED/REJECTED |
| `exchange_rates` | JSONB | NOT NULL | `[]` | `[{currency, rate}]` |
| `participants` | JSONB | NULL | — | `[{userId, userName, role, accommodationRate}]` |
| `plan_edited` | BOOLEAN | NOT NULL | `false` | ຖ້ານຳເຂົ້າ plan ຈາກ AI ແລ້ວແກ້ |
| `rejection_note` | TEXT | NULL | — | ເຫດຜົນປະຕິເສດ |
| `created_at` | TIMESTAMPTZ | NOT NULL | NOW() | |
| `updated_at` | TIMESTAMPTZ | NOT NULL | NOW() | auto-update |

---

### 4.3 `budget_categories` — ໝວດງົບປະມານ

| Column | Type | Nullable | Default | ໝາຍເຫດ |
|--------|------|----------|---------|--------|
| `id` | SERIAL | NOT NULL | auto | Primary Key |
| `trip_id` | INTEGER | NOT NULL | — | FK → `trips.id` CASCADE DELETE |
| `category_name` | TEXT | NOT NULL | — | ຊື່ໝວດ |
| `sub_item` | TEXT | NULL | — | ລາຍລະອຽດຍ່ອຍ |
| `allocated_amount` | DOUBLE PRECISION | NOT NULL | `0` | ງົບທີ່ຈັດສັນ |
| `currency` | TEXT | NOT NULL | `'LAK'` | ສະກຸນເງິນຂອງໝວດ |
| `rate_snapshot` | DOUBLE PRECISION | NOT NULL | `1` | ອັດຕາແລກປ່ຽນ ณ ເວລາສ້າງ |
| `created_at` | TIMESTAMPTZ | NOT NULL | NOW() | |

**Indexes:** `budget_categories_trip_id_idx` ON (`trip_id`)
**Foreign Keys:** `trip_id` → `trips(id)` ON DELETE CASCADE

---

### 4.4 `daily_expenses` — ລາຍຈ່າຍປະຈຳວັນ

| Column | Type | Nullable | Default | ໝາຍເຫດ |
|--------|------|----------|---------|--------|
| `id` | SERIAL | NOT NULL | auto | Primary Key |
| `trip_id` | INTEGER | NOT NULL | — | FK → `trips.id` CASCADE DELETE |
| `category_id` | INTEGER | NULL | — | FK → `budget_categories.id` SET NULL |
| `expense_date` | DATE | NOT NULL | — | ວັນທີລາຍຈ່າຍ |
| `description` | TEXT | NOT NULL | `''` | ລາຍລະອຽດ |
| `amount_paid` | DOUBLE PRECISION | NOT NULL | `0` | ຈຳນວນທີ່ຈ່າຍ |
| `currency` | TEXT | NOT NULL | `'LAK'` | ສະກຸນເງິນ |
| `exchange_rate` | DOUBLE PRECISION | NOT NULL | `1` | ອັດຕາແລກປ່ຽນ |
| `amount_lak` | DOUBLE PRECISION | NOT NULL | `0` | ຈຳນວນທຽບ LAK |
| `budget_amount` | DOUBLE PRECISION | NULL | — | ງົບສຳລັບລາຍຈ່າຍນີ້ |
| `advance_cash_sub_category_id` | INTEGER | NULL | — | FK → `advance_cash_sub_categories.id` SET NULL |
| `room_type` | TEXT | NULL | — | `single` / `shared` |
| `room_occupants` | JSONB | NULL | — | `[{userId, userName}]` |
| `is_no_bill` | BOOLEAN | NOT NULL | `false` | ບໍ່ມີໃບບິນ |
| `remark` | TEXT | NULL | — | ໝາຍເຫດ |
| `recorded_by` | TEXT | NULL | — | ຜູ້ບັນທຶກ |
| `created_at` | TIMESTAMPTZ | NOT NULL | NOW() | |
| `updated_at` | TIMESTAMPTZ | NOT NULL | NOW() | auto-update |

**Indexes:**
- `daily_expenses_trip_id_idx` ON (`trip_id`)
- `daily_expenses_expense_date_idx` ON (`expense_date`)

**Foreign Keys:**
- `trip_id` → `trips(id)` ON DELETE CASCADE
- `category_id` → `budget_categories(id)` ON DELETE SET NULL
- `advance_cash_sub_category_id` → `advance_cash_sub_categories(id)` ON DELETE SET NULL

---

### 4.5 `attachments` — ໄຟລ໌ຄັດຕິດ

| Column | Type | Nullable | Default | ໝາຍເຫດ |
|--------|------|----------|---------|--------|
| `id` | SERIAL | NOT NULL | auto | Primary Key |
| `expense_id` | INTEGER | NOT NULL | — | ອ້າງອີງ `daily_expenses.id` (ບໍ່ມີ FK constraint ໃນ schema) |
| `file_type` | TEXT | NOT NULL | — | MIME type (e.g. `image/jpeg`) |
| `file_url` | TEXT | NOT NULL | — | URL / object path ຂອງໄຟລ໌ |
| `created_at` | TIMESTAMPTZ | NOT NULL | NOW() | |

---

### 4.6 `exchange_logs` — ບັນທຶກການແລກເງິນ

| Column | Type | Nullable | Default | ໝາຍເຫດ |
|--------|------|----------|---------|--------|
| `id` | SERIAL | NOT NULL | auto | Primary Key |
| `trip_id` | INTEGER | NOT NULL | — | FK → `trips.id` CASCADE DELETE |
| `exchange_date` | DATE | NOT NULL | — | ວັນທີແລກ |
| `from_currency` | TEXT | NOT NULL | — | ສະກຸນຕົ້ນທາງ |
| `from_amount` | DOUBLE PRECISION | NOT NULL | — | ຈຳນວນຕົ້ນທາງ |
| `to_currency` | TEXT | NOT NULL | — | ສະກຸນປາຍທາງ |
| `to_amount` | DOUBLE PRECISION | NOT NULL | — | ຈຳນວນປາຍທາງ |
| `exchange_rate` | DOUBLE PRECISION | NOT NULL | — | ອັດຕາທີ່ໃຊ້ |
| `receipt_url` | TEXT | NULL | — | URL ໃບຮັບການແລກ |
| `notes` | TEXT | NULL | — | ໝາຍເຫດ |
| `created_at` | TIMESTAMPTZ | NOT NULL | NOW() | |

**Indexes:**
- `exchange_logs_trip_id_idx` ON (`trip_id`)
- `exchange_logs_date_idx` ON (`exchange_date`)

**Foreign Keys:** `trip_id` → `trips(id)` ON DELETE CASCADE

---

### 4.7 `master_categories` — ໝວດໝູ່ກາງ (Global)

| Column | Type | Nullable | Default | ໝາຍເຫດ |
|--------|------|----------|---------|--------|
| `id` | SERIAL | NOT NULL | auto | Primary Key |
| `name` | TEXT | NOT NULL | — | ຊື່ໝວດ |
| `display_order` | INTEGER | NOT NULL | `0` | ລຳດັບສະແດງ |
| `is_active` | BOOLEAN | NOT NULL | `true` | ໃຊ້ງານຢູ່ / ຖືກລຶບ |
| `suggestions_mode` | TEXT | NOT NULL | `'text'` | ຮູບແບບຄຳແນະນຳ |
| `sub_item_suggestions` | JSONB | NOT NULL | `[]` | `string[]` ຄຳແນະນຳຍ່ອຍ |
| `created_at` | TIMESTAMPTZ | NOT NULL | NOW() | |
| `updated_at` | TIMESTAMPTZ | NOT NULL | NOW() | auto-update |

---

### 4.8 `employee_levels` — ຂັ້ນພະນັກງານ

| Column | Type | Nullable | Default | ໝາຍເຫດ |
|--------|------|----------|---------|--------|
| `id` | SERIAL | NOT NULL | auto | Primary Key |
| `level_name` | TEXT | NOT NULL | — | ຊື່ຂັ້ນ (ເຊັ່ນ: Level 1) |
| `level_number` | INTEGER | NOT NULL | `0` | ເລກຂັ້ນ (1–8) |
| `per_diem_rate` | DOUBLE PRECISION | NOT NULL | `0` | ອັດຕາ per diem (LAK) |
| `accommodation_rate` | DOUBLE PRECISION | NOT NULL | `0` | ອັດຕາທີ່ພັກ (LAK) |

---

### 4.9 `advance_cash_sub_categories` — ໝວດຍ່ອຍເງິນສຳຮອງ

| Column | Type | Nullable | Default | ໝາຍເຫດ |
|--------|------|----------|---------|--------|
| `id` | SERIAL | NOT NULL | auto | Primary Key |
| `name` | TEXT | NOT NULL | — | ຊື່ໝວດ |
| `is_active` | BOOLEAN | NOT NULL | `true` | ໃຊ້ງານຢູ່ |
| `created_at` | TIMESTAMPTZ | NOT NULL | NOW() | |
| `updated_at` | TIMESTAMPTZ | NOT NULL | NOW() | auto-update |

---

### 4.10 `trip_templates` — ແບບແພລນການເດີນທາງ

| Column | Type | Nullable | Default | ໝາຍເຫດ |
|--------|------|----------|---------|--------|
| `id` | SERIAL | NOT NULL | auto | Primary Key |
| `name` | TEXT | NOT NULL | — | ຊື່ template |
| `description` | TEXT | NULL | — | ລາຍລະອຽດ |
| `base_currency` | TEXT | NOT NULL | `'LAK'` | ສະກຸນເງິນຫຼັກ |
| `categories` | JSONB | NOT NULL | `[]` | `[{categoryName, allocatedAmount}]` |
| `created_at` | TIMESTAMPTZ | NOT NULL | NOW() | |

---

### 4.11 `overseas_allowances` — ອັດຕາຄ່າກິນຢູ່ຕ່າງປະເທດ

| Column | Type | Nullable | Default | ໝາຍເຫດ |
|--------|------|----------|---------|--------|
| `id` | SERIAL | NOT NULL | auto | Primary Key |
| `country` | TEXT | NOT NULL | — | ຊື່ປະເທດ |
| `level` | INTEGER | NOT NULL | — | ຂັ້ນພະນັກງານ |
| `meal_rate` | DOUBLE PRECISION | NOT NULL | `0` | ອັດຕາຄ່າກິນ (USD ຫຼື local) |

**Unique Constraint:** `(country, level)` — ໜຶ່ງ record ຕໍ່ (ປະເທດ + ຂັ້ນ)

---

## 5. ER Diagram

```
┌─────────────────┐          ┌──────────────────────┐
│  employee_levels│◄─────────│        users         │
│  id (PK)        │          │  id (PK)             │
│  level_name     │          │  clerk_user_id (UQ)  │
│  level_number   │          │  employee_code       │
│  per_diem_rate  │          │  full_name           │
│  accommodation_ │          │  role                │
│    rate         │          │  employee_level_id(FK)│
└─────────────────┘          │  ...                 │
                             └──────────────────────┘
                                        │ owner_id (ອ້າງອີງ users.id,
                                        │  ບໍ່ມີ FK constraint ໃນ schema)
                                        ▼
┌─────────────────────────────────────────────────────┐
│                        trips                        │
│  id (PK)  owner_id  trip_name  destination          │
│  start_date  end_date  base_currency  status        │
│  exchange_rates(JSONB)  participants(JSONB)          │
│  plan_edited  rejection_note                        │
└──────┬─────────────────────────────────────────────┘
       │ CASCADE DELETE
       ├──────────────────────────────┐
       │                              │
       ▼                              ▼
┌─────────────────┐        ┌───────────────────────┐
│ budget_categories│        │    exchange_logs       │
│  id (PK)        │        │  id (PK)              │
│  trip_id (FK)   │        │  trip_id (FK)         │
│  category_name  │        │  exchange_date        │
│  sub_item       │        │  from_currency        │
│  allocated_     │        │  from_amount          │
│    amount       │        │  to_currency          │
│  currency       │        │  to_amount            │
│  rate_snapshot  │        │  exchange_rate        │
└────────┬────────┘        │  receipt_url          │
         │ SET NULL        │  notes                │
         ▼                 └───────────────────────┘
┌──────────────────────────────────────────────────┐
│                  daily_expenses                  │
│  id (PK)   trip_id (FK, CASCADE)                 │
│  category_id (FK, SET NULL)                      │
│  advance_cash_sub_category_id (FK, SET NULL)     │
│  expense_date   description                      │
│  amount_paid  currency  exchange_rate  amount_lak│
│  budget_amount  room_type  room_occupants(JSONB) │
│  is_no_bill  remark  recorded_by                 │
└──────────┬───────────────────────────────────────┘
           │
           ▼
    ┌──────────────────────────────┐
    │  attachments                 │
    │  id (PK)                     │
    │  expense_id (ອ້າງອີງ         │
    │    daily_expenses.id,        │
    │    ບໍ່ມີ FK constraint)      │
    │  file_type                   │
    │  file_url                    │
    └──────────────────────────────┘

┌──────────────────────┐   ┌─────────────────────────────┐
│   master_categories  │   │  advance_cash_sub_categories │
│  id (PK)  name       │   │  id (PK)  name  is_active   │
│  display_order       │   └─────────────────────────────┘
│  is_active           │
│  suggestions_mode    │   ┌──────────────────────────────┐
│  sub_item_suggestions│   │      trip_templates           │
└──────────────────────┘   │  id (PK)  name  description  │
                           │  base_currency               │
┌──────────────────────┐   │  categories(JSONB)           │
│  overseas_allowances │   └──────────────────────────────┘
│  id (PK)             │
│  country  level      │
│  meal_rate           │
│  UQ(country, level)  │
└──────────────────────┘
```

---

## 6. Trip Status Flow

```
                    ┌─────────┐◄──────────────────────────────┐
                    │  DRAFT  │         MANAGER reset          │
                    └────┬────┘   (PRESIDENT/ADMIN/SUPER_ADMIN)│
                         │                                     │
                         │ owner only: DRAFT → ACTIVE          │
                         ▼                                     │
                    ┌─────────┐                                │
                    │ ACTIVE  │                                │
                    └────┬────┘                                │
                         │ owner only: ACTIVE → SUBMITTED      │
                         ▼                                     │
                    ┌───────────┐◄──────────────────────────── ┘
                    │ SUBMITTED │   MANAGER reset              │
                    └─────┬─────┘                             │
                          │                                    │
              ┌───────────┴───────────┐                       │
              │ MANAGER approve       │ MANAGER reject         │
              ▼                       ▼                       │
         ┌──────────┐           ┌──────────┐                  │
         │ APPROVED │           │ REJECTED │                  │
         └────┬─────┘           └────┬─────┘                  │
              │                      │ owner: REJECTED→ACTIVE  │
              │ MANAGER reject        └──────────────────────► │
              │                          (back to ACTIVE       │
              │                           to fix & resubmit)   │
              │ MANAGER reset ──────────────────────────────► ┘│
              │                                                 │
              │ isFinance (FINANCE/ADMIN/SUPER_ADMIN): CLEARED  │
              ▼                                                 │
         ┌─────────┐                                           │
         │ CLEARED │                                           │
         └─────────┘                                           │

 * SUPER_ADMIN ສາມາດ force transition ໄດ້ທຸກ status

┌──────────────────────────────────────────────────────────────┐
│ ຄຳອະທິບາຍ Status                                            │
├────────────┬─────────────────────────────────────────────────┤
│ DRAFT      │ ສ້າງໃໝ່, ຍັງບໍ່ທັນ activate                   │
│ ACTIVE     │ ໃຊ້ງານຢູ່, ກຳລັງເດີນທາງ / ບັນທຶກລາຍຈ່າຍ     │
│ SUBMITTED  │ ສົ່ງຂໍອະນຸມັດແລ້ວ (owner ສົ່ງ)               │
│ APPROVED   │ ໄດ້ຮັບອະນຸມັດ (MANAGER)                      │
│ CLEARED    │ ຊຳລະເງິນຄືນ / ຈ່າຍຕື່ມແລ້ວ (FINANCE)        │
│ REJECTED   │ ຖືກປະຕິເສດ (MANAGER); owner ຕ້ອງ→ACTIVE ກ່ອນ│
└────────────┴─────────────────────────────────────────────────┘
```

---

## 7. User Flows

### Flow A — ສ້າງ Trip ໃໝ່

```
ຜູ້ໃຊ້ (EMPLOYEE)
    │
    ├─1. ເຂົ້າໜ້າ Dashboard ກົດ "ສ້າງ Trip ໃໝ່"
    │
    ├─2. ຕື່ມ: ຊື່, ປາຍທາງ, ວັນທີ, ສະກຸນເງິນ
    │      ├─ ເລືອກ Template ທີ່ມີ (GET /templates) ຫຼື
    │      └─ ອັບໂຫລດ Excel/PDF → AI parse (POST /ai/parse-plan)
    │
    ├─3. ເພີ່ມ Budget Categories (ໝວດງົບ)
    │      └─ ເລືອກຈາກ master categories (GET /master-categories)
    │
    ├─4. ເພີ່ມ Participants (ຖ້າເດີນທາງເປັນກຸ່ມ)
    │
    ├─5. POST /trips → ໄດ້ TripDetail ກັບຄືນ
    │
    └─6. Trip ຢູ່ໃນ status DRAFT
```

### Flow B — ບັນທຶກ Expense

```
ຜູ້ໃຊ້ (ຢູ່ໃນ Trip)
    │
    ├─1. ເຂົ້າໜ້າ Trip → Timeline
    │
    ├─2. ກົດ "ເພີ່ມລາຍຈ່າຍ"
    │      ├─ ຕື່ມ: ວັນທີ, ລາຍລະອຽດ, ຈຳນວນ, ສະກຸນ
    │      ├─ ເລືອກ Category
    │      ├─ ໃສ່ Exchange Rate (ຫຼື auto ຈາກ trip rates)
    │      └─ (ທາງເລືອກ) ຄັດຕິດໃບບິນ
    │
    ├─3. (ຖ້າ scan ໃບບິນ)
    │      ├─ POST /storage/uploads/request-url → presigned URL
    │      ├─ PUT file → GCS/Storage
    │      └─ POST /ai/scan-receipt → ໄດ້ amount + date
    │
    ├─4. POST /trips/{tripId}/expenses → Expense ສ້ຳເລັດ
    │
    └─5. Timeline ອັບເດດ amountLak ໂດຍອັດຕະໂນມັດ
```

### Flow C — Submit Trip

```
ເຈົ້າຂອງ Trip (trip ຕ້ອງຢູ່ໃນ status ACTIVE)
    │
    ├─1. ກວດສອບ Summary (GET /trips/{tripId}/summary)
    │      └─ ເຫັນ totalBudget, totalSpent, balance, balanceType
    │
    ├─2. POST /trips/{tripId}/status  body: {status: "SUBMITTED"}
    │      └─ ລະບົບ validate: ຕ້ອງເປັນ owner ຫຼື SUPER_ADMIN ເທົ່ານັ້ນ
    │         ແລະ currentStatus ຕ້ອງເປັນ ACTIVE
    │
    └─3. Trip ປ່ຽນເປັນ SUBMITTED → PRESIDENT / ADMIN ສາມາດ approve/reject ໄດ້
```

### Flow D — ອະນຸມັດ / ປະຕິເສດ Trip

```
PRESIDENT / ADMIN (isManager)
    │
    ├─1. ເຫັນ Trip ທຸກຄົນໃນ Dashboard (GET /trips)
    │
    ├─2. ເຂົ້າໜ້າ Trip ທີ່ SUBMITTED
    │
    ├─3a. ອະນຸມັດ:
    │       POST /trips/{tripId}/status  body: {status: "APPROVED"}
    │
    └─3b. ປະຕິເສດ:
            POST /trips/{tripId}/status
            body: {status: "REJECTED", reason: "ເຫດຜົນ..."}
            └─ Trip ປ່ຽນເປັນ REJECTED + rejectionNote ຖືກບັນທຶກ

ເຈົ້າຂອງ Trip (ຫຼັງຈາກ REJECTED):
    ├─ POST /trips/{tripId}/status  body: {status: "ACTIVE"}
    │      (REJECTED → ACTIVE, ບໍ່ແມ່ນ SUBMITTED ໂດຍກົງ)
    ├─ ແກ້ໄຂ Trip / Expenses ຕາມ rejectionNote
    └─ POST /trips/{tripId}/status  body: {status: "SUBMITTED"}
           (ACTIVE → SUBMITTED ຄືນ)
```

### Flow E — ຊຳລະ (CLEARED)

```
FINANCE
    │
    ├─1. Trip ຢູ່ໃນ status APPROVED
    │
    ├─2. ກວດສອບ balanceType:
    │      ├─ REFUND     → ຂໍຄືນເງິນຈາກ FINANCE
    │      ├─ REIMBURSE  → FINANCE ຈ່າຍຕື່ມ
    │      └─ BALANCED   → ລົບກັນໄດ້
    │
    ├─3. POST /trips/{tripId}/status  body: {status: "CLEARED"}
    │
    └─4. Trip ປິດສຳເລັດ
```

### Flow F — AI Scan ໃບບິນ

```
ຜູ້ໃຊ້
    │
    ├─1. ເລືອກຮູບ/PDF ໃບບິນ
    │
    ├─2. POST /storage/uploads/request-url
    │      body: {name, size, contentType}
    │      ← {uploadURL, objectPath}
    │
    ├─3. PUT {uploadURL} ← file binary (ໂດຍກົງຫາ GCS)
    │
    ├─4. POST /ai/scan-receipt
    │      body: {objectPath}
    │      ← {amount, date, currency, merchant}
    │
    └─5. ຂໍ້ມູນ pre-fill ເຂົ້າຟອມ Expense ໂດຍອັດຕະໂນມັດ
```

### Flow G — ອັບໂຫລດໄຟລ໌ Plan (Excel/PDF)

```
ຜູ້ໃຊ້ (ຕອນສ້າງ Trip)
    │
    ├─1. ເລືອກ Excel ຫຼື PDF ແຜນການ
    │
    ├─2. POST /storage/uploads/request-url
    │      ← {uploadURL, objectPath}
    │
    ├─3. PUT {uploadURL} ← file
    │
    ├─4. POST /ai/parse-plan
    │      body: {objectPath, fileType}
    │      ← {suggestedName, baseCurrency, categories[]}
    │
    └─5. Categories ຖືກ pre-fill ໃນຟອມ Trip
           └─ plan_edited = true ຖ້າຜູ້ໃຊ້ແກ້ໄຂຕໍ່
```

---

## 8. API Endpoints Reference

Base URL: `/api`
Authentication: Clerk JWT (Bearer token ໃນ Authorization header) — ທຸກ endpoint ຕ້ອງ auth ຍົກເວັ້ນ `/healthz` ແລະ `/storage/public-objects/*`

> **ໝາຍເຫດ:** endpoint ທີ່ໝາຍ (OpenAPI) ຢູ່ໃນ `lib/api-spec/openapi.yaml`; ທີ່ເຫຼືອ implement ຢູ່ `artifacts/api-server/src/routes/` ແລ້ວ.

### 8.1 Health

| Method | Path | ລາຍລະອຽດ | Auth |
|--------|------|----------|------|
| GET | `/healthz` | ກວດສອບສຸຂະພາບ server | ບໍ່ຕ້ອງ |

### 8.2 Users — ຂໍ້ມູນຜູ້ໃຊ້ ແລະ Admin

| Method | Path | ລາຍລະອຽດ | ສິດ |
|--------|------|----------|-----|
| GET | `/me` | ດຶງ profile ຜູ້ໃຊ້ປັດຈຸບັນ (auto-provision ຄັ້ງທຳອິດ) | ທຸກ role |
| PATCH | `/me` | ອັບເດດ profile (ຊື່, ພາສາ, avatar, ฯລຯ) | ທຸກ role |
| POST | `/me/avatar` | ກຳນົດ avatar ຈາກ objectPath ທີ່ upload ແລ້ວ | ທຸກ role |
| GET | `/me/avatar` | ດຶງຮູບ avatar ຂອງ user ປັດຈຸບັນ | ທຸກ role |
| GET | `/users/list` | ລາຍຊື່ users ທີ່ active ພ້ອມ level + rates | ທຸກ role |
| GET | `/users/levels` | ລາຍຊື່ employee levels (levelNumber > 0) | ທຸກ role |
| GET | `/admin/users` | ລາຍຊື່ users ທັງໝົດ (SUPER_ADMIN ເຫັນ DEACTIVATED ດ້ວຍ) | ADMIN / SUPER_ADMIN |
| POST | `/admin/users` | ສ້າງ user ແບບ pre-provision (SUPER_ADMIN ເທົ່ານັ້ນ) | SUPER_ADMIN |
| PATCH | `/admin/users/{userId}/role` | ປ່ຽນ role ຂອງ user | ADMIN / SUPER_ADMIN |
| PATCH | `/admin/users/{userId}/status` | ປ່ຽນ status (PENDING / ACTIVE) | ADMIN / SUPER_ADMIN |
| PATCH | `/admin/users/{userId}/level` | ກຳນົດ employeeLevelId ຂອງ user | ADMIN / SUPER_ADMIN |
| DELETE | `/admin/users/{userId}` | Soft-delete user (status → DEACTIVATED) | ADMIN / SUPER_ADMIN |

### 8.3 Templates

| Method | Path | ລາຍລະອຽດ | ສິດ |
|--------|------|----------|-----|
| GET | `/templates` | ລາຍຊື່ trip budget templates | ທຸກ role |

### 8.4 Dashboard

| Method | Path | ລາຍລະອຽດ | ສິດ |
|--------|------|----------|-----|
| GET | `/dashboard` | ສະຫຼຸບ dashboard (trips, budget, status breakdown) | ທຸກ role |

### 8.5 Trips

| Method | Path | ລາຍລະອຽດ | ສິດ |
|--------|------|----------|-----|
| GET | `/trips` | ລາຍຊື່ trips (EMPLOYEE: ຕົນເອງ; ອື່ນ: ທຸກຄົນ) | ທຸກ role |
| POST | `/trips` | ສ້າງ trip ໃໝ່ | ທຸກ role |
| GET | `/trips/{tripId}` | ດຶງ trip ພ້ອມ categories | owner / canSeeAll |
| PATCH | `/trips/{tripId}` | ອັບເດດ trip | owner / SUPER_ADMIN |
| DELETE | `/trips/{tripId}` | ລຶບ trip | owner / SUPER_ADMIN |
| POST | `/trips/{tripId}/status` | ປ່ຽນ status (ເບິ່ງ matrix section 3) | ຕາມ role matrix |
| GET | `/trips/{tripId}/timeline` | ລາຍຈ່າຍຈັດກຸ່ມຕາມວັນ | owner / canSeeAll |
| GET | `/trips/{tripId}/summary` | ສະຫຼຸບ + ຄຳນວນ refund/reimburse | owner / canSeeAll |
| GET | `/trips/{tripId}/exchange-logs` | ລາຍຊື່ log ແລກເງິນ | owner / canSeeAll |
| POST | `/trips/{tripId}/exchange-logs` | ບັນທຶກການແລກເງິນ | owner / canSeeAll |
| DELETE | `/trips/{tripId}/exchange-logs/{logId}` | ລຶບ log ແລກເງິນ | owner / canSeeAll |

### 8.6 Categories — Master ແລະ Budget

| Method | Path | ລາຍລະອຽດ | ສິດ |
|--------|------|----------|-----|
| GET | `/master-categories` | ລາຍຊື່ master categories ທີ່ active | ທຸກ role |
| POST | `/master-categories` | ສ້າງ master category | ADMIN / SUPER_ADMIN |
| GET | `/master-categories/all` | ທຸກ master categories ລວມ inactive | ADMIN / SUPER_ADMIN |
| PATCH | `/master-categories/{id}` | ອັບເດດ master category | ADMIN / SUPER_ADMIN |
| DELETE | `/master-categories/{id}` | Soft-delete master category | ADMIN / SUPER_ADMIN |
| POST | `/trips/{tripId}/categories` | ເພີ່ມ budget category ໃສ່ trip | owner / canSeeAll |
| PATCH | `/categories/{categoryId}` | ອັບເດດ budget category | ທຸກ role (auth) |
| DELETE | `/categories/{categoryId}` | ລຶບ budget category | ທຸກ role (auth) |

### 8.7 Advance Cash Sub-Categories

| Method | Path | ລາຍລະອຽດ | ສິດ |
|--------|------|----------|-----|
| GET | `/advance-cash-sub-categories` | ລາຍຊື່ sub-categories ທີ່ active | ທຸກ role |
| GET | `/advance-cash-sub-categories/all` | ທຸກ sub-categories ລວມ inactive | ADMIN |
| POST | `/advance-cash-sub-categories` | ສ້າງ sub-category | ADMIN |
| PUT | `/advance-cash-sub-categories/{id}` | ອັບເດດຊື່ sub-category | ADMIN |
| PATCH | `/advance-cash-sub-categories/{id}/toggle` | Toggle isActive | ADMIN |

### 8.8 Employee Levels

| Method | Path | ລາຍລະອຽດ | ສິດ |
|--------|------|----------|-----|
| GET | `/employee-levels` | ລາຍຊື່ employee levels ທັງໝົດ | ທຸກ role |
| POST | `/employee-levels` | ສ້າງ level ໃໝ່ | ADMIN |
| PUT | `/employee-levels/{id}` | ອັບເດດ perDiemRate / accommodationRate | ADMIN |
| DELETE | `/employee-levels/{id}` | ລຶບ level | ADMIN |

### 8.9 Advances (ເງິນສຳຮອງ)

| Method | Path | ລາຍລະອຽດ | ສິດ |
|--------|------|----------|-----|
| GET | `/advances` | ລາຍຊື່ trips ທີ່ ACTIVE/SUBMITTED/APPROVED ທີ່ມີ advance cash | PRESIDENT / FINANCE / ADMIN |

### 8.10 Allowances (ອັດຕາຄ່າໃຊ້ຈ່າຍ)

| Method | Path | ລາຍລະອຽດ | ສິດ |
|--------|------|----------|-----|
| GET | `/overseas-allowances` | ລາຍຊື່ overseas meal rates ທຸກ (country × level) | ທຸກ role |
| PUT | `/overseas-allowances/{id}` | ອັບເດດ meal rate ຕ່າງປະເທດ | SUPER_ADMIN |
| GET | `/domestic-allowances` | ລາຍຊື່ domestic per diem / accommodation rates | SUPER_ADMIN |
| PUT | `/domestic-allowances/{id}` | ອັບເດດ domestic rates | SUPER_ADMIN |

### 8.11 Expenses

| Method | Path | ລາຍລະອຽດ | ສິດ |
|--------|------|----------|-----|
| GET | `/trips/{tripId}/expenses` | ທຸກລາຍຈ່າຍຂອງ trip | owner / canSeeAll |
| POST | `/trips/{tripId}/expenses` | ບັນທຶກລາຍຈ່າຍໃໝ່ | owner / canSeeAll |
| PATCH | `/expenses/{expenseId}` | ອັບເດດລາຍຈ່າຍ | owner (ຜ່ານ trip) |
| DELETE | `/expenses/{expenseId}` | ລຶບລາຍຈ່າຍ | owner (ຜ່ານ trip) |

### 8.12 Attachments

| Method | Path | ລາຍລະອຽດ | ສິດ |
|--------|------|----------|-----|
| POST | `/expenses/{expenseId}/attachments` | ເພີ່ມ attachment ໃສ່ expense (ຕ້ອງ owner-scoped objectPath) | trip owner |
| DELETE | `/expenses/{expenseId}/attachments/{attachmentId}` | ລຶບ attachment | trip owner |

### 8.13 Analytics

| Method | Path | ລາຍລະອຽດ | ສິດ |
|--------|------|----------|-----|
| GET | `/analytics/personal` | YTD spending ຂອງ user ປັດຈຸບັນ (monthly + category breakdown) | ທຸກ role |
| GET | `/analytics/company` | YTD company-wide analytics (top travelers + categories) | PRESIDENT / ADMIN |

### 8.14 AI

| Method | Path | ລາຍລະອຽດ | ສິດ |
|--------|------|----------|-----|
| POST | `/ai/scan-receipt` | ສ້ວານຮູບໃບບິນ → amount, date, currency, merchant | ທຸກ role |
| POST | `/ai/parse-plan` | Parse Excel/PDF plan → categories | ທຸກ role |

### 8.15 Storage

| Method | Path | ລາຍລະອຽດ | ສິດ |
|--------|------|----------|-----|
| POST | `/storage/uploads/request-url` | ຂໍ presigned URL ສຳລັບ upload ໄຟລ໌ | ທຸກ role |
| GET | `/storage/public-objects/{filePath}` | ດຶງ public asset (ບໍ່ຕ້ອງ auth) | ສາທາລະນະ |
| GET | `/storage/objects/{objectPath}` | ດຶງ private object (ກວດ auth + owner chain) | ທຸກ role |

---

## 9. Currency & Exchange Rate Flow

ລະບົບຮອງຮັບຫຼາຍສະກຸນເງິນ ໂດຍ **ໃຊ້ LAK (ກີບ) ເປັນ base currency** ໃນການຄຳນວນ.

```
┌──────────────────────────────────────────────────────────────────┐
│                    EXCHANGE RATE SOURCES                         │
│                                                                  │
│  1. User default rates   2. Trip-level rates   3. Manual input  │
│     (users.default_         (trips.exchange_      (ຕອນສ້າງ     │
│      exchange_rates)         rates JSONB)          expense)      │
└─────────────────────────────────┬────────────────────────────────┘
                                  │
                                  ▼
                    ┌─────────────────────────┐
                    │   Expense Creation      │
                    │                         │
                    │  amountPaid × currency  │
                    │  → × exchangeRate       │
                    │  → amountLak            │
                    └────────────┬────────────┘
                                 │
                    ┌────────────▼────────────┐
                    │   Budget Category       │
                    │                         │
                    │  allocatedAmount ×      │
                    │  rateSnapshot           │
                    │  → allocatedAmountLak   │
                    └────────────┬────────────┘
                                 │
                    ┌────────────▼────────────┐
                    │   Trip Summary          │
                    │                         │
                    │  totalBudget (LAK)      │
                    │  totalSpent  (LAK)      │
                    │  balance = Budget-Spent │
                    │                         │
                    │  balanceType:           │
                    │  REFUND     (spent<bud) │
                    │  REIMBURSE  (spent>bud) │
                    │  BALANCED   (spent=bud) │
                    └─────────────────────────┘

┌──────────────────────────────────────────────────────────────────┐
│  Exchange Log (ການແລກເງິນຈິງ)                                   │
│                                                                  │
│  ຜູ້ໃຊ້ record ຕອນແລກເງິນຈິງໆ (ເຊັ່ນ: USD → LAK ທີ່ bank)      │
│                                                                  │
│  exchange_logs:                                                  │
│    from_currency + from_amount                                   │
│    to_currency   + to_amount                                     │
│    exchange_rate (actual rate used)                              │
│    receipt_url  (ໃບຮັບ)                                        │
└──────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────┐
│  Timeline Daily Budget                                           │
│                                                                  │
│  dailyBudget = totalAllocatedLak / numberOfTripDays              │
│  ແຕ່ລະວັນ: totalLak = ຜົນລວມ amountLak ຂອງ expenses ວັນນັ້ນ   │
└──────────────────────────────────────────────────────────────────┘
```

### ຂັ້ນຕອນ Upload ໄຟລ໌ + Object Path

```
Client                    API Server                  GCS/Storage
  │                           │                           │
  │─POST /storage/uploads/────►│                           │
  │  request-url               │                           │
  │                           │──generate presigned URL──►│
  │                           │◄─ uploadURL + objectPath ─│
  │◄─ {uploadURL, objectPath}─│                           │
  │                           │                           │
  │─PUT {uploadURL} (binary)──────────────────────────────►│
  │                           │                           │
  │─POST /ai/scan-receipt ───►│                           │
  │  body: {objectPath}       │──read file via objectPath►│
  │                           │◄─ file content ───────────│
  │                           │──call OpenAI Vision API   │
  │◄─ {amount,date,currency}─│                           │
```

---

## 10. Security & Access Control

### Authentication

| ກົນໄກ | ລາຍລະອຽດ |
|--------|----------|
| **Clerk JWT** | ທຸກ request ຕ້ອງມີ Bearer token ໃນ Authorization header |
| **Auto-provision** | ຄັ້ງທຳອິດ `GET /me` → ສ້າງ user record ອັດຕະໂນມັດ |
| **Role stored in DB** | `users.role` ຖືກ sync ຈາກ DB, ບໍ່ແມ່ນ Clerk claims |

### Authorization Rules

| ກົນໄກ | ລາຍລະອຽດ |
|--------|----------|
| **Trip visibility** | EMPLOYEE ເຫັນສະເພາະ trips ທີ່ `owner_id = self`; PRESIDENT/FINANCE/ADMIN/SUPER_ADMIN ເຫັນທຸກ trip |
| **Trip ownership** | ການ PATCH/DELETE trip: ຕ້ອງເປັນ **owner** ຫຼື **SUPER_ADMIN** ເທົ່ານັ້ນ (ADMIN ທີ່ບໍ່ແມ່ນ owner ບໍ່ສາມາດ PATCH/DELETE ໄດ້) |
| **Status transitions** | ກວດ role + current status ກ່ອນ transition (ເບິ່ງ matrix ໃນ section 3) |
| **Admin-only endpoints** | `POST/PATCH/DELETE /master-categories` ຮຽກໃຊ້ ADMIN ຫຼື SUPER_ADMIN |
| **Object Storage** | presigned URL ຖືກ generate ໂດຍ server; client upload ໂດຍກົງຫາ GCS; private objects ຖືກກວດ auth ຕອນ serve |

### Object Storage Security

```
PUBLIC objects  (/storage/public-objects/{path})
  → ບໍ່ຕ້ອງ auth; ໃຊ້ສຳລັບ static assets

PRIVATE objects (/storage/objects/{objectPath})
  → ຕ້ອງ authenticated; server ກວດ owner chain
  → client ບໍ່ສາມາດ fabricate objectPath ໄດ້
  → objectPath ຖືກ normalize ໂດຍ server ຕອນ generate URL
```

### Data Integrity

| ກົນໄກ | ລາຍລະອຽດ |
|--------|----------|
| **CASCADE DELETE (FK)** | ລຶບ trip → ລຶບ `budget_categories`, `daily_expenses`, `exchange_logs` ທັງໝົດ ໂດຍ DB FK cascade |
| **Attachments cleanup (app code)** | ລຶບ trip route ລຶບ `attachments` ຂອງ expenses ນັ້ນດ້ວຍ application code ກ່ອນລຶບ trip (ບໍ່ແມ່ນ FK cascade ເພາະ `attachments.expense_id` ບໍ່ມີ FK constraint) |
| **SET NULL FK** | ລຶບ budget category → `daily_expenses.category_id` → NULL (ຂໍ້ມູນ expense ຍັງຢູ່) |
| **Implicit references** | `trips.owner_id` ແລະ `attachments.expense_id` ອ້າງອີງຕາຕະລາງອື່ນ ແຕ່ **ບໍ່ມີ FK constraint** ໃນ schema (ຄວາມ integrity ຖືກ enforce ໂດຍ application code) |
| **Unique constraints** | `users.clerk_user_id` (UNIQUE), `overseas_allowances(country, level)` (UNIQUE) |
| **Input validation** | Zod schemas (ສ້າງຈາກ OpenAPI spec) validate ທຸກ request body |
| **amountLak computed** | `amountLak = amountPaid × exchangeRate` — ຄຳນວນ server-side, ບໍ່ trust client |

### ສິ່ງທີ່ຕ້ອງລະວັງ

1. **ຢ່າ trust `objectPath` ຈາກ client** — ໃຊ້ path ທີ່ server generate ເທົ່ານັ້ນ
2. **role ຖືກເກັບໃນ `users` table** — ຕ້ອງ re-fetch `/me` ຫຼັງ role change
3. **Exchange rate ຖືກ snapshot** ຕອນສ້າງ category — ການປ່ຽນ rate ໃນ trip ຈະ **ບໍ່** retroactive
4. **REJECTED trip** — ສາມາດ re-submit ໄດ້; `rejection_note` ຖືກ clear ຕອນ submit ໃໝ່

---

*ຈົບເອກະສານ — Magic Travel Expense Manager System Documentation v1.0*
