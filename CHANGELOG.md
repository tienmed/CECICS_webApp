# Changelog

## [v0.11.14] - 19/12/2026, 08:16:00 (GMT+7)

### Fixed & Improved
- **Siết chặt cổng lọc chuyên ngành Mô phỏng Lâm sàng cho Bản tin Điểm tin Quốc tế (`CECICS Simulation Digest`)** (`src/lib/simulation-crawler.ts`, `scripts/simulation_digest_cron.ts`, `tests/simulation-digest.test.ts`, `.agents/rules/dynamic_paths_and_digest_ops.md`):
  - Khắc phục triệt để tình trạng truy vấn Europe PMC lỏng (`ABSTRACT:"simulation" AND ABSTRACT:"in situ"`) làm lọt bài vật liệu/điện hóa (*In-situ Rapid Laser Fabrication ... Water Electrolyzer*) vào `⭐ TIÊU ĐIỂM HỌC THUẬT TUẦN`.
  - Khóa truy vấn `CLINICAL_SIMULATION_EPMC_QUERY` vào nhóm mô phỏng y khoa & tạp chí lõi (*Simulation in Healthcare*, *Advances in Simulation*, *Clinical Simulation in Nursing*), kết hợp hàm `evaluateClinicalSimulationRelevance()` (loại trừ cứng vật liệu/điện hóa/vật lý tính toán, yêu cầu đồng thời 2 trụ cột sư phạm mô phỏng + bối cảnh lâm sàng/giáo dục y khoa, xếp hạng Tiêu điểm theo điểm phù hợp giảm dần).
  - Thêm cổng chặn chuyên ngành & dừng gửi email nếu `verifiedArticles.length === 0` tại `scripts/simulation_digest_cron.ts`; lưu quy tắc `[P0-CECICS-DIGEST-CLINICAL-RELEVANCE]` vào `.agents/rules/dynamic_paths_and_digest_ops.md`.
- **Kiểm thử & Xác minh**: `tsc --noEmit` (0 lỗi), Vitest (`simulation-digest.test.ts` 5/5 PASS, `simulation-digest-history.test.ts` 3/3 PASS), truy vấn live Europe PMC trả về 6/6 bài đúng định hướng mô phỏng lâm sàng trong `2.2s`.

## [v0.11.13] - 18/12/2026, 18:42:00 (GMT+7)

### Added & Improved
- **Hiển thị toàn bộ danh sách Văn bản đi đã tạo trên E-Office (`/app/outgoing-document`) & phân nhóm tiện tra cứu ngay tại `/hanh-chinh?tab=van-ban-di`** (`src/lib/eoffice-browser-client.ts`, `src/components/EofficeOutboxPanel.tsx`):
  - Bổ sung `eoBrowserFetchOutgoingDocuments` gọi trực tiếp `POST https://eofficeapi.pnt.edu.vn/api/v1/VanBanDis/Page` lấy danh sách văn bản đi thật (kèm số ký hiệu, ngày ký `dd/mm/yyyy`, trích yếu, sổ văn bản, loại văn bản, người ký, đơn vị soạn, nơi nhận, tệp đính kèm và trạng thái Bản Nháp / Đã lưu hành).
  - Bổ sung thanh **Phân nhóm văn bản tiện tra cứu** theo 4 tiêu chí (`📘 Sổ văn bản`, `📑 Loại văn bản`, `🏷️ Trạng thái`, `📅 Tháng ký`) có thu gọn/mở rộng từng nhóm, bộ chọn **Năm** (`2026`, `2025`, `Tất cả`), lọc nhanh **Nháp / Đã lưu hành** và ô tìm kiếm tức thì.
  - Hỗ trợ bấm **`📢 Lưu hành`** trực tiếp trên mọi bản Nháp (kể cả phiếu đã tạo trước đó trên E-Office).
- **Kiểm thử & Xác minh**: Vitest (`17/17 PASS`), `tsc --noEmit` (0 lỗi), Vercel Production `READY` (`HTTP 200 OK`).

## [v0.11.12] - 18/12/2026, 18:33:00 (GMT+7)

