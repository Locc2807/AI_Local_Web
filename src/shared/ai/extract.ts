import type { ChatCompletionMessageParam } from '@mlc-ai/web-llm';
import type { LifeInsurance, Specialization } from '../api/types';
import { requireEngine } from './engine';
import { normalizePhone } from './phone';
import { EMPTY_INTAKE, INTAKE_JSON_SCHEMA, IntakeZ, type Intake } from './schemas';

export interface ExtractContext {
  insurances: LifeInsurance[];
  specializations: Specialization[];
}

export interface ExtractResult {
  /** Dữ liệu đã qua zod + hậu kiểm Null-First. */
  data: Intake;
  /** Chuỗi JSON thô model trả về (để hiển thị/gỡ lỗi). */
  raw: string;
  /** Những điều đã bị loại bỏ hoặc cần người dùng chú ý. */
  warnings: string[];
  /** Thời gian suy luận (ms). */
  elapsedMs: number;
}

const SYSTEM = `Bạn là trợ lý nhập liệu hồ sơ bệnh nhân cho CSYT tại Việt Nam.
Nhiệm vụ: đọc văn bản và điền vào JSON đúng cấu trúc cho trước.
QUY TẮC BẮT BUỘC:
- Chỉ trích xuất thông tin CÓ TRONG văn bản. Thiếu thì trả null. Không suy đoán. Không chẩn đoán. Không kê đơn.
- Không tự bịa số điện thoại, số CCCD, mã BHYT, ngày sinh.
- phone, id_number, health_insurance_number: chép nguyên các chữ số như trong văn bản.
- date_of_birth: định dạng YYYY-MM-DD, chỉ khi có đủ ngày, tháng, năm; nếu không là null.
- gender: MALE, FEMALE, OTHER; chỉ khi văn bản nói rõ (ví dụ "anh", "chị", "nam", "nữ").
- allergies: null nếu văn bản không nhắc tới dị ứng; [] (mảng rỗng) nếu văn bản nói rõ không dị ứng.
- symptoms, chronic_conditions, current_medications: mảng chuỗi ngắn gọn, null nếu không nhắc.
- height_cm (cm) và weight_kg (kg): số, null nếu không nhắc.
- life_insurance_code và suggested_specialization_code: chỉ chọn mã có trong danh sách bên dưới; không chắc thì null.
Chỉ xuất JSON, không giải thích.`;

function buildMessages(text: string, ctx: ExtractContext, withSchemaHint: boolean): ChatCompletionMessageParam[] {
  const ins = ctx.insurances.map((i) => `${i.code} (${i.name})`).join('; ') || '(trống)';
  const spec = ctx.specializations.map((s) => `${s.code} (${s.name_vi})`).join('; ') || '(trống)';
  const hint = withSchemaHint ? `\nCấu trúc JSON mẫu (mọi giá trị đang là null):\n${JSON.stringify(EMPTY_INTAKE)}` : '';
  return [
    { role: 'system', content: `${SYSTEM}\nMã bảo hiểm: ${ins}\nMã chuyên khoa: ${spec}${hint}` },
    { role: 'user', content: text },
  ];
}

// ---------- chuẩn hóa & hậu kiểm (Null-First) ----------
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
const alnum = (s: string) => fold(s).replace(/[^a-z0-9]/g, '');
const trimOrNull = (v: string | null): string | null => {
  const t = v?.trim();
  return t ? t : null;
};
const cleanList = (v: string[] | null): string[] | null =>
  v === null ? null : v.map((x) => x.trim()).filter(Boolean);

function validDob(v: string | null): string | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(v + 'T00:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return null;
  if (d.getUTCFullYear() < 1900 || d.getTime() > Date.now()) return null;
  return v;
}

/**
 * Hậu kiểm đầu ra của model theo nguyên tắc Null-First. Hàm thuần, không cần model.
 * - Số liên lạc/định danh (SĐT, CCCD, BHYT) không xuất hiện trong văn bản gốc → null (chống bịa).
 * - Mã bảo hiểm/chuyên khoa ngoài danh sách → null.
 * - Chiều cao/cân nặng ngoài ngưỡng hợp lý, ngày sinh sai/tương lai → null.
 */
