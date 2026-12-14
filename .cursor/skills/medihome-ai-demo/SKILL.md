---
name: medihome-ai-demo
description: Quy trình kỹ thuật dựng bản Demo AI Local cho 365 Medihome v3 (Vite + React + antd + TanStack). Dùng khi làm Mock API (public/mock, localStorage), ép JSON Schema 2 luồng (administrative / clinical_prescreening) bằng WebLLM, OCR CCCD/BHYT tiếng Việt bằng Tesseract.js, check trùng SĐT, cờ đỏ dị ứng, hoặc Ghost Text (debounce + phím Tab) ở /patients và /ai-settings.
---

# Skill: medihome-ai-demo

Đọc trước: `CLAUDE.md` (quy tắc bất biến), `SPEC.md` (đặc tả + Task 0–3), `NGHIEP-VU.md` §4.2 & §7 (nghiệp vụ, luật giao diện).
Luôn: **lập kế hoạch → chờ đồng ý → code → tự kiểm tra → báo cáo**. AI Null-First, Human-in-the-loop, không backend, không API AI đám mây.

Cài đặt (Task 2): `npm i @mlc-ai/web-llm tesseract.js zod`.

---

## 1. Mock API (Task 1)

**Bước 1 — JSON tĩnh** `public/mock/{patients,life-insurances,specializations,sites}.json` (dữ liệu hư cấu, xem `SPEC.md` §4.1). Bắt buộc có: SĐT trùng nhau ở 2–3 hồ sơ, hồ sơ có dị ứng, hồ sơ chỉ số cơ thể `0`/`null`/âm, hồ sơ ngừng hoạt động.

**Bước 2 — `src/shared/api/mock-patients.ts`:**

```ts
const LS_KEY = 'medihome_demo_patients';
const sleep = (ms = 300) => new Promise((r) => setTimeout(r, ms));

const cache = new Map<string, Promise<unknown>>();
function loadJson<T>(name: string): Promise<T> {
  if (!cache.has(name)) {
    cache.set(name, fetch(`/mock/${name}.json`).then((r) => {
      if (!r.ok) throw new Error(`Không tải được ${name}.json`);
      return r.json();
    }));
  }
  return cache.get(name) as Promise<T>;
}

const readLocal = (): Patient[] => {
  try { return JSON.parse(localStorage.getItem(LS_KEY) ?? '[]'); } catch { return []; }
};
const writeLocal = (rows: Patient[]) => localStorage.setItem(LS_KEY, JSON.stringify(rows));

// gộp: localStorage ghi đè theo code
async function allPatients(): Promise<Patient[]> {
  const base = await loadJson<Patient[]>('patients');
  const map = new Map(base.map((p) => [p.code, p]));
  readLocal().forEach((p) => map.set(p.code, p));
  return [...map.values()];
}

export async function listPatients(q: ListParams) {
  await sleep();                       // độ trễ giả lập 300ms
  let rows = await allPatients();
  // lọc search (không dấu, lowercase), site, gender, active, hasInsurance…
  const total = rows.length;           // total SAU lọc, TRƯỚC phân trang
  rows = rows.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
  return { rows, total };
}

export async function createPatient(input: PatientInput) {
  await sleep();
  const row: Patient = { ...input, code: `HS${Date.now()}`, created_at: new Date().toISOString(), active: true };
  writeLocal([...readLocal(), row]);
  return row;
}
export async function updatePatient(code: string, patch: Partial<Patient>) { /* gộp vào local theo code */ }
export async function findByPhone(phone: string) {
  await sleep();
  const n = normalizePhone(phone);
  return (await allPatients()).filter((p) => normalizePhone(p.phone) === n);
}
export const resetDemoData = () => localStorage.removeItem(LS_KEY);
```

**Bước 3 — TanStack Query:** `useQuery({ queryKey: ['patients', params], queryFn: () => listPatients(params), placeholderData: keepPreviousData })`; mutation → `onSuccess: () => qc.invalidateQueries({ queryKey: ['patients'] })`. Component **không** `fetch` trực tiếp.

**Kiểm tra:** gọi mất ≈300ms; tạo hồ sơ → F5 vẫn còn; `findByPhone` trả đúng các hồ sơ trùng; DevTools Network chỉ thấy request tới `/mock/*.json`.

---

## 2. Ép JSON Schema 2 luồng trong WebLLM (Task 2)

