/**
 * Chuẩn hóa SĐT Việt Nam về dạng 10 số bắt đầu bằng 0 (+84 / 84 → 0, bỏ ký tự không phải số).
 * Không hợp lệ → null (Null-First: không đoán).
 */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('84') && digits.length === 11) digits = '0' + digits.slice(2);
  return /^0\d{9}$/.test(digits) ? digits : null;
}
