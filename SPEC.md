# SPEC — Demo Frontend "AI Local" cho 365 Medihome (v3)

> Nguồn nghiệp vụ & luật giao diện: [`NGHIEP-VU.md`](./NGHIEP-VU.md) (đặc biệt mục 4.2 *Danh sách hồ sơ cá nhân*, mục 7 *Luật giao diện chung*).
> Quy tắc bất biến: [`CLAUDE.md`](./CLAUDE.md) / [`.cursorrules`](./.cursorrules). Quy trình kỹ thuật: [`.claude/skills/medihome-ai-demo/SKILL.md`](./.claude/skills/medihome-ai-demo/SKILL.md).

## 1. Mục tiêu và phạm vi

Dựng **mới (from scratch)** một bản Demo Frontend thuần trình duyệt, mô phỏng 2 màn của app quản trị 365 Medihome v3:

| Màn | Đường dẫn | Mục đích |
|---|---|---|
| Hồ sơ cá nhân | `/patients` | Danh sách + thêm/sửa hồ sơ, tích hợp **"AI Nhập liệu nhanh"** và **Ghost Text** |
| Cài đặt AI | `/ai-settings` | Tải/xoá model, kiểm tra WebGPU, thử nhanh OCR + trích xuất JSON |

**Giá trị cần chứng minh:** lễ tân dán/gõ/chụp thông tin bệnh nhân (văn bản tự do, ảnh CCCD, ảnh thẻ BHYT) → AI **chạy hoàn toàn trên máy người dùng** bóc tách thành form hồ sơ → con người rà soát và xác nhận. Không dữ liệu y tế nào rời khỏi trình duyệt.

**Ngoài phạm vi:** Backend, Database, đăng nhập/phân quyền bốn tầng, đặt lịch, trang `/patients/$code`, gửi SMS/Email, đổi mật khẩu, ký số, mọi màn khác của NGHIEP-VU.md. Mọi nút thuộc nhóm này **không dựng** (hoặc ẩn), không làm giả.

## 2. Tech stack (cố định)

| Lớp | Công nghệ |
|---|---|
| Build | Vite + React 18 + TypeScript (strict) |
| UI | Ant Design 5 (`antd`) + `@ant-design/icons`, locale `vi_VN`, dayjs `vi` |
| Routing / Data | `@tanstack/react-router` (code-based hoặc file-based), `@tanstack/react-query` |
| Validate | `zod` (kiểm tra output AI trước khi đưa vào form) |
| LLM cục bộ | `@mlc-ai/web-llm` (WebGPU), chạy trong **Web Worker** |
| OCR cục bộ | `tesseract.js` (v5+), ngôn ngữ `vie` (WASM) |
| Lưu trữ | `localStorage` (`medihome_demo_patients`), Cache Storage/IndexedDB do WebLLM & Tesseract tự quản |

Không thêm: Redux, axios, backend framework, SDK AI đám mây. Thêm thư viện ngoài danh sách trên phải hỏi người dùng trước.

### Model

| Vai trò | Model ID (WebLLM) | Cấu hình |
|---|---|---|
| Bóc tách JSON 2 luồng | `Qwen2.5-1.5B-Instruct-q4f16_1-MLC` | `temperature: 0`, `response_format` ép schema, `max_tokens ≈ 600` |
| Bóc tách — **Chế độ máy yếu** (tùy chọn) | `Qwen2.5-0.5B-Instruct-q4f16_1-MLC` (dùng chung với Ghost Text) | Prompt tối giản; chỉ văn bản ≤ 100 ký tự, dài hơn chỉ nhận dạng số bằng regex; xem ghi chú bên dưới |
| Gợi ý chữ mờ (Inline Autocomplete) | `Qwen2.5-0.5B-Instruct-q4f16_1-MLC` | `temperature: 0.2`, `max_tokens ≤ 24`, stop `"\n"`, hủy được (abort) |
| OCR CCCD / thẻ BHYT | Tesseract `vie` | Self-host `public/tessdata/vie.traineddata.gz` (`langPath`) |

Hai engine tách riêng; engine 0.5B chỉ nạp khi người dùng bật Ghost Text hoặc Chế độ máy yếu. Không nạp model khi chưa bấm "Tải model" ở `/ai-settings` (tránh tải ngầm hàng trăm MB).

