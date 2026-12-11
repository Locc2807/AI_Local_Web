import type { ChatCompletionMessageParam } from '@mlc-ai/web-llm';
import type { LifeInsurance, Specialization } from '../api/types';
import { getAiSettings } from './ai-settings';
import {
  MODELS,
  gpuLock,
  errorText,
  isGpuLostError,
  loadModel,
  markEngineFailed,
  requireEngine,
  type ModelRole,
} from './engine';
import { normalizePhone } from './phone';
import { EMPTY_INTAKE, INTAKE_JSON_SCHEMA, IntakeZ, type Intake } from './schemas';

export interface ExtractContext {
  insurances: LifeInsurance[];
  specializations: Specialization[];
}

/** standard = model 1.5B; lite = "Chế độ máy yếu" dùng model 0.5B (độ chính xác thấp hơn). */
export type ExtractMode = 'standard' | 'lite';

export const extractRole = (mode: ExtractMode): ModelRole => (mode === 'lite' ? 'ghost' : 'extract');

export interface ExtractResult {
  /** Dữ liệu đã qua zod + hậu kiểm Null-First. */
  data: Intake;
  /** Chuỗi JSON thô model trả về (để hiển thị/gỡ lỗi). */
  raw: string;
  /** Những điều đã bị loại bỏ hoặc cần người dùng chú ý. */
  warnings: string[];
  /** Thời gian suy luận (ms). */
  elapsedMs: number;
  mode: ExtractMode;
  modelLabel: string;
}

const SYSTEM = `Bạn là trợ lý nhập liệu hồ sơ bệnh nhân cho CSYT tại Việt Nam.
Nhiệm vụ: đọc văn bản và điền vào JSON đúng cấu trúc cho trước.
QUY TẮC BẮT BUỘC:
- Chỉ trích xuất thông tin CÓ TRONG văn bản. Thiếu thì trả null. Không suy đoán. Không chẩn đoán. Không kê đơn.
- Tuyệt đối KHÔNG ghi "Unknown", "N/A", "không rõ" hay chuỗi giữ chỗ nào: thiếu thì phải là null.
- Không tự bịa số điện thoại, số CCCD, mã BHYT, ngày sinh. Họ tên chép đúng như văn bản.
- phone, id_number, health_insurance_number: chép nguyên các chữ số như trong văn bản.
- date_of_birth: định dạng YYYY-MM-DD, chỉ khi có đủ ngày, tháng, năm; nếu không là null.
- gender: MALE, FEMALE, OTHER; chỉ khi văn bản nói rõ (ví dụ "anh", "ông", "nam" → MALE; "chị", "cô", "bà", "nữ" → FEMALE); không có thì null.
- allergies: null nếu văn bản không nhắc tới dị ứng; [] (mảng rỗng) nếu văn bản nói rõ không dị ứng.
- symptoms, chronic_conditions, current_medications: mảng chuỗi ngắn gọn, null nếu không nhắc.
- height_cm (cm) và weight_kg (kg): số, null nếu không nhắc.
- life_insurance_code và suggested_specialization_code: chỉ chọn mã có trong danh sách bên dưới; không chắc thì null.
Chỉ xuất JSON, không giải thích.`;

/**
 * Prompt tối giản cho "Chế độ máy yếu". GPU tích hợp (vd. Intel UHD 620) bị mất thiết bị khi xử lý prompt
 * quá dài (đo thực tế: ~100 token chạy được, ~150 token trở lên lỗi), nên không có ví dụ mẫu và không
 * liệt kê mã danh mục; hậu kiểm Null-First (normalizeIntake) lo phần còn lại.
 */
/** Giới hạn độ dài văn bản cho Chế độ máy yếu (đo trên Intel UHD 620: ~55 ký tự chạy ổn, ~290 ký tự mất GPU). */
export const LITE_MAX_CHARS = 100;

const SYSTEM_LITE ='Trích xuất hồ sơ bệnh nhân thành JSON, giữ tiếng Việt. Thiếu thì null. Không đoán.';

/**
 * Chế độ máy yếu: model 0.5B hay bỏ sót số liên lạc/định danh. Bổ sung các trường còn null bằng nhận dạng
 * mẫu số trực tiếp trong văn bản (không suy đoán, không dùng AI); mỗi lần bổ sung đều ghi chú để người dùng biết.
 */
