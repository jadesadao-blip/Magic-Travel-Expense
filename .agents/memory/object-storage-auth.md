---
name: object storage route auth
description: The Replit object-storage scaffold leaves its HTTP routes unauthenticated by default; private uploads are world-readable until you add auth + ACL.
---

# Object storage routes are default-open

The object-storage blueprint scaffolds these routes with NO authentication:
- `POST /storage/uploads/request-url` — mints presigned upload URLs to private storage.
- `GET /storage/objects/*` — serves objects from PRIVATE_OBJECT_DIR; the ACL check is shipped **commented out** (it references replit-auth's `req.isAuthenticated()`/`req.user`, not Clerk).
- `GET /storage/public-objects/*` — intentionally public; leave as-is.

**Why:** Anyone who knows (or guesses) an object path could read private receipts, and any anonymous caller could mint upload URLs (cost/abuse). The commented-out example assumes replit-auth, so it silently does nothing in a Clerk app.

**How to apply:** When a project uses object storage for private user content, add `requireAuth` to both the upload and the object-serving routes. For per-object authorization, map the requested object path back to its owner — e.g. `attachment.fileUrl` (stored as `/objects/{id}`, matching the served path) → expense → trip → `ownerId` — and allow only the owner or a role with all-data visibility. Run the ACL check **before** fetching the object so non-owners get a uniform 403 and cannot enumerate which objects exist. The in-modal upload preview should use a local `URL.createObjectURL` blob (not the storage route), so adding the ACL does not break the scan/upload UX.
