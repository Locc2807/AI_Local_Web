# Nghiệp vụ hệ thống quản trị 365 Medihome (v3)

Mô tả nghiệp vụ tính đến **27/11/2026**. Tài liệu được tổng hợp từ mã nguồn v3 (`src/features`, `src/app/navigation/menu-items.ts`,
`src/shared/auth`), đặc tả từng màn (`src/features/<feature>/README.md`) và trạng thái port (`TRANG-THAI.md`).

Đây là bản tổng quan, dành cho người cần hiểu hệ thống làm gì. Chi tiết của từng màn (API, từng ô, từng câu báo, lỗi của
app cũ) vẫn nằm ở README của feature tương ứng; mục cuối mỗi phân hệ ghi tên feature để tra tiếp.

---

## 1. Hệ thống là gì

**365 Medihome** là nền tảng chăm sóc sức khoẻ kết nối bệnh nhân với cơ sở y tế (CSYT) và bác sĩ. Bệnh nhân dùng
app mobile / web để đặt lịch khám (tại CSYT hoặc tư vấn online), mua gói khám chuyên sâu, mua sản phẩm, hỏi đáp với
bác sĩ, theo dõi chỉ số sức khoẻ. Một số CSYT còn đặt **Station** (KIOSK / FAMILY_HUB) để khách chấm sao tại chỗ.

**App quản trị** (repo này) là nơi nhân viên vận hành nền tảng và nhân viên của từng CSYT làm việc:

- quản lý người dùng: bác sĩ, hồ sơ bệnh nhân, tài khoản nhân viên;
- điều phối lịch hẹn, gói chuyên sâu, đơn hàng, thanh toán;
- chăm sóc sức khoẻ từ xa: hỗ trợ Covid, chăm sóc toàn diện (bệnh mạn tính);
- nội dung trên app: tin tức, banner, thông báo, quảng cáo KIOSK, livestream;
- cấu hình: CSYT, danh mục, gói / sản phẩm / dịch vụ, mã khuyến mại, bộ câu hỏi khảo sát, mẫu thông báo.

**v3** là bản viết lại app quản trị cũ (`../365-medihome`, React + Redux) trên React + antd + TanStack Router / Query.
Nguyên tắc port: **giữ logic nghiệp vụ của app cũ**. Chỉ sửa giao diện cho thống nhất và sửa lỗi rõ ràng của app cũ.
Backend giữ nguyên: sáu service `auth`, `doctor`, `patient`, `utils`, `community`, `conferencing` (đặc tả ở `api/specs/`).
v3 phản ánh app cũ tới commit `f95983c`; các thay đổi sau mốc đó được liệt kê ở `TRANG-THAI.md` mục 📌.

---

## 2. Người dùng và vai trò

Mỗi tài khoản nhân viên có **một vai trò** (`src/shared/auth/roles.ts`). Vai trò quyết định **phạm vi dữ liệu** được
thấy và **trang mở đầu** sau khi đăng nhập.

| Vai trò | Mã | Phạm vi | Ghi chú |
|---|---|---|---|
| Quản trị gốc | `ROOT_ADMIN` | Toàn hệ thống | |
| Quản trị hệ thống | `ORG_ADMIN` | Toàn hệ thống | Thấy nhiều màn nhất (bản đồ CSYT, bộ câu hỏi, bảo hiểm…) |
| Điều phối viên hệ thống | `ORG_OPERATOR` | Toàn hệ thống | Điều phối lịch hẹn, hỏi đáp, covid… |
| Thu ngân hệ thống | `ORG_CASHIER` | Toàn hệ thống | Vào thẳng "Chờ thanh toán" |
| Bệnh nhân | `ORG_USER` | — | Tài khoản của app bệnh nhân, không dùng app quản trị (không vào được đường dẫn nào) |
| Quản trị CSYT | `SITE_ADMIN` | Một CSYT | |
| Điều phối viên CSYT | `SITE_OPERATOR` | Một CSYT | |
| Quản trị vận hành CSYT | `SITE_OPERATE_ADMIN` | Một CSYT | Người xử lý hồ sơ covid, chăm sóc toàn diện |
| Lễ tân CSYT | `SITE_RECEIPTION` | Một CSYT | Vào thẳng lịch hẹn tại CSYT; không xác nhận hoàn thành lịch |
| Thu ngân CSYT | `SITE_CASHIER` | Một CSYT | Vào thẳng "Chờ thanh toán" |
| Bác sĩ | `DOCTOR` | Bản thân | Chỉ thấy lịch hẹn, bệnh nhân, câu hỏi của chính mình |

**Tài khoản cấp CSYT** bị ghim vào CSYT của mình: ô chọn CSYT ở mọi màn bị khoá theo CSYT đó. Có thể có thêm
**chi nhánh**: chi nhánh chính được chọn sẵn ở bộ lọc.