### Fixed
- **Khắc phục lỗi `Api Key was not provided` khi trình duyệt gọi trực tiếp `eofficeapi.pnt.edu.vn/api/v1/`** (`src/lib/eoffice-browser-client.ts`):
  - Bổ sung header `apiKey` công khai chuẩn của frontend E-Office PNT vào toàn bộ lời gọi `Authentication/LoginGoogle`, `Authentication/verify`, `SoVanBans/GetAll`, `LoaiVanBans/GetAll`, `VanBanDis/Insert`, `DonVis/GetDepartmentAndUser` và `CongViecs/Insert`.
  - Xác minh thực tế gọi `eofficeapi.pnt.edu.vn/api/v1/Languages/getActiveLanguages` kèm `apiKey` trả về `HTTP 200 OK` + `Access-Control-Allow-Origin: *`.
- **Kiểm thử & Xác minh**: Vitest (`17/17 PASS`), `tsc --noEmit` (0 lỗi), Vercel Production `READY` (`HTTP 200 OK`).

## [v0.11.11] - 18/12/2026, 18:24:00 (GMT+7)

### Fixed & Improved
- **Khắc phục triệt để lỗi `Không thể kết nối tới máy chủ đăng nhập E-Office PNT (eofficeapi.pnt.edu.vn)` trên Vercel Production** (`src/lib/eoffice-browser-client.ts`, `src/app/api/eoffice/session/route.ts`, `src/app/api/eoffice/outbox/record/route.ts`, `src/components/EofficeOutboxPanel.tsx`):
  - Nguyên nhân gốc: Máy chủ Vercel chạy ở data center nước ngoài nên bị tường lửa/chuỗi chứng chỉ TLS của `eofficeapi.pnt.edu.vn` từ chối kết nối (HTTP 502), trong khi `eofficeapi.pnt.edu.vn/api/v1/*` cho phép CORS trực tiếp từ trình duyệt người dùng (`Access-Control-Allow-Origin: *`).
  - Chuyển toàn bộ lời gọi `Authentication/LoginGoogle`, `Authentication/verify`, `SoVanBans/GetAll`, `LoaiVanBans/GetAll`, `VanBanDis/Insert` (hỗ trợ tệp đính kèm lên tới 10 MB), `DonVis/GetDepartmentAndUser` và `CongViecs/Insert` sang **gọi trực tiếp từ trình duyệt người dùng** bằng `src/lib/eoffice-browser-client.ts`.
  - Backend Vercel chỉ cấp Google OAuth `access_token` của phiên đăng nhập hiện tại (`GET /api/eoffice/session`) và ghi nhận lịch sử các phiếu đã có `vbId` thật trên E-Office (`POST /api/eoffice/outbox/record`).
- **Kiểm thử & Xác minh**: Vitest (`17/17 PASS`), `tsc --noEmit` (0 lỗi), Vercel Production `READY` (`HTTP 200 OK`).

## [v0.11.10] - 18/12/2026, 18:17:00 (GMT+7)

### Removed & Simplified
- **Gỡ bỏ hoàn toàn phương án đăng nhập tài khoản/mật khẩu E-Office, chỉ giữ duy nhất đăng nhập bằng Google (`cecics@pnt.edu.vn`)** (`src/components/EofficeOutboxPanel.tsx`, `src/app/api/eoffice/session/route.ts`):
  - Xóa form dự phòng nhập username/password E-Office khỏi `/hanh-chinh?tab=van-ban-di` và tinh gọn `POST /api/eoffice/session` chỉ xác thực qua Google OAuth.
- **Kiểm thử & Xác minh**: Vitest (`17/17 PASS`), `tsc --noEmit` (0 lỗi), Vercel Production `READY` (`HTTP 200 OK`).

## [v0.11.9] - 18/12/2026, 18:08:00 (GMT+7)

### Added & Improved
- **Kích hoạt & lưu phiên E-Office PNT trên trình duyệt bằng tài khoản Google (`@pnt.edu.vn`)** (`src/lib/auth.ts`, `src/lib/eoffice-api-client.ts`, `src/app/api/eoffice/session/route.ts`, `src/components/EofficeOutboxPanel.tsx`):
  - Lưu `googleAccessToken` trên server-side trong NextAuth v5 JWT callback (`src/lib/auth.ts`, không lộ ra HTML) và bổ sung `eoLoginWithGoogle` gọi trực tiếp `POST https://eofficeapi.pnt.edu.vn/api/v1/Authentication/LoginGoogle?token=...`.
  - `GET /api/eoffice/session` tự động đổi Google OAuth token đang đăng nhập sang phiên E-Office (`HttpOnly` cookie `cecics_eo_token`); `POST /api/eoffice/session` hỗ trợ `{ mode: 'google' }` hoặc tự kích hoạt `signIn('google')` lấy mã phiên mới.
  - Cập nhật giao diện `/hanh-chinh?tab=van-ban-di` với nút chính **Đăng nhập E-Office bằng tài khoản Google (@pnt.edu.vn)** và thu gọn đăng nhập tài khoản/mật khẩu thành phương án dự phòng.