export function normalizeIntake(
  input: Intake,
  ctx: ExtractContext,
  sourceText: string,
): { data: Intake; warnings: string[] } {
  const warnings: string[] = [];
  const a = { ...input.administrative };
  const c = { ...input.clinical_prescreening };
  const srcDigits = sourceText.replace(/\D/g, '');
  const srcAlnum = alnum(sourceText);

  for (const k of ['full_name', 'address', 'province'] as const) a[k] = trimOrNull(a[k]);

  // SĐT
  a.phone = trimOrNull(a.phone);
  if (a.phone) {
    const digits = a.phone.replace(/\D/g, '');
    if (!digits || !srcDigits.includes(digits)) {
      warnings.push(`Bỏ SĐT "${a.phone}" vì không có trong văn bản gốc.`);
      a.phone = null;
    } else if (!normalizePhone(a.phone)) {
      warnings.push(`SĐT "${a.phone}" chưa đúng định dạng 10 số — cần kiểm tra.`);
    }
  }

  // CCCD
  a.id_number = trimOrNull(a.id_number);
  if (a.id_number) {
    const digits = a.id_number.replace(/\D/g, '');
    if (!digits || !srcDigits.includes(digits)) {
      warnings.push(`Bỏ số CCCD "${a.id_number}" vì không có trong văn bản gốc.`);
      a.id_number = null;
    } else if (!/^\d{12}$/.test(digits)) {
      warnings.push(`Số CCCD "${a.id_number}" không đủ 12 số — cần kiểm tra.`);
    }
  }

  // BHYT
  a.health_insurance_number = trimOrNull(a.health_insurance_number);
  if (a.health_insurance_number) {
    const v = alnum(a.health_insurance_number);
    if (!v || !srcAlnum.includes(v)) {
      warnings.push(`Bỏ mã BHYT "${a.health_insurance_number}" vì không có trong văn bản gốc.`);
      a.health_insurance_number = null;
    } else if (!/^[a-z0-9]{10,15}$/.test(v)) {
      warnings.push(`Mã BHYT "${a.health_insurance_number}" có độ dài lạ — cần kiểm tra.`);
    }
  }

  // Ngày sinh
  const dob = validDob(trimOrNull(a.date_of_birth));
  if (a.date_of_birth && !dob) warnings.push(`Bỏ ngày sinh "${a.date_of_birth}" vì không hợp lệ.`);
  a.date_of_birth = dob;

  // Mã danh mục
  a.life_insurance_code = trimOrNull(a.life_insurance_code);
  if (a.life_insurance_code && !ctx.insurances.some((i) => i.code === a.life_insurance_code)) {
    warnings.push(`Bỏ mã bảo hiểm "${a.life_insurance_code}" vì không có trong danh mục.`);
    a.life_insurance_code = null;
  }
  c.suggested_specialization_code = trimOrNull(c.suggested_specialization_code);
  if (c.suggested_specialization_code && !ctx.specializations.some((s) => s.code === c.suggested_specialization_code)) {
    warnings.push(`Bỏ mã chuyên khoa "${c.suggested_specialization_code}" vì không có trong danh mục.`);
    c.suggested_specialization_code = null;
  }

  // Lâm sàng
  c.chief_complaint = trimOrNull(c.chief_complaint);
  c.symptom_duration = trimOrNull(c.symptom_duration);
  c.symptoms = cleanList(c.symptoms);
  c.allergies = cleanList(c.allergies);
  c.chronic_conditions = cleanList(c.chronic_conditions);
  c.current_medications = cleanList(c.current_medications);
  if (c.height_cm !== null && !(c.height_cm >= 30 && c.height_cm <= 250)) {
    warnings.push(`Bỏ chiều cao ${c.height_cm} cm vì ngoài ngưỡng hợp lý.`);
    c.height_cm = null;
  }
  if (c.weight_kg !== null && !(c.weight_kg >= 1 && c.weight_kg <= 300)) {
    warnings.push(`Bỏ cân nặng ${c.weight_kg} kg vì ngoài ngưỡng hợp lý.`);
    c.weight_kg = null;
  }

  return { data: { administrative: a, clinical_prescreening: c }, warnings };
}

/** Trích JSON từ chuỗi model trả về (chịu được rào ```json …```). */
function parseJson(raw: string): unknown {
  const t = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  return JSON.parse(t);
}

/**
 * Bóc tách văn bản thành JSON 2 luồng bằng model 1.5B chạy cục bộ.
 * Lần 1 ép schema (XGrammar); nếu lỗi/không hợp lệ, lần 2 dùng json_object + zod. Hết 2 lần thì ném lỗi.
 */
export async function extractIntake(text: string, ctx: ExtractContext): Promise<ExtractResult> {
  const source = text.trim();
  if (!source) throw new Error('Chưa có văn bản để bóc tách.');
  const engine = requireEngine('extract');
  const started = performance.now();
  const failures: string[] = [];
  const modeName = ['ép schema', 'json_object'];

  for (let attempt = 0; attempt < 2; attempt++) {
    let raw = '';
    try {
      await engine.resetChat();
      const res = await engine.chat.completions.create({
        messages: buildMessages(source, ctx, attempt > 0),
        temperature: 0,
        max_tokens: 900,
        response_format:
          attempt === 0
            ? { type: 'json_object', schema: JSON.stringify(INTAKE_JSON_SCHEMA) }
            : { type: 'json_object' },
      });
      raw = res.choices[0]?.message?.content ?? '';
      const parsed = IntakeZ.safeParse(parseJson(raw));
      if (!parsed.success) {
        const issues = parsed.error.issues
          .slice(0, 3)
          .map((i) => `${i.path.join('.')}: ${i.message}`)
          .join('; ');
        failures.push(`Lần ${attempt + 1} (${modeName[attempt]}): sai cấu trúc — ${issues}. Model trả: ${raw.slice(0, 200)}`);
        continue;
      }
      const { data, warnings } = normalizeIntake(parsed.data, ctx, source);
      return { data, raw, warnings, elapsedMs: Math.round(performance.now() - started) };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      failures.push(`Lần ${attempt + 1} (${modeName[attempt]}): ${msg}${raw ? ` — Model trả: ${raw.slice(0, 200)}` : ''}`);
      console.error(`[AI extract] lần ${attempt + 1} thất bại`, e);
    }
  }
  throw new Error(`AI không trả về dữ liệu hợp lệ. ${failures.join(' | ')}`);
}