**Chế độ máy yếu (giới hạn phần cứng đã đo).** Trên Intel UHD 620 (GPU tích hợp, driver 2020, Chrome 158) model 1.5B làm mất thiết bị GPU (`Device was lost`) ngay cả với lệnh sinh đơn giản không schema. Model 0.5B chạy được nhưng prompt dài làm mất GPU (≈100 token chạy được, ≈150 token trở lên lỗi; kích thước khối prefill nằm cứng trong file WASM của model nên không chỉnh được) và GPU này còn lỗi ngẫu nhiên. Vì vậy chế độ này: (1) dùng prompt tối giản không ví dụ mẫu, không liệt kê mã danh mục; (2) chỉ gọi AI khi văn bản ≤ 100 ký tự, dài hơn thì chỉ nhận dạng SĐT/CCCD/BHYT/ngày sinh bằng regex (ghi chú "không phải AI"); (3) bổ sung SĐT/CCCD/BHYT/ngày sinh bằng regex khi model bỏ sót; (4) hậu kiểm Null-First chặt hơn cho cả hai chế độ (bỏ chuỗi giữ chỗ như "Unknown"/"N/A", họ tên không có trong văn bản, giới tính không có dấu hiệu rõ). Kết quả vẫn kém hơn 1.5B (sai/ngoại ngữ ở triệu chứng, bỏ sót tên…), nên luôn phải rà soát. Sau khi nạp, app chạy một lệnh khởi động nhỏ rồi mới báo "Sẵn sàng"; mất GPU giữa chừng thì tự nạp lại và thử lại một lần.

**Hậu kiểm và quy tắc bổ sung (đo bằng khối "Đánh giá hiệu quả").** Lần đo đầu (21 ca, model 0.5B thô + hậu kiểm cũ): đúng 36% trên các trường có đáp án, bịa 10% trên các trường đáp án là `null`, riêng phần lâm sàng gần như 0% đúng. Sau đó đã: (a) đối chiếu với văn bản gốc cho địa chỉ, tỉnh/thành, ngày sinh (ngày, tháng, năm đều phải có), chiều cao/cân nặng, và (chế độ máy yếu) lý do khám, thời gian; (b) bỏ SĐT sai định dạng và CCCD không đủ 9/12 số hoặc trùng SĐT; (c) bỏ danh xưng khỏi họ tên và so khớp theo từ; (d) thêm quy tắc không dùng AI (luôn ghi chú "không phải AI") cho họ tên + giới tính theo danh xưng, triệu chứng/bệnh mạn tính theo từ điển (có phủ định "không/chưa/hết", nhận cả văn bản không dấu), lý do khám, thời gian, thuốc, dị ứng, chiều cao/cân nặng, ngày sinh dạng chữ; dọn danh sách model bị lẫn loại. Phát lại chính đầu ra thô của lần đo đầu qua hậu kiểm mới: 98% đúng, 0% bịa. **Lưu ý khi đọc con số:** quy tắc được xây dựa trên bộ ca đó nên con số này lạc quan; chỉ riêng phần quy tắc đạt 61% trên 12 ca "ngoài tập" viết sau (trước khi mở rộng từ điển cho các ca này), và từ điển không thể bao hết cách diễn đạt thực tế. Cần ca thật từ người dùng để đo công bằng. Giới hạn đã biết: văn bản gõ toàn chữ thường không dấu thì không nhận được họ tên/giới tính.

## 3. Cấu trúc thư mục

```
public/
  mock/{patients,life-insurances,specializations,sites}.json
  tessdata/vie.traineddata.gz
src/
  main.tsx, router.tsx, app/            # providers (QueryClient, ConfigProvider), layout quản trị
  shared/
    api/mock-patients.ts                # tầng Mock API (fetch + delay 300ms + localStorage)
    ai/
      engine.ts                         # tạo/đóng engine WebLLM (worker), trạng thái tải
      worker.ts                         # WebWorkerMLCEngineHandler
      schemas.ts                        # JSON Schema + zod cho 2 luồng
      extract.ts                        # extractIntake(text) → {administrative, clinical_prescreening}
      ocr.ts                            # ocrImage(file) → text
      ghost-text.ts                     # suggestInline(prefix, field)
      phone.ts                          # normalizePhone, findDuplicatePhone
      red-flags.ts                      # cảnh báo cờ đỏ dị ứng
    ui/                                 # EmptyState, TableTotal, DashValue…
    format.ts                           # fmtEmpty(), fmtBodyMetric()
  features/
    patients/                           # PatientsPage, PatientDrawer, AiQuickIntake, GhostTextArea…
    ai-settings/                        # AiSettingsPage
```

