# CECICS WebApp - Hướng Dẫn & Quy Chuẩn Dự Án

Hệ thống Vận hành Số hóa Trung tâm Kỹ năng & Sáng tạo Mô phỏng Lâm sàng (CECICS) — Trường Đại học Y khoa Phạm Ngọc Thạch.

## 1. Công Nghệ & Kiến Trúc
- **Framework**: Next.js 15 (App Router), React 19, TypeScript 5.
- **Styling**: Tailwind CSS v4 (`@tailwindcss/postcss`).
- **Thư viện UI chính**: FullCalendar v6 (Lịch giảng/mô phỏng), Recharts v3 (Thống kê giờ giảng), Lucide React.
- **Xác thực**: Auth.js v5 (`next-auth@beta`) + Google OAuth (`@pnt.edu.vn`) + Chế độ Demo (`DEMO_MODE=true`).
- **Dữ liệu**: Hỗ trợ 2 chế độ (`DATA_MODE=local` dùng JSON SQLite, `DATA_MODE=sheets` dùng Google Sheets API + Apps Script).

## 2. Quy Tắc Phân Quyền & Nghiệp Vụ Y Khoa
- **Vai trò Admin**: Chỉ người có vai trò `ADMIN` mới có quyền quản trị danh mục dùng chung (Phòng học, Giảng viên, Bộ môn, Khóa học, Thiết bị mô phỏng) tại phân hệ `/quan-tri`.
- **Vai trò Điều Phối**: Có quyền gán phòng, giải quyết xung đột lịch, phân ca mô phỏng.
- **Tránh trùng lặp / Xung đột phòng**: Luôn kiểm tra giao thoa khoảng thời gian `(startA < endB && endA > startB)` và trạng thái bảo trì của phòng/thiết bị trước khi phê duyệt.

## 3. Quy Tắc Tối Ưu Hóa Prompt & Kết Nối AI (Qwen & Gemma)
- **Tối ưu Token**: Đọc và tuân thủ tuyệt đối [docs/PROMPT_OPTIMIZATION_RULES.md](docs/PROMPT_OPTIMIZATION_RULES.md).
- **Trích xuất Subgraph**: Sử dụng `python scripts/graphify_rag.py subgraph` để trích xuất Adjacency List với ngân sách token <= 1200 tokens trước khi đưa vào LLM.
- **Điều phối Model**:
  - Dùng **Gemma 4** (`scripts/llm_client.py --model gemma`) cho phân tích ngữ nghĩa, tóm tắt specs, gán nhãn community.
  - Dùng **Qwen 2.5** (`scripts/llm_client.py --model qwen`) cho sinh mã TypeScript/React, debug AST nodes.

## 4. Skills Dự Án Tích Hợp
- [`.agent/skills/cecics-core-workflows/SKILL.md`](.agent/skills/cecics-core-workflows/SKILL.md): Quy chuẩn và hướng dẫn thực thi 4 luồng nghiệp vụ cốt lõi: Hành chính, Kỹ thuật & Vật tư mô phỏng, Đào tạo (CME/Sinh viên), và Nghiên cứu Khoa học.
- [`.agent/skills/graphify-rag/SKILL.md`](.agent/skills/graphify-rag/SKILL.md): Token budget, AST extraction, Qwen/Gemma routing.
- [`.agent/skills/microsoft-token-economizer/SKILL.md`](.agent/skills/microsoft-token-economizer/SKILL.md): Microsoft Research TokenEconomizer (Micro-skills, Tool Pruning, Loop Guard).
- [`.agent/skills/cecics-doc-converter/SKILL.md`](.agent/skills/cecics-doc-converter/SKILL.md): Chuẩn hóa tài liệu Word/Excel/PDF sang Markdown phục vụ RAG bằng Microsoft MarkItDown.
- [`.agent/skills/nextjs-react-guidance/SKILL.md`](.agent/skills/nextjs-react-guidance/SKILL.md): React 19 & Next.js 15 App Router best practices, loại bỏ hydration mismatch.
- [`.agent/skills/cecics-auth-cookies/SKILL.md`](.agent/skills/cecics-auth-cookies/SKILL.md): Auth.js v5 cookie debugging, Google OAuth & Demo Login.

