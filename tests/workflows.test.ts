import { describe, expect, it } from 'vitest';
import {
  computeDashboardMetrics,
  detectPendingEscalations,
  isEscalationActive,
  isEscalationCurrent,
  isEscalationExpired,
} from '@/core/analytics';
import { DomainError, createMemoryDataStore, executeAction, type DataStore } from '@/core/mutations';
import { evaluateLoginAccess } from '@/core/permissions';
import type { Rec } from '@/core/schema';
import { isSimClassLocked, isSimSessionStarted } from '@/core/sim-sessions';
import { addDaysYmd, todayVnYmd } from '@/core/time';
import type { DatabaseSnapshot } from '@/core/types';
import { buildMockSeed } from '@/lib/mock-seed';

function createMemoryStore(seed: DatabaseSnapshot): DataStore {
  return createMemoryDataStore(JSON.parse(JSON.stringify(seed)) as DatabaseSnapshot);
}

describe('Luồng nghiệp vụ MVP CECICS', () => {
  const fixedNow = new Date('2026-11-19T03:00:00Z'); // 10:00 giờ VN

  it('kiểm tra quyền đăng nhập domain @pnt.edu.vn và whitelist email ngoài', () => {
    const db = buildMockSeed(fixedNow);
    expect(evaluateLoginAccess('bstien@pnt.edu.vn', db.Users).allowed).toBe(true);
    // GV thỉnh giảng Gmail ngoài có trong whitelist
    expect(evaluateLoginAccess('thanhdtn@pnt.edu.vn', db.Users).allowed).toBe(true);
    // Email lạ không có trong danh sách
    expect(evaluateLoginAccess('nguoila@gmail.com', db.Users).allowed).toBe(false);
  });

  it('gán phòng thành công và tự động đồng bộ cơ sở theo phòng đã chọn', () => {
    const store = createMemoryStore(buildMockSeed(fixedNow));
    const db = store.getAll();
    const pendingSession = db.Sessions.find((s) => !s.room_id && s.campus_id === 'HH')!;

    // Gán phòng TN cho buổi học -> thành công và tự động cập nhật cơ sở sang TN
    const resTN = executeAction(
      store,
      'assignRoom',
      { session_id: pendingSession.session_id, room_id: 'P-TN-101' },
      'quynhnn@pnt.edu.vn',
      fixedNow
    );
    expect((resTN.data as { room_id: string }).room_id).toBe('P-TN-101');
    const updatedSession = store.getAll().Sessions.find((s) => s.session_id === pendingSession.session_id)!;
    expect(updatedSession.campus_id).toBe('TN');

    // Gán lại phòng HH -> tự động cập nhật cơ sở về HH
    const resHH = executeAction(
      store,
      'assignRoom',
      { session_id: pendingSession.session_id, room_id: 'P-HH-201' },
      'quynhnn@pnt.edu.vn',
      fixedNow
    );
    expect((resHH.data as { room_id: string }).room_id).toBe('P-HH-201');
    expect(store.getAll().Sessions.find((s) => s.session_id === pendingSession.session_id)!.campus_id).toBe('HH');
  });

  it('hoán đổi lịch tự do: người nhận đồng ý -> tự động cập nhật giảng viên không cần duyệt', () => {
    const store = createMemoryStore(buildMockSeed(fixedNow));
    const db = store.getAll();
    const pendingSwap = db.SwapRequests[0];

    executeAction(
      store,
      'respondSwapRequest',
      { swap_id: pendingSwap.swap_id, decision: 'Đồng ý' },
      'linhntm@pnt.edu.vn',
      fixedNow
    );

    expect(db.SwapRequests[0].trang_thai).toBe('Đồng ý');
  });

  it('từ chối hoán đổi lịch kèm lý do: lưu lý do từ chối và gửi thông báo cho người yêu cầu', () => {
    const store = createMemoryStore(buildMockSeed(fixedNow));
    const db = store.getAll();
    const pendingSwap = db.SwapRequests[0];

    executeAction(
      store,
      'respondSwapRequest',
      {
        swap_id: pendingSwap.swap_id,
        decision: 'Từ chối',
        ly_do_tu_choi: 'Trùng lịch phẫu thuật tại Bệnh viện',
      },
      'linhntm@pnt.edu.vn',
      fixedNow
    );

    expect(db.SwapRequests[0].trang_thai).toBe('Từ chối');
    expect(db.SwapRequests[0].ly_do_tu_choi).toBe('Trùng lịch phẫu thuật tại Bệnh viện');
    const notif = db.Notifications.find((n) => n.user_id === pendingSwap.tu_gv);
    expect(notif?.tieu_de).toContain('bị từ chối');
    expect(notif?.noi_dung).toContain('Trùng lịch phẫu thuật');
  });

  it('lớp mô phỏng đăng ký trễ (< 14 ngày) -> Cần xét đặc biệt -> duyệt -> gán thiết bị & chặn thiết bị hỏng', () => {
    const store = createMemoryStore(buildMockSeed(fixedNow));
    const today = todayVnYmd(fixedNow);

    // Đăng ký trước 5 ngày (< 14 ngày)
    const created = executeAction(
      store,
      'createSimClass',
      {
        bo_mon_id: 'BM-NOI',
        ngay: addDaysYmd(today, 5),
        gio_bd: '08:00',
        gio_kt: '11:00',
        campus_id: 'HH',
        noi_dung: 'Lớp bổ sung cấp cứu',
        so_hoc_vien: 15,
      },
      'linhntm@pnt.edu.vn',
      fixedNow
    ).data as { sim_id: string; trang_thai: string; dang_ky_tre: boolean };

    expect(created.dang_ky_tre).toBe(true);
    expect(created.trang_thai).toBe('Cần xét đặc biệt');

    // Trưởng ĐV Kỹ thuật chấp thuận
    executeAction(
      store,
      'approveLateSimClass',
      { sim_id: created.sim_id, decision: 'approve', ghi_chu: 'Đồng ý hỗ trợ' },
      'nguyenngocphuongthu@pnt.edu.vn',
      fixedNow
    );

    // Cố tình gán thiết bị đang hỏng (CPR-04-02) -> phải bị chặn
    expect(() =>
      executeAction(
        store,
        'reviewSimClass',
        {
          sim_id: created.sim_id,
          trang_thai: 'Đã duyệt',
          room_id: 'P-HH-101',
          equipment_ids: ['CPR-04-02'],
        },
        'taict@pnt.edu.vn',
        fixedNow
      )
    ).toThrowError(DomainError);

    // Gán thiết bị hoạt động (CPR-04-01) -> thành công
    const reviewed = executeAction(
      store,
      'reviewSimClass',
      {
        sim_id: created.sim_id,
        trang_thai: 'Đã duyệt',
        room_id: 'P-HH-101',
        equipment_ids: ['CPR-04-01'],
      },
      'taict@pnt.edu.vn',
      fixedNow
    ).data as { trang_thai: string };
    expect(reviewed.trang_thai).toBe('Đã duyệt');
  });

  it('báo hỏng thiết bị tự động quét lớp tương lai bị ảnh hưởng và cho phép Bộ môn xác nhận phương án', () => {
    const store = createMemoryStore(buildMockSeed(fixedNow));
    // CPR-04-01 đang được gán cho lớp MP-2026-0001 ở tương lai
    const report = executeAction(
      store,
      'reportIncident',
      {
        equipment_id: 'CPR-04-01',
        mo_ta: 'Hỏng nguồn bo mạch chính',
        danh_gia: 'Không kịp',
      },
      'taict@pnt.edu.vn',
      fixedNow
    ).data as { impacts: { impact_id: string; sim_id: string }[] };

    expect(report.impacts.length).toBe(1);
    const impactId = report.impacts[0].impact_id;

    executeAction(
      store,
      'confirmIncidentImpact',
      { impact_id: impactId, phuong_an: 'Đổi mô hình' },
      'linhntm@pnt.edu.vn',
      fixedNow
    );
    const saved = store.getAll().IncidentImpacts.find((i) => i.impact_id === impactId)!;
    expect(saved.bo_mon_xac_nhan).toBe(true);
    expect(saved.phuong_an).toBe('Đổi mô hình');
  });

  it('tính toán dashboard, phát hiện leo thang và Ban Lãnh đạo chỉ đạo', () => {
    const store = createMemoryStore(buildMockSeed(fixedNow));
    const db = store.getAll();

    // Lớp MP-2026-0002 đã chờ xét đặc biệt 4 ngày (> 3 ngày) -> phải phát hiện leo thang mới
    const pendingEsc = detectPendingEscalations(db, fixedNow);
    expect(pendingEsc.some((e) => e.loai === 'LOP_TRE_TON_DONG')).toBe(true);

    // Kiểm tra định dạng ngày dd/mm/yyyy và hh:mm trong ly_do của các mục leo thang mới
    for (const esc of pendingEsc) {
      expect(esc.ly_do).not.toContain('.000Z');
      expect(esc.ly_do).not.toContain('1899-12-30');
    }

    // Buổi trong quá khứ không được tạo cảnh báo CHUA_GAN_PHONG
    const pastSession = db.Sessions.find((s) => s.ngay < '2026-11-20');
    if (pastSession) {
      expect(pendingEsc.some((e) => e.doi_tuong_id === pastSession.session_id)).toBe(false);
    }

    executeAction(store, 'runDailyChecks', {}, 'bstien@pnt.edu.vn', fixedNow);
    const openEsc = db.Escalations.find((e) => e.trang_thai === 'Đang mở')!;

    executeAction(
      store,
      'resolveEscalation',
      { esc_id: openEsc.esc_id, hanh_dong_ld: 'Chỉ đạo', y_kien: 'Ưu tiên xử lý trong ngày mai.' },
      'nguyenngocphuongthu@pnt.edu.vn',
      fixedNow
    );
    const resolved = db.Escalations.find((e) => e.esc_id === openEsc.esc_id)!;
    expect(resolved.trang_thai).toBe('Đã chỉ đạo');

    const metrics = computeDashboardMetrics(db, {
      periodKind: 'month',
      year: 2026,
      periodIndex: 11,
      campusId: 'ALL',
      now: fixedNow,
    });
    expect(metrics.summary.totalSessions).toBeGreaterThan(0);
    expect(metrics.roomUtilization.length).toBe(db.Rooms.length);
  });

  it('[P0-CECICS-PAST-ALERTS-AUTO-EXPIRE] sự kiện đã qua không còn giá trị cảnh báo và tự động đóng mọi trạng thái chưa đóng', () => {
    const checkNow = new Date('2026-12-10T08:00:00+07:00');
    const store = createMemoryStore(buildMockSeed(checkNow));
    const db = store.getAll();

    // Tạo 1 buổi học quá khứ (04/12/2026) chưa gán phòng + mục leo thang đã chỉ đạo (giống LT-2026-0005)
    const baseSession = db.Sessions[0];
    db.Sessions.push({
      ...baseSession,
      session_id: 'SES-PAST-ABI',
      campus_id: 'HH',
      ngay: '2026-12-04',
      gio_bd: '13:30',
      gio_kt: '17:00',
      hoc_phan: 'Đánh giá thể chất và sức khỏe',
      bai_giang: 'Đo huyết áp cổ chân cánh tay (ABI)',
      lop: 'Y2024',
      room_id: '',
      trang_thai: 'Đã lên lịch',
    });
    const pastDirectedEsc = {
      esc_id: 'LT-TEST-PAST-DIR',
      loai: 'CHUA_GAN_PHONG' as const,
      doi_tuong_id: 'SES-PAST-ABI',
      don_vi: 'HANH_CHINH' as const,
      ly_do: 'Buổi "Đánh giá thể chất và sức khỏe - Đo huyết áp cổ chân cánh tay (ABI)" ngày 04/12/2026 (13:30–17:00) còn 0 ngày nhưng chưa gán phòng.',
      tao_luc: '2026-12-04T07:00:00+07:00',
      trang_thai: 'Đã chỉ đạo' as const,
      hanh_dong_ld: 'Phê duyệt',
      y_kien: '.',
      boi: 'U-AD-01',
      luc: '2026-12-04T08:00:00+07:00',
    };
    db.Escalations.push(pastDirectedEsc);

    // Tạo 1 buổi sáng nay (10/12/2026 07:00) đã qua giờ bắt đầu lúc 08:00
    db.Sessions.push({
      ...baseSession,
      session_id: 'SES-TODAY-PAST-HR',
      campus_id: 'HH',
      ngay: '2026-12-10',
      gio_bd: '07:00',
      gio_kt: '09:00',
      hoc_phan: 'Kỹ năng lâm sàng',
      bai_giang: 'Khám tim',
      lop: 'Y2024',
      room_id: '',
      trang_thai: 'Đã lên lịch',
    });

    // Tạo 1 lớp mô phỏng đăng ký trễ đã qua ngày (05/12/2026)
    const baseSim = db.SimClasses[0];
    db.SimClasses.push({
      ...baseSim,
      sim_id: 'MP-PAST-LATE',
      campus_id: 'HH',
      ngay: '2026-12-05',
      gio_bd: '08:00',
      gio_kt: '11:30',
      noi_dung: 'Lớp mô phỏng quá khứ',
      room_id: '',
      dang_ky_tre: true,
      trang_thai: 'Cần xét đặc biệt',
      tao_luc: '2026-12-01T08:00:00+07:00',
    });

    // 1. Helper phải nhận diện hết hiệu lực ngay lập tức
    expect(isEscalationExpired(pastDirectedEsc, db, checkNow)).toBe(true);
    expect(isEscalationActive(pastDirectedEsc, db, checkNow)).toBe(false);
    expect(isEscalationCurrent(pastDirectedEsc, db, checkNow)).toBe(false);

    // 2. Detector không sinh cảnh báo mới cho buổi quá khứ, buổi đã qua giờ hôm nay, và lớp mô phỏng quá khứ
    const pending = detectPendingEscalations(db, checkNow);
    expect(pending.some((e) => e.doi_tuong_id === 'SES-PAST-ABI')).toBe(false);
    expect(pending.some((e) => e.doi_tuong_id === 'SES-TODAY-PAST-HR')).toBe(false);
    expect(pending.some((e) => e.doi_tuong_id === 'MP-PAST-LATE')).toBe(false);

    // 3. runDailyChecks tự động đóng cả mục ở trạng thái "Đã chỉ đạo" khi buổi đã qua
    executeAction(store, 'runDailyChecks', {}, 'bstien@pnt.edu.vn', checkNow);
    const updatedPast = db.Escalations.find((e) => e.esc_id === 'LT-TEST-PAST-DIR')!;
    expect(updatedPast.trang_thai).toBe('Đã đóng');
    expect(updatedPast.y_kien).toContain('Tự động đóng');

    // 4. Dashboard không đếm buổi đã qua giờ hôm nay vào unassignedRoomsInWindow / urgentUnassignedRooms
    const metrics = computeDashboardMetrics(db, {
      periodKind: 'month',
      year: 2026,
      periodIndex: 12,
      campusId: 'ALL',
      now: checkNow,
    });
    expect(metrics.summary.openEscalations).toBe(
      db.Escalations.filter((e) => isEscalationActive(e, db, checkNow)).length
    );
  });

  it('chỉ Admin mới được vào phân hệ Quản trị và phân quyền vai trò ADMIN cho người khác', () => {
    const store = createMemoryStore(buildMockSeed(fixedNow));
    const db = store.getAll();
    const target = db.Users.find((u) => u.email === 'quynhnn@pnt.edu.vn')!;

    // Hành chính (không phải Admin) không được phép phân quyền hoặc sửa người dùng
    expect(() =>
      executeAction(
        store,
        'upsertUser',
        { user_id: target.user_id, email: target.email, vai_tro: [...target.vai_tro, 'ADMIN'] },
        'quynhnn@pnt.edu.vn',
        fixedNow
      )
    ).toThrowError(DomainError);

    // Admin cấp vai trò ADMIN cho Hành chính -> thành công
    const updated = executeAction(
      store,
      'upsertUser',
      { user_id: target.user_id, email: target.email, vai_tro: [...target.vai_tro, 'ADMIN'] },
      'bstien@pnt.edu.vn',
      fixedNow
    ).data as { vai_tro: string[] };
    expect(updated.vai_tro).toContain('ADMIN');
  });

  it('hoán đổi lịch 2 chiều: đổi ngày giữa các giảng viên, không đổi nội dung giảng, phòng đi theo buổi giờ', () => {
    const store = createMemoryStore(buildMockSeed(fixedNow));
    const db = store.getAll();
    const year = fixedNow.getFullYear();

    // Giảng viên A: U-2027-0013 (bstien@pnt.edu.vn) - Buổi B-2027-HA04
    // Giảng viên B: U-2027-0014 (bsquynhphuong@pnt.edu.vn) - Buổi B-2027-HA05
    const sessionA = db.Sessions.find((s) => s.session_id === 'B-2027-HA04')!;
    const sessionB = db.Sessions.find((s) => s.session_id === 'B-2027-HA05')!;

    const origDateA = sessionA.ngay;
    const origTimeA = sessionA.gio_bd;
    const origRoomA = sessionA.room_id;
    const origTopicA = sessionA.bai_giang;

    const origDateB = sessionB.ngay;
    const origTimeB = sessionB.gio_bd;
    const origRoomB = sessionB.room_id;
    const origTopicB = sessionB.bai_giang;

    // GV A gửi đề nghị hoán đổi ngày với GV B
    const swapRes = executeAction(
      store,
      'createSwapRequest',
      {
        session_id: sessionA.session_id,
        den_gv: 'U-2027-0014',
        target_session_id: sessionB.session_id,
        loi_nhan: 'Đổi ngày trực bệnh viện',
      },
      'bstien@pnt.edu.vn',
      fixedNow
    ).data as { swap_id: string; target_session_id: string };

    expect(swapRes.target_session_id).toBe(sessionB.session_id);

    // GV B đồng ý hoán đổi
    executeAction(
      store,
      'respondSwapRequest',
      { swap_id: swapRes.swap_id, decision: 'Đồng ý' },
      'bsquynhphuong@pnt.edu.vn',
      fixedNow
    );

    const afterDb = store.getAll();
    const afterSessionA = afterDb.Sessions.find((s) => s.session_id === sessionA.session_id)!;
    const afterSessionB = afterDb.Sessions.find((s) => s.session_id === sessionB.session_id)!;

    // QUY TẮC CỐT LÕI: Bài ai nấy dạy, phòng đi theo buổi giờ
    // Session A giữ nguyên GV A và bài A, nhưng đổi sang ngày, giờ và phòng của B
    expect(afterSessionA.giang_vien_id).toBe('U-2027-0013');
    expect(afterSessionA.bai_giang).toBe(origTopicA);
    expect(afterSessionA.ngay).toBe(origDateB);
    expect(afterSessionA.gio_bd).toBe(origTimeB);
    expect(afterSessionA.room_id).toBe(origRoomB);

    // Session B giữ nguyên GV B và bài B, nhưng đổi sang ngày, giờ và phòng của A
    expect(afterSessionB.giang_vien_id).toBe('U-2027-0014');
    expect(afterSessionB.bai_giang).toBe(origTopicB);
    expect(afterSessionB.ngay).toBe(origDateA);
    expect(afterSessionB.gio_bd).toBe(origTimeA);
    expect(afterSessionB.room_id).toBe(origRoomA);

    // Kiểm tra Outbox email có tiền tố [AppCECICS]
    const outboxEmails = afterDb.Outbox.filter((o) => o.loai === 'EMAIL');
    expect(outboxEmails.length).toBeGreaterThan(0);
    expect(outboxEmails.every((o) => o.tieu_de.startsWith('[AppCECICS]'))).toBe(true);
  });

  it('rà soát lớp mô phỏng hỗ trợ combo đa phòng (P-HH-101 và P-HH-102)', () => {
    const store = createMemoryStore(buildMockSeed(fixedNow));
    const today = todayVnYmd(fixedNow);

    const created = executeAction(
      store,
      'createSimClass',
      {
        bo_mon_id: 'BM-NOI',
        ngay: addDaysYmd(today, 20),
        gio_bd: '13:30',
        gio_kt: '16:30',
        campus_id: 'HH',
        noi_dung: 'Mô phỏng đa trạm OSCE cấp cứu',
        so_hoc_vien: 30,
      },
      'linhntm@pnt.edu.vn',
      fixedNow
    ).data as { sim_id: string };

    const reviewed = executeAction(
      store,
      'reviewSimClass',
      {
        sim_id: created.sim_id,
        trang_thai: 'Đã duyệt',
        room_ids: ['P-HH-101', 'P-HH-102'],
        equipment_ids: ['CPR-04-01'],
      },
      'taict@pnt.edu.vn',
      fixedNow
    ).data as { room_id: string; trang_thai: string };

    expect(reviewed.trang_thai).toBe('Đã duyệt');
    expect(reviewed.room_id).toBe('P-HH-101,P-HH-102');

    const saved = store.getAll().SimClasses.find((s) => s.sim_id === created.sim_id)!;
    expect(saved.room_id).toBe('P-HH-101,P-HH-102');
  });

  it('hỗ trợ cập nhật dời ngày và giờ buổi học (drag & drop / reschedule) khi không có xung đột', () => {
    const store = createMemoryStore(buildMockSeed(fixedNow));
    const db = store.getAll();
    const session = db.Sessions.find((s) => s.trang_thai !== 'Đã hủy' && s.giang_vien_id)!;

    const newDate = addDaysYmd(session.ngay, 2);
    const res = executeAction(
      store,
      'updateSession',
      {
        session_id: session.session_id,
        ngay: newDate,
        gio_bd: '14:00',
        gio_kt: '16:30',
      },
      'bstien@pnt.edu.vn',
      fixedNow
    );

    expect(res.data).toBeDefined();
    const updated = store.getAll().Sessions.find((s) => s.session_id === session.session_id)!;
    expect(updated.ngay).toBe(newDate);
    expect(updated.gio_bd).toBe('14:00');
    expect(updated.gio_kt).toBe('16:30');
  });

  it('hỗ trợ Admin xóa người dùng khỏi hệ thống và chặn tự xóa chính mình', () => {
    const store = createMemoryStore(buildMockSeed(fixedNow));
    const created = executeAction(
      store,
      'upsertUser',
      { email: 'temp.user@pnt.edu.vn', ho_ten: 'Người dùng tạm', vai_tro: ['GIANG_VIEN'] },
      'bstien@pnt.edu.vn',
      fixedNow
    ).data as { user_id: string; email: string };

    expect(store.getAll().Users.some((u) => u.user_id === created.user_id)).toBe(true);

    expect(() =>
      executeAction(
        store,
        'deleteUser',
        { user_id: 'U-2027-0013' },
        'bstien@pnt.edu.vn',
        fixedNow
      )
    ).toThrowError('Không thể tự xóa tài khoản của chính mình.');

    expect(() =>
      executeAction(
        store,
        'deleteUser',
        { user_id: 'U-CECICS-ALL' },
        'bstien@pnt.edu.vn',
        fixedNow
      )
    ).toThrowError('Không được phép xóa tài khoản danh sách toàn thể Trung tâm CECICS.');

    const deleted = executeAction(
      store,
      'deleteUser',
      { user_id: created.user_id },
      'bstien@pnt.edu.vn',
      fixedNow
    ).data as { deleted_id: string };

    expect(deleted.deleted_id).toBe(created.user_id);
    expect(store.getAll().Users.some((u) => u.user_id === created.user_id)).toBe(false);
  });

  it('khóa hoàn toàn lớp mô phỏng đã chạy (1 buổi) và chặn mọi thao tác thay đổi ở backend', () => {
    const store = createMemoryStore(buildMockSeed(fixedNow));
    const db = store.getAll();
    const pastDate = addDaysYmd(todayVnYmd(fixedNow), -2);
    const pastSim: Rec<'SimClasses'> = {
      ...db.SimClasses[0],
      sim_id: 'MP-2026-PAST',
      ngay: pastDate,
      gio_bd: '06:57',
      gio_kt: '09:57',
      trang_thai: 'Cần xét đặc biệt',
      duyet_hanh_chinh: 'Chờ',
      duyet_ky_thuat: 'Chờ',
      danh_sach_buoi_json: '',
    };
    store.append('SimClasses', pastSim);

    expect(isSimClassLocked(pastSim, fixedNow)).toBe(true);

    const actions: Array<{ action: Parameters<typeof executeAction>[1]; payload: Record<string, unknown>; actor: string }> = [
      { action: 'approveLateSimClass', payload: { sim_id: 'MP-2026-PAST', decision: 'approve' }, actor: 'bstien@pnt.edu.vn' },
      { action: 'reviewSimClass', payload: { sim_id: 'MP-2026-PAST', trang_thai: 'Đã duyệt', room_id: 'P-TN-101' }, actor: 'bstien@pnt.edu.vn' },
      { action: 'reviewSimClassAdmin', payload: { sim_id: 'MP-2026-PAST', decision: 'Đã duyệt' }, actor: 'bstien@pnt.edu.vn' },
      { action: 'reviewSimClassTech', payload: { sim_id: 'MP-2026-PAST', decision: 'Đã duyệt', room_id: 'P-TN-101' }, actor: 'bstien@pnt.edu.vn' },
      { action: 'sendSimClassReminder', payload: { sim_id: 'MP-2026-PAST' }, actor: 'bstien@pnt.edu.vn' },
      { action: 'respondSimClassConfirmation', payload: { sim_id: 'MP-2026-PAST', response_type: 'Giữ nguyên' }, actor: 'bstien@pnt.edu.vn' },
      { action: 'autoDispatchEquipment', payload: { sim_id: 'MP-2026-PAST', count: 1 }, actor: 'bstien@pnt.edu.vn' },
    ];

    for (const tc of actions) {
      let caught: unknown;
      try {
        executeAction(store, tc.action, tc.payload, tc.actor, fixedNow);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(DomainError);
      expect((caught as DomainError).code).toBe('CLASS_LOCKED');
    }
  });

  it('lớp mô phỏng nhiều buổi: khóa riêng buổi đã chạy, vẫn cho điều chỉnh buổi tương lai, và khóa toàn bộ khi tất cả buổi đã chạy', () => {
    const store = createMemoryStore(buildMockSeed(fixedNow));
    const db = store.getAll();
    const pastDate = addDaysYmd(todayVnYmd(fixedNow), -1);
    const futureDate = addDaysYmd(todayVnYmd(fixedNow), 5);
    const nextFutureDate = addDaysYmd(todayVnYmd(fixedNow), 6);

    const multiSim: Rec<'SimClasses'> = {
      ...db.SimClasses[0],
      sim_id: 'MP-2026-MULTI',
      ngay: pastDate,
      ngay_kt: futureDate,
      gio_bd: '08:00',
      gio_kt: '11:30',
      so_buoi: 2,
      trang_thai: 'Đã phê duyệt',
      danh_sach_buoi_json: JSON.stringify([
        { buoi_so: 1, ngay: pastDate, buoi_hoc: 'Sáng', gio_bd: '08:00', gio_kt: '11:30', trang_thai_buoi: 'Kế hoạch' },
        { buoi_so: 2, ngay: futureDate, buoi_hoc: 'Sáng', gio_bd: '08:00', gio_kt: '11:30', trang_thai_buoi: 'Kế hoạch' },
      ]),
    };
    store.append('SimClasses', multiSim);

    expect(isSimSessionStarted({ ngay: pastDate, gio_bd: '08:00' }, fixedNow)).toBe(true);
    expect(isSimSessionStarted({ ngay: futureDate, gio_bd: '08:00' }, fixedNow)).toBe(false);
    expect(isSimClassLocked(multiSim, fixedNow)).toBe(false);

    // Chặn điều chỉnh Buổi 1 (đã chạy)
    expect(() =>
      executeAction(
        store,
        'respondSimClassConfirmation',
        {
          sim_id: 'MP-2026-MULTI',
          response_type: 'Điều chỉnh',
          phan_hoi_bo_mon: 'Đổi buổi 1',
          dieu_chinh_buoi: [{ buoi_so: 1, ngay: nextFutureDate, gio_bd: '08:00', gio_kt: '11:30' }],
        },
        'bstien@pnt.edu.vn',
        fixedNow
      )
    ).toThrowError(DomainError);

    // Cho phép điều chỉnh Buổi 2 (chưa chạy)
    const okRes = executeAction(
      store,
      'respondSimClassConfirmation',
      {
        sim_id: 'MP-2026-MULTI',
        response_type: 'Điều chỉnh',
        phan_hoi_bo_mon: 'Dời buổi 2 sang ngày hôm sau',
        dieu_chinh_buoi: [{ buoi_so: 2, ngay: nextFutureDate, gio_bd: '08:00', gio_kt: '11:30' }],
      },
      'bstien@pnt.edu.vn',
      fixedNow
    );
    expect((okRes.data as Rec<'SimClasses'>).trang_thai).toBe('Cần rà soát điều chỉnh');

    // Khi thời gian đã vượt qua cả 2 buổi -> khóa toàn bộ lớp
    const afterAll = new Date(`${addDaysYmd(nextFutureDate, 1)}T03:00:00Z`);
    expect(isSimClassLocked(okRes.data as Rec<'SimClasses'>, afterAll)).toBe(true);
  });
});