## 4. Mock dữ liệu & API

### 4.1. Bốn file JSON tĩnh (`public/mock/`)

| File | Nội dung tối thiểu | Ghi chú |
|---|---|---|
| `patients.json` | ≥ 30 hồ sơ | Phủ đủ các ca: có/không CCCD, có/không BHYT, **2–3 hồ sơ trùng SĐT** (một tài khoản nhiều hồ sơ), vài hồ sơ có `allergies` (Penicillin, hải sản…), vài hồ sơ `height/weight/bmi` = `0` / `null` / âm để thử dấu "—", có hồ sơ `is_main`, có hồ sơ ngừng hoạt động |
| `life-insurances.json` | 6–8 gói | `code`, `name`, `provider`, `type` |
| `specializations.json` | 10–12 chuyên khoa | `code`, `name_vi` (AI chỉ được chọn `code` có trong danh sách này, nếu không chắc → `null`) |
| `sites.json` | 3–4 CSYT | `code`, `name`, `site_type` (có 1 `INSURANCE`), `branches[]` |

Trường hồ sơ (`Patient`): `code`, `full_name`, `phone`, `date_of_birth`, `gender` (`MALE|FEMALE|OTHER`), `id_number`, `address`, `province`, `health_insurance_number`, `life_insurance_code`, `site_code`, `height_cm`, `weight_kg`, `bmi`, `allergies: string[]`, `chronic_conditions: string[]`, `chief_complaint`, `is_main`, `active`, `created_at`. Dữ liệu hoàn toàn **hư cấu** (tên, SĐT dạng `09xx`, CCCD giả).

### 4.2. Tầng Mock API — `src/shared/api/mock-patients.ts`

- Mọi hàm `async`, **độ trễ giả lập 300ms** (`await sleep(300)`) trước khi trả.
- Đọc JSON bằng `fetch('/mock/*.json')`; cache trong module, không cache ở tầng ngoài query.
- Hồ sơ tạo mới/sửa lưu `localStorage['medihome_demo_patients']` (mảng `Patient[]`). Danh sách hiển thị = `patients.json` **gộp** localStorage (localStorage ghi đè theo `code`).
- Hàm công khai: `listPatients(params)`, `getPatient(code)`, `createPatient(input)`, `updatePatient(code, patch)`, `findByPhone(phone)`, `listLifeInsurances()`, `listSpecializations()`, `listSites()`, `resetDemoData()`.
- Giao diện bọc bằng TanStack Query: `queryKey` có tham số lọc; mutation xong thì `invalidateQueries(['patients'])`.
- Tìm kiếm gọi mock **debounce 800ms** (luật chung NGHIEP-VU mục 7).

## 5. Lõi AI Client-Side

### 5.1. Nguyên tắc

1. **100% trình duyệt**: không `fetch` tới OpenAI/Anthropic/Google/… hay bất kỳ API suy luận nào. (Chỉ có tải *tài nguyên model* một lần khi người dùng bấm "Tải model": trọng số từ `huggingface.co` và file WASM của model từ `raw.githubusercontent.com`, do WebLLM quản lý; sau đó chạy offline được. Các tài nguyên này không chứa dữ liệu bệnh nhân và không dữ liệu bệnh nhân nào được gửi đi. Worker + lõi WASM + dữ liệu `vie` của Tesseract được tự host trong `public/`, không tải từ CDN.)
2. **Null-First**: thông tin không có trong văn bản/ảnh → `null`. Cấm suy đoán, cấm "điền cho đẹp", cấm bịa SĐT/CCCD/ngày sinh.
3. **Human-in-the-loop**: AI chỉ *đề xuất*. Mọi giá trị AI điền vào form có thẻ "AI" và phải được người dùng rà soát; không bao giờ tự lưu.
4. **Fail-soft**: không có WebGPU / model chưa tải / JSON hỏng → báo rõ trên giao diện, form vẫn nhập tay bình thường.