## 5. Quy Chuẩn Vận Hành Nghiệp Vụ Lâm Sàng Nâng Cao
- **Chỉ Sử Dụng Duy Nhất Email `cecics@pnt.edu.vn` để Gửi Thư ([P0-CECICS-EMAIL-SENDER-INVARIANT])**:
  - Toàn bộ các luồng gửi email tự động (Lịch tuần, Báo cáo đối soát giờ giảng bộ môn, Cảnh báo lớp mô phỏng, Thông báo hệ thống) **BẮT BUỘC CHỈ SỬ DỤNG DUY NHẤT** email công vụ của Trung tâm: **`cecics@pnt.edu.vn`** (Tên hiển thị: `"Trung tâm CECICS - ĐH Y khoa Phạm Ngọc Thạch"`).
  - Tuyệt đối **KHÔNG ĐƯỢC** sử dụng bất kỳ email nào khác (kể cả email nghiệp vụ phòng khám `nghiepvupk@pnt.edu.vn` hay email cá nhân) làm địa chỉ gửi (Sender / From) của hệ thống CECICS.
  - **CẤM TUYỆT ĐỐI `MailApp` / `GmailApp` TRONG GOOGLE APPS SCRIPT**: Tuyệt đối không gọi `MailApp.sendEmail()` hoặc `GmailApp.sendEmail()` trong Google Apps Script vì GAS sẽ tự động lấy email cá nhân của tài khoản deploy script làm người gửi. Mọi email bắt buộc phải gửi từ Backend CECICS WebApp qua SMTP `cecics@pnt.edu.vn` cổng 465 SSL.
- **Quy Chuẩn Danh Sách Nhân Viên Trung Tâm CECICS ([P0-CECICS-OFFICIAL-STAFF-INVARIANT])**:
  - **ĐỊNH NGHĨA BẮT BUỘC:** Danh sách nhân viên Trung tâm CECICS **CHỈ BAO GỒM DUY NHẤT 18 NHÂN SỰ CHÍNH THỨC** (theo họ tên & email công vụ trong `data/cecics_official_staff.json`):
    1. *Nguyễn Ngọc Phương Thư* (`nguyenngocphuongthu@pnt.edu.vn`)
    2. *Bùi Phan Quỳnh Phương* (`bsquynhphuong@pnt.edu.vn`)
    3. *Nguyễn Thị Mỹ Linh* (`linhntm@pnt.edu.vn`)
    4. *Trịnh Trung Tiến* (`bstien@pnt.edu.vn`)
    5. *Cao Thị Ngọc Bích* (`bichctn@pnt.edu.vn`)
    6. *Nguyễn Minh Luân* (`bsminhluan@pnt.edu.vn`)
    7. *Nguyễn Thị Thu Thủy* (`thuyntt.ttmpls@pnt.edu.vn`)
    8. *Châu Thị Kiều Chinh* (`chinhctk.ttmpls@pnt.edu.vn`)
    9. *Phạm Nguyễn Tường Vân* (`vanpnt@pnt.edu.vn`)
    10. *Nguyễn Như Quỳnh* (`quynhnn@pnt.edu.vn`)
    11. *Trần Tú Trinh* (`trinhtt@pnt.edu.vn`)
    12. *Cao Tấn Tải* (`taict@pnt.edu.vn`)
    13. *Nguyễn Hữu Nhân* (`huu_nhan@pnt.edu.vn`)
    14. *Nguyễn Thị Kiều Trang* (`trangntk@pnt.edu.vn`)
    15. *Nguyễn Thái Cường* (`cuongnt.ttmpls@pnt.edu.vn`)
    16. *Nguyễn Thị Lan Anh* (`anhntl@pnt.edu.vn`)
    17. *Mai Trần Thái Pháp* (`phapmtt@pnt.edu.vn`)
    18. *Trần Thái Thiên Thư* (`thuttt@pnt.edu.vn`)
  - **TẤT CẢ CÁC TÀI KHOẢN KHÁC** (Giảng viên Bộ môn, Lãnh đạo Khoa như TS. Đặng Trần Ngọc Thanh `thanhdtn@pnt.edu.vn`, Giảng viên thỉnh giảng, tài khoản demo seed) đều được phân loại là **"NGOÀI CECICS"** (`la_nguoi_ngoai: true`).
  - **Quy tắc bảo mật thông tin nội bộ đối với email ngoài CECICS (`thanhdtn@pnt.edu.vn`, ...):**
    - **TUYỆT ĐỐI KHÔNG** tự động gửi thông tin nội bộ (như Lịch giao ban tuần CECICS, Điểm tin nội bộ CECICS Simulation Digest, phân công trực/KTV) cho các email ngoài nhân sự CECICS.
    - **CHỈ ĐƯỢC PHÉP GỬI** khi thuộc 1 trong 2 trường hợp cụ thể:
      1. Có **chỉ định đích danh** gửi riêng cho từng email cụ thể đó.
      2. Gửi theo **dạng danh sách ngoài** (External Recipients / Stakeholders) đã được chọn hoặc phê duyệt chủ động.
  - Khi có yêu cầu *"gửi tới nhân viên CECICS"*, hệ thống bắt buộc sử dụng danh sách 18 nhân sự chuẩn hóa này, tuyệt đối không gửi nhầm sang danh sách ngoài CECICS.