**Bước 1 — Worker** (`src/shared/ai/worker.ts`) để không chặn UI:

```ts
import { WebWorkerMLCEngineHandler } from '@mlc-ai/web-llm';
const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (m) => handler.onmessage(m);
```

**Bước 2 — Engine** (`engine.ts`), mỗi model một engine, tải lười:

```ts
import { CreateWebWorkerMLCEngine, hasModelInCache, deleteModelAllInfoInCache,
         type MLCEngineInterface } from '@mlc-ai/web-llm';

export const MODELS = {
  extract: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
  ghost:   'Qwen2.5-0.5B-Instruct-q4f16_1-MLC',
} as const;

const engines = new Map<string, Promise<MLCEngineInterface>>();
export const hasWebGPU = () => 'gpu' in navigator;

export function getEngine(modelId: string, onProgress?: (p: number, text: string) => void) {
  if (!hasWebGPU()) throw new Error('Trình duyệt không hỗ trợ WebGPU');
  if (!engines.has(modelId)) {
    engines.set(modelId, CreateWebWorkerMLCEngine(
      new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }),
      modelId,
      { initProgressCallback: (r) => onProgress?.(r.progress, r.text) },
    ));
  }
  return engines.get(modelId)!;
}
export const isCached = (id: string) => hasModelInCache(id);
export async function removeModel(id: string) { engines.delete(id); await deleteModelAllInfoInCache(id); }
```
Chỉ gọi `getEngine` sau khi người dùng bấm "Tải model" (hoặc đã `isCached`). Không tải ngầm khi mở app.

**Bước 3 — Schema đơn nguồn** (`schemas.ts`): viết **một** JSON Schema (đưa cho model) + **một** zod (kiểm sau). Mọi trường nullable:

```ts
import { z } from 'zod';

// Dùng anyOf thay vì type: ['string','null'] — dạng anyOf được XGrammar hỗ trợ chắc chắn.
// Mọi object phải có additionalProperties: false và liệt kê đủ khóa trong required (xem src/shared/ai/schemas.ts).
const nullable = (inner: object) => ({ anyOf: [inner, { type: 'null' }] });
const s = nullable({ type: 'string' });
const arr = nullable({ type: 'array', items: { type: 'string' } });
const num = nullable({ type: 'number' });

export const INTAKE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    administrative: {
      type: 'object',
      properties: {
        full_name: s, phone: s, date_of_birth: s,
        gender: nullable({ type: 'string', enum: ['MALE', 'FEMALE', 'OTHER'] }),
        id_number: s, address: s, province: s,
        health_insurance_number: s, life_insurance_code: s,
      },
      required: ['full_name','phone','date_of_birth','gender','id_number','address','province','health_insurance_number','life_insurance_code'],
    },
    clinical_prescreening: {
      type: 'object',
      properties: {
        chief_complaint: s, symptoms: arr, symptom_duration: s,
        allergies: arr, chronic_conditions: arr, current_medications: arr,
        height_cm: num, weight_kg: num, suggested_specialization_code: s,
      },
      required: ['chief_complaint','symptoms','symptom_duration','allergies','chronic_conditions','current_medications','height_cm','weight_kg','suggested_specialization_code'],
    },
  },
  required: ['administrative', 'clinical_prescreening'],
} as const;

const n = <T extends z.ZodTypeAny>(t: T) => t.nullable();
export const IntakeZ = z.object({
  administrative: z.object({
    full_name: n(z.string()), phone: n(z.string()),
    date_of_birth: n(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
    gender: n(z.enum(['MALE', 'FEMALE', 'OTHER'])),
    id_number: n(z.string()), address: n(z.string()), province: n(z.string()),
    health_insurance_number: n(z.string()), life_insurance_code: n(z.string()),
  }),
  clinical_prescreening: z.object({
    chief_complaint: n(z.string()), symptoms: n(z.array(z.string())),
    symptom_duration: n(z.string()), allergies: n(z.array(z.string())),
    chronic_conditions: n(z.array(z.string())), current_medications: n(z.array(z.string())),
    height_cm: n(z.number()), weight_kg: n(z.number()), suggested_specialization_code: n(z.string()),
  }),
});
export type Intake = z.infer<typeof IntakeZ>;
```

**Bước 4 — Gọi + ép + kiểm** (`extract.ts`):