**CSYT loại bảo hiểm** (`site_type = INSURANCE`) bị ẩn một số thứ: nhóm menu "Chăm sóc toàn diện", nút đặt lịch ở danh
sách hồ sơ, giá và mã giới thiệu của gói…

### 2.1. Phân quyền bốn tầng

Một mục menu / một nút chỉ hiện khi qua **cả bốn tầng**, theo thứ tự:

1. **Cờ triển khai module** (`modules.json`): tắt module là ẩn với mọi người, kể cả `ORG_ADMIN`. Hiện đang tắt: Danh mục
   nhóm người dùng, Liên minh CSYT.
2. **Quyền module / chức năng theo vai trò** (`MODULE_PERMISSION.*`, `FUNCTION_PERMISSION.*`), sinh từ `permission.js`
   của app cũ (`npm run rbac:sync`).
3. **Quyền thao tác** (`ITEM_PERMISSION.<MÀN>.<thao tác>`: xem chi tiết, thêm, sửa, huỷ, tiếp nhận…).
4. **Module của CSYT** (`siteModule`): tính năng CSYT được bật, ví dụ `COVID_MENU`.

Ngoài ra, mỗi vai trò có danh sách đường dẫn được vào (`role-profile.ts`): bác sĩ chỉ vào được các màn của bác sĩ.

---

## 3. Khái niệm cốt lõi

| Khái niệm | Nghĩa |
|---|---|
| **CSYT** (Nhà cung cấp DV) | Bệnh viện / phòng khám / đối tác cung cấp dịch vụ. Có loại (`site_type`), khu vực (tỉnh), chi nhánh, cấu hình tích hợp, ảnh mặc định. Giao diện luôn gọi là "CSYT". |
| **Chi nhánh** | Điểm khám thuộc một CSYT; một chi nhánh là chi nhánh chính. Lịch hẹn, đối soát, tài khoản có thể gắn chi nhánh. |
| **Tài khoản bệnh nhân** | Tài khoản đăng nhập app (`user_type = PATIENT`), định danh bằng số điện thoại. |
| **Hồ sơ cá nhân** | Một người được khám. Một tài khoản có thể có nhiều hồ sơ (bản thân, người thân), trong đó có một hồ sơ chính. Danh sách hồ sơ trả về **liên kết tài khoản ↔ hồ sơ**, không phải bản thân hồ sơ. |
| **Bác sĩ** | Có **hai khoá** không thay nhau được: tài khoản (`auth`, `user_key`) và hồ sơ bác sĩ (`doctor`, `doctor_code`). Gắn CSYT / chi nhánh, chuyên khoa, chức danh; có lịch làm việc. |
| **Dịch vụ lẻ** | Dịch vụ của CSYT mà bệnh nhân chọn khi đặt lịch (`doctor/dr-service`). Khác hẳn gói. |
| **Gói chuyên sâu** | Gói khám nhiều dịch vụ, CSYT cài đặt (`site-special-package`), bệnh nhân mua. Mỗi dịch vụ trong gói thành một **lượt** cần thực hiện. |
| **Sản phẩm** | Hàng hoá bán ở "Gian hàng" (thuốc, thiết bị…), đặt qua **đơn hàng**. |
| **Order (giao dịch)** | Bản ghi thanh toán chung cho lịch hẹn, gói, đơn sản phẩm (`patient/order`). |
| **Bộ câu hỏi** | Bộ khảo sát (câu hỏi → đáp án có mức cảnh báo) dùng cho khảo sát covid, đánh giá sau khám, dự báo sức khoẻ. |
| **Ngôn ngữ** | Nội dung hiển thị trên app (tin, banner, danh mục, gói…) tách theo `vi` / `en` / `jp`; mỗi ngôn ngữ là một bản ghi. |
| **Tiền** | Hiển thị một kiểu `đ`. Giá trị gửi đi giữ như app cũ (`VNĐ`). |

---

## 4. Các phân hệ (theo menu)

### 4.1. Trang chủ (`/`)

Màn chỉ đọc, gồm các khối báo cáo, mỗi khối có bộ lọc ngày riêng:

- **Hôm nay**: lịch hẹn hôm nay và các ô đếm. Bấm vào thẻ lịch hẹn để sang danh sách lịch. Có **bản đồ CSYT**, chỉ
  `ORG_ADMIN` thấy.
- **Biểu đồ Lịch hẹn / Gói** theo ngày hoặc tháng.
- **Chỉ số tăng trưởng**: bốn tab đếm kèm biểu đồ.
- **Thống kê hỏi đáp** và **Chi tiết hỏi đáp**: lọc theo bác sĩ.

