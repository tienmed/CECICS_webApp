import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canAccessAdminEoffice } from '@/core/permissions';
import { ROLES, UNITS, type UserRecord } from '@/core/types';
import type { EofficeProposalThread } from '@/core/eoffice-types';
import { mergeProposalThreads } from '@/lib/eoffice-storage';

const mockGetCurrentUser = vi.fn<() => Promise<UserRecord | null>>();
const mockReadEofficeProposals = vi.fn();
const mockUpdateEofficeProposal = vi.fn();
const mockMergeAndSaveEofficeProposals = vi.fn();

vi.mock('@/lib/auth', () => ({
  getCurrentUser: () => mockGetCurrentUser(),
}));

vi.mock('@/lib/eoffice-storage', async () => {
  const actual = await vi.importActual<typeof import('@/lib/eoffice-storage')>(
    '@/lib/eoffice-storage'
  );
  return {
    ...actual,
    readEofficeProposals: (...args: unknown[]) => mockReadEofficeProposals(...args),
    updateEofficeProposal: (...args: unknown[]) => mockUpdateEofficeProposal(...args),
    mergeAndSaveEofficeProposals: (...args: unknown[]) =>
      mockMergeAndSaveEofficeProposals(...args),
  };
});

import { GET as getEofficeRoute } from '@/app/api/eoffice/route';
import { PATCH as patchEofficeByIdRoute } from '@/app/api/eoffice/[id]/route';
import { POST as postEofficeIngestRoute } from '@/app/api/eoffice/ingest/route';

function makeUser(overrides: Partial<UserRecord> = {}): UserRecord {
  return {
    user_id: 'U-TEST',
    email: 'test@pnt.edu.vn',
    ho_ten: 'Nhân sự kiểm thử',
    vai_tro: [ROLES.GIANG_VIEN],
    don_vi: UNITS.BO_MON,
    co_so: 'HH',
    bo_mon_id: 'BM-NOI',
    la_nguoi_ngoai: false,
    kich_hoat: true,
    ...overrides,
  };
}

function makeThread(overrides: Partial<EofficeProposalThread> = {}): EofficeProposalThread {
  return {
    proposal_id: 'eo-thread-001',
    thread_key: 'doc:123/TTR-CECICS',
    subject: 'Tờ trình đề xuất mua sắm vật tư mô phỏng',
    doc_number: '123/TTR-CECICS',
    initiator_name: 'Nguyễn Như Quỳnh',
    initiator_email: 'quynhnn@pnt.edu.vn',
    tags: ['Đề xuất & Mua sắm'],
    status: 'Đang theo dõi',
    detail_url: 'https://e-office.pnt.edu.vn/app/view-document?xuLyId=1001',
    created_at: '2026-12-01T08:00:00+07:00',
    last_event_at: '2026-12-01T08:00:00+07:00',
    events: [
      {
        event_id: 'ev-001',
        timestamp_iso: '2026-12-01T08:00:00+07:00',
        timestamp_vn: '01/12/2026, 08:00:00',
        actor_name: 'Nguyễn Như Quỳnh',
        actor_is_cecics: true,
        recipients: 'Ban Giám hiệu',
        action_label: 'Trình ký',
        content: 'Gửi tờ trình đề xuất mua sắm',
        detail_url: 'https://e-office.pnt.edu.vn/app/view-document?xuLyId=1001',
      },
    ],
    updated_at: '2026-12-01T08:05:00+07:00',
    ...overrides,
  };
}