```ts
const SYSTEM = `Bạn là trợ lý nhập liệu hồ sơ bệnh nhân cho phòng khám tại Việt Nam.
Chỉ trích xuất thông tin CÓ TRONG văn bản. Thiếu thì trả null. Không suy đoán. Không chẩn đoán. Không kê đơn.
- phone: giữ nguyên chuỗi số trong văn bản.
- date_of_birth: định dạng YYYY-MM-DD, chỉ khi có đủ ngày, tháng, năm; nếu không là null.
- allergies: null nếu văn bản không nhắc; [] nếu nói rõ "không dị ứng".
- life_insurance_code và suggested_specialization_code: chỉ chọn mã trong danh sách bên dưới, không chắc thì null.
Chỉ xuất JSON đúng cấu trúc.`;

export async function extractIntake(text: string, ctx: { insurances: string; specs: string }) {
  const engine = await getEngine(MODELS.extract);
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await engine.chat.completions.create({
      messages: [
        { role: 'system', content: `${SYSTEM}\nMã bảo hiểm: ${ctx.insurances}\nMã chuyên khoa: ${ctx.specs}` },
        { role: 'user', content: text },
      ],
      temperature: 0,
      max_tokens: 900,
      response_format: { type: 'json_object', schema: JSON.stringify(INTAKE_JSON_SCHEMA) },
    });
    const raw = res.choices[0]?.message?.content ?? '';
    try {
      return normalizeIntake(IntakeZ.parse(JSON.parse(raw)), ctx);   // zod = rào cuối
    } catch { /* thử lại 1 lần rồi ném lỗi */ }
  }
  throw new Error('AI trả về dữ liệu không hợp lệ. Vui lòng nhập tay hoặc thử lại.');
}
```

`normalizeIntake` (Null-First hậu kiểm): mã bảo hiểm/chuyên khoa không nằm trong danh sách → `null`; `height_cm`/`weight_kg` ≤ 0 hoặc ngoài ngưỡng hợp lý (vd. chiều cao 30–250, cân nặng 1–300) → `null`; ngày sinh trong tương lai → `null`; chuỗi rỗng → `null`; `id_number` không đủ 12 số → giữ nhưng gắn cờ cảnh báo trên UI (không tự sửa).

**Kiểm tra:** câu chỉ có tên + SĐT → mọi trường khác `null` (kể cả `allergies`); câu "không dị ứng" → `allergies: []`; Network không có request tới dịch vụ AI; ngắt mạng sau khi tải vẫn chạy.

---

## 3. OCR tiếng Việt trên trình duyệt — Tesseract.js (Task 2)

**Bước 1 — Self-host mọi tài nguyên OCR** (tesseract.js 7 mặc định tải worker + lõi WASM từ jsDelivr, nên phải tự host mới chạy offline):
- `public/tessdata/vie.traineddata.gz` (commit vào repo; lấy từ gói `@tesseract.js-data/vie`, bản `4.0.0_best_int`).
- `public/tesseract/` gồm `worker.min.js` và 3 lõi `tesseract-core{,-simd,-relaxedsimd}-lstm.wasm.js`: sinh tự động từ `node_modules` bằng `scripts/copy-ocr-assets.mjs` (chạy trong `predev`/`prebuild`), thư mục này nằm trong `.gitignore`.
- Phải truyền **URL tuyệt đối** (`window.location.origin + ...`) cho `workerPath`, `corePath`, `langPath` vì worker tạo từ Blob URL không hiểu đường dẫn tương đối.

**Bước 2 — Worker dùng chung, tạo lười** (`ocr.ts`):

```ts
import { createWorker, type Worker } from 'tesseract.js';
let worker: Promise<Worker> | null = null;

function getOcr(onProgress?: (p: number) => void) {
  worker ??= createWorker('vie', 1, {
    workerPath: `${location.origin}/tesseract/worker.min.js`,
    corePath: `${location.origin}/tesseract`,   // thư mục: tự chọn lõi simd/relaxedsimd phù hợp
    langPath: `${location.origin}/tessdata`,
    logger: (m) => { if (m.status === 'recognizing text') onProgress?.(m.progress); },
  });
  return worker;
}

export async function ocrImage(file: File | Blob, onProgress?: (p: number) => void) {
  const w = await getOcr(onProgress);
  const { data } = await w.recognize(file);
  return { text: data.text.trim(), confidence: data.confidence };
}
export async function disposeOcr() { if (worker) { await (await worker).terminate(); worker = null; } }
```