- **Quy Chuẩn Quản Lý Nghiên Cứu & Hội Nghị Mô Phỏng Y Khoa ([P0-CECICS-RESEARCH-CONFERENCES-INVARIANT])**:
  - **Theo dõi Đề tài Nghiên cứu Nội bộ**: Quản lý danh mục đề tài tại `data/research_projects.json` và API `/api/research`, bao gồm: Mã đề tài, Tên đề tài, Chủ nhiệm đề tài (thuộc 18 cán bộ công vụ CECICS hoặc Giảng viên bộ môn), Email công vụ `@pnt.edu.vn`, Bộ môn phối hợp, Trạng thái (`Ý tưởng`, `Đang thực hiện`, `Đã nghiệm thu`, `Đã công bố`), Ngày bắt đầu, Dự kiến hoàn thành và Tóm tắt mục tiêu & phương pháp.
  - **Mạng lưới Hội nghị Chuyên ngành Mô phỏng & Giáo dục Y học**: Bắt buộc bao quát cả 2 nhóm:
    1. *Quốc tế*: IMSH (SSH Hoa Kỳ), SESAM (Châu Âu), ASPiH (Anh Quốc), ASPE (Người bệnh chuẩn).
    2. *Trong nước*: Hội nghị Giáo dục Y học Toàn quốc (VAME), Hội nghị KHKT Thường niên Trường ĐH Y khoa Phạm Ngọc Thạch (PNTU), và Hội nghị Mô phỏng Y học Lâm sàng Việt Nam (Sim-Summit).
  - **100% Cổng Thông tin Thực tế**: Cung cấp đường dẫn chính thức đã xác minh kết nối (HTTP 200), hạn nộp báo cáo (Call for Abstracts) và định hướng ứng dụng nghiên cứu thực tế cho CECICS.
  - **Luồng Y văn Thời gian thực**: Tích hợp Europe PMC REST API truy xuất các bài báo mô phỏng lâm sàng thực tế có DOI/PMID phục vụ nghiên cứu viên.
- **Đồng bộ Google Calendar cecics@pnt.edu.vn & Không Gửi Email Mời ([P0-CECICS-GOOGLE-CALENDAR-SYNC-INVARIANT])**:
  - **QUY TẮC DUY NHẤT TẠO VÀ ĐỒNG BỘ CALENDAR TRONG TOÀN BỘ HỆ THỐNG**:
    - **CẤM HOÀN TOÀN GỬI TỆP ĐÍNH KÈM `.ics` HOẶC EMAIL MỜI QUA SMTP/VEVENT** làm rác hòm thư người dùng khi chỉ cần đồng bộ lịch tự động.
    - **CƠ CHẾ BẮT BUỘC DUY NHẤT**: Mọi sự kiện lịch giảng dạy, coi thi, họp định kỳ và **các lớp đào tạo CME** trên Google Calendar của Trung tâm (`cecics@pnt.edu.vn`) phải được tạo/cập nhật trực tiếp qua Google Calendar API / Apps Script với cờ **`sendInvites: false`** (hoặc `sendUpdates: 'none'`), trong đó **địa chỉ email của học viên/giảng viên được thêm trực tiếp vào danh sách Attention / Khách mời (Attendees)** của sự kiện calendar thuộc tài khoản `cecics@pnt.edu.vn`. Lịch học sẽ tự động xuất hiện trên Google Calendar của học viên và giảng viên mà không cần thao tác thêm thủ công.
  - **Quy tắc gán khách mời (Attendees):** Tùy theo loại sự kiện mà add đúng người liên quan:
    1. *Lớp đào tạo CME:* Add toàn bộ email học viên của lớp/khóa học (`student.email`) và Giảng viên chủ nhiệm (`giang_vien_chu_nhiem`) vào Attention/Attendee của sự kiện calendar CME từ tài khoản `cecics@pnt.edu.vn`.
    2. *Lịch Giảng dạy / Thực hành Bộ môn:* Add Giảng viên đứng lớp (`email` công vụ `@pnt.edu.vn` và `email_ca_nhan`).
    3. *Lịch Coi thi:* Add Cán bộ coi thi / Giảng viên chấm thi.
    4. *Lịch Họp định kỳ CECICS (`loai: 'Họp'` hoặc `U-CECICS-ALL`):* Add toàn bộ nhân sự thuộc Trung tâm CECICS và Ban Giám đốc/Lãnh đạo phụ trách.
  - Trong Google Apps Script, các hàm phục vụ người dùng bấm chạy trực tiếp trên thanh công cụ Editor bắt buộc không có dấu gạch dưới `_` ở cuối tên hàm để tránh bị ẩn khỏi danh sách chọn (Run dropdown).