describe('canAccessAdminEoffice RBAC', () => {
  it('cho phép ADMIN, LANH_DAO / BAN_LANH_DAO và HANH_CHINH đang kích hoạt', () => {
    expect(
      canAccessAdminEoffice(makeUser({ vai_tro: [ROLES.ADMIN], don_vi: UNITS.BO_MON }))
    ).toBe(true);
    expect(
      canAccessAdminEoffice(makeUser({ vai_tro: [ROLES.LANH_DAO], don_vi: UNITS.BO_MON }))
    ).toBe(true);
    expect(
      canAccessAdminEoffice(
        makeUser({ vai_tro: [ROLES.GIANG_VIEN], don_vi: UNITS.BAN_LANH_DAO })
      )
    ).toBe(true);
    expect(
      canAccessAdminEoffice(makeUser({ vai_tro: [ROLES.HANH_CHINH], don_vi: UNITS.DAO_TAO }))
    ).toBe(true);
    expect(
      canAccessAdminEoffice(
        makeUser({ vai_tro: [ROLES.GIANG_VIEN], don_vi: UNITS.HANH_CHINH })
      )
    ).toBe(true);
  });

  it('từ chối tài khoản bị khóa (kich_hoat: false) kể cả ADMIN và null/undefined', () => {
    expect(
      canAccessAdminEoffice(
        makeUser({ vai_tro: [ROLES.ADMIN], don_vi: UNITS.BAN_LANH_DAO, kich_hoat: false })
      )
    ).toBe(false);
    expect(
      canAccessAdminEoffice(
        makeUser({ vai_tro: [ROLES.HANH_CHINH], don_vi: UNITS.HANH_CHINH, kich_hoat: false })
      )
    ).toBe(false);
    expect(canAccessAdminEoffice(null)).toBe(false);
    expect(canAccessAdminEoffice(undefined)).toBe(false);
  });

  it('từ chối GIANG_VIEN, DAO_TAO, KY_THUAT, DAU_MOI_BO_MON không thuộc Hành chính / Ban Lãnh đạo', () => {
    expect(
      canAccessAdminEoffice(makeUser({ vai_tro: [ROLES.GIANG_VIEN], don_vi: UNITS.BO_MON }))
    ).toBe(false);
    expect(
      canAccessAdminEoffice(makeUser({ vai_tro: [ROLES.DAO_TAO], don_vi: UNITS.DAO_TAO }))
    ).toBe(false);
    expect(
      canAccessAdminEoffice(makeUser({ vai_tro: [ROLES.KY_THUAT], don_vi: UNITS.KY_THUAT }))
    ).toBe(false);
    expect(
      canAccessAdminEoffice(
        makeUser({ vai_tro: [ROLES.DAU_MOI_BO_MON], don_vi: UNITS.BO_MON })
      )
    ).toBe(false);
  });
});