Ô chọn CSYT nằm ở thanh đầu; tài khoản cấp CSYT bị ghim. Feature: `dashboard`.

### 4.2. Quản lý người dùng

**Danh sách bác sĩ** (`/doctors`, feature `doctors`)
- Danh sách, bộ lọc, bật / tắt hoạt động. Thêm mới bằng một chuỗi bước: tạo tài khoản rồi tạo hồ sơ bác sĩ.
- Gán CSYT / chi nhánh cho bác sĩ.
- Trang chi tiết gồm ba khối độc lập:
  - **Hồ sơ**: form 25 trường, ảnh, chứng chỉ;
  - **Lịch làm việc** (`/doctors/$userKey/schedule`): mẫu tuần, sinh lịch theo khoảng ngày, lưới 15 ngày;
  - **Gói / nhóm / thông tin mở rộng**: ghi chung vào một túi JSON `extra_info`.
- Chức danh được ghi ngay khi chọn, không chờ nút "Xác nhận".

**Danh sách hồ sơ cá nhân** (`/patients`, feature `patients`)
- Danh sách và bộ lọc. Các thao tác trên hồ sơ:
  - đặt hồ sơ chính, đổi mật khẩu, xoá hồ sơ;
  - thêm mới (tạo luôn tài khoản nếu số điện thoại chưa có), xem / sửa;
  - đổi số điện thoại, đồng bộ phòng khám, chỉ định CSYT;
  - gửi SMS / Email / thông báo app tới từng hồ sơ;
  - **đặt lịch hẹn**: cột riêng trên danh sách, ẩn với CSYT bảo hiểm.
- **Thông tin đầy đủ** (`/patients/$code`):
  - lịch sử khám, xét nghiệm, chẩn đoán hình ảnh, đơn thuốc, bảo hiểm;
  - ghi phiếu khám, ký số Viettel-CA, báo cáo sức khoẻ PDF.
- Chiều cao, cân nặng, BMI chỉ hiện khi là số dương; còn lại hiện "—".

**Lịch hẹn** (feature `appointments`) gồm hai màn cùng một khuôn:
- **Tại CSYT** (`/schedules`) và **Tư vấn online** (`/schedules-online`, cờ `is_online`).
- Hai tab Hôm nay / Tổng hợp. Bác sĩ có thêm bộ lọc "N giờ tới".
- Máy trạng thái và thao tác: xem mục 5.1.
- Chi tiết lịch hẹn:
  - xem / sửa triệu chứng (khi đang chờ), đính kèm file, thông tin đặt lịch hiển thị;
  - thông tin bổ sung, mã khuyến mại;
  - link "Xem chi tiết gói" khi dịch vụ thuộc gói.
- Các thao tác khác: chỉ định bác sĩ, đổi lịch, huỷ lịch có lý do, xác nhận hoàn thành, đặt lịch hẹn lại, lịch sử,
  hồ sơ KCB.
- **Đặt lịch** dùng chung một hộp với màn hồ sơ:
  - tìm tài khoản theo số điện thoại;
  - chọn hồ sơ (hoặc tạo mới tài khoản / hồ sơ ngay tại đó);
  - chọn CSYT, chi nhánh, dịch vụ, bác sĩ, ngày giờ, mã khuyến mại.

**Gói chuyên sâu** của bệnh nhân (feature `special-package`)
- Bốn màn theo trạng thái gói: Chờ xử lý / Đang thực hiện / Đã hoàn thành / Đã huỷ.
- Trang chi tiết `/special-package/$key` có danh sách lượt.
- Thao tác: mua gói, xác nhận triển khai, huỷ, đặt lại, thêm mã giới thiệu, bật "hoàn thành theo lịch trình".
- Thao tác trên lượt: đặt lịch từ lượt, hoàn thành lượt (kèm e-voucher), đổi ngày dự kiến.
- Vòng đời: xem mục 5.2.

**Đơn hàng** (`/special-products`, feature `special-products`)
- Đơn mua sản phẩm (`order_type = PRODUCT`), ba tab.
- Thao tác: xem chi tiết đơn, xác nhận thanh toán (mặc định "Chuyển khoản"), cập nhật trạng thái giao từng sản phẩm:
  `PAID → PACKAGING → OUT_FOR_DELIVERY → DELIVERED`.
- Cột CSYT của màn này gọi là "Nhà cung cấp".

**Đối tác** (`/collaborations`, feature `collaborations`)
- Danh sách chỉ đọc các đơn đăng ký làm đối tác (CSYT hoặc cộng tác viên) gửi từ form công khai.
- Lọc theo vai trò, trạng thái, ô tìm; xem chi tiết.