- **Đồng bộ Google Calendar cá nhân & CME (Add Attendee Trực Tiếp)**: Luôn ưu tiên mặc định lấy chính địa chỉ email của học viên/giảng viên (`@pnt.edu.vn` thuộc Google Workspace hoặc email cá nhân) để thêm trực tiếp làm **Attendee** trong sự kiện Google Calendar của `cecics@pnt.edu.vn` với cờ `sendInvites: false`. Tuyệt đối không gửi email đính kèm tệp `.ics / VEVENT` qua SMTP.
- **Minh bạch khi Từ chối yêu cầu**: Mọi hành động từ chối (hoán đổi lịch, từ chối lớp mô phỏng) bắt buộc cung cấp trường `ly_do_tu_choi`, hiển thị rõ trong lịch sử và trích dẫn nguyên văn trong email thông báo. Cung cấp các nút gợi ý lý do lâm sàng thường gặp (*Trùng lịch mổ, Trực cấp cứu, Đi công tác*).
- **Chuẩn hóa Văn bản Ký số E-Office**: Biểu mẫu đề xuất mở lớp mô phỏng và dự trù dụng cụ - vật tư phải hỗ trợ xuất PDF theo đúng thể thức văn bản hành chính (Quốc hiệu, Tiêu ngữ, bảng biểu kẻ lưới, chữ ký Trưởng Bộ môn và Trưởng Trung tâm CECICS) để liên thông ký số trên hệ thống E-Office của Trường.
- **Định dạng Ngày Giờ & Chuẩn Tuần Lễ**: Luôn sử dụng định dạng ngày `dd/mm/yyyy`, giờ `hh:mm` (24h). Thứ 2 (`T2`) là ngày đầu tuần, Thứ 7 (`T7`) và Chủ Nhật (`CN`) là ngày cuối tuần trên toàn bộ giao diện, biểu mẫu, lịch biểu và báo cáo xuất bản.
- **Quy Chuẩn Cảnh Báo Quá Khứ Không Còn Giá Trị ([P0-CECICS-PAST-ALERTS-AUTO-EXPIRE])**: Chi tiết tại [`.agent/rules/past-alerts-no-value.md`](.agent/rules/past-alerts-no-value.md) — mọi buổi học/lớp mô phỏng đã qua giờ bắt đầu (`toVnDateTimeMs <= now`) không được sinh cảnh báo mới, tự động đóng ở mọi trạng thái chưa đóng (kể cả `Đã chỉ đạo`, `Trả lại đơn vị`), và ẩn mặc định khỏi danh sách cảnh báo đang hiệu lực, KPI & badge.
- **Quy Chuẩn Dữ Liệu Thực Tế 100% & Triệt Tiêu Dữ Liệu Giả Lập ([P0-CECICS-ZERO-MOCK-INVARIANT])**:
  - Toàn bộ các báo cáo định kỳ, lịch tuần, phân bổ thiết bị, và bản tin chuyên trang mô phỏng hàng tuần (**Weekly Simulation Digest**) **BẮT BUỘC 100% LẤY TỪ NGUỒN DỮ LIỆU THẬT**: Google Sheets công vụ CECICS (`DATA_MODE=sheets` với các tab `SimClasses`, `Sessions`, `Users`, `CmeCourses`) và danh mục tài sản thiết bị AMS thực tế.
  - Tuyệt đối **KHÔNG ĐƯỢC** sử dụng dữ liệu giả định (`mock-seed`), khóa học giả lập, lớp học demo, con người giả định hay mốc thời gian tĩnh khi xuất bản ra môi trường sử dụng của CBNV CECICS.
- **Cổng Kiểm Chứng Liên Kết Tham Khảo Trực Tuyến 100% Thật ([P0-CECICS-LIVE-LINK-VERIFICATION-INVARIANT])**:
  - Mọi bản tin, bài viết học thuật, liên kết bài báo khoa học gốc (DOI, PubMed) và cổng hội nghị quốc tế trước khi xuất ra HTML hoặc gửi email **BẮT BUỘC PHẢI CHẠY KIỂM CHỨNG TRỰC TIẾP (LIVE PING)** qua mạng thực tế (`verifySingleLink` / HTTP 200/Redirect).
  - Bất kỳ liên kết nào không thể truy cập (lỗi DNS, Timeout, 404) phải bị **LOẠI BỎ NGAY LẬP TỨC** khỏi danh sách bài của tuần.
  - Trường hợp đường dẫn DOI bị nhà xuất bản chặn bot (HTTP 403), bắt buộc tự động chuyển hướng sang liên kết chuẩn đã xác minh trên **NCBI PubMed (`https://pubmed.ncbi.nlm.nih.gov/<PMID>/`)** để đảm bảo người đọc click vào luôn mở được bài gốc 100%.
