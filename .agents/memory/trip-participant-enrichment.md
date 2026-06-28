---
name: Trip participant gender/nickName enrichment
description: How to surface gender title + nickname on trip/expense participant rows
---
The `trips.participants` jsonb is a snapshot holding only userName/role/level/etc — NOT gender or nickName. Those live on the users table.

**Rule:** To display gender title (ທ້າວ/ນາງ) + nickname on participant/occupant rows, enrich participants in the GET /trips/:id handler (artifacts/api-server/src/routes/trips.ts) by `inArray` lookup on usersTable keyed by participant.userId, attaching nickName + gender. External guests (userId null) get null and degrade gracefully.

**Why:** GetTripResponse zod (lib/api-zod) strips unknown keys, so the participant object schema must list nickName/gender (nullish) in 4 places kept in lockstep: lib/db TripParticipant type, lib/api-zod GetTripResponse participants, lib/api-client-react TripParticipant interface, lib/api-spec openapi.yaml — then rebuild each lib's dist via tsc (no codegen). 

**How to apply:** Frontend uses `formatParticipantName()` in artifacts/expense-tracker/src/lib/participantName.ts → "ທ້າວ Name (Nick)". It degrades to plain userName when gender/nickName absent (so existing test mocks without those fields render unchanged). Keep stored expense descriptions on plain userName, not the formatted label. Initials/avatars also use plain userName.
