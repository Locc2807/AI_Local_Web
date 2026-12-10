/** Ô trống (null / undefined / chuỗi rỗng) hiển thị dấu "—". */
export function fmtEmpty(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string' && value.trim() === '') return '—';
  return String(value);
}

/** Chiều cao, cân nặng, BMI chỉ hiện khi là số dương; còn lại (null, 0, âm) hiện "—". */
export function fmtBodyMetric(value: number | null | undefined, unit = ''): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '—';
  return unit ? `${value} ${unit}` : String(value);
}