**Chat với bệnh nhân** (`/room-chat`, feature `room-chat`)
- Hộp chat hai cột trên Stringee.
- **Đang tắt**: chưa triển khai production; code giữ nguyên.

### 4.3. Chăm sóc toàn diện

Nhóm menu này ẩn với CSYT bảo hiểm.

**Hỗ trợ Covid** (`/covid-support`, điều phối) và **Theo dõi sức khỏe** (`/doctor-health-care`, bác sĩ), feature `covid-support`:
- Hai góc nhìn của cùng **hồ sơ hỗ trợ Covid**:
  - vòng đời `PENDING → ON_TREATMENT → COMPLETED / CANCELLED`;
  - có người xử lý, chú thích, cờ nhắc thông báo;
  - mức nguy cơ (NC 0-4) do backend tổng hợp từ mức cảnh báo của đáp án khảo sát.
- Màn điều phối:
  - lọc trạng thái, nguy cơ, khoảng ngày, bác sĩ; các công tắc "Xử lý bởi tôi" / "Chưa trả lời" / "Chưa xác nhận";
  - thao tác: nhận xử lý, tiếp nhận, hoàn thành, tắt thông báo, chú thích, kết luận;
  - **Thêm hồ sơ**: tìm tài khoản, chọn hồ sơ, Khảo sát (tạo bộ câu hỏi rồi nhận xử lý) hoặc Tái kích hoạt hồ sơ đã kết thúc.
- Màn bác sĩ:
  - danh sách bệnh nhân mạn tính đang theo dõi của chính bác sĩ, kèm thông tin covid;
  - xác nhận hoàn thành, xem chỉ số chưa đọc.
- **Bộ câu hỏi Covid** của một hồ sơ:
  - xem câu trả lời, nhận xét, đánh dấu đã kiểm tra;
  - người xử lý trả lời hộ được.
- Tự làm mới mỗi phút.

**Chỉ số** (`/chronic-records`, feature `chronic-records`)
- Danh sách hồ sơ chăm sóc toàn diện. Trạng thái: 1 Chờ kích hoạt · 2 Đang hoạt động · 3 Ngừng hoạt động.
- Mỗi dòng hiện chỉ số gần nhất (huyết áp, đường huyết, nhịp tim, SpO2, nhiệt độ, BMI, ECG, hô hấp), tô màu theo ngưỡng.
- Thao tác trên dòng:
  - kích hoạt (có / không chỉ định CSYT), chỉ định CSYT, chỉ định bác sĩ;
  - thông báo chung, báo cáo;
  - xem ECG / hô hấp, thăm dò chức năng (Medwand), dự báo sức khoẻ.
- **Thêm hồ sơ** dùng khung chọn hồ sơ chung (tạo được tài khoản / hồ sơ). Hồ sơ vừa tạo mở thẳng hộp Kích hoạt.
- Trang chi tiết `/chronic-records/$patientCode` có các tab:
  - tổng quát, từng loại chỉ số (bảng + biểu đồ), kết luận của bác sĩ (từng lần đo hoặc theo lô);
  - **ngưỡng riêng** của bệnh nhân, bộ câu hỏi Covid;
  - **Dự báo sức khỏe** (feature `chronic-diagnostic`): ba tab bộ câu hỏi (Đột quỵ / Tim mạch, Tiểu đường, Ngưng thở khi
    ngủ) và ba tab tiến trình đo (Huyết áp, Tim phổi / đi bộ 6 phút, Mạch bất thường).

**Ngưỡng tiêu chuẩn** (`/chronic-settings`, feature `chronic-settings`)
- Màn chỉ đọc: các nhóm ngưỡng chung (Huyết áp, Đường huyết, Nhịp tim theo tuổi, BMI, SpO2, Nhiệt độ).
- Mỗi nhóm có thể xem dạng bảng hoặc biểu đồ dải màu.

### 4.4. Nhóm chức năng điều phối