**Bước 3 — Đưa OCR vào pipeline:** `ocrImage(ảnh)` → `text` → `extractIntake(text)` (cùng schema 2 luồng). Tab "Ảnh CCCD"/"Ảnh thẻ BHYT" chỉ khác gợi ý prompt (`Đây là văn bản OCR của CCCD…`), không khác schema. Hiện **cả text OCR thô** cho người dùng đối chiếu.

**Lưu ý:**
- OCR hay lẫn lỗi dấu và nhầm chữ số (`O/0`, `l/1`, `S/5`): số CCCD/BHYT **bắt buộc** kiểm bằng regex (CCCD 12 số; BHYT 10–15 ký tự chữ-số) và hiển thị để người dùng sửa — không tự "đoán sửa".
- `confidence` thấp (< ~60) → cảnh báo "Ảnh khó đọc, hãy chụp lại".
- Ảnh lớn: thu nhỏ cạnh dài ≤ ~2000px bằng canvas trước khi `recognize`; ảnh chụp từ điện thoại có thể cần tiền xử lý grayscale — chỉ thêm khi cần và nêu trong kế hoạch.
- Ảnh CCCD là dữ liệu cá nhân: chỉ giữ trong bộ nhớ, **không** lưu vào localStorage / không upload.

---

## 4. Check trùng SĐT + cờ đỏ dị ứng (Task 3)

**Chuẩn hoá & trùng** (`phone.ts`):

```ts
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('84')) d = '0' + d.slice(2);     // +84 / 84…
  return /^0\d{9}$/.test(d) ? d : null;              // SĐT VN 10 số; sai → null (Null-First)
}
```

Luồng trong `AiQuickIntake` sau khi có `Intake`:
1. `const phone = normalizePhone(intake.administrative.phone)`; `null` → không check, báo "SĐT chưa hợp lệ".
2. `const dups = await findByPhone(phone)` (TanStack Query, key `['patients','by-phone', phone]`).
3. `dups.length > 0` → `<Alert type="warning">` liệt kê (mã · họ tên · ngày sinh) + 2 nút: **Mở hồ sơ hiện có** (mở Drawer Sửa) / **Vẫn tạo hồ sơ mới**. Không chặn Lưu (một tài khoản có nhiều hồ sơ — NGHIEP-VU §3). Check cũng chạy lại khi người dùng sửa tay ô SĐT (debounce 800ms).

**Cờ đỏ dị ứng** (`red-flags.ts`):

```ts
const RED = [/penicillin|amoxicillin|ampicillin|kháng sinh/i, /hải sản|tôm|cua|mực/i, /sulfa|sulfonamid/i,
             /aspirin|ibuprofen|nsaid/i, /latex|cao su/i, /thuốc tê|lidocain/i];
export const norm = (s: string) => s.normalize('NFC').toLowerCase();
export function redFlags(allergies: string[] | null, existing: Patient[] = []) {
  const all = [...(allergies ?? []), ...existing.flatMap((p) => p.allergies ?? [])];
  return [...new Set(all.filter((a) => RED.some((re) => re.test(norm(a)))))];
}
```
Có cờ → `<Alert type="error" showIcon>` cố định đầu form ("⚠ Dị ứng: …", kèm nguồn: "AI bóc tách" / "hồ sơ HSxxx") và `Tag color="red"` ở ô Dị ứng. Không có nút "ẩn"; chỉ biến mất khi dữ liệu dị ứng không còn khớp. Cờ đỏ là **nhắc nhở**, danh sách regex là demo, không thay thế tư vấn dược.

**Điền form (Human-in-the-loop):** `form.setFieldsValue(...)` chỉ cho trường **khác `null`**; lưu tập `aiFilled` để hiện `Tag "AI"` cạnh label; người dùng sửa trường nào thì gỡ tag trường đó. Không gọi `createPatient` từ pipeline AI — chỉ nút **Lưu** ở `extra` của Drawer.

---

## 5. Ghost Text: debounce + phím Tab (Task 3)

**Cơ chế:** `textarea` trong suốt đè lên một lớp `div` sao chép y hệt font/padding/wrap; lớp dưới hiển thị `<span hidden>{value}</span><span class="ghost">{suggestion}</span>` để chữ mờ nằm ngay sau con trỏ.

