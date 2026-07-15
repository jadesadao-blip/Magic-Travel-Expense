const DIGITS = ["ສູນ", "ໜຶ່ງ", "ສອງ", "ສາມ", "ສີ່", "ຫ້າ", "ຫົກ", "ເຈັດ", "ແປດ", "ເກົ້າ"];
const PLACES = ["", "ສິບ", "ຮ້ອຍ", "ພັນ", "ໝື່ນ", "ແສນ"];

function groupToWords(n: number): string {
  if (n === 0) return "";
  const str = String(n);
  const len = str.length;
  let s = "";
  for (let i = 0; i < len; i++) {
    const d = Number(str[i]);
    const place = len - 1 - i; // 0 = units … 5 = hundred-thousands
    if (d === 0) continue;
    if (place === 1) {
      // tens: 10→ສິບ, 20→ຊາວ, else <d>ສິບ
      s += d === 1 ? "ສິບ" : d === 2 ? "ຊາວ" : DIGITS[d] + "ສິບ";
    } else if (place === 0) {
      const tens = len >= 2 ? Number(str[len - 2]) : 0;
      s += d === 1 && tens >= 1 ? "ເອັດ" : DIGITS[d];
    } else {
      s += DIGITS[d] + PLACES[place];
    }
  }
  return s;
}

/**
 * Converts an integer amount to Lao words (used for the "ຂຽນເປັນຕົວໜັງສື"
 * certification line). Groups by million (ລ້ານ) and applies the Lao special
 * cases for tens (ສິບ/ຊາວ) and the unit "ເອັດ".
 */
export function numberToLaoWords(num: number): string {
  const rounded = Math.round(Math.abs(num));
  if (rounded === 0) return "ສູນ";
  let result = "";
  let n = rounded;
  if (n >= 1_000_000) {
    result = numberToLaoWords(Math.floor(n / 1_000_000)) + "ລ້ານ";
    n = n % 1_000_000;
  }
  result += groupToWords(n);
  return result;
}

/** Lao words for a LAK amount, suffixed with "ກີບຖ້ວນ". */
export function lakInWords(num: number): string {
  return `${numberToLaoWords(num)}ກີບຖ້ວນ`;
}