- **Quy Chuẩn Hiển Thị Lịch Giảng Dạy & Coi Thi Thư Ký / Hành Chính ([P0-CECICS-SCHEDULE-UI-INVARIANT])**:
  - **Chuẩn hóa Ngày Giờ**: Luôn tự động chuyển đổi số serial hoặc chuỗi số serial từ Google Sheets (`46349` / `"46349"` $\rightarrow$ `YYYY-MM-DD`, `0.5625` / `"0.5625"` $\rightarrow$ `13:30`) tại tầng `parseCell` để triệt tiêu lỗi hiển thị số thô.
  - **Phân nhóm theo tuần (Weekly Grouping)**: Bảng danh sách buổi học bắt buộc phân nhóm theo từng tuần lễ (Thứ 2 đến Chủ Nhật) với tiêu đề phân cách rõ ràng, hiển thị tổng số buổi trong tuần.
  - **Hiển thị Thứ & Buổi trực quan**: Bắt buộc thể hiện Thứ viết tắt (`T2`..`CN`) và huy hiệu Buổi (`☀️ Sáng`, `🌤️ Chiều`, `🌙 Tối`) trước khung giờ `hh:mm – hh:mm`.
  - **Tối ưu Drag & Drop FullCalendar**: Cấu hình bước snap chuẩn 15 phút (`snapDuration="00:15:00"`), slot 30 phút (`slotDuration="00:30:00"`), bật `nowIndicator={true}` và hiệu ứng visual nổi 3D (`cursor: grab`, `transform: scale(1.02)`) khi kéo thả sự kiện.
- **Quy Chuẩn Hoán Đổi Lịch Giảng 2 Chiều Cùng Lớp Sau Ngày Hiện Tại ([P0-CECICS-SWAP-2WAY-SAME-CLASS-FUTURE-INVARIANT])**:
  - **Chỉ hỗ trợ hoán đổi 2 chiều đối ứng (Không dạy thay 1 chiều)**: Triệt tiêu hoàn toàn lựa chọn "Dạy thay 1 chiều" trong giao diện và backend mutation. Mọi yêu cầu hoán đổi bắt buộc phải có buổi đối ứng hợp lệ của đồng nghiệp (`target_session_id`).
  - **Hiệu lực nghiêm ngặt sau ngày hiện tại (`s.ngay > today`)**: Danh sách buổi của bạn (Bước 1) và buổi đối ứng của đồng nghiệp (Bước 2) chỉ có hiệu lực và được hiển thị khi ngày học lớn hơn ngày hiện tại (`s.ngay > today`). Loại trừ hoàn toàn các buổi trong quá khứ hoặc trong ngày hôm nay.
  - **Ràng buộc cùng 1 lớp (`session.lop === targetSession.lop`)**:
    - Tại giao diện **Đề nghị hoán đổi lịch giảng** (`/doi-lich`), khi người dùng chọn một buổi giảng ở **Bước 1 (Chọn buổi giảng của bạn muốn đổi ngày)**, danh sách buổi giảng đối ứng của đồng nghiệp ở **Bước 2 (Chọn đồng nghiệp muốn đổi lịch)** **BẮT BUỘC CHỈ ĐƯỢC PHÉP HIỂN THỊ** các buổi giảng của đồng nghiệp **thuộc cùng lớp học** (`session.lop === selectedSession.lop`).
    - Phân nhóm trực quan gồm:
      1. *Cùng lớp & cùng học phần* (khuyên dùng ưu tiên hàng đầu).
      2. *Cùng lớp & khác học phần* (nếu đổi ngày chéo các bài trong cùng lớp).
    - Tuyệt đối không hiển thị các buổi giảng của các lớp khác nhằm ngăn ngừa xung đột chương trình đào tạo của từng nhóm sinh viên.