```tsx
export function GhostTextArea({ value = '', onChange, field }: Props) {
  const [ghost, setGhost] = useState('');
  const abortRef = useRef(0);          // "thế hệ" request
  const enabled = useAiSettings((s) => s.ghostEnabled) && ghostReady();

  // debounce 400ms
  useEffect(() => {
    setGhost('');                      // gõ tiếp → bỏ gợi ý cũ
    if (!enabled || value.trim().length < 3) return;
    const gen = ++abortRef.current;
    const t = setTimeout(async () => {
      const s = await suggestInline(value, field);        // 0.5B, max_tokens ≤ 24
      if (gen === abortRef.current) setGhost(s);           // bỏ kết quả của request lỗi thời
    }, 400);
    return () => { clearTimeout(t); interruptGhost(); };   // engine.interruptGenerate()
  }, [value, enabled, field]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    const atEnd = el.selectionStart === el.value.length && el.selectionEnd === el.value.length;
    if (e.key === 'Tab' && ghost && atEnd) {           // CHỈ chặn Tab khi đang có gợi ý
      e.preventDefault();
      onChange?.(value + ghost);
      setGhost('');
    } else if (e.key === 'Escape') setGhost('');
  };
  /* render: lớp mirror + <textarea onKeyDown={onKeyDown} onChange={...}> */
}
```

**Hai nguồn gợi ý** (đã làm thật; thử theo thứ tự này, `GhostTextArea.tsx`):

1. **Nhóm triệu chứng đi kèm** (`symptom-groups.ts`, quy tắc, không cần model): khi câu kết thúc bằng một triệu chứng, chọn nhóm khớp nhiều nhất trong `SYMPTOM_GROUPS` và gợi ý tối đa 3 triệu chứng còn thiếu (vd. "sốt, đau họng" → ", ho, nghẹt mũi, chảy mũi"). Chỉ gợi ý **triệu chứng**, không nêu tên bệnh. Không gợi ý khi: chỉ 1 triệu chứng thuộc nhiều nhóm; đã gõ thêm chữ sau triệu chứng; triệu chứng bị phủ định ("không sốt"); nhóm đã đủ. Bảng nhóm là kiến thức phổ thông do dev soạn, **chưa được chuyên môn y tế rà soát**. Nhãn UI: "không phải chẩn đoán, cần nhân viên y tế xác nhận".
2. **Nối câu tự do bằng 0.5B** (`ghost.ts`), chỉ khi không có gợi ý nhóm và model đã nạp. Dùng `engine.completions.create` (không qua khuôn chat: 0.5B nối tiếp văn bản tự nhiên hơn là trả lời lại cả câu), `temperature 0.3`, `max_tokens 14`, `stop: ['\n',' - ',' – ','.',';']`, chỉ lấy 120 ký tự cuối làm ngữ cảnh (0.5B trên iGPU chỉ ổn với prompt rất ngắn). Mỗi lần gọi `resetChat()` trước.

`cleanSuggestion`: bỏ ngoặc kép, gộp xuống dòng, cắt đuôi " - …", bỏ phần lặp lại đuôi `prefix`, loại nếu viết lại câu từ đầu hoặc chứa "chẩn đoán/kê đơn/uống thuốc/liều (mg, ml, viên)", ≤ 80 ký tự, bỏ khoảng trắng đầu nếu `prefix` đã kết thúc bằng khoảng trắng.

**Điều phối GPU** (`engine.ts` → `gpuLock`): bóc tách có ưu tiên; khi `extracting > 0` Ghost Text không chạy và request đang bay bị `interruptGenerate` (chế độ máy yếu dùng chung engine 0.5B). Lỗi GPU lost → `markEngineFailed`, ô vẫn nhập tay được.

Mặc định `ghostEnabled = false`, và trạng thái model mất khi F5: ô hiện dòng chữ xám nói rõ vì sao chưa gợi ý (tắt / chưa nạp model) thay vì im lặng.

**Quy tắc bắt buộc:**
- Debounce **400ms**; mỗi lần gõ **huỷ** request cũ (`interruptGenerate` + so sánh "thế hệ"); không để kết quả cũ ghi đè.
- Chỉ gợi ý khi: con trỏ ở cuối văn bản, ≥ 6 ký tự (`GHOST_MIN_CHARS`), Ghost Text đang bật ở `/ai-settings` (gợi ý nhóm triệu chứng không cần model; nối câu bằng AI cần model 0.5B `Sẵn sàng`), không đang IME-composition (`onCompositionStart/End` — quan trọng với gõ Telex/VNI để khỏi phá dấu).
- **Tab = nhận**, `Esc`/gõ tiếp = bỏ; không chặn Tab khi không có gợi ý (giữ khả năng di chuyển focus).
- Không có model/WebGPU → ô hoạt động như textarea thường, không báo lỗi lặp lại.
- Chữ mờ dùng màu `colorTextQuaternary` của antd token; `aria-hidden` cho lớp mirror.