- **Kiểm thử & Xác minh**: Vitest (`17/17 PASS`), `tsc --noEmit` (0 lỗi), Vercel Production `READY` (`HTTP 200 OK`).

## [v0.11.8] - 18/12/2026, 17:58:00 (GMT+7)

### Added & Improved
- **Bổ sung nút & Modal kích hoạt Lưu hành (Phát hành) văn bản đi ngay tại `/hanh-chinh?tab=van-ban-di`** (`src/lib/eoffice-api-client.ts`, `src/app/api/eoffice/publish/route.ts`, `src/components/EofficeOutboxPanel.tsx`, `src/core/eoffice-types.ts`, `src/lib/eoffice-outbox.ts`):
  - Bổ sung `eoFetchRecipients` (`DonVis/GetDepartmentAndUser`) và `eoPublishOutgoingDocument` (`CongViecs/Insert`, `isPhatHanh=true`) gọi trực tiếp REST API E-Office bằng phiên `HttpOnly` cookie của trình duyệt.
  - Trên mỗi phiếu Nháp (`draft_saved_on_eo`), hiển thị nút **`📢 Lưu hành`** mở Modal chọn đơn vị/cá nhân nhận thật từ E-Office theo vai trò (`Thông báo / Lưu hành`, `Chủ trì`, `Phối hợp`) và nhập thông điệp phát hành trước khi xác nhận.
  - Sau khi E-Office xác nhận lưu hành thành công, tự động cập nhật trạng thái phiếu sang **`published_on_eo`** (`📢 Đã lưu hành (Phát hành) trên EO`) trên Google Sheets Production.
- **Kiểm thử & Xác minh**: Vitest (`17/17 PASS`), `tsc --noEmit` (0 lỗi), GAS build đồng bộ, Vercel Production `READY` (`HTTP 200 OK`).

## [v0.11.7] - 18/12/2026, 17:48:00 (GMT+7)

### Added & Improved
- **Đẩy thẳng 1-click Văn bản đi (kèm tệp đính kèm) từ Vercel lên E-Office PNT — chạy trên mọi máy tính chỉ cần trình duyệt web** (`src/lib/eoffice-api-client.ts`, `src/app/api/eoffice/session/route.ts`, `src/app/api/eoffice/push-direct/route.ts`, `src/components/EofficeOutboxPanel.tsx`, `src/lib/eoffice-outbox.ts`):
  - Bổ sung client REST API gọi trực tiếp `https://eofficeapi.pnt.edu.vn/api/v1/` (`Authentication/Login`, `Authentication/verify`, `SoVanBans/GetAll`, `LoaiVanBans/GetAll`, `VanBanDis/Insert`).
  - Cho phép người dùng trên bất kỳ máy tính nào đăng nhập tạo phiên E-Office ngay trên trình duyệt tại `/hanh-chinh?tab=van-ban-di` (lưu JWT vào `HttpOnly; Secure` cookie cho các đợt đẩy sau, tuyệt đối không lưu mật khẩu vào cơ sở dữ liệu).
  - Bấm **`🚀 Đẩy thẳng lên E-Office (Lưu Nháp)`** để đẩy trực tiếp biểu mẫu + tệp đính kèm lên `outgoing-composed-document`; **App chỉ ghi nhận các phiếu đã lưu thành công trên E-Office (có `vbId` thật)**, bỏ hoàn toàn hàng đợi trung gian và không cần cài đặt source code hay Python trên máy người dùng.
- **Kiểm thử & Xác minh**: Vitest (`tests/eoffice-outbox.test.ts`, `tests/eoffice-proposals.test.ts`, `tests/release-notes.test.ts` — 17/17 PASS), `tsc --noEmit` (0 lỗi), Vercel Production `READY` (`HTTP 200 OK`).

## [v0.11.6] - 18/12/2026, 17:35:00 (GMT+7)