| Màn | Đường dẫn · feature | Nghiệp vụ |
|---|---|---|
| Nghỉ - Lễ | `/holiday` · `holiday` | Ngày nghỉ theo CSYT; thêm / sửa / xoá |
| Hỏi đáp | `/qa` · `qa` | Xem mục 5.4. Hai màn theo loại tài khoản (điều phối / bác sĩ); xuất Excel |
| Export | `/control-export` · `control-export` | Chọn loại dữ liệu (Lịch hẹn · Hỏi đáp · Đánh giá) + khoảng ngày → "Kiểm tra" xem trước → xuất `.xlsx` |
| Đánh giá | `/appointment-rate` · `appointment-rate` | Chỉ đọc: đánh giá sao của bệnh nhân sau lịch hẹn, xem phiếu khảo sát; xuất Excel |
| Danh mục nhóm người dùng | `/groups` · `groups` | Nhóm tài khoản, thêm / bớt thành viên, gửi thông báo cả nhóm. **Module đang tắt** |
| Banner | `/mobile-app-banner`, `/web-app-banner` · `banner` | Banner theo nền tảng (mobile / web), loại (màn home / gian hàng), ngôn ngữ, khoảng ngày hiển thị; ảnh |
| Liên minh CSYT | `/dich-vu-package` · `site-alliance` | Thẻ liên minh theo ngôn ngữ (tiêu đề, ảnh, link, thứ tự). **Module đang tắt** |
| Media stream | `/media-stream` · `media-stream` | Buổi livestream (Facebook / TikTok / YouTube) gắn CSYT. `DRAFT → PENDING → STARTED → ENDED`, hoặc `CANCELLED`; không xoá |
| Tin tức chung | `/news` · `news` | Thẻ tin dẫn link (tiêu đề, mô tả, ảnh, web link) theo ngôn ngữ. Nháp → Duyệt đăng (có thể kèm thông báo) |
| Tin tức giảm giá | `/promotion-news` · `news` | Như tin tức chung, cho tin khuyến mãi |
| Tin tức Popup | `/broadcast-news` · `news` | Popup trên app, tách Mobile / Web |
| Cấu hình QC KIOSK | `/ads` · `ads` | Quảng cáo cho kiosk theo ngôn ngữ: Ảnh · Video · Playlist. Nháp → Duyệt đăng → bật / tắt hiển thị |
| Thông báo | `/announcement` · `announcement` | Xem mục 5.6 |

### 4.5. Giao dịch

- **Chờ thanh toán** (`/payment-processing`) và **Lịch sử thanh toán** (`/payment-history`), feature `payments`:
  - cùng một danh sách order; Lịch sử có thêm ô lọc trạng thái;
  - "Xác nhận" thanh toán một order chưa trả, chọn phương thức Tiền mặt / Chuyển khoản / Qua App;
  - "Hoàn tiền" chưa được hỗ trợ.
- **Đối soát doanh thu** (`/payment-export`, feature `payment-export`):
  - trình xuất báo cáo: chọn loại + CSYT (+ chi nhánh) + khoảng ngày → kiểm tra → xuất Excel có dòng tổng, ghi chú,
    chỗ ký;
  - hai loại đang dùng: **Dịch vụ thu hộ** và **Phí dịch vụ Medihome** (chỉ tài khoản hệ thống, nhập % phí);
  - hai loại "1.1 / 1.2" đã viết nhưng đang comment như app cũ.

### 4.6. Cài đặt gói dịch vụ

**Gói chuyên sâu** (`/site-special-package`, feature `site-special-package`): CSYT cài đặt các gói để bán.

```
Gói ── 1:n ── Dịch vụ ── 1:n ── Item (chỉ gói bảo hiểm)
 ├─ CSYT áp dụng   ├─ E-voucher (kho mã của gói)   ├─ Ảnh (thumbnail + ảnh)
 ├─ Danh mục (liên kết bằng TÊN)   └─ Cấu hình chuyên sâu (extra_info JSON)
```

- Mã gói khi tạo được ghép thành `LANG-SITECODE-đuôi`.
- Có giá, chiết khấu cho hệ thống, ưu tiên hiển thị, ngôn ngữ, "hoàn thành theo lịch trình", "dùng một lần là xong".
- Từng dịch vụ có công tắc **"Tự động gán e-voucher"**. Bật mà kho voucher trống thì có cảnh báo, nhưng không chặn.
- Cấu hình chuyên sâu (`extra_info`):
  - điều kiện đặt lịch "T+n", cửa sổ ngày đặt lịch;
  - xác nhận item, số lần huỷ tối đa, câu báo vượt hạn mức…
- Dịch vụ, item, ảnh, CSYT áp dụng, voucher được **lưu ngay**. Chỉ thông tin chung và `extra_info` đi theo nút "Lưu" của gói.
- Nhập Excel (gói, dịch vụ, item, voucher). Nhân bản gói sang CSYT khác; mã e-voucher không được sao chép.

**Cài đặt danh mục** (`/special-category`) và danh mục sản phẩm (`/special-product-category`), feature `special-category`:
- Danh mục gói / sản phẩm theo ngôn ngữ, có ảnh.
- Danh mục sản phẩm có thêm "Đặt làm nổi bật".

**Dịch vụ lẻ** (`/online-service-package`, feature `online-service-package`):
- Dịch vụ của từng CSYT để đặt lịch: tên, mã, giá, chuyên khoa, loại, hoạt động.
- Nhập Excel theo CSYT đang lọc.

### 4.7. Cài đặt sản phẩm