### 5.2. Pipeline "AI Nhập liệu nhanh"

```
[Văn bản tự do] ─────────────┐
[Ảnh CCCD / BHYT] ─Tesseract─┴─► text ─► Qwen2.5-1.5B (schema ép) ─► zod validate ─►
   chuẩn hoá (SĐT, ngày) ─► check trùng SĐT ─► cờ đỏ dị ứng ─► ĐIỀN FORM (đánh dấu "AI") ─► người dùng xác nhận
```

### 5.3. JSON Schema 2 luồng (bắt buộc)

Object gốc có **đúng hai** khóa. Mọi trường là `["<type>","null"]`; không có `required` cứng ngoài hai khóa gốc (model luôn phải xuất đủ khóa, giá trị thiếu = `null`).

```jsonc
{
  "administrative": {                       // Luồng 1 — Hành chính
    "full_name": "string|null",
    "phone": "string|null",                 // giữ nguyên như văn bản; chuẩn hoá ở bước sau
    "date_of_birth": "string|null",         // YYYY-MM-DD, chỉ khi đọc được đủ ngày/tháng/năm
    "gender": "MALE|FEMALE|OTHER|null",
    "id_number": "string|null",             // CCCD 12 số
    "address": "string|null",
    "province": "string|null",
    "health_insurance_number": "string|null", // mã thẻ BHYT
    "life_insurance_code": "string|null"      // chỉ mã có trong life-insurances.json
  },
  "clinical_prescreening": {                // Luồng 2 — Lâm sàng sơ bộ
    "chief_complaint": "string|null",       // lý do khám, trích gần nguyên văn
    "symptoms": "string[]|null",
    "symptom_duration": "string|null",
    "allergies": "string[]|null",           // null = không nhắc tới; [] = nói rõ "không dị ứng"
    "chronic_conditions": "string[]|null",
    "current_medications": "string[]|null",
    "height_cm": "number|null",
    "weight_kg": "number|null",
    "suggested_specialization_code": "string|null" // chỉ mã trong specializations.json, không chắc → null
  }
}
```

- Prompt hệ thống (tiếng Việt, ngắn) bắt buộc câu: *"Chỉ trích xuất thông tin có trong văn bản. Thiếu thì trả null. Không suy đoán. Không chẩn đoán."*
- Ép schema bằng `response_format: { type: "json_object", schema: JSON.stringify(schema) }` (xem SKILL §2). Sau đó **vẫn** `zod.safeParse`; sai → thử lại 1 lần, rồi báo lỗi.
- `clinical_prescreening` là **sơ bộ**, không phải chẩn đoán; giao diện ghi rõ "AI gợi ý — cần nhân viên y tế xác nhận".

### 5.4. Check trùng SĐT

Chuẩn hoá (`+84`/`84` → `0`, bỏ ký tự không phải số) rồi tra `findByPhone` trên dữ liệu gộp. Có kết quả → `Alert warning` liệt kê hồ sơ trùng (mã, họ tên, ngày sinh) với 2 lựa chọn: **"Mở hồ sơ hiện có"** hoặc **"Vẫn tạo hồ sơ mới (cùng tài khoản)"**. Theo NGHIEP-VU: một tài khoản có thể có nhiều hồ sơ nên **không chặn cứng**.

### 5.5. Cảnh báo cờ đỏ dị ứng

Sau khi bóc tách, đối chiếu `allergies` (AI + hồ sơ hiện có cùng SĐT) với danh sách cờ đỏ (penicillin/kháng sinh nhóm beta-lactam, hải sản, sulfa, aspirin/NSAID, latex…). Khớp → `Alert error` đỏ cố định đầu form: "⚠ Dị ứng: …" và gắn tag đỏ ở ô Dị ứng. Cờ đỏ không tự tắt; chỉ mất khi người dùng sửa ô dị ứng.