### Added & Improved
- **Đính kèm tệp văn bản đi trực tiếp từ trình duyệt & tự động đẩy sang E-Office** (`src/components/EofficeOutboxPanel.tsx`, `src/lib/eoffice-outbox.ts`, `src/app/api/eoffice/outbox/route.ts`, `src/app/api/eoffice/outbox/[id]/file/route.ts`, `scripts/eoffice_push_outgoing.py`, `src/core/eoffice-types.ts`):
  - Thay ô nhập đường dẫn tay bằng bộ chọn tệp trực tiếp (`<input type="file">`, hỗ trợ `.pdf`, `.doc`, `.docx`, `.xls`, `.xlsx`, `.png`, `.jpg`, tối đa 3 MB) ngay trong biểu mẫu tạo phiếu tại `/hanh-chinh?tab=van-ban-di`.
  - Hỗ trợ `multipart/form-data` trên `POST /api/eoffice/outbox`, lưu tệp đính kèm Hybrid 2 lớp (chia mảnh base64 vào tab `EofficeOutboxFiles` trên Google Sheets Production + thư mục `data/eoffice_outbox_files/` trên local) và mở API tải tệp `GET /api/eoffice/outbox/[id]/file` (bảo vệ RBAC / Bearer).
  - Nâng cấp `scripts/eoffice_push_outgoing.py` tự động tải tệp đính kèm từ Production API về thư mục tạm, upload thẳng vào mục `File vb đi` trên `outgoing-composed-document`, rồi xóa sạch tệp tạm ngay sau khi lưu Nháp.
- **Kiểm thử & Xác minh**: Vitest (`tests/eoffice-outbox.test.ts`, `tests/eoffice-proposals.test.ts`, `tests/release-notes.test.ts`), Pytest (`tests/test_eoffice_push_outgoing.py`), `tsc --noEmit` (0 lỗi), GAS build đồng bộ.

## [v0.11.5] - 18/12/2026, 17:27:00 (GMT+7)

### Added & Improved
- **Bổ sung nút & giao diện Tạo phiếu Văn bản đi (E-Office) trực tiếp trên `/hanh-chinh`** (`src/components/EofficeOutboxPanel.tsx`, `src/app/(app)/hanh-chinh/page.tsx`, `src/lib/eoffice-outbox.ts`, `src/app/api/eoffice/outbox/route.ts`, `scripts/eoffice_push_outgoing.py`):
  - Hiển thị nút nổi bật **`📤 Tạo phiếu VB đi (EO)`** ngay trên Header `/hanh-chinh` và Tab **`📤 Văn bản đi (E-Office)`** (`?tab=van-ban-di`) với biểu mẫu đầy đủ (Trích yếu, 7 Sổ văn bản thật của CECICS, Loại văn bản, Số/ký hiệu tùy chọn, Ngày ký `dd/mm/yyyy`, Nơi nhận, Ghi chú, Đường dẫn tệp đính kèm) và danh sách hàng đợi kèm nút mở thẳng Nháp `outgoing-composed-document?type=edit&vbId=...`.
  - Nâng cấp `src/lib/eoffice-outbox.ts` sang lưu trữ **Hybrid 2 lớp** (Google Sheets Production tab `EofficeOutbox` khi `DATA_MODE=sheets` + fallback atomic JSON local), đảm bảo phiếu tạo trên `https://cecicswebapp.vercel.app/hanh-chinh` bền vững trên môi trường Serverless.
  - Bổ sung cờ `--api-url` cho `scripts/eoffice_push_outgoing.py` để Local Bridge lấy phiếu `draft_pending` từ Production API và cập nhật kết quả (`eo_doc_number`, `vbId`, `eo_detail_url`) ngược về web.
- **Kiểm thử & Xác minh**: Vitest (`tests/eoffice-outbox.test.ts`, `tests/eoffice-proposals.test.ts`, `tests/release-notes.test.ts` — 16/16 PASS), Pytest (`tests/test_eoffice_push_outgoing.py` — 2/2 PASS), `tsc --noEmit` (0 lỗi).

## [v0.11.4] - 18/12/2026, 17:17:00 (GMT+7)