describe('mergeProposalThreads', () => {
  it('bảo toàn tags và status đã chỉnh tay, khử trùng lặp event_id, sắp xếp events tăng dần và threads giảm dần', () => {
    const existingOlder = makeThread({
      proposal_id: 'eo-thread-001',
      thread_key: 'doc:123/TTR-CECICS',
      tags: ['Đề xuất & Mua sắm', 'Gấp'],
      status: 'Đã hoàn tất',
      created_at: '2026-12-01T08:00:00+07:00',
      last_event_at: '2026-12-02T10:00:00+07:00',
      events: [
        {
          event_id: 'ev-002',
          timestamp_iso: '2026-12-02T10:00:00+07:00',
          timestamp_vn: '02/12/2026, 10:00:00',
          actor_name: 'Văn Phòng Trường',
          actor_is_cecics: false,
          content: 'Đã tiếp nhận tờ trình',
        },
        {
          event_id: 'ev-001',
          timestamp_iso: '2026-12-01T08:00:00+07:00',
          timestamp_vn: '01/12/2026, 08:00:00',
          actor_name: 'Nguyễn Như Quỳnh',
          actor_is_cecics: true,
          content: 'Khởi tạo đề xuất',
        },
      ],
    });

    const incomingUpdateForExisting = makeThread({
      proposal_id: 'eo-thread-001',
      thread_key: 'doc:123/TTR-CECICS',
      // Crawler gửi tag/status mặc định -> KHÔNG được ghi đè chỉnh tay
      tags: ['Hành chính khác'],
      status: 'Đang theo dõi',
      last_event_at: '2026-12-03T14:30:00+07:00',
      events: [
        {
          event_id: 'ev-002', // Trùng event_id
          timestamp_iso: '2026-12-02T10:00:00+07:00',
          timestamp_vn: '02/12/2026, 10:00:00',
          actor_name: 'Văn Phòng Trường',
          actor_is_cecics: false,
          content: 'Bản trùng lặp cần bỏ qua',
        },
        {
          event_id: 'ev-003',
          timestamp_iso: '2026-12-03T14:30:00+07:00',
          timestamp_vn: '03/12/2026, 14:30:00',
          actor_name: 'Phòng TCKT',
          actor_is_cecics: false,
          content: 'Đã duyệt dự toán',
        },
      ],
    });

    const incomingNewerThread = makeThread({
      proposal_id: 'eo-thread-002',
      thread_key: 'doc:456/CV-CECICS',
      subject: 'Công văn đề nghị bảo trì máy lạnh Lầu 8',
      doc_number: '456/CV-CECICS',
      tags: ['CSVC & Thiết bị'],
      status: 'Đang theo dõi',
      created_at: '2026-12-04T09:00:00+07:00',
      last_event_at: '2026-12-04T09:00:00+07:00',
      events: [
        {
          event_id: 'ev-201',
          timestamp_iso: '2026-12-04T09:00:00+07:00',
          timestamp_vn: '04/12/2026, 09:00:00',
          actor_name: 'Cao Tấn Tải',
          actor_is_cecics: true,
          content: 'Đề nghị kiểm tra máy lạnh phòng OSCE',
        },
      ],
    });

    const merged = mergeProposalThreads(
      [existingOlder],
      [incomingUpdateForExisting, incomingNewerThread]
    );

    expect(merged).toHaveLength(2);
    // Danh sách phiếu sắp giảm dần theo last_event_at (04/12 trước 03/12)
    expect(merged[0].proposal_id).toBe('eo-thread-002');
    expect(merged[1].proposal_id).toBe('eo-thread-001');

    const updatedThread = merged[1];
    // Giữ nguyên tags & status đã chỉnh tay
    expect(updatedThread.status).toBe('Đã hoàn tất');
    expect(updatedThread.tags).toEqual(['Đề xuất & Mua sắm', 'Gấp']);
    // Khử trùng lặp event_id & sắp xếp tăng dần theo timestamp_iso
    expect(updatedThread.events.map((e) => e.event_id)).toEqual([
      'ev-001',
      'ev-002',
      'ev-003',
    ]);
    expect(updatedThread.events[1].content).toBe('Đã tiếp nhận tờ trình');
    expect(updatedThread.created_at).toBe('2026-12-01T08:00:00+07:00');
    expect(updatedThread.last_event_at).toBe('2026-12-03T14:30:00+07:00');
  });

  it('loại bỏ hoàn toàn các mốc truy ngược từ email, chỉ giữ nội dung văn bản gốc từ E-Office', () => {
    const existingWithEmail = makeThread({
      proposal_id: 'eo-thread-email',
      thread_key: 'doc:4866/KH-TĐHYKPNT',
      events: [
        {
          event_id: 'ev-email-1',
          timestamp_iso: '2026-12-14T12:55:01+07:00',
          timestamp_vn: '14/12/2026, 12:55:01',
          actor_name: 'Phong TCCB',
          actor_is_cecics: false,
          action_label: 'Truy ngược từ Email liên quan',
          content: 'Email thư mời tập huấn không liên quan',
        },
        {
          event_id: 'ev-email-2',
          timestamp_iso: '2026-12-18T15:57:49+07:00',
          timestamp_vn: '18/12/2026, 15:57:49',
          actor_name: 'E-Office PNT',
          actor_is_cecics: false,
          action_label: 'Thông báo E-Office (Email)',
          content: 'Thông báo E-Office qua email',
        },
        {
          event_id: 'ev-eo-orig',
          timestamp_iso: '2026-12-18T15:56:00+07:00',
          timestamp_vn: '18/12/2026, 15:56:00',
          actor_name: 'Văn thư trường',
          actor_is_cecics: false,
          action_label: 'Kế hoạch (E-Office)',
          content: 'Loại văn bản: Kế hoạch\nSố / ký hiệu: 4866/KH-TĐHYKPNT',
        },
      ],
    });

    const merged = mergeProposalThreads([existingWithEmail], []);
    expect(merged[0].events.map((e) => e.event_id)).toEqual(['ev-eo-orig']);
  });
});