**Kiểm tra:** gõ "đau đầu" + dừng 400ms → chữ mờ xuất hiện; Tab nhận đúng; gõ tiếp thì mất; gõ nhanh liên tục không kẹt/UI không đơ; gõ tiếng Việt Telex không vỡ dấu.

---

## 6. "Chế độ máy yếu": 0.5B + hậu kiểm + quy tắc + đo hiệu quả

Công tắc ở `/ai-settings` cho bóc tách dùng 0.5B thay 1.5B (ngoại lệ đã được duyệt trong `CLAUDE.md` §1.5; mặc định vẫn 1.5B). Model 0.5B rất hay bịa, nên **đừng tin đầu ra thô**:

- **Prompt ngắn:** chỉ nhận ≤ 100 ký tự (`LITE_MAX_CHARS`); câu dài phải bị chặn kèm thông báo.
- **Hậu kiểm** (`normalizeIntake`, chạy ở cả hai chế độ, chặt hơn ở lite): mọi giá trị phải **có trong văn bản gốc** — địa chỉ/tỉnh, tên (sau khi bỏ danh xưng Anh/Chị/Ông/Bà/Ms.…), ngày sinh (đủ ngày/tháng/năm), chiều cao/cân nặng, lý do khám, thời gian, các mục danh sách (so khớp sau khi bỏ dấu). SĐT sai định dạng 10 số → bỏ; CCCD không đủ 9/12 số hoặc trùng SĐT → bỏ; chuỗi rỗng/giữ chỗ ("unknown", "N/A") → `null`.
- **Quy tắc bổ sung** (`supplementFromText`, **không phải AI**): điền các ô còn trống bằng regex/từ điển — SĐT, danh xưng → tên + giới tính, chiều cao/cân nặng (`cao 172cm`, `1m75`), ngày sinh viết chữ, triệu chứng/bệnh mạn tính/lý do khám (`findPhrases`: không phân biệt dấu, cụm dài nhất trước, không chồng lấn, bỏ cụm bị phủ định; từ ngắn như ho/sốt/nôn/ngứa khớp **đúng dấu**), thời gian, thuốc ("uống/dùng X"), dị ứng (`[]` khi nói rõ không dị ứng). Mọi giá trị do quy tắc điền đều thêm ghi chú "(không phải AI)" vào cảnh báo.
- **Đo hiệu quả:** thẻ "Đánh giá hiệu quả" ở `/ai-settings` chạy `public/eval/lite-cases.json` (33 ca hư cấu, đáp án do người viết) qua model thật, chấm từng trường **thô vs sau hậu kiểm** (Đúng / Đúng(null) / Một phần / Sai / Bỏ sót / Bịa), xuất CSV/JSON. Lần chạy thật trên 21 ca đầu: thô đúng 30%, bịa 24% → sau hậu kiểm + quy tắc đúng 98%, bịa 0%. **Cảnh báo:** từ điển được chỉnh theo chính các ca đó nên con số lạc quan; muốn biết thật phải thêm câu nhập liệu thật của lễ tân vào file ca rồi chạy lại. Phần lớn giá trị đúng ở lite đến từ quy tắc chứ không phải model.
- Chạy 0.5B nhiều ca liên tiếp trên iGPU có thể mất GPU (device lost): runner dừng sau 3 lỗi liên tiếp.

---

## 7. Checklist cuối mỗi Task

- [ ] `tsc --noEmit` và `npm run build` sạch.
- [ ] Đã chạy thử đúng tiêu chí "Xong khi" của Task trong `SPEC.md` §7 (UI: mở trình duyệt, viewport 1440).
- [ ] Network: không request tới API AI đám mây; không có backend.
- [ ] Luật giao diện: Drawer `footer={null}` + nút ở `extra`; "—" cho ô trống/chỉ số ≤ 0; phân trang hiện tổng; không cuộn ngang 1440px.
- [ ] AI: Null-First, qua zod, không tự lưu, có tag "AI".
- [ ] Báo cáo trung thực những gì chưa kiểm tra được, rồi **dừng** chờ người dùng.