- **Sản phẩm** (`/site-special-product`, feature `site-special-product`):
  - sản phẩm của nhà cung cấp: loại, giá, số lượng, ưu tiên, hoạt động, hiển thị trên app; ảnh;
  - loại `MEDICHINE` (gõ nhầm trong dữ liệu) được đọc là "Thuốc"; lưu lại thì ghi đúng `MEDICINE`.
- **Cài đặt danh mục** sản phẩm: xem 4.6.

### 4.8. Cài đặt hệ thống

| Màn | Feature | Nghiệp vụ |
|---|---|---|
| Nhà cung cấp DV | `sites` | Danh sách CSYT (6 bộ lọc, sắp xếp, bật / tắt), form tạo / sửa (ảnh đại diện, banner), **chi nhánh** (`/sites/$code/branches`), thông tin cấu hình (OAuth client, API tích hợp), ảnh mặc định gói / sản phẩm |
| Quản lý khu vực | `states` | Khu vực = một tỉnh / thành chọn từ danh mục hành chính; CSYT tham chiếu khu vực. Không thêm khu vực cho tỉnh đã có |
| Danh sách phòng ban | `departments` | Danh mục phẳng |
| Danh sách chuyên khoa | `specialization` | Danh mục đa ngữ |
| Danh sách chức danh | `professional-title` | Danh mục đa ngữ |
| Cấu hình danh mục trên app | `app-common` | Cặp khoá → nội dung / link dùng trên app. Ba khoá chứa **JSON** (loại CSYT, đơn vị bán, nhóm khách hàng) làm nguồn ô chọn ở màn CSYT và màn gói, sửa bằng trình soạn JSON |
| Mã khuyến mại | `util-promotion` | Mã giảm giá theo ba đối tượng (lịch hẹn · gói · đơn hàng): đơn vị đ / %, giá trị, giảm tối đa, số lượng, kiểu áp dụng, ngày hết hạn, ảnh; gắn danh sách gói / sản phẩm; lịch sử áp dụng; nhập Excel. Số tiền giảm do backend tính |
| Bảo hiểm | `life-insurance` | Danh mục gói bảo hiểm sức khoẻ tư nhân (loại, nhà cung cấp) mà hồ sơ bệnh nhân trỏ tới |
| Gợi ý triệu chứng | `help-symptom` | Gợi ý triệu chứng theo ngôn ngữ, gắn chuyên khoa |
| Danh mục đánh giá | `rating-comment` | Câu nhận xét gợi ý theo số sao (1-5) và ngôn ngữ |
| Cài đặt mẫu thông báo | `message-setting` | Chỉ sửa: tiêu đề + nội dung ba thứ tiếng của các mẫu backend gieo sẵn (SMS không có tiêu đề) |
| Bộ câu hỏi | `interview-setting` | Ba màn lồng nhau Bộ câu hỏi → Câu hỏi → Câu trả lời, theo ngôn ngữ và cấp độ. Câu trả lời có **mức cảnh báo** và **câu hỏi liên quan** (nhảy câu). Chỉ `ORG_ADMIN` |

### 4.9. Quản lý Station

Feature `stations`:
- **Cấu hình Station** (`/station-setting`): thiết bị KIOSK / FAMILY_HUB đặt tại CSYT; thêm, sửa, bật / tắt.
- **Danh sách đánh giá** (`/station-rating`): đánh giá sao gửi từ thiết bị, lọc theo trạm (cả trạm đã tắt) và khoảng ngày.

### 4.10. Quyền hệ thống (không nằm trong menu nghiệp vụ)

- **Quyền** (`authority`): danh sách vai trò.
- **Đối tượng** (`organization`): gán quyền cho loại đối tượng.
- **Danh sách tài khoản** (`users`):
  - tài khoản nhân viên: cấp vai trò, chi nhánh, đổi mật khẩu, thiết bị đăng nhập;
  - xem "Hồ sơ cá nhân" của tài khoản bệnh nhân.

---

## 5. Luồng nghiệp vụ chính

### 5.1. Lịch hẹn

```
Đặt lịch ──► PENDING (Đang chờ) ──Tiếp nhận──► IN_PROGRESS (Đang thực hiện) ──Xác nhận hoàn thành──► COMPLETED
                 │   (cần đã thanh toán)                                                              │
                 ├──Đổi lịch (bác sĩ / ngày / giờ) ─► PENDING                                         └─► Đặt lịch hẹn lại
                 └──Hủy lịch (lý do tuỳ chọn) ─► CANCELLED
```

- **Tiếp nhận** chỉ làm được khi lịch đã thanh toán. Chưa thanh toán thì hệ thống báo người dùng sang "Giao dịch / Chờ
  thanh toán" xác nhận trước.
