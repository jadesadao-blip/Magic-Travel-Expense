import { test, expect, type Page } from "@playwright/test";
import { signInAs } from "./session";

/**
 * E2E coverage for the budget file upload and parse-plan polling flow in
 * CreateTripModal: file upload → 202 jobId → polling → COMPLETED / FAILED.
 *
 * Why this suite uses route mocks rather than hitting real endpoints:
 *   1. The parse-plan flow calls Gemini, which is slow, non-deterministic, and
 *      costs real money per test run.
 *   2. We need full control over the job-status sequence (PENDING → PROCESSING
 *      → COMPLETED/FAILED) to exercise every UI branch.
 *   3. The actual network path (request-url → PUT → parse-plan → poll) is
 *      already covered by the api-server integration tests; the goal here is to
 *      guard the *UI state machine* in CreateTripModal.
 *
 * Auth uses the backend-ticket path (signInAs) for the same reason as every
 * other suite: Clerk's front-end password flow returns `needs_client_trust` in
 * a headless browser and cannot complete in CI.
 */

const EMPLOYEE_EMAIL = "magic.employee@example.com";

// A minimal valid 1 × 1 PNG used as the mock "budget" file.
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

const FAKE_JOB_ID = 9991;

/**
 * Wire up the three mocks that every upload-flow test needs:
 *   1. POST /api/storage/uploads/request-url → fake { uploadURL, objectPath }
 *   2. PUT  /fake-gcs-upload                 → 200 OK (simulates GCS)
 *   3. POST /api/ai/parse-plan               → 202 { jobId, status: PENDING }
 *   4. GET  /api/ai/jobs/:jobId              → sequential responses from `pollSequence`
 *
 * `pollSequence` controls exactly what the polling hook receives on each call.
 * The last entry is reused for any calls beyond the array length.
 */
async function setupUploadMocks(
  page: Page,
  pollSequence: object[],
): Promise<void> {
  let pollCount = 0;

  await page.route("**/api/storage/uploads/request-url", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        uploadURL: "/fake-gcs-upload",
        objectPath: "/objects/uploads/test-user/fake-budget.pdf",
      }),
    }),
  );

  await page.route("**/fake-gcs-upload", (route) =>
    route.fulfill({ status: 200, body: "" }),
  );

  await page.route("**/api/ai/parse-plan", (route) =>
    route.fulfill({
      status: 202,
      contentType: "application/json",
      body: JSON.stringify({ jobId: FAKE_JOB_ID, status: "PENDING" }),
    }),
  );

  await page.route(`**/api/ai/jobs/${FAKE_JOB_ID}`, (route) => {
    const idx = Math.min(pollCount, pollSequence.length - 1);
    pollCount++;
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(pollSequence[idx]),
    });
  });
}

/**
 * Navigate to the dashboard, open CreateTripModal, and advance to the Upload
 * step so the file input is visible. Returns the dialog locator.
 */