export function supplementFromText(data: Intake, source: string): { data: Intake; notes: string[] } {
  const notes: string[] = [];
  const a = { ...data.administrative };

  if (!a.phone) {
    const m = source.match(/(?<!\d)(?:\+?84|0)(?:[\s.-]?\d){9}(?!\d)/);
    if (m) {
      const phone = m[0].trim();
      if (normalizePhone(phone)) {
        a.phone = phone;
        notes.push(`Điền SĐT "${phone}" bằng nhận dạng mẫu số trong văn bản (không phải AI).`);
      }
    }
  }
  if (!a.id_number) {
    const m = source.replace(/(\d)[\s.-](?=\d)/g, '$1').match(/(?<!\d)\d{12}(?!\d)/);
    if (m && /cccd|cmnd|căn cước|can cuoc|số\s*:?/i.test(source)) {
      a.id_number = m[0];
      notes.push(`Điền số CCCD "${m[0]}" bằng nhận dạng mẫu số trong văn bản (không phải AI).`);
    }
  }
  if (!a.health_insurance_number) {
    const m = source.match(/(?<![A-Za-z0-9])[A-Za-z]{2}\d[A-Za-z0-9]{9,12}(?![A-Za-z0-9])/);
    if (m) {
      a.health_insurance_number = m[0];
      notes.push(`Điền mã BHYT "${m[0]}" bằng nhận dạng mẫu số trong văn bản (không phải AI).`);
    }
  }
  if (!a.date_of_birth) {
    const m = source.match(/sinh(?:\s+ngày)?\s*:?\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/i);
    if (m) {
      const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
      if (validDob(iso)) {
        a.date_of_birth = iso;
        notes.push(`Điền ngày sinh ${m[1]}/${m[2]}/${m[3]} bằng nhận dạng mẫu số trong văn bản (không phải AI).`);
      }
    }
  }
  return { data: { ...data, administrative: a }, notes };
}