### Added & Verified
- **Triển khai & kiểm thử thực tế luồng đẩy văn bản đi dạng Nháp (Draft) từ App lên E-Office (`https://e-office.pnt.edu.vn/app/outgoing-composed-document`)**:
  - Bổ sung kiểu dữ liệu hàng đợi văn bản đi (`EofficeOutboxItem`, `EofficeOutboxStatus`) tại `src/core/eoffice-types.ts`, lớp lưu trữ nguyên tử `src/lib/eoffice-outbox.ts` (`data/eoffice_outbox.json`) và API `/api/eoffice/outbox` (`GET`/`POST`/`PATCH`, bảo vệ RBAC `canAccessAdminEoffice` hoặc `Bearer EOFFICE_INGEST_SECRET`).
  - Xây dựng Local Bridge `scripts/eoffice_push_outgoing.py` dùng phiên `%LOCALAPPDATA%\cecics-eoffice-session` điền đủ trường Ant Design (`Sổ văn bản`, `Số/ký hiệu`, `Loại vb`, `Trích yếu`, `Ngày ký`, `Nơi nhận`, `Ghi chú`, tải lên `File vb đi`), **chỉ bấm `Lưu` (Nháp)**, tuyệt đối không bấm `Phát hành`, và trích xuất `vbId` từ URL chuyển hướng `?type=edit&vbId=...`.
  - **Kiểm thử thực tế trên E-Office PNT PASS 100%**: Đẩy thành công phiếu `EO-OUT-20261218-TEST01` kèm tệp PDF mẫu vào sổ **`Test Demo - CV đi 2026`**, số ký hiệu `462`, mã văn bản `vbId=b9490106-8ead-4882-ab19-d60485afe601`.
  - Bổ sung quy chuẩn vận hành vào `.agents/rules/eoffice_admin_timeline.md`.
- **Kiểm thử & Xác minh**: Vitest (`tests/eoffice-outbox.test.ts`, `tests/eoffice-proposals.test.ts`, `tests/release-notes.test.ts` — 16/16 PASS), Pytest (`tests/test_eoffice_push_outgoing.py` — 2/2 PASS), `tsc --noEmit` (0 lỗi), GAS build đồng bộ.

## [v0.11.3] - 18/12/2026, 17:13:00 (GMT+7)

### Fixed & Synced
- **Truy ngược nội dung văn bản gốc trực tiếp từ E-Office & loại bỏ hoàn toàn mốc email truy ngược** (`src/lib/eoffice-storage.ts`, `scripts/eoffice_daily_report.py`, `data/eoffice_proposals.json`, `tests/eoffice-proposals.test.ts`, `.agents/rules/eoffice_admin_timeline.md`):
  - Dùng phiên đăng nhập E-Office PNT (`https://e-office.pnt.edu.vn/app/view-document?xuLyId=...`) truy ngược trực tiếp dữ liệu gốc cho toàn bộ **19 phiếu** từ `eofficeapi.pnt.edu.vn/api/v1/` (Loại văn bản, Số ký hiệu chuẩn Unicode NFC/Đ, Ngày ban hành/ký, Đơn vị soạn thảo/ban hành, Người ký, Thông điệp chuyển) và trích xuất tóm tắt **37 tệp PDF văn bản gốc** (`File VB`, `File đính kèm`, `Dự thảo văn bản`), xóa sạch tệp tạm sau xử lý.
  - Sửa lỗi không nhận diện tệp PDF do E-Office tách dòng giữa tên tệp và phần mở rộng (`<div>name.</div><span>pdf</span>`) và bổ sung quét đủ `row-1`/`row-2`/`row-3` trong `scripts/eoffice_daily_report.py`.
  - Bổ sung `isEmailBacktrackEvent` trong `src/lib/eoffice-storage.ts` để tự động loại bỏ hoàn toàn mốc `Truy ngược từ Email liên quan` và `Thông báo E-Office (Email)`, bảo đảm `/hanh-chinh` chỉ hiển thị nội dung văn bản gốc từ E-Office.
  - Đồng bộ & xác minh đọc ngược thành công **23/23 phiếu (23 mốc gốc E-Office, 46 PDF gốc, 0 mốc email)** lên **Google Sheets Production (tab `EofficeProposals`)** và `data/eoffice_proposals.json`.
- **Kiểm thử & Xác minh**: Vitest (`tests/eoffice-proposals.test.ts` 11/11, `tests/release-notes.test.ts`), Pytest (`tests/test_eoffice_daily_report.py` 12/12) và `tsc --noEmit` đều PASS 100%.

## [v0.11.2] - 18/12/2026, 17:01:00 (GMT+7)

