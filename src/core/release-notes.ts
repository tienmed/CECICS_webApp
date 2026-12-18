export interface ReleaseHighlight {
  icon: string;
  title: string;
  description: string;
  href?: string;
  adminOnly?: boolean;
}

export interface ReleaseNote {
  version: string;
  releasedAt: string;
  title: string;
  summary: string;
  highlights: ReleaseHighlight[];
}

export const APP_VERSION = '0.11.13';

export const RELEASE_NOTES: readonly ReleaseNote[] = [
  {
    version: APP_VERSION,
    releasedAt: '18/12/2026',
    title: 'Đồng bộ toàn bộ Văn bản đi đã tạo trên E-Office & phân nhóm tra cứu tại /hanh-chinh',
    summary:
      'Tải trực tiếp toàn bộ văn bản đi từ E-Office (outgoing-document) ngay tại /hanh-chinh?tab=van-ban-di, hỗ trợ phân nhóm theo Sổ văn bản, Loại văn bản, Trạng thái, Tháng ký, lọc nhanh theo năm/từ khóa và kích hoạt Lưu hành trực tiếp trên mọi bản Nháp.',
    highlights: [
      {
        icon: '🗂️',
        title: 'Phân nhóm văn bản đi E-Office theo 4 tiêu chí tiện tra cứu',
        description:
          'Chuyển đổi nhanh giữa phân nhóm theo Sổ văn bản, Loại văn bản, Trạng thái (Nháp / Đã lưu hành) và Tháng ký kèm thu gọn/mở rộng từng nhóm và tìm kiếm tức thì.',
        href: '/hanh-chinh?tab=van-ban-di',
        adminOnly: true,
      },
    ],
  },
  {
    version: '0.11.12',
    releasedAt: '18/12/2026',
    title: 'Bổ sung header apiKey chuẩn E-Office PNT — hoàn thiện đăng nhập Google EO & đẩy thẳng 1-click',
    summary:
      'Khắc phục lỗi Api Key was not provided khi trình duyệt gọi trực tiếp eofficeapi.pnt.edu.vn bằng cách gửi kèm header apiKey công khai chuẩn của E-Office PNT trên toàn bộ endpoint.',
    highlights: [
      {
        icon: '✅',
        title: 'Sửa lỗi Api Key was not provided trên /hanh-chinh?tab=van-ban-di',
        description:
          'Hoàn thiện xác thực Google EO, nạp danh sách Sổ/Loại văn bản thật, đẩy Nháp kèm tệp (tới 10 MB) và kích hoạt Lưu hành trực tiếp từ trình duyệt.',
        href: '/hanh-chinh?tab=van-ban-di',
        adminOnly: true,
      },
    ],
  },
  {
    version: '0.11.11',
    releasedAt: '18/12/2026',
    title: 'Sửa lỗi kết nối E-Office trên Vercel: trình duyệt gọi trực tiếp eofficeapi.pnt.edu.vn (CORS)',
    summary:
      'Khắc phục lỗi 502 không thể kết nối tới eofficeapi.pnt.edu.vn từ server Vercel bằng cách chuyển toàn bộ luồng đăng nhập Google EO, nạp Sổ/Loại văn bản, đẩy Nháp kèm tệp (tới 10 MB) và Lưu hành sang gọi trực tiếp từ trình duyệt người dùng.',
    highlights: [
      {
        icon: '⚡',
        title: 'Kết nối thẳng từ trình duyệt tới E-Office PNT (không qua tường lửa cloud)',
        description:
          'Trình duyệt gọi trực tiếp eofficeapi.pnt.edu.vn giúp đăng nhập Google EO, đẩy Nháp kèm tệp tới 10 MB và kích hoạt Lưu hành ổn định 100% trên mọi máy tính.',
        href: '/hanh-chinh?tab=van-ban-di',
        adminOnly: true,
      },
    ],
  },
  {
    version: '0.11.10',
    releasedAt: '18/12/2026',
    title: 'Tinh gọn kết nối phiên E-Office: chỉ dùng duy nhất tài khoản Google (cecics@pnt.edu.vn)',
    summary:
      'Gỡ bỏ hoàn toàn mục đăng nhập dự phòng bằng tài khoản/mật khẩu E-Office trên /hanh-chinh?tab=van-ban-di và API /api/eoffice/session, chỉ giữ duy nhất luồng đăng nhập Google.',
    highlights: [
      {
        icon: '🔑',
        title: 'Chỉ giữ duy nhất đăng nhập Google cho E-Office',
        description:
          'Giao diện kết nối phiên E-Office gọn gàng chỉ còn 1 nút Google (cecics@pnt.edu.vn), loại bỏ hoàn toàn ô nhập mật khẩu E-Office.',
        href: '/hanh-chinh?tab=van-ban-di',
        adminOnly: true,
      },
    ],
  },
  {
    version: '0.11.9',
    releasedAt: '18/12/2026',
    title: 'Kích hoạt & lưu phiên đăng nhập E-Office PNT ngay trên trình duyệt bằng tài khoản Google (@pnt.edu.vn)',
    summary:
      'Cho phép nhân sự kích hoạt phiên E-Office trực tiếp bằng tài khoản Google (@pnt.edu.vn) qua API Authentication/LoginGoogle của E-Office PNT và tự động đồng bộ phiên ngay khi vừa đăng nhập Google vào CECICS WebApp.',
    highlights: [
      {
        icon: '🔑',
        title: 'Đăng nhập E-Office bằng tài khoản Google (@pnt.edu.vn)',
        description:
          'Bấm 1 nút Google trên /hanh-chinh?tab=van-ban-di để kích hoạt và lưu phiên E-Office (HttpOnly cookie) cho các đợt đẩy Nháp & Lưu hành mà không cần nhớ mật khẩu E-Office.',
        href: '/hanh-chinh?tab=van-ban-di',
        adminOnly: true,
      },
    ],
  },
  {
    version: '0.11.8',
    releasedAt: '18/12/2026',
    title: 'Nút & Modal kích hoạt Lưu hành (Phát hành) văn bản đi ngay tại /hanh-chinh',
    summary:
      'Cho phép chủ động kích hoạt Lưu hành (Phát hành) trực tiếp từ danh sách văn bản đi đã lưu Nháp trên E-Office ngay tại /hanh-chinh?tab=van-ban-di, chọn đơn vị/cá nhân nhận thật từ E-Office và tự động cập nhật trạng thái Đã lưu hành.',
    highlights: [
      {
        icon: '📢',
        title: 'Kích hoạt Lưu hành (Phát hành) trực tiếp tại App',
        description:
          'Bấm nút Lưu hành trên phiếu Nháp để chọn đơn vị/cán bộ nhận (Thông báo, Chủ trì, Phối hợp) và phát hành ngay lên E-Office PNT.',
        href: '/hanh-chinh?tab=van-ban-di',
        adminOnly: true,
      },
    ],
  },
  {
    version: '0.11.7',
    releasedAt: '18/12/2026',
    title: 'Đẩy thẳng 1-click Văn bản đi (kèm tệp) lên E-Office ngay trên trình duyệt — không cần cài phần mềm',
    summary:
      'Cho phép mọi máy tính truy cập CECICS WebApp trên Vercel đăng nhập lưu phiên E-Office trực tiếp trên trình duyệt (HttpOnly cookie), tải danh mục Sổ/Loại văn bản thật và đẩy thẳng Nháp kèm tệp lên E-Office; App chỉ ghi nhận các phiếu đã có thật trên E-Office.',
    highlights: [
      {
        icon: '🚀',
        title: 'Đẩy thẳng 1-click lên E-Office trên mọi trình duyệt',
        description:
          'Đăng nhập E-Office 1 lần ngay tại /hanh-chinh?tab=van-ban-di để lưu phiên cho các lần sau; bấm đẩy là có ngay mã vbId & liên kết mở Nháp trên E-Office mà không cần máy local hay chạy lệnh tay.',
        href: '/hanh-chinh?tab=van-ban-di',
        adminOnly: true,
      },
    ],
  },
  {
    version: '0.11.6',
    releasedAt: '18/12/2026',
    title: 'Đính kèm tệp trực tiếp khi tạo phiếu Văn bản đi tại /hanh-chinh & tự động đẩy sang E-Office',
    summary:
      'Cho phép chọn tệp PDF/Word/Excel/Ảnh (tối đa 3 MB) trực tiếp từ trình duyệt khi tạo phiếu văn bản đi, lưu trữ an toàn trên Google Sheets Production (tab EofficeOutboxFiles) và tự động chuyển thẳng vào mục File vb đi trên E-Office qua Local Bridge.',
    highlights: [
      {
        icon: '📎',
        title: 'Đính kèm tệp trực tiếp từ trình duyệt (PDF, DOCX, XLSX, Ảnh)',
        description:
          'Không cần gõ đường dẫn máy local; tệp đính kèm được lưu an toàn kèm phiếu và hiển thị nút tải lại ngay trong hàng đợi /hanh-chinh?tab=van-ban-di.',
        href: '/hanh-chinh?tab=van-ban-di',
        adminOnly: true,
      },
    ],
  },
  {
    version: '0.11.5',
    releasedAt: '18/12/2026',
    title: 'Nút & Tab Tạo phiếu Văn bản đi (E-Office) trực tiếp tại /hanh-chinh + lưu Google Sheets Production',
    summary:
      'Bổ sung nút Tạo phiếu VB đi (EO) trên thanh công cụ và Tab Văn bản đi (E-Office) tại /hanh-chinh, nâng cấp lưu trữ hàng đợi lên Google Sheets tab EofficeOutbox cho Vercel Production và hỗ trợ Local Bridge kéo phiếu trực tiếp qua --api-url.',
    highlights: [
      {
        icon: '📤',
        title: 'Tạo phiếu văn bản đi ngay trên trang /hanh-chinh',
        description:
          'Chọn Sổ văn bản, Loại văn bản, nhập Trích yếu và theo dõi trạng thái lưu Nháp trên E-Office kèm liên kết mở thẳng vbId ngay trong trình duyệt.',
        href: '/hanh-chinh?tab=van-ban-di',
        adminOnly: true,
      },
    ],
  },
  {
    version: '0.11.4',
    releasedAt: '18/12/2026',
    title: 'Luồng đồng bộ văn bản đi dạng Nháp (Draft) từ CECICS WebApp lên E-Office PNT',
    summary:
      'Bổ sung hàng đợi văn bản đi (/api/eoffice/outbox) và Local Bridge (scripts/eoffice_push_outgoing.py) đẩy phiếu kèm tệp đính kèm lên trang Soạn thảo Văn bản đi E-Office ở chế độ chỉ Lưu Nháp an toàn; đã kiểm thử thành công 1 phiếu thật trên sổ Test Demo - CV đi 2026.',
    highlights: [
      {
        icon: '📤',
        title: 'Đẩy phiếu văn bản đi dạng Nháp từ App lên E-Office PNT',
        description:
          'Tự động điền Sổ văn bản, Loại văn bản, Trích yếu, tải lên File văn bản đi và lưu Nháp (không tự phát hành), đồng thời lưu ngược số ký hiệu và đường dẫn vbId về hàng đợi của App.',
        href: '/hanh-chinh',
        adminOnly: true,
      },
    ],
  },
  {
    version: '0.11.3',
    releasedAt: '18/12/2026',
    title: 'Truy ngược văn bản gốc trực tiếp từ E-Office & loại bỏ mốc email nhiễu tại /hanh-chinh',
    summary:
      'Truy ngược trực tiếp metadata và 37 tệp PDF văn bản gốc từ E-Office PNT cho 19 phiếu, loại bỏ hoàn toàn mốc truy ngược từ email và đồng bộ 23/23 phiếu sạch (46 PDF gốc, 0 mốc email) lên Google Sheets Production.',
    highlights: [
      {
        icon: '📄',
        title: 'Chỉ hiển thị nội dung văn bản gốc từ E-Office (23 phiếu, 46 PDF gốc)',
        description:
          'Bóc tách trực tiếp Loại văn bản, Số ký hiệu, Ngày ban hành, Đơn vị soạn thảo, Người ký và PDF gốc (File VB / File đính kèm / Dự thảo) từ E-Office; tự động lọc bỏ vĩnh viễn các mốc email truy ngược.',
        href: '/hanh-chinh',
        adminOnly: true,
      },
    ],
  },
  {
    version: '0.11.2',
    releasedAt: '18/12/2026',
    title: 'Khảo sát sơ bộ luồng đồng bộ văn bản đi từ App lên E-Office (outgoing-composed-document)',
    summary:
      'Xác định kiến trúc Next.js + API eofficeapi.pnt.edu.vn/api/v1 của trang văn bản đi E-Office PNT, kiểm tra tình trạng phiên đăng nhập Playwright và tổng hợp phương án đồng bộ 2 chiều từ CECICS WebApp.',
    highlights: [
      {
        icon: '📤',
        title: 'Bản đồ kiến trúc trang văn bản đi E-Office PNT',
        description:
          'Xác nhận trang /app/outgoing-composed-document sử dụng Next.js App Router + AG Grid gọi https://eofficeapi.pnt.edu.vn/api/v1/..., và cần làm mới phiên đăng nhập (scripts/login_eoffice_session.bat) trước khi inspect biểu mẫu tạo mới.',
        href: '/hanh-chinh',
        adminOnly: true,
      },
    ],
  },
  {
    version: '0.11.1',
    releasedAt: '18/12/2026',
    title: 'Đồng bộ & truy ngược 19 văn bản/phiếu trình E-Office 7 ngày gần nhất từ email vào /hanh-chinh',
    summary:
      'Quét hòm thư cecics@pnt.edu.vn trong 7 ngày gần nhất (14/12 – 18/12/2026), trích xuất 24 email thông báo E-Office thành 19 luồng văn bản độc lập, truy ngược chéo 31 email trao đổi liên quan từ các phòng ban và đồng bộ thành công lên tab EofficeProposals trên Google Sheets Production.',
    highlights: [
      {
        icon: '📬',
        title: 'Bổ sung 19 văn bản/phiếu trình E-Office kèm mốc email truy ngược',
        description:
          'Bao gồm Phiếu trình ký hợp đồng khoán Người bệnh chuẩn năm 2027, Đề xuất làm việc Chủ nhật 20/12/2026, Hội thảo giáo dục liên ngành mô phỏng (VinUni) và 16 văn bản/thông báo quan trọng từ Trường & các phòng ban (tổng 23 phiếu đang theo dõi trên Google Sheets).',
        href: '/hanh-chinh',
        adminOnly: true,
      },
    ],
  },
  {
    version: '0.11.0',
    releasedAt: '18/12/2026',
    title: 'Đăng ký nhiều phòng OSCE & gắn nội dung riêng từng phòng (Kịch bản, BNC, Thiết bị)',
    summary:
      'Cho phép Bộ môn/Giảng viên đăng ký đồng thời nhiều phòng OSCE ngay từ bước tạo lớp mô phỏng và bắt buộc gắn nội dung riêng cho từng phòng (kịch bản, bệnh nhân chuẩn, thiết bị mô hình), đồng bộ xuyên suốt qua thẩm định kỹ thuật và phiếu PDF E-Office.',
    highlights: [
      {
        icon: '🏥',
        title: 'Đăng ký đa phòng OSCE & cấu hình từng trạm',
        description:
          'Wizard Bước 1 chọn nhiều phòng theo cơ sở (hiển thị trạng thái trống/trùng lịch); Bước 2 & Modal Kỹ thuật tự động mở thẻ nhập Kịch bản, Bệnh nhân chuẩn, Thiết bị/Mô hình cho từng phòng kèm nút sao chép nhanh.',
        href: '/lop-mo-phong',
      },
      {
        icon: '📄',
        title: 'Xuất bảng phân bổ phòng OSCE trên phiếu PDF E-Office',
        description:
          'Bổ sung Mục 11 trong Biểu mẫu 3 của phiếu xuất PDF ký số E-Office (có escapeHtml chống vỡ bảng/XSS) và hiển thị bảng chi tiết ngay trên danh sách lớp mô phỏng.',
        href: '/lop-mo-phong',
      },
    ],
  },
  {
    version: '0.10.2',
    releasedAt: '18/12/2026',
    title: 'Kiểm tra luồng phiếu trình & đồng bộ E-Office',
    summary:
      'Rà soát toàn diện mã nguồn, API, biến môi trường và kiểm thử tự động cho phân hệ Hành chính & E-Office; xác nhận hiện trạng đồng bộ 1 chiều E-Office → App và các hạng mục cần bổ sung nếu triển khai tạo phiếu trình đẩy ngược lên E-Office.',
    highlights: [
      {
        icon: '🔍',
        title: 'Xác minh luồng E-Office hiện hành (22/22 test PASS)',
        description:
          'Kiểm tra hoàn chỉnh Vitest (10/10) và Pytest (12/12) cho crawler 07:00, API ingest và giao diện /hanh-chinh; phát hiện thiếu biến môi trường đồng bộ Production trên máy local và các tệp xung đột OneDrive cần dọn.',
        href: '/hanh-chinh',
        adminOnly: true,
      },
    ],
  },
  {
    version: '0.10.1',
    releasedAt: '18/12/2026',
    title: 'Hoàn thiện chọn nhiều thành viên tham dự (Attendees) & lưu bền vững trên Google Sheets',
    summary:
      'Sửa triệt để lỗi chớp/nhảy dòng khi tick chọn nhiều thành viên tham dự thêm trong modal Lịch giảng và bảo đảm lưu bền vững cột khach_moi_emails lên Google Sheets ngay cả khi Apps Script chưa kịp cập nhật.',
    highlights: [
      {
        icon: '✅',
        title: 'Tick chọn nhiều thành viên mượt mà, không chớp hay nhảy dòng',
        description:
          'Giữ cố định thứ tự danh sách khi tick nhiều người liên tiếp, chuyển vùng thẻ chip đã chọn xuống dưới danh sách và dùng cập nhật state an toàn tránh mất lựa chọn khi bấm nhanh.',
        href: '/lich-giang',
      },
      {
        icon: '💾',
        title: 'Lưu bền vững danh sách khách mời bổ sung lên Google Sheets',
        description:
          'Bổ sung cơ chế ghi dự phòng trực tiếp cột khach_moi_emails qua Google Sheets API v4 (tự tạo tiêu đề cột nếu thiếu) khi Web App Apps Script chưa redeploy schema mới.',
        href: '/lich-giang',
      },
    ],
  },
  {
    version: '0.9.2',
    releasedAt: '17/12/2026',
    title: 'Chuẩn hóa danh sách Kỹ thuật viên (KTV) cụ thể khi gán lịch mô phỏng',
    summary:
      'Loại bỏ tài khoản nhóm chung khỏi ô chọn KTV và luôn hiển thị danh sách nhân sự CECICS cá nhân cụ thể tại Lịch giảng, Lớp mô phỏng và biểu đồ cân bằng tải KTV.',
    highlights: [
      {
        icon: '🔧',
        title: 'Danh sách KTV cá nhân cụ thể có phân nhóm thông minh',
        description:
          'Loại bỏ tài khoản nhóm U-CECICS-ALL khỏi dropdown KTV; tự động nhóm KTV chuyên trách lên đầu và hiển thị danh sách nhân sự CECICS cụ thể ngay cả khi Google Sheets chưa gắn vai trò Kỹ thuật.',
        href: '/lich-giang',
      },
      {
        icon: '🧪',
        title: 'Đồng bộ trải nghiệm gán KTV tại Lịch giảng & Lớp mô phỏng',
        description:
          'Áp dụng chung logic chọn KTV cho modal Gán Phòng & KTV, modal Thẩm định Kỹ thuật (cả KTV chung và KTV riêng từng buổi) và biểu đồ cân bằng tải KTV trên Tổng quan.',
        href: '/lop-mo-phong',
      },
    ],
  },
  {
    version: '0.9.1',
    releasedAt: '14/12/2026',
    title: 'Nâng cấp chiều sâu số liệu Báo cáo tháng tổng hợp',
    summary:
      'Bổ sung phân tích chi tiết các lớp diễn ra tại Trung tâm và nơi khác theo nhóm đối tượng đào tạo, nhật ký bảo trì mô hình – thiết bị và các hoạt động NCKH phát sinh trong tháng.',
    highlights: [
      {
        icon: '🎓',
        title: 'Phân bổ lớp đào tạo tại Trung tâm & nơi khác theo nhóm đối tượng',
        description:
          'Thống kê chi tiết số lớp, số buổi tại Trung tâm vs nơi khác, tổng giờ và học viên theo từng nhóm (Y chính quy, Cử nhân, Sau đại học, Các lớp Bộ môn, CME) kèm danh sách lớp tiêu biểu trong tháng.',
        href: '/hanh-chinh?tab=bao-cao-thang',
        adminOnly: true,
      },
      {
        icon: '🛠️',
        title: 'Chi tiết công tác bảo trì mô hình – thiết bị & sự cố trong tháng',
        description:
          'Hiển thị phân loại lượt bảo trì, bảng nhật ký bảo trì chi tiết (ngày, thiết bị, loại, người thực hiện, nội dung, tình trạng sau) và danh sách sự cố thiết bị phát sinh.',
        href: '/hanh-chinh?tab=bao-cao-thang',
        adminOnly: true,
      },
      {
        icon: '🔬',
        title: 'Theo dõi các hoạt động NCKH phát sinh trong tháng',
        description:
          'Tổng hợp riêng bảng các hoạt động nghiên cứu khoa học, phiếu E-Office NCKH và mốc tiến độ trong tháng ngay phía trên danh mục đề tài NCKH.',
        href: '/hanh-chinh?tab=bao-cao-thang',
        adminOnly: true,
      },
    ],
  },
  {
    version: '0.9.0',
    releasedAt: '14/12/2026',
    title: 'Báo cáo tháng tổng hợp Hành chính & Thông báo phiên bản mới',
    summary:
      'Bổ sung phân hệ tổng hợp báo cáo tháng tự động theo 4 khối nghiệp vụ CECICS, xuất văn bản Word chuẩn NĐ 30/2020/NĐ-CP và cơ chế thông báo tính năng mới cho từng tài khoản.',
    highlights: [
      {
        icon: '📊',
        title: 'Báo cáo tháng tổng hợp khối Hành chính',
        description:
          'Tự động tổng hợp 100% số liệu thật từ 4 khối (Hành chính/E-Office, Đào tạo & CME, Kỹ thuật & Thiết bị, NCKH) với tùy chọn tick chọn/bỏ từng khối và chốt sổ Snapshot theo tháng (mm/yyyy).',
        href: '/hanh-chinh?tab=bao-cao-thang',
        adminOnly: true,
      },
      {
        icon: '📄',
        title: 'Xuất Word (.docx) chuẩn NĐ 30/2020/NĐ-CP',
        description:
          'Hỗ trợ chọn nhanh 2 mẫu (Báo cáo gửi Trường / Ban Giám hiệu và Báo cáo giao ban nội bộ Trung tâm), tùy chỉnh Số hiệu, Nơi nhận, Người ký sẵn sàng trình ký số E-Office.',
      },
      {
        icon: '🤖',
        title: 'Gợi ý nhận định bằng AI Tầng 1 Local (0đ)',
        description:
          'Tự động đề xuất Nhận định nổi bật, Khó khăn và Kế hoạch tháng tới dựa trên số liệu thật (fallback an toàn tức thì khi Local bận).',
      },
      {
        icon: '🔔',
        title: 'Thông báo phiên bản mới tự động',
        description:
          'Hiển thị danh sách tính năng mới mỗi khi hệ thống cập nhật phiên bản cho từng tài khoản.',
      },
    ],
  },
];

export const CURRENT_RELEASE: ReleaseNote = RELEASE_NOTES[0];

const SEEN_VERSION_STORAGE_PREFIX = 'cecics_seen_release_version:';

export function getSeenVersionStorageKey(userKey: string): string {
  return SEEN_VERSION_STORAGE_PREFIX + userKey.trim().toLowerCase();
}

export function shouldShowReleaseNotes(
  userKey: string | null | undefined,
  seenVersion: string | null | undefined,
  currentVersion: string = CURRENT_RELEASE.version
): boolean {
  const normalizedUserKey = typeof userKey === 'string' ? userKey.trim() : '';
  if (!normalizedUserKey) return false;
  const normalizedSeen = typeof seenVersion === 'string' ? seenVersion.trim() : '';
  return normalizedSeen !== currentVersion;
}