- **Quy Chuẩn Xử Lý Tài Liệu Cuộc Họp & Biên Bản Thống Nhất ([P0-CECICS-MEETING-MINUTES-TASK-INVARIANT])**:
  - **Đa định dạng đầu vào**: Hỗ trợ bóc tách tự động các tệp Audio (.mp3, .m4a, .wav), Hình ảnh chụp bảng/slide (.jpg, .png), Word (.docx), Excel (.xlsx) và Ghi chú nhanh (.txt, .md). Bảng tính Excel bắt buộc được chuyển thành Markdown Table có cấu trúc.
  - **Thể thức biên bản chuẩn 4 phần bắt buộc**:
    1. *Phần I: Thông tin chung*: Thời gian, địa điểm, chủ trì, thư ký, thành phần tham dự.
    2. *Phần II: Nội dung thảo luận & báo cáo*: Số liệu, ý kiến trao đổi và đề xuất.
    3. *Phần III: Kết luận & chỉ đạo của Chủ trì*: Các quyết sách cốt lõi được thống nhất.
    4. *Phần IV: Bảng phân công đầu việc & tiến độ (Action Matrix)*: Bảng gồm các cột: STT, Đầu việc, Người phụ trách, Hạn chót (Deadline), Mức độ ưu tiên, Trạng thái.
  - **Liên kết nhân sự thực hiện**: Tự động nhận diện tên người được giao việc và ưu tiên map chính xác vào danh sách 18 cán bộ nhân sự chính thức của CECICS; cho phép thư ký linh hoạt chỉnh sửa hoặc gán cho khách mời/giảng viên ngoài.
  - **Quản lý đầu việc sau cuộc họp (Task Board)**: Mọi biên bản sau khi lưu bắt buộc đồng bộ tự động sang Bảng theo dõi đầu việc (`MeetingTasks`), có khả năng lọc theo Deadline, mức độ ưu tiên và chuyển đổi trạng thái hoàn thành (`Chưa bắt đầu` -> `Đang làm` -> `Hoàn thành`).
  - **Xuất Word `.docx` thật luôn theo chuẩn `/vietnamese-docx` (`[P0-CECICS-MEETING-VIETNAMESE-DOCX]`)**: Phân hệ `/thu-ky` (`src/lib/vietnamese-docx-builder.ts`, `/api/meeting-minutes/export-docx`) bắt buộc xuất tệp **`.docx` OOXML thật** (không dùng HTML giả `.doc`), hỗ trợ 2 chế độ: **Hành chính theo NĐ 30/2020/NĐ-CP** *(mặc định — Quốc hiệu, Tiêu ngữ, Cơ quan chủ quản/ban hành, Số `.../BB-CECICS`, Địa danh ngày tháng, Khung ký Thư ký/Chủ tọa không viền chống mồ côi, số trang giữa lề trên từ trang 2)* và **Họp nội bộ gọn nhẹ**. Đảm bảo khổ A4 (`210×297 mm`), lề trên/dưới `20mm` — trái `30mm` — phải `15mm`, font `Times New Roman` `13pt` Unicode NFC (khử lỗi `Ð` `U+00D0`), bảng `Table Grid` (`w:tblLayout="fixed"`, `tblHeader`, `cantSplit`), ngày giờ `dd/mm/yyyy`, không bịa dữ kiện (`[CẦN BỔ SUNG: ...]`).
- **Quy Chuẩn 4 Luồng Nghiệp Vụ Cốt Lõi CECICS ([P0-CECICS-CORE-FLOWS-INVARIANT])**:
  - **Luồng Hành chính (Admin)**: Mọi giao dịch qua `cecics@pnt.edu.vn`. Tiếp nhận hồ sơ/tư vấn CME qua đầu mối thường trực CN. Nguyễn Như Quỳnh (`0708.180.889` - `quynhnn@pnt.edu.vn`). Lãnh đạo phụ trách hành chính: BS. Nguyễn Minh Luân. Định kỳ rà soát phân bổ chi phí quản lý gián tiếp 3% CME với Phòng TCKT.
  - **Luồng Kỹ thuật (Technical)**: Quản lý hạ tầng mô phỏng Lầu 7, 8, 9 (Khu C) và cơ sở Tân Nhựt. Tự động kiểm tra xung đột phòng và trạng thái bảo dưỡng trước khi gán ca học. Thiết lập định mức vật tư tiêu hao chuẩn và chuẩn bị trước ca học 30 phút.
  - **Luồng Đào tạo (Training & CME)**: Lịch giảng phân nhóm tuần T2-CN kèm huy hiệu buổi trực quan. Hoán đổi lịch giảng 2 chiều đối ứng cùng lớp sau ngày hiện tại. Mở lớp CME phối hợp Trung tâm Đào tạo Nhân lực Y tế, đồng bộ Google Calendar tự động add Attendee không gửi file `.ics`. Các khóa chuẩn hóa: Train-the-Trainer (SESAM), Hội thảo Corticoid và cấp cứu mô phỏng.
  - **Thông Tin Chuyển Khoản Học Phí CME Chính Thức ([P0-CECICS-CME-BANK-ACCOUNT-INVARIANT])**:
    - **Tên tài khoản**: `TRƯỜNG ĐẠI HỌC Y KHOA PHẠM NGỌC THẠCH`
    - **Số tài khoản**: `1727728888`
    - **Ngân hàng**: `Ngân hàng TMCP Ngoại thương Việt Nam (Vietcombank) – Chi nhánh Hùng Vương` (Mã BIN VietQR NAPAS: `970436`)
    - **Mã Swift (Swift Code)**: `BFTVVNVX`
    - **Cú pháp nội dung chuyển khoản**: `CME <Mã_Khóa> <SĐT_hoặc_CCCD>` (cấu hình chuẩn tại `OFFICIAL_CME_BANK` trong `src/lib/cme-utils.ts`).
  - **Luồng Nghiên cứu Khoa học (Research)**: Quản lý sổ cái đề tài tại `data/research_projects.json` và phân hệ `/nghien-cuu`. Bao quát đề tài báo cáo Hội nghị VAME (khung ECD trạm thi OSCE), Phiên Mô phỏng Lâm sàng HNKHCN XIX, và các sáng kiến cấp Trường về mô hình tổ chức lớp học mô phỏng, Người bệnh Chuẩn và bộ công cụ CVI-CVR.