### Investigated & Audited
- **Khảo sát sơ bộ luồng đồng bộ văn bản đi lên E-Office (`https://e-office.pnt.edu.vn/app/outgoing-composed-document`)**:
  - Xác nhận kiến trúc frontend E-Office PNT chạy Next.js App Router + AG Grid (`/_next/static/chunks/app/app/(EO)/outgoing-composed-document/page-*.js`), gọi backend REST API tại `https://eofficeapi.pnt.edu.vn/api/v1/...`.
  - Xác nhận phiên Playwright tại `%LOCALAPPDATA%\cecics-eoffice-session` đã hết hạn (chuyển hướng client-side sang `/login`, đặt `sessionStorage._red1r3ct_l0g1n`); cần chạy lại `scripts\login_eoffice_session.bat` nếu muốn bắt đầy đủ payload XHR và danh mục dropdown của biểu mẫu tạo văn bản đi.
  - Ghi nhận hiện trạng hệ thống mới có đồng bộ 1 chiều **E-Office → App** (`scripts/eoffice_daily_report.py` + `POST /api/eoffice/ingest`), chưa có luồng đẩy ngược (push) từ App lên E-Office.
- **Kiểm thử & Xác minh**: Vitest (`tests/release-notes.test.ts`) PASS 100%, đồng bộ `apps-script/dist/ALL_IN_ONE_CODE.js` và Graphify AST 0đ.

## [v0.11.1] - 18/12/2026, 16:52:00 (GMT+7)

### Synced & Verified
- **Quét email E-Office 7 ngày gần nhất & đồng bộ lên App theo dõi (`/hanh-chinh`)**:
  - Kết nối Gmail IMAP (readonly) tài khoản công vụ `cecics@pnt.edu.vn` (`[Gmail]/Tất cả thư`), tìm thấy **24 email `[E-OFFICE]`** trong 7 ngày gần nhất (`14/12/2026 – 18/12/2026`), gom nhóm thành **19 luồng văn bản/phiếu trình độc lập** kèm đầy đủ số ký hiệu và đường dẫn `https://e-office.pnt.edu.vn/app/view-document?xuLyId=...`.
  - Truy ngược chéo 219 email trong 14 ngày gần nhất tại hòm thư `cecics@pnt.edu.vn`, ghép thành công **31 email trao đổi chi tiết từ các phòng ban & CECICS** (kèm nội dung tóm tắt và tệp đính kèm) vào **12/19 luồng văn bản**.
  - Đồng bộ thành công qua `mergeAndSaveEofficeProposals` lên cả **Google Sheets Production (tab `EofficeProposals`: 4 → 23 phiếu, xác minh đọc ngược `19/19` phiếu mới)** và `data/eoffice_proposals.json` local.
- **Kiểm thử & Xác minh**: Vitest (`tests/eoffice-proposals.test.ts`, `tests/release-notes.test.ts`) PASS 100%, read-back Google Sheets PASS `23/23`.

## [v0.11.0] - 18/12/2026, 16:42:00 (GMT+7)

### Added & Improved
- **Đăng ký nhiều phòng OSCE & gắn nội dung riêng cho từng phòng** (`src/core/schema.ts`, `src/core/sim-sessions.ts`, `src/core/mutations.ts`, `src/app/(app)/lop-mo-phong/page.tsx`, `src/lib/sim-pdf.ts`, `apps-script/dist/ALL_IN_ONE_CODE.js`):
  - Bổ sung cột cuối tùy chọn `cau_hinh_phong_osce_json` vào bảng `SimClasses` (`OptionalKeys<'SimClasses'>`, tương thích ngược 100% với Google Sheets và dữ liệu local cũ).
  - Bổ sung kiểu & helper chuẩn hóa `OsceRoomConfig`, `parseOsceRoomConfigs`, `syncOsceRoomConfigs`, `validateOsceRoomConfigs` tại `src/core/sim-sessions.ts`: bắt buộc nhập đủ **Kịch bản**, **Bệnh nhân chuẩn** và **Thiết bị/Mô hình** cho từng phòng khi chọn `>= 2` phòng OSCE.
  - Cập nhật `createSimClass`, `reviewSimClass`, `reviewSimClassTech` hỗ trợ lưu danh sách phòng đăng ký (`room_ids`) và cấu hình nội dung từng phòng OSCE (`osce_room_configs`).
  - Nâng cấp giao diện `/lop-mo-phong`: cho phép chọn nhiều phòng OSCE ngay tại Wizard Bước 1 (kèm trạng thái trống/trùng lịch), nhập nội dung từng phòng tại Bước 2 & Modal Thẩm định Kỹ thuật (có nút sao chép nhanh từ phòng đầu), và hiển thị bảng phân bổ từng phòng ngay trên thẻ lớp mô phỏng.
  - Bổ sung Mục 11 bảng phân bổ nội dung từng phòng OSCE trong phiếu PDF Ký số E-Office (`src/lib/sim-pdf.ts`) kèm `escapeHtml` chống vỡ bảng với ký tự y khoa (`<`, `>`, `&`, `"`) và XSS.