async function openUploadStep(page: Page) {
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await page.waitForURL("**/dashboard", { timeout: 20_000 });

  await expect(page.getByTestId("btn-new-trip")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("btn-new-trip").click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible({ timeout: 10_000 });

  await page.getByRole("button", { name: /ອັບໂຫຼດໄຟລ໌/ }).click();
  await expect(dialog).toContainText("ອັບໂຫຼດໄຟລ໌");

  return dialog;
}

// ---------------------------------------------------------------------------
// Test 1: PENDING → PROCESSING badge transitions appear
// ---------------------------------------------------------------------------
test("shows PENDING then PROCESSING status badges while the job is in-progress", async ({
  page,
}) => {
  await signInAs(page, EMPLOYEE_EMAIL);

  // Poll sequence: PENDING on first call, PROCESSING on all subsequent calls
  // so the test can observe both states before the modal auto-closes.
  await setupUploadMocks(page, [
    {
      jobId: FAKE_JOB_ID,
      type: "parse-plan",
      tripId: null,
      status: "PENDING",
      result: null,
      errorMsg: null,
      startedAt: null,
      completedAt: null,
      createdAt: new Date().toISOString(),
    },
    {
      jobId: FAKE_JOB_ID,
      type: "parse-plan",
      tripId: null,
      status: "PROCESSING",
      result: null,
      errorMsg: null,
      startedAt: new Date().toISOString(),
      completedAt: null,
      createdAt: new Date().toISOString(),
    },
  ]);

  const dialog = await openUploadStep(page);

  // Trigger the upload flow by providing a file to the hidden input.
  await page.locator('[role="dialog"] input[type="file"]').setInputFiles({
    name: "budget.pdf",
    mimeType: "application/pdf",
    buffer: PNG_1X1,
  });

  // PENDING badge: pollingStatus defaults to "PENDING" immediately when jobId
  // is set (jobData is undefined until the first poll resolves), so this badge
  // appears without waiting for a network round-trip.
  // Both JobProgressDisplay (inside the button) and JobStatusBadge (below it)
  // show the same label text; .first() picks either — what matters is that at
  // least one is visible.
  await expect(dialog.getByText("ກຳລັງລໍຖ້າ...").first()).toBeVisible({ timeout: 10_000 });

  // PROCESSING badge: appears after the second poll response arrives.
  await expect(dialog.getByText("ກຳລັງວິເຄາະໄຟລ໌...").first()).toBeVisible({ timeout: 15_000 });

  // The upload button must be disabled while processing is in progress
  // (its `disabled` prop is tied to the `uploading` state).
  const uploadBtn = dialog.locator("button.border-dashed");
  await expect(uploadBtn).toBeDisabled({ timeout: 5_000 });
});

// ---------------------------------------------------------------------------
// Test 2: COMPLETED → redirect to /trips/new with categories pre-filled
// ---------------------------------------------------------------------------
test("on COMPLETED navigates to /trips/new and pre-fills the form from parsed categories", async ({
  page,
}) => {
  await signInAs(page, EMPLOYEE_EMAIL);

  const SUGGESTED_NAME = `AI Plan ${Date.now()}`;

  await setupUploadMocks(page, [
    {
      jobId: FAKE_JOB_ID,
      type: "parse-plan",
      tripId: null,
      status: "COMPLETED",
      result: {
        suggestedName: SUGGESTED_NAME,
        baseCurrency: "LAK",
        categories: [
          { categoryName: "ອາຫານ", allocatedAmount: 3_000_000 },
          { categoryName: "ທີ່ພັກ", allocatedAmount: 5_000_000 },
        ],
      },
      errorMsg: null,
      startedAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    },
  ]);

  await openUploadStep(page);

  await page.locator('[role="dialog"] input[type="file"]').setInputFiles({
    name: "budget.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: PNG_1X1,
  });

  // The modal should close and the app should navigate to /trips/new once the
  // COMPLETED status is received.
  await page.waitForURL("**/trips/new", { timeout: 20_000 });

  // The prefill banner confirms the data came from a file upload.
  await expect(page.getByText("ດຶງຂໍ້ມູນຈາກໄຟລ໌ສຳເລັດ")).toBeVisible({ timeout: 15_000 });

  // The trip name field should be pre-populated from suggestedName.
  await expect(
    page.getByPlaceholder("ເຊັ່ນ: ໄປວຽກຫຼວງພະບາງ"),
  ).toHaveValue(SUGGESTED_NAME, { timeout: 10_000 });

  // Confirm sessionStorage was populated with the parsed categories.
  // This verifies the modal correctly serialised the AI result before
  // navigating — the new-trip form reads it from there.
  const prefillJson = await page.evaluate(() =>
    sessionStorage.getItem("trip_prefill"),
  );
  expect(prefillJson).not.toBeNull();
  const prefill = JSON.parse(prefillJson!);
  expect(prefill.source).toBe("upload");
  expect(Array.isArray(prefill.categories) && prefill.categories.length).toBe(2);
});

// ---------------------------------------------------------------------------
// Test 3: FAILED → error message shown inside the modal
// ---------------------------------------------------------------------------
test("on FAILED shows the parse-error alert inside the upload step", async ({
  page,
}) => {
  await signInAs(page, EMPLOYEE_EMAIL);

  await setupUploadMocks(page, [
    {
      jobId: FAKE_JOB_ID,
      type: "parse-plan",
      tripId: null,
      status: "FAILED",
      result: null,
      errorMsg: "Unsupported file format",
      startedAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    },
  ]);

  const dialog = await openUploadStep(page);

  await page.locator('[role="dialog"] input[type="file"]').setInputFiles({
    name: "bad-file.pdf",
    mimeType: "application/pdf",
    buffer: PNG_1X1,
  });

  // The error alert inside the dialog must become visible.
  await expect(
    dialog.getByText(/ບໍ່ສາມາດອ່ານໄຟລ໌/),
  ).toBeVisible({ timeout: 15_000 });

  // The modal must NOT navigate away — the user stays on the upload step.
  expect(page.url()).not.toContain("/trips/new");

  // The "enter manually" fallback button must be re-enabled after the failure.
  const manualBtn = dialog.getByRole("button", { name: /ປ້ອນຂໍ້ມູນດ້ວຍຕົນເອງ/ });
  await expect(manualBtn).toBeEnabled({ timeout: 5_000 });
});

// ---------------------------------------------------------------------------
// Test 4: request-upload-url failure → error shown without leaving the modal
// ---------------------------------------------------------------------------
test("shows error alert when the initial upload request fails", async ({
  page,
}) => {
  await signInAs(page, EMPLOYEE_EMAIL);

  // Make the very first API call fail — the upload should short-circuit.
  await page.route("**/api/storage/uploads/request-url", (route) =>
    route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({ error: "Storage unavailable" }),
    }),
  );

  const dialog = await openUploadStep(page);

  await page.locator('[role="dialog"] input[type="file"]').setInputFiles({
    name: "budget.pdf",
    mimeType: "application/pdf",
    buffer: PNG_1X1,
  });

  // The parse-failed alert must appear inside the dialog.
  await expect(
    dialog.getByText(/ບໍ່ສາມາດອ່ານໄຟລ໌/),
  ).toBeVisible({ timeout: 15_000 });

  // The user is still on the upload step — no navigation happened.
  expect(page.url()).not.toContain("/trips/new");

  // The "enter manually" fallback is available so the user is not stuck.
  const manualBtn = dialog.getByRole("button", { name: /ປ້ອນຂໍ້ມູນດ້ວຍຕົນເອງ/ });
  await expect(manualBtn).toBeEnabled({ timeout: 5_000 });
});