- **Chỉ định bác sĩ** làm được ở PENDING và IN_PROGRESS. Bác sĩ không tự đổi lịch hay chỉ định được.
- **Xác nhận hoàn thành**: lễ tân không làm được; bác sĩ làm ngay ở cột Check-In. Xong thì tự mở "Đặt lịch hẹn lại", trừ
  khi dịch vụ thuộc gói.
- Không có đường quay lui (IN_PROGRESS → PENDING, CANCELLED → …), và không huỷ được khi đang thực hiện.
- Lịch đặt từ một lượt của gói có link sang trang chi tiết gói.

### 5.2. Gói chuyên sâu

```
Mua gói ─► UNPAID (Chờ thanh toán) ──thanh toán──► PENDING (Chờ xử lý) ──Xác nhận triển khai──► IN_PROGRESS ──► COMPLETED
              └──Hủy (chưa thanh toán)──► CANCELLED                                            (backend tự hoàn thành)
COMPLETED / CANCELLED ──Đặt lại──► mua một gói mới
```

- **Mua gói**: chọn hồ sơ bằng khung chọn hồ sơ chung, chọn gói, xác nhận. Hệ thống tạo gói kèm order. Thanh toán được
  xác nhận ở màn Giao dịch.
- **Gói đã thanh toán thì không huỷ được** ("Gói đã được thanh toán, không thể hủy.").
- **Lượt** (mỗi dịch vụ của gói):
  - trạng thái `PENDING` Chưa thực hiện → `IN_PROGRESS` → `COMPLETED`, hoặc `CANCELLED`;
  - với gói đang thực hiện:
    - **đặt lịch từ lượt**: chỉ khi lượt không phải E-voucher và đang trong cửa sổ đặt lịch "T+n";
    - **hoàn thành lượt** (có hoặc không kèm lịch; e-voucher đã nhận bị khoá);
    - **đổi ngày dự kiến**: không được chọn ngày quá khứ; đổi ngày của lượt đã có lịch thì lượt về chưa đặt.
- Gói "dùng một lần là xong": một lượt bất kỳ đã có lịch thì ẩn đặt lịch / hoàn thành ở các lượt còn lại.
- Gói bảo hiểm: khi mọi lượt của một dịch vụ đã xong thì có dòng "Đặt lịch" để tạo lượt mới.
- Mã giới thiệu: thêm được một lần ở gói chờ xử lý / đang thực hiện; không áp dụng cho gói bảo hiểm.

### 5.3. Thanh toán (order)

| Trạng thái | Nhãn | Chuyển |
|---|---|---|
| `UNPAID` | Chưa thanh toán | "Xác nhận" ở Chờ thanh toán → đã thanh toán |
| `PAID` | Đã thanh toán | "Hoàn tiền": chưa hỗ trợ |
| `REFUND` | Đã hoàn tiền | — |
| `CANCELLED` | Giao dịch hủy | — |

Sau khi xác nhận thanh toán: lịch hẹn được đánh dấu đã thanh toán (tiếp nhận được), gói chuyển sang Chờ xử lý. Phần
chuyển này do backend xử lý.

### 5.4. Hỏi đáp cộng đồng

```
Bệnh nhân gửi câu hỏi ─► (Điều phối) gán chuyên khoa ─► (Bác sĩ chuyên khoa / điều phối) Nhận xử lý
   ─► Trả lời │ Đánh dấu vi phạm │ Huỷ xử lý ─► (Điều phối) Xuất bản / thu hồi
```

- Không có "gán bác sĩ": bác sĩ thấy câu hỏi đúng chuyên khoa của mình ở tab "Câu hỏi mới", tự nhận; câu đã nhận nằm ở
  "Câu hỏi của tôi".
- Loại câu hỏi: đã trả lời · chưa trả lời · vi phạm · đã đăng · chưa đăng.

### 5.5. Chăm sóc từ xa

- **Covid**: hồ sơ mới được tạo bằng khảo sát `COVID_SURVEY` và được nhận xử lý ngay. Bệnh nhân trả lời bộ câu hỏi định
  kỳ trên app; backend tính mức nguy cơ. Người xử lý / bác sĩ đánh dấu đã kiểm tra, nhận xét, kết luận, rồi hoàn thành.
  Hồ sơ đã kết thúc có thể tái kích hoạt.
- **Chăm sóc toàn diện**: hồ sơ được kích hoạt (có thể chỉ định CSYT), chỉ định bác sĩ. Thiết bị / app gửi chỉ số đo;
  bảng tô màu theo **ngưỡng chung** (Ngưỡng tiêu chuẩn) hoặc **ngưỡng riêng** của bệnh nhân. Bác sĩ đọc, gửi kết luận
  từng lần đo hoặc theo lô; số chỉ số chưa đọc hiện ở danh sách.