- **Quy chuẩn dự án** (`.agents/rules/action_registry_seam.md`): Ghi nhận seam đa phòng OSCE và quy tắc `escapeHtml` cho PDF E-Office.
- **Kiểm thử & Xác minh**: Vitest (`tests/sim-osce-rooms.test.ts`, `tests/release-notes.test.ts` và toàn bộ suite), `tsc --noEmit` (0 lỗi), GAS build đồng bộ, `@verifier` độc lập rà soát & đã khắc phục triệt để 2 phát hiện (escapeHtml + gỡ khối chọn phòng lặp).

## [v0.10.2] - 18/12/2026, 16:36:00 (GMT+7)

### Checked & Audited
- **Rà soát chức năng tạo phiếu trình & đồng bộ E-Office** (`src/app/(app)/hanh-chinh/page.tsx`, `src/app/api/eoffice/**`, `src/lib/eoffice-storage.ts`, `src/lib/sim-pdf.ts`, `scripts/eoffice_daily_report.py`):
  - Xác nhận hệ thống hiện mới hỗ trợ đồng bộ 1 chiều **E-Office → App** (crawler 07:00 sáng + `POST /api/eoffice/ingest`) và xuất biểu mẫu HTML/PDF/DOCX để nộp thủ công; **chưa có** chức năng tạo phiếu trình trực tiếp trên app và đẩy ngược (push) lên E-Office.
  - Phát hiện `.env.local` trên máy hiện tại đang thiếu `CECICS_APP_URL` và `EOFFICE_INGEST_SECRET` (làm crawler chỉ ghi được `data/eoffice_proposals.json` local, chưa đẩy lên Production) cùng một số tệp `.conflict1`/`.conflict2` do đồng bộ OneDrive.
- **Kiểm thử & Xác minh**: Vitest (`tests/eoffice-proposals.test.ts`, `tests/release-notes.test.ts`) PASS 100%, Pytest (`tests/test_eoffice_daily_report.py`) PASS 12/12.

## [v0.10.1] - 18/12/2026, 16:18:00 (GMT+7)

### Fixed
- **Sửa lỗi chớp/nhảy dòng khi chọn nhiều thành viên tham dự thêm** (`src/components/SessionAttendeesPicker.tsx`, `src/app/(app)/lich-giang/page.tsx`):
  - Bỏ sắp xếp lại `candidates` theo `selectedSet` mỗi lần tick checkbox để danh sách đứng yên cố định khi tick chọn nhiều thành viên liên tiếp.
  - Di chuyển vùng thẻ chip đã chọn xuống dưới danh sách checkbox và giữ chiều cao header cố định (`min-h-[20px]`) để loại bỏ hiện tượng giật layout theo chiều dọc.
  - Chuyển callback `onChange` sang functional state updater `setForm((prev) => ...)` tránh mất lựa chọn do stale closure khi bấm nhanh.
- **Sửa lỗi bấm Lưu không lưu lại `khach_moi_emails` trên Google Sheets** (`src/lib/sheets.ts`, `src/lib/repository.ts`):
  - Nguyên nhân gốc: Web App Apps Script đang chạy bản deploy trước v0.10.0 nên bỏ qua trường `khach_moi_emails` và tab `Sessions` trên Google Sheets chưa có cột S (`khach_moi_emails`).
  - Bổ sung `patchSessionExtraAttendeesInSheets` + `ensureSessionAttendeesPersistedInSheets` ghi dự phòng trực tiếp cột `khach_moi_emails` (tự thêm tiêu đề cột `S1` / mở rộng cột nếu thiếu) qua Google Sheets API v4 mỗi khi GAS chưa trả về đúng danh sách đã lưu (tự động trở thành no-op khi GAS được redeploy bản mới).
- **Đồng bộ `APP_VERSION` & Release Notes** (`src/core/release-notes.ts`, `VERSION`, `package.json`): Đồng bộ lên `v0.10.1` giúp pass 100% `tests/release-notes.test.ts`.
- **Quy chuẩn dự án & Toàn cục**: Cập nhật `.agents/rules/gas_calendar_silent_sync_and_time_drift.md` và bổ sung quy tắc giao tiếp tiếng Việt toàn hệ thống `[P0-VIETNAMESE-COMMUNICATION-GLOBAL]` vào `_GLOBAL_RULES`.

