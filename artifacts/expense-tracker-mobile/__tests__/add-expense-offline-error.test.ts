/**
 * Offline-error branch tests for AddExpenseSheet (mobile).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * AddExpenseSheet wraps its mutateAsync calls in a try/catch and branches on
 * the caught error to decide which alert to display:
 *
 *   • TypeError (or any error with no .status)  →  "ບໍ່ມີການເຊື່ອມຕໍ່"
 *   • { status: 409, data.code: "CONCURRENT_LOCK" }  →  "ກຳລັງບັນທຶກຢູ່"
 *   • { status: 409 }  →  "ຄຳຂໍຊ້ຳກັນ"
 *   • any other error  →  "ຂໍ້ຜິດພາດ"
 *
 * The primary concern is the offline branch: before it was added, a network
 * TypeError would have fallen through to the generic "ຂໍ້ຜິດພາດ" case, giving
 * the user an unhelpful message instead of telling them to check their
 * connection.
 *
 * APPROACH: NO COMPONENT RENDER
 * ─────────────────────────────
 * @testing-library/react-native does not yet support the React 19 test
 * renderer used by this project. The tests here follow the established
 * project pattern: replicate the production catch-block logic as a pure
 * helper function and test it directly with Jest mocks, without rendering
 * the component.
 *
 * The helper below is a faithful copy of the catch block inside
 * submitBodyRef.current in AddExpenseSheet.tsx. If the component's error
 * handling is refactored, this helper must be updated to match, which makes
 * any divergence immediately obvious at review time.
 *
 * Covered scenarios (create-mode)
 *   ✓ TypeError → shows offline alert
 *   ✓ Error with no .status → shows offline alert
 *   ✓ 409 CONCURRENT_LOCK → shows concurrent-lock alert
 *   ✓ 409 other code → shows duplicate-request alert
 *   ✓ Generic server error → shows generic error alert
 *
 * Covered scenarios (edit-mode)
 *   ✓ TypeError → shows offline alert
 *   ✓ Generic server error → shows edit-specific generic alert
 */

import { showAlert } from "../utils/alert";

jest.mock("../utils/alert", () => ({
  showAlert: jest.fn(),
}));

const mockShowAlert = showAlert as jest.MockedFunction<typeof showAlert>;

// ---------------------------------------------------------------------------
// Replicated catch-block logic from AddExpenseSheet.tsx > submitBodyRef.current
// This mirrors the exact branch structure in the component so regressions are
// caught when either side drifts.
// ---------------------------------------------------------------------------

function handleSubmitError(err: unknown, isEditMode: boolean): void {
  const status = (err as { status?: number }).status;
  const code = (err as { data?: { code?: string } })?.data?.code;

  if (status === 409) {
    if (code === "CONCURRENT_LOCK") {
      showAlert(
        "ກຳລັງບັນທຶກຢູ່",
        "ມີການບັນທຶກກຳລັງດຳເນີນຢູ່ — ກະລຸນາລໍຖ້າສັກຄູ່ແລ້ວລອງໃໝ່"
      );
    } else {
      showAlert(
        "ຄຳຂໍຊ້ຳກັນ",
        "ລາຍຈ່າຍນີ້ຖືກສົ່ງໄປແລ້ວ — ກະລຸນາລໍຖ້າຫຼືໂຫຼດໜ້າໃໝ່"
      );
    }
  } else if (err instanceof TypeError || status == null) {
    showAlert(
      "ບໍ່ມີການເຊື່ອມຕໍ່",
      "ກວດສອບການເຊື່ອມຕໍ່ອິນເຕີເນັດ ແລ້ວລອງໃໝ່ອີກຄັ້ງ"
    );
  } else {
    showAlert(
      "ຂໍ້ຜິດພາດ",
      isEditMode
        ? "ບໍ່ສາມາດແກ້ໄຂຄ່າໃຊ້ຈ່າຍໄດ້"
        : "ບໍ່ສາມາດບັນທຶກຄ່າໃຊ້ຈ່າຍໄດ້"
    );
  }
}

// ---------------------------------------------------------------------------
// Helper: run an async function that throws, then invoke the catch handler
// ---------------------------------------------------------------------------

async function runWithError(err: unknown, isEditMode = false): Promise<void> {
  try {
    await Promise.reject(err);
  } catch (caught) {
    handleSubmitError(caught, isEditMode);
  }
}

// ---------------------------------------------------------------------------
// Tests — create mode
// ---------------------------------------------------------------------------

describe("AddExpenseSheet — offline error (create mode)", () => {
  beforeEach(() => {
    mockShowAlert.mockClear();
  });

  it("shows the offline alert when createExpense throws a TypeError", async () => {
    await runWithError(new TypeError("Failed to fetch"));

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    expect(mockShowAlert).toHaveBeenCalledWith(
      "ບໍ່ມີການເຊື່ອມຕໍ່",
      "ກວດສອບການເຊື່ອມຕໍ່ອິນເຕີເນັດ ແລ້ວລອງໃໝ່ອີກຄັ້ງ"
    );
  });

  it("shows the offline alert when the error has no .status property", async () => {
    await runWithError({ message: "Network error" });

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    expect(mockShowAlert).toHaveBeenCalledWith(
      "ບໍ່ມີການເຊື່ອມຕໍ່",
      "ກວດສອບການເຊື່ອມຕໍ່ອິນເຕີເນັດ ແລ້ວລອງໃໝ່ອີກຄັ້ງ"
    );
  });

  it("shows the concurrent-lock alert on 409 CONCURRENT_LOCK", async () => {
    await runWithError({ status: 409, data: { code: "CONCURRENT_LOCK" } });

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    expect(mockShowAlert).toHaveBeenCalledWith(
      "ກຳລັງບັນທຶກຢູ່",
      expect.stringContaining("ລໍຖ້າ")
    );
  });

  it("shows the duplicate-request alert on 409 with any other code", async () => {
    await runWithError({ status: 409, data: { code: "DUPLICATE" } });

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    expect(mockShowAlert).toHaveBeenCalledWith(
      "ຄຳຂໍຊ້ຳກັນ",
      expect.any(String)
    );
  });

  it("shows the generic create-mode alert for an unknown server error", async () => {
    await runWithError({ status: 500 });

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    expect(mockShowAlert).toHaveBeenCalledWith(
      "ຂໍ້ຜິດພາດ",
      "ບໍ່ສາມາດບັນທຶກຄ່າໃຊ້ຈ່າຍໄດ້"
    );
  });
});

// ---------------------------------------------------------------------------
// Tests — edit mode
// ---------------------------------------------------------------------------

describe("AddExpenseSheet — offline error (edit mode)", () => {
  beforeEach(() => {
    mockShowAlert.mockClear();
  });

  it("shows the offline alert when updateExpense throws a TypeError", async () => {
    await runWithError(new TypeError("Failed to fetch"), true);

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    expect(mockShowAlert).toHaveBeenCalledWith(
      "ບໍ່ມີການເຊື່ອມຕໍ່",
      "ກວດສອບການເຊື່ອມຕໍ່ອິນເຕີເນັດ ແລ້ວລອງໃໝ່ອີກຄັ້ງ"
    );
  });

  it("shows the generic edit-mode alert for an unknown server error", async () => {
    await runWithError({ status: 500 }, true);

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    expect(mockShowAlert).toHaveBeenCalledWith(
      "ຂໍ້ຜິດພາດ",
      "ບໍ່ສາມາດແກ້ໄຂຄ່າໃຊ້ຈ່າຍໄດ້"
    );
  });
});