### 5.6. Ghost Text (Inline Autocomplete)

Áp cho ô văn bản dài (Lý do khám, Triệu chứng, Địa chỉ). Chữ mờ hiện ngay sau con trỏ; **Tab = nhận**, `Esc`/gõ tiếp = bỏ. Debounce 400ms, hủy request cũ khi gõ tiếp, chỉ gợi ý khi con trỏ ở cuối văn bản và ≥ 3 ký tự. Chi tiết kỹ thuật: SKILL §5.

## 6. Giao diện

### 6.1. Khung quản trị

`Layout` antd: Sider menu (chỉ 2 mục: Hồ sơ cá nhân, Cài đặt AI) + Header (ô tìm chính của từng màn đặt ở thanh đầu trang) + Content. Có khối **trạng thái chung** (EmptyState: icon, câu báo, bước tiếp, "Về trang chủ") dùng cho trống/lỗi/404.

### 6.2. `/patients`

- **Bảng**: cột Họ tên, SĐT, Ngày sinh, Giới tính, Chiều cao, Cân nặng, BMI, BHYT, CSYT, Trạng thái, thao tác. Phải **vừa 1440px, không `scroll.x`** (rút gọn cột/ellipsis). Phân trang `showTotal: (t) => "Tổng {t} bản ghi"`.
- **Ô trống** hoặc **chiều cao/cân nặng/BMI ≤ 0 / null** → "—".
- Ô tìm chính ở thanh đầu (debounce 800ms); các bộ lọc khác (CSYT, giới tính, trạng thái, có BHYT) trong **Drawer bộ lọc**; giá trị mặc định cũng là giá trị lọc (làm sáng phễu).
- Trạng thái: "Đang hoạt động" / "Ngừng hoạt động". Gọi là "CSYT".
- **Thêm/Sửa**: `Drawer` với `footer={null}`; nút **Lưu**/**Hủy** nằm ở `extra` của thanh tiêu đề; tiêu đề ngắn ("Thêm hồ sơ" / "Sửa hồ sơ"). Ô Chi nhánh luôn hiện cạnh ô CSYT.
- Trong Drawer Thêm: khối **"AI Nhập liệu nhanh"** (Tabs: Dán văn bản · Ảnh CCCD · Ảnh thẻ BHYT) → nút "Bóc tách" → hiện kết quả điền form + cảnh báo trùng SĐT + cờ đỏ.
- Ô Lý do khám / Triệu chứng dùng `GhostTextArea`.

### 6.3. `/ai-settings`

- Kiểm tra `navigator.gpu` (WebGPU) + hiển thị adapter; báo nếu thiếu.
- Hai thẻ model (1.5B, 0.5B): trạng thái (Chưa tải / Đang tải % / Sẵn sàng), nút Tải / Xoá cache, dung lượng ước tính.
- Công tắc bật/tắt Ghost Text, chọn ngôn ngữ OCR (`vie` cố định, hiển thị chỉ đọc).
- Khung **Thử nhanh**: dán văn bản mẫu → xem JSON 2 luồng thô; thả ảnh → xem text OCR.
- Khung **Đánh giá hiệu quả (Chế độ máy yếu)**: chạy bộ ca hư cấu `public/eval/lite-cases.json` (≤100 ký tự/ca, đáp án gốc do người đặt, không chỉnh theo model) qua model 0.5B, đối chiếu từng trường (17 trường; không chấm `suggested_specialization_code`). Mỗi trường được xếp: Đúng / Một phần / Sai / Bỏ sót / Bịa (điền khi đáp án là `null`). Tách hai cột số liệu: **AI thô** (JSON model trả về) và **sau hậu kiểm** (Null-First + regex). Xuất CSV/JSON. Chỉ chạy khi người dùng bấm, không tải model ngầm. Bộ ca nhỏ nên chỉ mang tính chỉ báo.
- Nút "Reset dữ liệu demo" (xoá `medihome_demo_patients`).

## 7. Lộ trình Task (Vibe Coding)

Mỗi Task: **(1) lập kế hoạch → chờ người dùng đồng ý → (2) code → (3) tự kiểm tra tiêu chí → (4) báo cáo + dừng**. Không làm lấn sang Task sau.

### Task 0 — Khung project
- `npm create vite@latest` (React + TS); cài `antd @ant-design/icons @tanstack/react-router @tanstack/react-query zod dayjs`.
- Provider: `ConfigProvider` (vi_VN), `QueryClientProvider`; router với 3 route (`/` chuyển về `/patients`, `/patients`, `/ai-settings`) là trang placeholder; Layout quản trị + `EmptyState` chung + trang 404.
- **Xong khi:** `npm run dev` chạy, `npm run build` + `tsc --noEmit` sạch, điều hướng 2 menu được, không lỗi console.

### Task 1 — Dữ liệu mẫu + Mock API
- Tạo 4 file `public/mock/*.json` (mục 4.1) và `src/shared/api/mock-patients.ts` (mục 4.2), kiểu TS `Patient`, `Site`…
- Một trang tạm (hoặc test) in ra số bản ghi để kiểm chứng.
- **Xong khi:** gọi `listPatients` mất ≈300ms; `createPatient` ghi `localStorage['medihome_demo_patients']` và hiện lại sau F5; `findByPhone` trả đúng các hồ sơ trùng; JSON hợp lệ & hư cấu.

### Task 2 — Lõi AI + `/ai-settings`
- `src/shared/ai/*` (mục 3, 5); trang `/ai-settings` (mục 6.3).
- **Xong khi:** phát hiện đúng WebGPU; tải được 1.5B, hiện tiến độ; "Thử nhanh" văn bản mẫu trả JSON **đúng schema 2 luồng**, trường thiếu = `null` (thử câu chỉ có tên + SĐT); OCR ảnh mẫu trả text tiếng Việt; tắt mạng sau khi tải xong vẫn chạy; Network tab không có request tới dịch vụ AI đám mây.

### Task 3 — `/patients` + AI Nhập liệu nhanh + Ghost Text
- Bảng, Drawer bộ lọc, Drawer Thêm/Sửa (mục 6.2), `AiQuickIntake`, check trùng SĐT, cờ đỏ dị ứng, `GhostTextArea` (Tab nhận).
- **Xong khi:** đạt toàn bộ **Checklist nghiệm thu** dưới đây.

## 8. Checklist nghiệm thu giao diện (Task 3)

- [ ] Bảng không thanh cuộn ngang ở 1440px; phân trang hiện tổng bản ghi.
- [ ] Ô trống / chiều cao-cân nặng-BMI ≤ 0 hiện "—".
- [ ] Ô tìm gọi mock chờ 800ms; bộ lọc khác nằm trong Drawer.
- [ ] Drawer Thêm/Sửa: `footer={null}`, nút ở `extra`.
- [ ] Dán "Chị Lan 0912 345 678, đau đầu 3 ngày, dị ứng penicillin" → điền Họ tên/SĐT/Lý do/Dị ứng, các trường khác trống (không bịa), có cờ đỏ penicillin.
- [ ] SĐT trùng hồ sơ có sẵn → cảnh báo + 2 lựa chọn, không chặn.
- [ ] AI điền form nhưng **không tự lưu**; có thẻ "AI" ở ô được điền.
- [ ] Ghost Text: dừng gõ 400ms hiện chữ mờ; Tab nhận; Esc/gõ tiếp bỏ; không gợi ý khi chưa tải model 0.5B.
- [ ] Không có WebGPU → báo rõ, nhập tay vẫn hoạt động.
- [ ] Network: 0 request tới API AI đám mây; không có backend.

## 9. Rủi ro đã biết

| Rủi ro | Giảm thiểu |
|---|---|
| Model 1.5B q4 đôi khi sai chính tả tên/địa chỉ | Hiển thị diff, bắt buộc rà soát; OCR chỉ là đầu vào, không phải sự thật |
| OCR `vie` kém với ảnh mờ/nghiêng | Hướng dẫn chụp, tiền xử lý (grayscale/scale) — chỉ khi cần, ghi rõ trong kế hoạch |
| Máy không có WebGPU | Fail-soft (mục 5.1.4); ghi chú Chrome/Edge ≥ 113 |
| Tải model lớn, lâu | Chỉ tải khi bấm; hiện %, cache lại |
