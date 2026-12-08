import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { canAccessAdminEoffice } from '@/core/permissions';
import { EOFFICE_STANDARD_TAGS, type EofficeListResponse } from '@/core/eoffice-types';
import { readEofficeProposals } from '@/lib/eoffice-storage';

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { ok: false, error: 'Chưa đăng nhập' },
      { status: 401 }
    );
  }
  if (!canAccessAdminEoffice(user)) {
    return NextResponse.json(
      { ok: false, error: 'Bạn không có quyền truy cập phân hệ Hành chính & E-Office' },
      { status: 403 }
    );
  }

  try {
    const { proposals: allProposals, storageMode } = await readEofficeProposals();
    const { searchParams } = new URL(req.url);
    const statusFilter = (searchParams.get('status') || '').trim();
    const tagFilter = (searchParams.get('tag') || '').trim();
    const initiatorFilter = (searchParams.get('initiator') || '').trim();
    const q = (searchParams.get('q') || '').trim().toLowerCase();

    // Tập hợp toàn bộ tag (6 tag chuẩn + tag tùy chỉnh) & danh sách nhân sự khởi tạo
    const tagSet = new Set<string>(EOFFICE_STANDARD_TAGS);
    const initiatorSet = new Set<string>();
    let lastSyncedAt: string | null = null;

    for (const p of allProposals) {
      for (const t of p.tags || []) {
        if (t.trim()) tagSet.add(t.trim());
      }
      if (p.initiator_name?.trim()) {
        initiatorSet.add(p.initiator_name.trim());
      }
      const ts = p.updated_at || p.last_event_at;
      if (ts && (!lastSyncedAt || ts > lastSyncedAt)) {
        lastSyncedAt = ts;
      }
    }

    const filtered = allProposals.filter((p) => {
      if (statusFilter && statusFilter !== 'all' && statusFilter !== 'Tất cả') {
        if (p.status !== statusFilter) return false;
      }
      if (tagFilter && tagFilter !== 'all' && tagFilter !== 'Tất cả') {
        if (!(p.tags || []).some((t) => t.toLowerCase() === tagFilter.toLowerCase())) {
          return false;
        }
      }
      if (initiatorFilter && initiatorFilter !== 'all' && initiatorFilter !== 'Tất cả') {
        if (p.initiator_name !== initiatorFilter) return false;
      }
      if (q) {
        const haystacks = [
          p.subject,
          p.doc_number,
          p.initiator_name,
          p.initiator_email,
          ...(p.tags || []),
          ...(p.events || []).flatMap((e) => [e.actor_name, e.content, e.recipients || '']),
        ];
        const matched = haystacks.some((s) => String(s || '').toLowerCase().includes(q));
        if (!matched) return false;
      }
      return true;
    });

    const payload: EofficeListResponse = {
      ok: true,
      proposals: filtered,
      availableTags: Array.from(tagSet),
      initiators: Array.from(initiatorSet).sort((a, b) => a.localeCompare(b, 'vi')),
      lastSyncedAt,
      storageMode,
    };

    return NextResponse.json(payload);
  } catch (err) {
    console.error('[GET /api/eoffice] Lỗi tải danh sách phiếu E-Office:', err);
    return NextResponse.json(
      { ok: false, error: 'Không thể tải danh sách phiếu E-Office.' },
      { status: 500 }
    );
  }
}
