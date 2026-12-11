import { normalizePhone } from '../ai/phone';
import type {
  LifeInsurance,
  ListParams,
  ListResult,
  Patient,
  PatientInput,
  Site,
  Specialization,
} from './types';

export const PATIENTS_STORAGE_KEY = 'medihome_demo_patients';
const LATENCY_MS = 300;

const sleep = (ms = LATENCY_MS) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// ---------- đọc JSON tĩnh (cache theo module) ----------
const jsonCache = new Map<string, Promise<unknown>>();
function loadJson<T>(name: string): Promise<T> {
  let p = jsonCache.get(name);
  if (!p) {
    p = fetch(`/mock/${name}.json`).then((r) => {
      if (!r.ok) throw new Error(`Không tải được dữ liệu mẫu ${name}.json`);
      return r.json();
    });
    // Lỗi không được cache để lần gọi sau thử lại được.
    p.catch(() => jsonCache.delete(name));
    jsonCache.set(name, p);
  }
  return p as Promise<T>;
}

// ---------- localStorage (hồ sơ tạo mới / sửa) ----------
function readLocal(): Patient[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(PATIENTS_STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? (parsed as Patient[]) : [];
  } catch {
    return []; // dữ liệu hỏng / không truy cập được → dùng dữ liệu gốc
  }
}

function writeLocal(rows: Patient[]): void {
  try {
    localStorage.setItem(PATIENTS_STORAGE_KEY, JSON.stringify(rows));
  } catch {
    throw new Error('Không lưu được vào bộ nhớ trình duyệt (localStorage).');
  }
}

/** patients.json gộp với localStorage; localStorage ghi đè theo `code`; hồ sơ mới nhất đứng đầu. */
async function allPatients(): Promise<Patient[]> {
  const base = await loadJson<Patient[]>('patients');
  const map = new Map(base.map((p) => [p.code, p]));
  for (const p of readLocal()) map.set(p.code, p);
  return [...map.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

// ---------- tiện ích ----------
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();

function calcBmi(height: number | null, weight: number | null): number | null {
  if (height == null || weight == null || height <= 0 || weight <= 0) return null;
  return Math.round((weight / (height / 100) ** 2) * 10) / 10;
}

function nextCode(rows: Patient[]): string {
  const max = rows.reduce((m, p) => Math.max(m, Number(p.code.replace(/\D/g, '')) || 0), 0);
  return `HS${String(max + 1).padStart(4, '0')}`;
}

function matchesSearch(p: Patient, q: string): boolean {
  const needle = fold(q.trim());
  if (!needle) return true;
  const digits = q.replace(/\D/g, '');
  return (
    fold(p.full_name).includes(needle) ||
    (digits.length > 0 && (p.phone.includes(digits) || (p.id_number ?? '').includes(digits)))
  );
}

// ---------- API công khai ----------
export async function listPatients(params: ListParams): Promise<ListResult<Patient>> {
  await sleep();
  const { page, pageSize, search, site_code, branch_code, gender, active, has_insurance, has_allergy } =
    params;
  const rows = (await allPatients()).filter(
    (p) =>
      (!search || matchesSearch(p, search)) &&
      (!site_code || p.site_code === site_code) &&
      (!branch_code || p.branch_code === branch_code) &&
      (has_allergy === undefined || Boolean(p.allergies && p.allergies.length > 0) === has_allergy) &&
      (!gender || p.gender === gender) &&
      (active === undefined || p.active === active) &&
      (has_insurance === undefined ||
        Boolean(p.health_insurance_number || p.life_insurance_code) === has_insurance),
  );
  const start = (page - 1) * pageSize;
  return { rows: rows.slice(start, start + pageSize), total: rows.length };
}

export async function getPatient(code: string): Promise<Patient | null> {
  await sleep();
  return (await allPatients()).find((p) => p.code === code) ?? null;
}

export async function createPatient(input: PatientInput): Promise<Patient> {
  await sleep();
  const existing = await allPatients();
  const row: Patient = {
    ...input,
    active: input.active ?? true,
    is_main: input.is_main ?? false,
    bmi: calcBmi(input.height_cm, input.weight_kg),
    code: nextCode(existing),
    created_at: new Date().toISOString(),
  };
  writeLocal([...readLocal(), row]);
  return row;
}

export async function updatePatient(code: string, patch: Partial<Omit<Patient, 'code'>>): Promise<Patient> {
  await sleep();
  const current = (await allPatients()).find((p) => p.code === code);
  if (!current) throw new Error(`Không tìm thấy hồ sơ ${code}`);
  const merged: Patient = { ...current, ...patch, code };
  if ('height_cm' in patch || 'weight_kg' in patch) {
    merged.bmi = calcBmi(merged.height_cm, merged.weight_kg);
  }
  writeLocal([...readLocal().filter((p) => p.code !== code), merged]);
  return merged;
}

/** Hồ sơ cùng SĐT (so sánh sau chuẩn hóa). SĐT không hợp lệ → mảng rỗng. */
export async function findByPhone(phone: string): Promise<Patient[]> {
  await sleep();
  const target = normalizePhone(phone);
  if (!target) return [];
  return (await allPatients()).filter((p) => normalizePhone(p.phone) === target);
}

export async function listSites(): Promise<Site[]> {
  await sleep();
  return loadJson<Site[]>('sites');
}

export async function listSpecializations(): Promise<Specialization[]> {
  await sleep();
  return loadJson<Specialization[]>('specializations');
}

export async function listLifeInsurances(): Promise<LifeInsurance[]> {
  await sleep();
  return loadJson<LifeInsurance[]>('life-insurances');
}

/** Xóa hồ sơ đã tạo/sửa trong localStorage, trở về dữ liệu gốc. */
export function resetDemoData(): void {
  try {
    localStorage.removeItem(PATIENTS_STORAGE_KEY);
  } catch {
    /* bỏ qua */
  }
}
