---
name: Object storage authorization
description: How private uploaded objects are authorized for access across storage GET and AI scan/parse routes
---

# Object storage authorization

Private receipt/plan files live in object storage and are exposed two ways. Each
read path needs its OWN authorization because they happen at different lifecycle
stages.

## Two distinct ACL stages

1. **Linked objects** (already attached to a saved expense): `GET /storage/objects/*`
   authorizes by walking `attachment.fileUrl -> expense -> trip.ownerId`
   (`getObjectOwnerId` in `routes/storage.ts`). Non-owners get 403 unless the
   user has an all-trips visibility role (`canSeeAllTrips`).

2. **Fresh uploads** (just uploaded, NOT yet linked to any expense/trip): the
   attachment→expense→trip walk returns null, so it cannot authorize them. The
   AI routes (`POST /ai/scan-receipt`, `POST /ai/parse-plan`) read raw object
   bytes by client-supplied `objectPath`, so they would otherwise let any
   authenticated user extract another user's private file via the AI response.

## Fix: owner-scoped upload paths
Upload paths are minted as `/objects/uploads/<ownerId>/<uuid>`
(`getObjectEntityUploadURL(ownerId)`). `parseUploadOwnerId(path)` extracts the
ownerId segment; the AI routes require it equals the caller's id.

**Why:** a fresh upload has no DB link to attribute ownership, and the path is
the only owner signal available without adding an uploads-tracking table. A
caller can only construct paths containing their own id segment, and a crafted
path with their id + someone else's uuid points to a different (nonexistent)
storage location, so it cannot reach a victim's object.

**How to apply:** any NEW endpoint that reads object bytes by client-supplied
`objectPath` must authorize before reading — use `parseUploadOwnerId` for
fresh uploads, or `getObjectOwnerId` for objects already linked to an expense.
Never pass a client `objectPath` straight to `getObjectEntityFile` behind only
`requireAuth`.