### 5.6. Thông báo tới người dùng app

| Kênh | Nơi gửi | Cách gửi |
|---|---|---|
| Thông báo đẩy hẹn giờ theo nhóm (topic) | Thông báo (`/announcement`) | Soạn → chọn nhóm người dùng + ngày + giờ tròn → Duyệt đăng; backend gửi đúng giờ. Vòng đời `DRAFT → SCHEDULED → SENDING → SENT`; sửa khi nháp / đã duyệt; không xoá khi đang gửi |
| Gửi ngay SMS / Email / thông báo app | Hồ sơ cá nhân, Nhóm người dùng | Tới một người hoặc một nhóm |
| Thông báo kèm tin | Duyệt đăng tin tức | Theo cờ thông báo của tin |
| Mẫu nội dung | Cài đặt mẫu thông báo | Ba thứ tiếng |

---

## 6. Tính năng tạm tắt / chưa đưa vào

| Tính năng | Tình trạng |
|---|---|
| Chat với bệnh nhân (`/room-chat`) | Code đủ, quyền để rỗng — tắt với mọi vai trò |
| Danh mục nhóm người dùng, Liên minh CSYT | Cờ module tắt như app cũ |
| Đối soát loại 1.1 / 1.2, chat từ dòng lịch hẹn | Đã viết, comment như app cũ |
| Đơn vị tính (`unit`) | Không dựng màn: backend chỉ có API đọc; danh mục đã dùng trong đơn thuốc |
| Bật / tắt bộ câu hỏi | Bỏ như app cũ, chờ server sẵn sàng |
| Thay đổi của app cũ sau mốc fork | Policy import, Nhật ký hoạt động, Turnstile ở màn đăng nhập, thông báo thời gian thực, gói mở chi tiết theo trạng thái, tách cột Danh mục đánh giá… — chưa port (`TRANG-THAI.md` mục 📌) |

---

## 7. Luật giao diện chung (áp cho mọi màn)

Tóm tắt; bản đầy đủ ở `.claude/CLAUDE.md` mục 4.

- **Danh sách**:
  - ô tìm chính ở thanh đầu, mọi bộ lọc khác trong drawer bộ lọc;
  - giá trị mặc định của bộ lọc cũng là giá trị lọc (làm sáng phễu); bộ lọc đã xoá giữ khoá rỗng trên URL;
  - bảng phân trang luôn hiện tổng số bản ghi;
  - không có thanh cuộn ngang ở 1440px.
- **Trạng thái hoạt động** một dạng duy nhất: "Đang hoạt động" / "Ngừng hoạt động". Nội dung hiển thị dùng "Hiển thị" / "Ẩn".
- **Form**:
  - giá trị lấy ngầm từ bộ lọc / tab là một ô của form: Thêm thì chọn được, Sửa thì khoá;
  - ô Chi nhánh luôn hiện cạnh ô CSYT.
- **Ô tìm gọi server** chờ 800ms.
- **Drawer**: không có chân trang; thao tác nằm ở thanh đầu; tiêu đề là tên ngắn nhất.
- **Ngõ cụt** (trống / lỗi / 404) dùng một khối chung: icon, câu báo, bước tiếp, "Về trang chủ".
- **Từ ngữ**: gọi là "CSYT"; ô trống hiện "—"; tiền hiện "đ".
- **Tìm bệnh nhân để thao tác** (đặt lịch, mua gói, thêm hồ sơ covid / chăm sóc toàn diện) qua **một khung chọn hồ sơ**:
  gõ số mới tìm, tạo được tài khoản / hồ sơ, hồ sơ vừa tạo đi thẳng bước tiếp.

---

## 8. Tình trạng port và review (27/11/2026)

- Đã port đủ bảy đợt của kế hoạch. Người dùng review từng màn theo nhịp "một ý → một commit".
- **Đã review xong**:
  - hồ sơ (Thông tin đầy đủ), CSYT, lịch hẹn (Đợt 3), gói chuyên sâu và cài đặt gói (Đợt 4), Đợt 5 (giao dịch, export);
  - Đợt 6 nhóm 1-4: danh mục, nội dung, station, dịch vụ lẻ, sản phẩm, đơn hàng, mã khuyến mại…;
  - Bộ câu hỏi, Hỏi đáp, Trang chủ (trừ khối Thống kê hỏi đáp), **Hỗ trợ Covid**.
- **Tiếp theo**: khối "Thống kê hỏi đáp" của Trang chủ → Chỉ số (Chăm sóc toàn diện) → Đợt 7.
- Trạng thái chi tiết và các quyết định: `TRANG-THAI.md`. Lịch sử review từng màn: mục "Review" trong README của feature.