function buildMessages(
  text: string,
  ctx: ExtractContext,
  opts: { schemaHint: boolean; lite: boolean },
): ChatCompletionMessageParam[] {
  if (opts.lite) {
    return [
      { role: 'system', content: SYSTEM_LITE },
      { role: 'user', content: text },
    ];
  }
  const ins = ctx.insurances.map((i) => `${i.code} (${i.name})`).join('; ') || '(trống)';
  const spec = ctx.specializations.map((s) => `${s.code} (${s.name_vi})`).join('; ') || '(trống)';
  const hint = opts.schemaHint ? `\nCấu trúc JSON mẫu (mọi giá trị đang là null):\n${JSON.stringify(EMPTY_INTAKE)}` : '';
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

/** Chuỗi giữ chỗ model nhỏ hay tự điền thay vì null. */
const PLACEHOLDER =
  /^(unknown|n\/a|na|none|null|nil|undefined|unspecified|not (specified|mentioned|provided|available)|không( có| rõ| biết| xác định| nhắc( tới)?| đề cập| có thông tin)?|chưa (rõ|có)|—|-+|\.+)$/i;
const NO_ALLERGY_ITEM = /^(không( có)?( dị ứng)?|none|no( allergies)?)$/i;
const SAYS_NO_ALLERGY = /(không|ko|k)\s+(bị\s+|có\s+)?dị\s*ứng|no (known )?allergies/i;

const cleanScalar = (v: string | null): string | null => {
  const t = v?.trim();
  return t && !PLACEHOLDER.test(t) ? t : null;
};
const cleanList = (v: string[] | null): string[] | null => {
  if (v === null) return null;
  return v.map((x) => x.trim()).filter((x) => x && !PLACEHOLDER.test(x));
};

// Dấu hiệu giới tính trong văn bản gốc (dùng ranh giới chữ cái Unicode vì \b không hiểu tiếng Việt).
const cue = (words: string[]) => new RegExp(`(?<![\\p{L}])(${words.join('|')})(?![\\p{L}])`, 'u');
const MALE_CUE = cue(['anh', 'ông', 'chú', 'cậu', 'nam', 'bé trai', 'em trai', 'bác trai']);
const FEMALE_CUE = cue(['chị', 'cô', 'bà', 'nữ', 'bé gái', 'em gái', 'bác gái']);

function validDob(v: string | null): string | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(v + 'T00:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return null;
  if (d.getUTCFullYear() < 1900 || d.getTime() > Date.now()) return null;
  return v;
}

/**
 * Hậu kiểm đầu ra của model theo nguyên tắc Null-First. Hàm thuần, không cần model.
 * - Chuỗi giữ chỗ ("Unknown", "N/A", "không rõ"…) → null.
 * - Số liên lạc/định danh (SĐT, CCCD, BHYT) và họ tên không có trong văn bản gốc → null (chống bịa).
 * - Giới tính chỉ giữ khi văn bản có dấu hiệu rõ ràng và khớp (anh/ông/nam, chị/cô/bà/nữ).
 * - Danh sách rỗng → null (riêng dị ứng: [] chỉ khi văn bản nói rõ không dị ứng); với `groundLists` (chế độ
 *   máy yếu) mỗi mục triệu chứng/bệnh/thuốc/dị ứng phải có trong văn bản gốc.
 * - Mã bảo hiểm/chuyên khoa ngoài danh sách → null.
 * - Chiều cao/cân nặng ngoài ngưỡng hợp lý, ngày sinh sai/tương lai → null.
 */
export function normalizeIntake(
  input: Intake,
  ctx: ExtractContext,
  sourceText: string,
  opts: { groundLists?: boolean } = {},
): { data: Intake; warnings: string[] } {
  const warnings: string[] = [];
  const a = { ...input.administrative };
  const c = { ...input.clinical_prescreening };
  const srcDigits = sourceText.replace(/\D/g, '');
  const srcAlnum = alnum(sourceText);
  const srcFold = fold(sourceText);
  const srcLower = sourceText.normalize('NFC').toLowerCase();

  for (const k of ['address', 'province'] as const) a[k] = cleanScalar(a[k]);

  // Họ tên: phải xuất hiện trong văn bản gốc.
  a.full_name = cleanScalar(a.full_name);
  if (a.full_name && !srcFold.includes(fold(a.full_name))) {
    warnings.push(`Bỏ họ tên "${a.full_name}" vì không có trong văn bản gốc.`);
    a.full_name = null;
  }

  // Giới tính: phải có dấu hiệu rõ trong văn bản và khớp.
  if (a.gender) {
    const male = MALE_CUE.test(srcLower);
    const female = FEMALE_CUE.test(srcLower);
    const supported = a.gender === 'MALE' ? male && !female : a.gender === 'FEMALE' ? female && !male : false;
    if (!supported) {
      warnings.push(`Bỏ giới tính vì văn bản không nói rõ hoặc không khớp (AI trả ${a.gender}).`);
      a.gender = null;
    }
  }

  // SĐT
  a.phone = cleanScalar(a.phone);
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
  a.id_number = cleanScalar(a.id_number);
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
  a.health_insurance_number = cleanScalar(a.health_insurance_number);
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
  const rawDob = cleanScalar(a.date_of_birth);
  const dob = validDob(rawDob);
  if (rawDob && !dob) warnings.push(`Bỏ ngày sinh "${rawDob}" vì không hợp lệ.`);
  a.date_of_birth = dob;

  // Mã danh mục
  a.life_insurance_code = cleanScalar(a.life_insurance_code);
  if (a.life_insurance_code && !ctx.insurances.some((i) => i.code === a.life_insurance_code)) {
    warnings.push(`Bỏ mã bảo hiểm "${a.life_insurance_code}" vì không có trong danh mục.`);
    a.life_insurance_code = null;
  }
  c.suggested_specialization_code = cleanScalar(c.suggested_specialization_code);
  if (c.suggested_specialization_code && !ctx.specializations.some((s) => s.code === c.suggested_specialization_code)) {
    warnings.push(`Bỏ mã chuyên khoa "${c.suggested_specialization_code}" vì không có trong danh mục.`);
    c.suggested_specialization_code = null;
  }

  // Lâm sàng
  c.chief_complaint = cleanScalar(c.chief_complaint);
  c.symptom_duration = cleanScalar(c.symptom_duration);

  // Danh sách: ở chế độ máy yếu mỗi mục phải có trong văn bản gốc (model nhỏ hay dịch sang tiếng Anh/bịa thêm).
  // Danh sách rỗng nghĩa là "không có gì" nên chỉ giữ khi văn bản nói rõ; còn lại là null.
  const list = (items: string[] | null, label: string): string[] | null => {
    const cleaned = cleanList(items);
    if (!cleaned) return null;
    const kept = opts.groundLists
      ? cleaned.filter((x) => {
          const found = srcFold.includes(fold(x));
          if (!found) warnings.push(`Bỏ ${label} "${x}" vì không có trong văn bản gốc.`);
          return found;
        })
      : cleaned;
    return kept.length > 0 ? kept : null;
  };
  c.symptoms = list(c.symptoms, 'triệu chứng');
  c.chronic_conditions = list(c.chronic_conditions, 'bệnh mạn tính');
  c.current_medications = list(c.current_medications, 'thuốc đang dùng');

  // Dị ứng: [] ("không dị ứng") chỉ được giữ khi văn bản thật sự nói vậy; "không có/none" cũng quy về [] hoặc null như thế.
  const saysNone = SAYS_NO_ALLERGY.test(sourceText);
  if (c.allergies && (c.allergies.length === 0 || c.allergies.every((x) => NO_ALLERGY_ITEM.test(x.trim())))) {
    c.allergies = saysNone ? [] : null;
  } else {
    c.allergies = list(c.allergies, 'dị ứng');
  }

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

const gpuLostHint = (mode: ExtractMode) =>
  mode === 'lite'
    ? 'GPU vẫn bị mất thiết bị dù đã dùng model nhỏ. Hãy đóng bớt tab/ứng dụng đang dùng GPU, khởi động lại trình duyệt rồi thử lại, hoặc dùng máy có GPU mạnh hơn.'
    : 'GPU bị mất do thiếu bộ nhớ (thường gặp với GPU tích hợp). Hãy bật "Chế độ máy yếu" ở phần Tùy chọn, nạp model 0.5B rồi thử lại.';

/**
 * Bóc tách văn bản thành JSON 2 luồng bằng model chạy cục bộ.
 * - standard: model 1.5B; lite ("Chế độ máy yếu"): model 0.5B kèm ví dụ mẫu trong prompt.
 * Lần 1 ép schema (XGrammar); nếu lỗi/không hợp lệ, lần 2 dùng json_object + zod. Hết 2 lần thì ném lỗi.
 * Mặc định lấy chế độ từ cài đặt; có thể truyền `mode` để ghi đè.
 */
export async function extractIntake(
  text: string,
  ctx: ExtractContext,
  mode: ExtractMode = getAiSettings().liteMode ? 'lite' : 'standard',
): Promise<ExtractResult> {
  gpuLock.extracting++;
  gpuLock.cancelGhost?.(); // Ghost Text nhường engine cho bóc tách
  try {
    return await runExtract(text, ctx, mode);
  } finally {
    gpuLock.extracting--;
  }
}

async function runExtract(text: string, ctx: ExtractContext, mode: ExtractMode): Promise<ExtractResult> {
  const source = text.trim();
  if (!source) throw new Error('Chưa có văn bản để bóc tách.');
  const role = extractRole(mode);
  let engine = requireEngine(role);
  const started = performance.now();

  // Văn bản dài sẽ làm GPU tích hợp mất thiết bị (prefill quá nặng): hạ cấp, không gọi model.
  if (mode === 'lite' && source.length > LITE_MAX_CHARS) {
    const sup = supplementFromText(structuredClone(EMPTY_INTAKE), source);
    return {
      data: sup.data,
      raw: '',
      warnings: [
        `Văn bản dài ${source.length} ký tự, vượt giới hạn ${LITE_MAX_CHARS} ký tự của Chế độ máy yếu (GPU tích hợp mất thiết bị với prompt dài) nên không dùng AI. Chỉ nhận dạng được các số (SĐT, CCCD, BHYT, ngày sinh); các trường còn lại hãy nhập tay, hoặc rút gọn văn bản, hoặc dùng máy có GPU mạnh hơn.`,
        ...sup.notes,
      ],
      elapsedMs: Math.round(performance.now() - started),
      mode,
      modelLabel: 'chỉ nhận dạng số (không dùng AI)',
    };
  }
  const failures: string[] = [];
  const modeName = ['ép schema', 'json_object'];
  let recovered = false; // chỉ tự nạp lại model sau khi mất GPU đúng 1 lần

  for (let attempt = 0; attempt < 2; attempt++) {
    let raw = '';
    try {
      await engine.resetChat();
      const res = await engine.chat.completions.create({
        messages: buildMessages(source, ctx, { schemaHint: attempt > 0 && mode !== 'lite', lite: mode === 'lite' }),
        temperature: 0,
        max_tokens: 600, // JSON đầy đủ ~200–300 token; chặn model nhỏ nói lan man (≈7 token/giây trên GPU tích hợp)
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
      let { data, warnings } = normalizeIntake(parsed.data, ctx, source, { groundLists: mode === 'lite' });
      if (mode === 'lite') {
        const sup = supplementFromText(data, source);
        data = sup.data;
        warnings = [...warnings, ...sup.notes];
      }
      return {
        data,
        raw,
        warnings,
        elapsedMs: Math.round(performance.now() - started),
        mode,
        modelLabel: MODELS[role].label,
      };
    } catch (e) {
      const msg = errorText(e);
      console.error(`[AI extract] lần ${attempt + 1} thất bại`, e);
      if (isGpuLostError(msg)) {
        // Engine đã hỏng. Gỡ bỏ rồi tự nạp lại từ cache và thử lại đúng 1 lần (GPU tích hợp hay mất thiết bị ở lần đầu).
        const hint = gpuLostHint(mode);
        markEngineFailed(role, hint);
        if (!recovered) {
          recovered = true;
          try {
            await loadModel(role);
            engine = requireEngine(role);
            attempt--; // không tính lần này vào 2 lần thử
            continue;
          } catch (reloadError) {
            throw new Error(`${hint} (Chi tiết: ${errorText(reloadError).slice(0, 160)})`);
          }
        }
        throw new Error(`${hint} (Chi tiết: ${msg.slice(0, 160)})`);
      }
      failures.push(`Lần ${attempt + 1} (${modeName[attempt]}): ${msg}${raw ? ` — Model trả: ${raw.slice(0, 200)}` : ''}`);
    }
  }
  throw new Error(`AI không trả về dữ liệu hợp lệ. ${failures.join(' | ')}`);
}
