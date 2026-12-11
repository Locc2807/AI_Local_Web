/** Danh sách dị ứng cần cờ đỏ; `null`/rỗng = không có cờ. `[]` (đã xác nhận không dị ứng) không bật cờ. */
export function allergyRedFlag(allergies: string[] | null | undefined): string[] | null {
  const list = (allergies ?? []).map((a) => a.trim()).filter(Boolean);
  return list.length > 0 ? list : null;
}