- **Quy Chuẩn Chứng Độ Giá Trị Nội Dung CVI - CVR Trạm Mô Phỏng & Bảng Kiểm OSCE ([P0-CECICS-CVI-CVR-VALIDATION-INVARIANT])**:
  - **Tiêu chuẩn tính toán chuẩn y khoa**:
    1. *Lawshe CVR (Content Validity Ratio)*: $CVR = \frac{n_e - N/2}{N/2}$. Ngưỡng tối thiểu tra theo bảng Lawshe/Wilson tùy thuộc vào số lượng chuyên gia ($N=8 \rightarrow CVR \ge 0.75$, $N=10 \rightarrow CVR \ge 0.62$).
    2. *Polit & Beck CVI (Content Validity Index)*: Thang đo Likert 4 mức độ (1-4). Bắt buộc đạt $I\text{-}CVI \ge 0.78$ (với $N \ge 6$) và $S\text{-}CVI/Ave \ge 0.90$ để đủ điều kiện ban hành bảng kiểm chính thức.
  - **Phân loại khuyến nghị rõ ràng**: Tự động phân loại 3 mức độ: *GIỮ NGUYÊN*, *CHỈNH SỬA BỔ SUNG*, *LOẠI BỎ* đối với từng tiêu chí kỹ năng.
  - **Tích hợp Chuyên trang Tuần**: Luôn gắn chuyên đề học thuật CVI-CVR vào danh mục bài viết nổi bật của bản tin tuần (`simulation_digest_cron.ts`, `simulation-digest-service.ts`) và cung cấp công cụ thẩm định ma trận trực tiếp tại `/osce` và `/nghien-cuu`.

## 6. Quy Tắc Vận Hành Kho Mã & Kế Hoạch Lập Trình ([P0-WORKFLOW-COMMIT-VERSION-GRAPHIFY])
- **Sau mỗi task luôn Commit**: Mọi tác vụ hoàn thành (tính năng, cải tiến, vá lỗi, cập nhật tài liệu) sau khi vượt qua kiểm tra (`npx vitest run`) bắt buộc phải lập tức thực hiện `git add` và `git commit` với thông điệp rõ ràng theo chuẩn Conventional Commits. Tuyệt đối không để dồn ứ các thay đổi qua nhiều task mà không commit.
- **Chỉ Push Git khi lên Version mới hoặc có yêu cầu thủ công**:
  - **CHỈ ĐƯỢC PUSH (`git push`)**: (1) Khi lên phiên bản mới (`package.json` nâng version do có tính năng mới), hoặc (2) Khi người dùng yêu cầu rõ ràng bằng lệnh thủ công (ví dụ: *"push git"*, *"đẩy mã nguồn lên github"*).
  - **Khi chỉ Sửa Lỗi (Bug Fix), Refactor, Tinh chỉnh nhỏ**: **CHỈ commit cục bộ (`git commit`)**, tuyệt đối **KHÔNG** tự ý `git push` lên remote.
- **Chỉ lên Version khi có Tính Năng Mới**: Chỉ được phép nâng version (`version` trong `package.json` theo Semantic Versioning) khi bổ sung tính năng mới (Minor/Feature release). Khi sửa lỗi nhỏ (bug fix), refactor, dọn dẹp mã nguồn hoặc cập nhật cấu hình, giữ nguyên version hiện tại.
- **Luôn dựa vào Graphify khi Code, Fix Bug hay Lên Plan**: Bắt buộc sử dụng cấu trúc đồ thị tri thức mã nguồn `graphify` (`graphify-out/GRAPH_REPORT.md`, `graph.json` hoặc lệnh `python scripts/graphify_rag.py subgraph`) để:
  1. *Lên Plan*: Nhận diện trước các God Nodes bị ảnh hưởng (`executeAction`, `todayVnYmd`, `useApp`, `canPerform`...) và ranh giới các Community liên quan.
  2. *Code & Fix Bug*: Tra cứu luồng phụ thuộc giữa các node để sửa đúng nguyên nhân gốc, tránh phá vỡ giao thoa giữa các module.