describe('API route handlers: /api/eoffice, /api/eoffice/[id], /api/eoffice/ingest', () => {
  const originalSecret = process.env.EOFFICE_INGEST_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.EOFFICE_INGEST_SECRET;
    } else {
      process.env.EOFFICE_INGEST_SECRET = originalSecret;
    }
  });

  it('GET /api/eoffice trả 401 khi chưa đăng nhập', async () => {
    mockGetCurrentUser.mockResolvedValue(null);
    const res = await getEofficeRoute(new Request('http://localhost:3000/api/eoffice'));
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.ok).toBe(false);
  });

  it('GET /api/eoffice trả 403 khi user là GIANG_VIEN hoặc DAO_TAO', async () => {
    mockGetCurrentUser.mockResolvedValue(
      makeUser({ vai_tro: [ROLES.GIANG_VIEN], don_vi: UNITS.BO_MON })
    );
    const resGv = await getEofficeRoute(new Request('http://localhost:3000/api/eoffice'));
    expect(resGv.status).toBe(403);

    mockGetCurrentUser.mockResolvedValue(
      makeUser({ vai_tro: [ROLES.DAO_TAO], don_vi: UNITS.DAO_TAO })
    );
    const resDt = await getEofficeRoute(new Request('http://localhost:3000/api/eoffice'));
    expect(resDt.status).toBe(403);
  });

  it('GET /api/eoffice trả 200 cho HANH_CHINH và hỗ trợ lọc theo status/tag', async () => {
    mockGetCurrentUser.mockResolvedValue(
      makeUser({ vai_tro: [ROLES.HANH_CHINH], don_vi: UNITS.HANH_CHINH })
    );
    mockReadEofficeProposals.mockResolvedValue({
      proposals: [
        makeThread({ proposal_id: 'eo-1', status: 'Đang theo dõi', tags: ['Đề xuất & Mua sắm'] }),
        makeThread({ proposal_id: 'eo-2', status: 'Đã hoàn tất', tags: ['CSVC & Thiết bị'] }),
      ],
      storageMode: 'local',
    });

    const res = await getEofficeRoute(
      new Request('http://localhost:3000/api/eoffice?status=%C4%90%C3%A3%20ho%C3%A0n%20t%E1%BA%A5t')
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.proposals).toHaveLength(1);
    expect(json.proposals[0].proposal_id).toBe('eo-2');
  });

  it('PATCH /api/eoffice/[id] kiểm tra 401/403 và cập nhật tags/status cho HANH_CHINH', async () => {
    mockGetCurrentUser.mockResolvedValue(null);
    const res401 = await patchEofficeByIdRoute(
      new Request('http://localhost:3000/api/eoffice/eo-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Đã hoàn tất' }),
      }),
      { params: Promise.resolve({ id: 'eo-1' }) }
    );
    expect(res401.status).toBe(401);

    mockGetCurrentUser.mockResolvedValue(
      makeUser({ vai_tro: [ROLES.GIANG_VIEN], don_vi: UNITS.BO_MON })
    );
    const res403 = await patchEofficeByIdRoute(
      new Request('http://localhost:3000/api/eoffice/eo-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Đã hoàn tất' }),
      }),
      { params: Promise.resolve({ id: 'eo-1' }) }
    );
    expect(res403.status).toBe(403);

    mockGetCurrentUser.mockResolvedValue(
      makeUser({ vai_tro: [ROLES.HANH_CHINH], don_vi: UNITS.HANH_CHINH })
    );
    const updated = makeThread({
      proposal_id: 'eo-1',
      tags: ['Đề xuất & Mua sắm', 'Gấp'],
      status: 'Đã hoàn tất',
    });
    mockUpdateEofficeProposal.mockResolvedValue({ proposal: updated, storageMode: 'local' });

    const res200 = await patchEofficeByIdRoute(
      new Request('http://localhost:3000/api/eoffice/eo-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tags: ['Đề xuất & Mua sắm', 'Gấp'], status: 'Đã hoàn tất' }),
      }),
      { params: Promise.resolve({ id: 'eo-1' }) }
    );
    expect(res200.status).toBe(200);
    const json = await res200.json();
    expect(json.ok).toBe(true);
    expect(json.proposal.status).toBe('Đã hoàn tất');
    expect(json.proposal.tags).toEqual(['Đề xuất & Mua sắm', 'Gấp']);
  });

  it('POST /api/eoffice/ingest trả 503 khi thiếu EOFFICE_INGEST_SECRET', async () => {
    delete process.env.EOFFICE_INGEST_SECRET;
    const res = await postEofficeIngestRoute(
      new Request('http://localhost:3000/api/eoffice/ingest', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer any-token',
        },
        body: JSON.stringify({ proposals: [] }),
      })
    );
    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.ok).toBe(false);
  });

  it('POST /api/eoffice/ingest trả 401 khi sai Bearer token và 200 khi đúng token', async () => {
    process.env.EOFFICE_INGEST_SECRET = 'super-secret-eoffice-token';

    const resWrong = await postEofficeIngestRoute(
      new Request('http://localhost:3000/api/eoffice/ingest', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer wrong-token',
        },
        body: JSON.stringify({ proposals: [] }),
      })
    );
    expect(resWrong.status).toBe(401);

    mockMergeAndSaveEofficeProposals.mockResolvedValue({
      proposals: [makeThread()],
      total: 1,
      insertedOrUpdated: 1,
      storageMode: 'local',
    });

    const resOk = await postEofficeIngestRoute(
      new Request('http://localhost:3000/api/eoffice/ingest', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer super-secret-eoffice-token',
        },
        body: JSON.stringify({ proposals: [makeThread()] }),
      })
    );
    expect(resOk.status).toBe(200);
    const json = await resOk.json();
    expect(json.ok).toBe(true);
    expect(json.total).toBe(1);
    expect(mockMergeAndSaveEofficeProposals).toHaveBeenCalledTimes(1);
  });
});
