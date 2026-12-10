# CLAUDE.md — Quy tắc bất biến (Demo AI Local · 365 Medihome v3)

Đọc cùng: [`SPEC.md`](./SPEC.md) (đặc tả & lộ trình Task), [`NGHIEP-VU.md`](./NGHIEP-VU.md) (nghiệp vụ & luật giao diện), skill `medihome-ai-demo`.
Khi quy tắc ở đây mâu thuẫn với yêu cầu tiện tay trong lúc code, **quy tắc thắng**; muốn đổi quy tắc thì hỏi người dùng.

## 1. Ranh giới kiến trúc (cấm tuyệt đối)

1. **Không dựng Backend / Database.** Không Express/Nest/Next API routes, SQLite, Supabase, Firebase, json-server, MSW-server… Dữ liệu = 4 file JSON tĩnh `public/mock/*.json` + `localStorage` (`medihome_demo_patients`).
2. **Không gọi API AI đám mây** (OpenAI, Anthropic, Gemini, Azure, HuggingFace Inference, Ollama từ xa…). AI chạy **100% trong trình duyệt**: `@mlc-ai/web-llm` (WebGPU) + `tesseract.js` (WASM). Không đưa API key vào code/`.env`.
3. **Không gửi dữ liệu bệnh nhân ra ngoài** (không analytics, không telemetry, không log lên server). Dữ liệu mẫu phải hư cấu, không dùng dữ liệu người thật.
4. **Tech stack cố định:** Vite + React + TypeScript (strict) + Ant Design + TanStack Router + TanStack Query (+ zod). Thêm thư viện khác → hỏi trước.
5. Model cố định: `Qwen2.5-1.5B-Instruct-q4f16_1-MLC` (bóc tách JSON), `Qwen2.5-0.5B-Instruct-q4f16_1-MLC` (Ghost Text), Tesseract `vie` (OCR). Không tự đổi model. Ngoại lệ đã được người dùng duyệt: **"Chế độ máy yếu"** (công tắc ở `/ai-settings`) cho bóc tách dùng model 0.5B thay cho 1.5B trên GPU tích hợp không đủ sức chạy 1.5B; chế độ mặc định vẫn là 1.5B.
6. Chỉ làm đúng Task đang được giao (Task 0 → 3 trong `SPEC.md`). Không làm lấn, không dựng màn ngoài `/patients` và `/ai-settings`.

## 2. Luật giao diện 365 Medihome v3 (từ `NGHIEP-VU.md` mục 7)

- **Chỉ dùng Ant Design**; không trộn UI lib khác, không tự vẽ lại component antd đã có.
- **Drawer Thêm/Sửa**: `footer={null}`; **nút hành động (Lưu, Hủy…) đặt ở `extra`** của thanh tiêu đề; tiêu đề là tên ngắn nhất ("Thêm hồ sơ", "Sửa hồ sơ"). Không dùng `Modal` cho form Thêm/Sửa.
- **Ô trống → "—"**. Chiều cao, cân nặng, BMI chỉ hiện khi là **số dương**; `null`, `undefined`, `0`, âm → "—". Dùng helper chung `fmtEmpty` / `fmtBodyMetric`, không viết rải rác.
- **Bảng**: phân trang **luôn hiện tổng số bản ghi** (`showTotal`); **không có thanh cuộn ngang ở 1440px** (không dùng `scroll.x`; rút cột/ellipsis, kiểm tra ở viewport 1440).
- **Danh sách**: ô tìm chính ở thanh đầu; mọi bộ lọc khác trong Drawer bộ lọc; giá trị mặc định của bộ lọc cũng là giá trị lọc (làm sáng phễu). Ô tìm gọi (mock) server **debounce 800ms**.
- **Trạng thái hoạt động** chỉ một dạng: "Đang hoạt động" / "Ngừng hoạt động".
- **Từ ngữ**: luôn "CSYT" (không "cơ sở y tế"/"phòng khám" thay thế); tiền hiển thị "đ"; ô Chi nhánh luôn cạnh ô CSYT.
- **Ngõ cụt** (trống / lỗi / 404) dùng **một** component `EmptyState` chung: icon, câu báo, bước tiếp, nút "Về trang chủ".
- Toàn bộ chữ giao diện bằng **tiếng Việt có dấu**; antd locale `vi_VN`.

## 3. Quy tắc AI

- **Null-First**: thông tin không có trong đầu vào → `null`. Không suy đoán, không điền mặc định, không bịa SĐT/CCCD/ngày sinh/dị ứng. `allergies`: `null` = không nhắc; `[]` = nói rõ "không dị ứng".
- **Schema 2 luồng bắt buộc**: `administrative` + `clinical_prescreening` (định nghĩa ở `SPEC.md` §5.3). Output AI luôn qua `zod.safeParse` trước khi chạm form.
- **Human-in-the-loop**: AI chỉ *đề xuất*. Giá trị AI điền phải có dấu hiệu "AI"; **không bao giờ tự lưu**, không tự bấm nút thay người dùng. Nội dung lâm sàng ghi rõ "AI gợi ý sơ bộ, cần nhân viên y tế xác nhận"; không chẩn đoán, không kê đơn.
- **Cờ đỏ dị ứng** phải hiển thị nổi bật và không tự tắt. **SĐT trùng** chỉ cảnh báo (một tài khoản có nhiều hồ sơ), không chặn cứng.
- **Fail-soft**: thiếu WebGPU / model chưa tải / JSON hỏng → báo rõ, form vẫn nhập tay được. Không tải model ngầm; chỉ tải khi người dùng bấm.
- Ghost Text: debounce 400ms, hủy request cũ, **Tab = nhận**, Esc/gõ tiếp = bỏ.

## 4. Quy trình Vibe Coding

1. **Lập kế hoạch trước khi viết code.** Mỗi Task: nêu file sẽ tạo/sửa, cách kiểm tra, rủi ro → **chờ người dùng đồng ý** rồi mới code.
2. Làm **nhỏ, một ý một lần** (một ý → một bước kiểm tra). Không refactor ngoài phạm vi.
3. Sau khi code: chạy `tsc --noEmit` + `npm run build`; kiểm tra bằng chính tiêu chí "Xong khi" trong `SPEC.md` (và mở trình duyệt thử khi là UI). **Báo trung thực**: chưa chạy được/chưa kiểm tra thì nói rõ, không tuyên bố "xong".
4. Dừng cuối mỗi Task, tóm tắt: file đã đổi, cách thử, điểm còn nghi ngờ. Không tự sang Task kế.
5. Gặp điều mơ hồ về nghiệp vụ → hỏi hoặc đối chiếu `NGHIEP-VU.md`; **không tự bịa nghiệp vụ**. Không sửa `NGHIEP-VU.md`/`SPEC.md` nếu chưa được yêu cầu.
6. Hành động khó hoàn tác (xoá file, `git reset`, ghi đè) → hỏi trước.

## 5. Quy ước code

- TypeScript `strict`, không `any` (dùng `unknown` + zod). Không `@ts-ignore` khi chưa nêu lý do.
- Cấu trúc theo `SPEC.md` §3: `src/shared/{api,ai,ui}`, `src/features/{patients,ai-settings}`.
- Mọi gọi dữ liệu qua `src/shared/api/mock-patients.ts` + TanStack Query; component không `fetch` trực tiếp.
- LLM chạy trong Web Worker, không chặn UI thread.
- Comment ngắn, chỉ giải thích *vì sao*; tên biến/hàm tiếng Anh, chuỗi giao diện tiếng Việt.