- **Cập nhật Đồ Thị Tri Thức Graphify sau Tính Năng Mới ([P0-GRAPHIFY-AST-UPDATE])**:
  - Sau khi triển khai tính năng mới hoặc thêm/sửa module cốt lõi, bắt buộc chạy lệnh làm tươi đồ thị AST offline:
    ```powershell
    $env:GRAPHIFY_BACKEND="none"; graphify . --update; graphify cluster-only .
    ```
  - Tuyệt đối không để backend `gemini` tự động gọi API cloud ngoài luồng gây lỗi 401 hoặc làm phình token không cần thiết cho việc phân tích cú pháp AST tĩnh.
- **Tài Liệu Nghiệp Vụ (`README.md`)**: File `README.md` tại thư mục gốc chỉ dành riêng để mô tả rõ ràng các module của ứng dụng và mối liên kết luồng nghiệp vụ giữa các node; tuyệt đối không mô tả kỹ thuật, không nhắc cấu trúc code, framework hay đường dẫn file trong `README.md`.

## 7. Quy Chuẩn Đóng Task & Đồng Bộ Vai Trò Quản Trị ([P0-TASK-CLOSURE-INVARIANT], [P0-CECICS-USER-ROLE-SYNC-INVARIANT])
- **Quy trình Đóng Task Chuẩn 3 Bước Bắt Buộc ([P0-TASK-CLOSURE-INVARIANT])**:
  1. **Bước 1 - Kiểm tra xác minh (Verification)**: Đảm bảo mọi tính năng, sửa đổi hoạt động chính xác trên môi trường thực tế (`DATA_MODE=sheets` hoặc test passing).
  2. **Bước 2 - Làm tươi Đồ thị Tri thức Codebase (Graphify AST)**: Luôn chạy lệnh làm tươi AST offline trước khi đóng task:
     ```powershell
     $env:GRAPHIFY_BACKEND="none"; graphify . --update; graphify cluster-only .
     ```
  3. **Bước 3 - Tổng kết & Đúc kết Quy tắc (/learn)**: Nhận diện các bài học, lỗi phát sinh, hoặc quy chuẩn mới để đưa vào Rule/Skill trước khi thông báo hoàn tất task.
- **Đồng Bộ Quyền & Vai Trò Tài Khoản Quản Trị ([P0-CECICS-USER-ROLE-SYNC-INVARIANT])**:
  - Tài khoản Admin chính thức của BS.CKII. Trịnh Trung Tiến (`bstien@pnt.edu.vn`) và Admin hệ thống (`admin@pnt.edu.vn`) bắt buộc phải luôn có vai trò `ADMIN,LANH_DAO,DIEU_PHOI,GIANG_VIEN` đồng nhất trên cả Google Sheets tab `Users` và `src/lib/mock-seed.ts`.
  - Khi xuất hiện lỗi `"Bạn không có quyền đổi cấu hình hệ thống."` tại `/quan-tri`, ưu tiên kiểm tra cột `vai_tro` của tài khoản đang đăng nhập trong Google Sheets trước khi sửa mã nguồn logic.
- **Quy Chuẩn Xóa Dữ Liệu Mock Trên Google Sheets ([P0-CECICS-SHEETS-MOCK-PURGE-INVARIANT])**:
  - `src/lib/mock-seed.ts` **chứa lẫn dữ liệu thật** (danh mục, Users, lịch giảng HA/XN/PHCN/THSDD/CK1 có SĐT GV thật). **78 Sessions trong mock-seed đã được xác nhận là THẬT** — cấm xóa trên Sheets và `buildCleanDb()` phải giữ nguyên. Trùng ID với mock-seed **KHÔNG** đủ để kết luận là mock — chỉ coi là mock chắc chắn khi ID dạng `*-SEED-*` / `*-2026-0001..` của bảng nghiệp vụ và được người dùng xác nhận.
  - Bắt buộc quy trình: rà soát chỉ đọc (`scripts/audit_sheets_mock.ts`) → dry-run (`scripts/purge_sheets_mock.ts`) kiểm tra tham chiếu chéo (escalation/notification tự sinh trỏ tới bản ghi bị xóa) → sao lưu `reports/sheets_mock_backup_*.json` → mới `--apply`. Thư mục `reports/` không commit.



