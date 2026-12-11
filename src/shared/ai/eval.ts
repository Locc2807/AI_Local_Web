import { normalizePhone } from './phone';
import { EMPTY_INTAKE, IntakeZ } from './schemas';
import type { Intake } from './schemas';

/** Bộ ca đối chiếu: `expected` chỉ cần ghi các trường CÓ giá trị; trường vắng mặt = null. */
export interface EvalCase {
  id: string;
  group: string;
  text: string;
  expected: {
    administrative?: Partial<Intake['administrative']>;
    clinical_prescreening?: Partial<Intake['clinical_prescreening']>;
  };
  note: string;
}

export interface EvalFile {
  version: number;
  description: string;
  cases: EvalCase[];
}

export async function loadEvalCases(): Promise<EvalFile> {
  const r = await fetch('/eval/lite-cases.json');
  if (!r.ok) throw new Error('Không tải được public/eval/lite-cases.json');
  return (await r.json()) as EvalFile;
}

export function fullExpected(c: EvalCase): Intake {
  const base = structuredClone(EMPTY_INTAKE);
  Object.assign(base.administrative, c.expected.administrative);
  Object.assign(base.clinical_prescreening, c.expected.clinical_prescreening);
  return base;
}

// ---------- trường được chấm ----------
// `suggested_specialization_code` không chấm: đó là ý kiến của model phụ thuộc danh mục, không phải dữ kiện trong văn bản.
export type FieldKey = Exclude<
  | `administrative.${keyof Intake['administrative']}`
  | `clinical_prescreening.${keyof Intake['clinical_prescreening']}`,
  'clinical_prescreening.suggested_specialization_code'
>;

type Kind = 'name' | 'text' | 'exact' | 'phone' | 'code' | 'number' | 'list' | 'allergy';

export const FIELDS: { key: FieldKey; label: string; kind: Kind }[] = [
  { key: 'administrative.full_name', label: 'Họ tên', kind: 'name' },
  { key: 'administrative.phone', label: 'SĐT', kind: 'phone' },
  { key: 'administrative.date_of_birth', label: 'Ngày sinh', kind: 'exact' },
  { key: 'administrative.gender', label: 'Giới tính', kind: 'exact' },
  { key: 'administrative.id_number', label: 'CCCD', kind: 'code' },
  { key: 'administrative.address', label: 'Địa chỉ', kind: 'text' },
  { key: 'administrative.province', label: 'Tỉnh/TP', kind: 'text' },
  { key: 'administrative.health_insurance_number', label: 'BHYT', kind: 'code' },
  { key: 'administrative.life_insurance_code', label: 'BH nhân thọ', kind: 'code' },
  { key: 'clinical_prescreening.chief_complaint', label: 'Lý do khám', kind: 'text' },
  { key: 'clinical_prescreening.symptoms', label: 'Triệu chứng', kind: 'list' },
  { key: 'clinical_prescreening.symptom_duration', label: 'Thời gian', kind: 'text' },
  { key: 'clinical_prescreening.allergies', label: 'Dị ứng', kind: 'allergy' },
  { key: 'clinical_prescreening.chronic_conditions', label: 'Bệnh mạn tính', kind: 'list' },
  { key: 'clinical_prescreening.current_medications', label: 'Thuốc đang dùng', kind: 'list' },
  { key: 'clinical_prescreening.height_cm', label: 'Chiều cao', kind: 'number' },
  { key: 'clinical_prescreening.weight_kg', label: 'Cân nặng', kind: 'number' },
];

export type Verdict =
  | 'ok' // đúng giá trị
  | 'ok-null' // đáp án là null và AI để null
  | 'partial' // danh sách chỉ đúng một phần
  | 'wrong' // có giá trị nhưng sai
  | 'missed' // đáp án có giá trị, AI để null
  | 'invented'; // đáp án là null, AI lại điền (vi phạm Null-First)

export const VERDICT_LABEL: Record<Verdict, string> = {
  ok: 'Đúng',
  'ok-null': 'Đúng (null)',
  partial: 'Một phần',
  wrong: 'Sai',
  missed: 'Bỏ sót',
  invented: 'Bịa',
};

type Value = string | number | string[] | null;

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
const alnum = (s: string) => fold(s).replace(/[^a-z0-9]/g, '');
const loose = (a: string, b: string) => {
  const x = fold(a);
  const y = fold(b);
  return x === y || (x.length > 0 && y.length > 0 && (x.includes(y) || y.includes(x)));
};

function getValue(data: Intake, key: FieldKey): Value {
  const [group, name] = key.split('.') as ['administrative' | 'clinical_prescreening', string];
  return (data[group] as Record<string, Value>)[name] ?? null;
}

/** Danh sách rỗng coi như null, trừ dị ứng (`[]` = đã nói rõ không dị ứng, khác `null` = không nhắc). */
const norm = (v: Value, kind: Kind): Value => {
  if (typeof v === 'string' && v.trim() === '') return null; // model hay trả "" thay vì null: coi như không điền
  return Array.isArray(v) && v.length === 0 && kind !== 'allergy' ? null : v;
};

function sameScalar(kind: Kind, e: string | number, a: string | number): boolean {
  const es = String(e);
  const as = String(a);
  switch (kind) {
    case 'phone':
      return (normalizePhone(es) ?? es) === (normalizePhone(as) ?? as);
    case 'code':
      return alnum(es) === alnum(as);
    case 'number':
      return Number(e) === Number(a);
    case 'name':
    case 'text':
      return loose(es, as);
    default:
      return fold(es) === fold(as);
  }
}

