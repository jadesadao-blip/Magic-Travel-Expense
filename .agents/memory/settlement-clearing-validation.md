---
name: Settlement clearing validation
description: Rules and parity constraints for the Finance APPROVED->CLEARED settlement step
---

When Finance clears a trip settlement (APPROVED->CLEARED), payment metadata is
validated server-side BEFORE the status mutation and the same figures are reused
for the settlement insert.

Rules:
- paymentMethod always required; exactly one of CASH / BANK_TRANSFER / SALARY_DEDUCTION.
- BANK_TRANSFER requires bankReference; SALARY_DEDUCTION requires paymentNote.
- If settlement amount != 0: bankReference OR paymentNote required.
- If settlement amount == 0: both optional.

**Why:** Earlier code persisted `paymentMethod?.trim() || "OTHER"`, which both
re-introduced a non-spec enum value and masked missing-method bugs. The enum was
removed from openapi.yaml + both generated client/zod libs.

**How to apply:** Treat the server as the source of truth (client dialog mirrors
the rules only for UX). When persisting the settlement, reuse the already-validated
paymentMethod (non-null assert), never a `|| "OTHER"`-style fallback — a fallback
default silently defeats the required-field validation. The settlement insert is a
no-op in the trip-status test mock, so coverage lives in the validation tests, not
in an insert-value assertion.