## [v0.10.0] - 18/12/2026, 07:47:00 (GMT+7)

### Added & Improved
- **Multi-add thành viên tham dự thêm (Attendees Google Calendar)** (`src/core/schema.ts`, `src/core/mutations.ts`, `src/components/SessionAttendeesPicker.tsx`, `src/app/(app)/lich-giang/page.tsx`, `apps-script/src/calendar.js`, `apps-script/src/store.js`):
  - Bổ sung cột tùy chọn `khach_moi_emails` (`list`) vào cuối bảng `Sessions` (tương thích ngược 100% với dòng 18 cột cũ trên Google Sheets & JSON local) kèm hàm chuẩn hóa `normalizeAttendeeEmails` (dedup, chữ thường, loại organizer `cecics@pnt.edu.vn`).
  - Hỗ trợ lưu & bảo toàn `khach_moi_emails` trong `createSession` / `updateSession` (kéo thả đổi giờ/phòng hoặc email-sync không làm mất khách mời đã thêm).
  - Tạo thành phần `SessionAttendeesPicker` tích hợp trực tiếp trong modal *Tạo / Cập nhật buổi* tại `/lich-giang`: cho phép chọn nhiều nhân sự cùng lúc từ danh sách (ưu tiên hiển thị người ngoài danh sách mặc định ở đầu, gắn nhãn `Mặc định` / `Ngoài CECICS`), nhập nhanh nhiều email ngăn cách dấu phẩy, gỡ từng chip hoặc xóa tất cả; hiển thị huy hiệu `+N khách mời` trên danh sách lịch.
  - Đồng bộ im lặng (`sendUpdates: 'none'`) danh sách `khach_moi_emails` lên Google Calendar (`getSessionAttendeesEmails_`) cho cả buổi `Họp`, `Giảng dạy` và `Coi thi`; `apps-script/src/store.js` tự động mở rộng header cột mới khi cần.
- **Quy chuẩn dự án** (`.agents/rules/gas_calendar_silent_sync_and_time_drift.md`): Ghi nhận quy chuẩn cột `Sessions.khach_moi_emails` và đồng bộ im lặng.
- **Kiểm thử & Xác minh**: `tsc --noEmit` PASS (0 lỗi), Vitest full suite PASS (45/45 file, 250/250 test), `@verifier` độc lập PASS, GAS bundle `apps-script/dist/ALL_IN_ONE_CODE.js` đã đồng bộ.

## [v0.9.2] - 17/12/2026, 11:42:00 (GMT+7)

### Fixed & Improved
- **Danh sách KTV cụ thể để chọn** (`src/core/cecics-staff.ts`, `src/app/(app)/lich-giang/page.tsx`, `src/app/(app)/lop-mo-phong/page.tsx`, `src/core/analytics.ts`):
  - Bổ sung hàm dùng chung `isGroupAccount`, `isDedicatedTechnician`, `getAssignableTechnicians` loại bỏ tài khoản nhóm `U-CECICS-ALL` (`cecics@pnt.edu.vn`), tài khoản ngừng kích hoạt và người ngoài (`la_nguoi_ngoai: true`).
  - Phân nhóm rõ ràng `<optgroup>` giữa **Kỹ thuật viên (KTV) chuyên trách** và **Nhân sự Trung tâm CECICS hỗ trợ**; tự động hiển thị danh sách nhân sự CECICS cá nhân cụ thể ngay cả khi tab `Users` trên Google Sheets chưa gắn cờ `KY_THUAT`.
  - Bảo toàn giá trị KTV cũ đang gán (`(đang gán)`) tại cả `/lich-giang` và `/lop-mo-phong` (kể cả KTV riêng từng buổi).
  - Loại bỏ `U-CECICS-ALL` khỏi biểu đồ cân bằng tải KTV (`techBalance`).
- **Quy chuẩn dự án** (`.agents/rules/action_registry_seam.md`): Bổ sung quy tắc dùng chung `getAssignableTechnicians` cho mọi màn hình chọn KTV.
- **Kiểm thử & Xác minh**: Vitest full suite PASS, `tsc --noEmit` PASS, `npm run build` PASS, GAS bundle `apps-script/dist/ALL_IN_ONE_CODE.js` đã đồng bộ.