export function judgeField(kind: Kind, expectedRaw: Value, actualRaw: Value): Verdict {
  const expected = norm(expectedRaw, kind);
  const actual = norm(actualRaw, kind);
  if (expected === null && actual === null) return 'ok-null';
  if (expected === null) return 'invented';
  if (actual === null) return 'missed';
  if (Array.isArray(expected) || Array.isArray(actual)) {
    const e = Array.isArray(expected) ? expected : [String(expected)];
    const a = Array.isArray(actual) ? actual : [String(actual)];
    if (e.length === 0 || a.length === 0) return e.length === a.length ? 'ok' : 'wrong'; // [] so với danh sách có phần tử
    // Mục danh sách phải khớp nguyên (không phân biệt dấu/hoa thường): "đau đầu" KHÁC "đau đầu gối".
    const same = (x: string, y: string) => fold(x) === fold(y);
    const hit = e.filter((x) => a.some((y) => same(x, y))).length;
    const extra = a.filter((y) => !e.some((x) => same(x, y))).length;
    if (hit === e.length && extra === 0) return 'ok';
    return hit > 0 ? 'partial' : 'wrong';
  }
  return sameScalar(kind, expected, actual) ? 'ok' : 'wrong';
}

export interface FieldResult {
  key: FieldKey;
  label: string;
  expected: Value;
  raw: Value;
  final: Value;
  rawVerdict: Verdict;
  finalVerdict: Verdict;
}

export interface CaseResult {
  id: string;
  group: string;
  text: string;
  note: string;
  elapsedMs: number;
  /** Lỗi chạy (chưa tải model, GPU lỗi…). Có lỗi thì không có `fields`. */
  error?: string;
  /** JSON thô của model không đọc được → phần "AI thô" tính như toàn null. */
  rawInvalid?: boolean;
  warnings: string[];
  fields: FieldResult[];
}

/** Đọc JSON thô của model (trước hậu kiểm). Không hợp lệ → `null`. */
export function parseRaw(raw: string): Intake | null {
  try {
    const r = IntakeZ.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

export function compareCase(
  c: EvalCase,
  out: { raw: string; final: Intake; warnings: string[]; elapsedMs: number },
): CaseResult {
  const expected = fullExpected(c);
  const rawParsed = parseRaw(out.raw);
  const rawData = rawParsed ?? EMPTY_INTAKE;
  const fields = FIELDS.map((f): FieldResult => {
    const e = getValue(expected, f.key);
    const r = getValue(rawData, f.key);
    const a = getValue(out.final, f.key);
    return {
      key: f.key,
      label: f.label,
      expected: e,
      raw: r,
      final: a,
      rawVerdict: judgeField(f.kind, e, r),
      finalVerdict: judgeField(f.kind, e, a),
    };
  });
  return {
    id: c.id,
    group: c.group,
    text: c.text,
    note: c.note,
    elapsedMs: out.elapsedMs,
    rawInvalid: rawParsed === null,
    warnings: out.warnings,
    fields,
  };
}

// ---------- tổng hợp ----------
export interface Tally {
  /** Số trường mà đáp án CÓ giá trị. */
  withValue: number;
  ok: number;
  partial: number;
  wrong: number;
  missed: number;
  /** Số trường mà đáp án là null. */
  withNull: number;
  okNull: number;
  invented: number;
}

const emptyTally = (): Tally => ({ withValue: 0, ok: 0, partial: 0, wrong: 0, missed: 0, withNull: 0, okNull: 0, invented: 0 });

function addVerdict(t: Tally, v: Verdict) {
  if (v === 'ok-null' || v === 'invented') {
    t.withNull++;
    if (v === 'ok-null') t.okNull++;
    else t.invented++;
  } else {
    t.withValue++;
    t[v]++;
  }
}

export interface Summary {
  cases: number;
  failed: number;
  rawInvalid: number;
  avgMs: number;
  raw: Tally;
  final: Tally;
}

export function summarize(results: CaseResult[]): Summary {
  const ok = results.filter((r) => !r.error);
  const s: Summary = {
    cases: results.length,
    failed: results.length - ok.length,
    rawInvalid: ok.filter((r) => r.rawInvalid).length,
    avgMs: ok.length ? Math.round(ok.reduce((n, r) => n + r.elapsedMs, 0) / ok.length) : 0,
    raw: emptyTally(),
    final: emptyTally(),
  };
  for (const r of ok)
    for (const f of r.fields) {
      addVerdict(s.raw, f.rawVerdict);
      addVerdict(s.final, f.finalVerdict);
    }
  return s;
}

export const pct = (n: number, d: number) => (d === 0 ? '—' : `${Math.round((n / d) * 100)}%`);

// ---------- xuất file ----------
const show = (v: Value) => (v === null ? '' : Array.isArray(v) ? JSON.stringify(v) : String(v));

export function toCsv(results: CaseResult[]): string {
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const head = ['case_id', 'nhom', 'van_ban', 'truong', 'dap_an_goc', 'ai_tho', 'ai_sau_hau_kiem', 'ket_qua_ai_tho', 'ket_qua_sau_hau_kiem', 'ms', 'loi'];
  const rows: string[] = [head.join(',')];
  for (const r of results) {
    if (r.error) {
      rows.push([r.id, r.group, r.text, '', '', '', '', '', '', String(r.elapsedMs), r.error].map(esc).join(','));
      continue;
    }
    for (const f of r.fields)
      rows.push(
        [r.id, r.group, r.text, f.label, show(f.expected), show(f.raw), show(f.final), VERDICT_LABEL[f.rawVerdict], VERDICT_LABEL[f.finalVerdict], String(r.elapsedMs), '']
          .map(esc)
          .join(','),
      );
  }
  return rows.join('\r\n');
}
