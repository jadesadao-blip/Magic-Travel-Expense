---
name: Trip participant gender/nickName enrichment
description: How to surface gender title + nickname on trip/expense participant rows
---
The `trips.participants` jsonb is a snapshot holding only userName/role/level/etc — NOT gender or nickName. Those live on the users table.

**Rule:** To display gender title (ທ້າວ/ນາງ) + nickname on participant/occupant rows, enrich participants in the GET /trips/:id handler (artifacts/api-server/src/routes/trips.ts) by `inArray` lookup on usersTable keyed by participant.userId, attaching nickName + gender. External guests (userId null) get null and degrade gracefully.

**Why:** GetTripResponse zod (lib/api-zod) strips unknown keys, so the participant object schema must list nickName/gender (nullish) in 4 places kept in lockstep: lib/db TripParticipant type, lib/api-zod GetTripResponse participants, lib/api-client-react TripParticipant interface, lib/api-spec openapi.yaml — then rebuild each lib's dist via tsc (no codegen). 

**How to apply:** Web uses `formatParticipantName()` in artifacts/expense-tracker/src/lib/participantName.ts; mobile has a mirror copy at artifacts/expense-tracker-mobile/utils/participantName.ts (same logic) used by AddExpenseSheet occupant chips AND by both expense-row surfaces ([id].tsx ExpenseRow + summary.tsx). Output "ທ້າວ Name (Nick)"; degrades to plain userName when gender/nickName absent (so existing test mocks without those fields render unchanged). Keep stored expense descriptions / roomOccupant payloads on plain userName, not the formatted label. Initials/avatars also use plain userName.

**Recorder display:** expense.recordedByUser only carries {userId,name,avatarUrl} — NOT gender/nickName. To show the recorder with title+nickname, use `formatRecordedBy(name, userId, participants)` (in the same mobile util) which looks the recorder up among trip.participants (by userId, then name) and degrades to plain name for non-participants. The timeline ExpenseRow takes a `participants` prop; both surfaces source it from `trip?.participants`.

**Gotcha:** mobile resolves @workspace/api-client-react from its DIST; after adding nickName/gender to the src TripParticipant (and CurrentUser firstName/lastName/nickName), rebuild lib/api-client-react + lib/api-zod via `npx tsc -p tsconfig.json` or mobile tsc fails "Property does not exist on type TripParticipant".
