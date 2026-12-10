import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { hasAnyRole } from '@/core/permissions';
import { ROLES, type UserRecord } from '@/core/types';
import {
  type BncGender,
  type BncStatus,
  type StandardizedPatient,
  bncDedupKey,
  normalizeBncName,
  parseBulkBncText,
} from '@/core/bnc-types';
import {
  generateNextBncId,
  loadBncAssignments,
  loadBncPatients,
  makeBncTimestamp,
  saveBncPatients,
} from '@/lib/bnc-storage';

export function canManageBnc(user: Pick<UserRecord, 'vai_tro' | 'kich_hoat'> | null | undefined): boolean {
  if (!user || !user.kich_hoat) return false;
  return hasAnyRole(user, [
    ROLES.ADMIN,
    ROLES.LANH_DAO,
    ROLES.TRUONG_DON_VI,
    ROLES.HANH_CHINH,
    ROLES.DAO_TAO,
    ROLES.KY_THUAT,
  ]);
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  }
  try {
    const [patients, assignments] = await Promise.all([
      loadBncPatients(),
      loadBncAssignments(),
    ]);
    return NextResponse.json({
      patients,
      assignments: assignments.filter((a) => a.trang_thai !== 'Đã hủy'),
      canManage: canManageBnc(user),
    });
  } catch (err) {
    return NextResponse.json(
      { error: 'Không tải được dữ liệu BNC: ' + (err instanceof Error ? err.message : String(err)) },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  }
  if (!canManageBnc(user)) {
    return NextResponse.json(
      { error: 'Bạn không có quyền cập nhật danh sách Bệnh nhân chuẩn.' },
      { status: 403 }
    );
  }

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const action = String(body.action || '');
    const patients = await loadBncPatients();
    const nowIso = makeBncTimestamp();

    if (action === 'create') {
      const ho_ten = normalizeBncName(String(body.ho_ten || ''));
      const gioi_tinh: BncGender = String(body.gioi_tinh || '') === 'Nam' ? 'Nam' : 'Nữ';
      const nam_sinh = Number(body.nam_sinh || 0);
      const nam_hop_dong = Number(body.nam_hop_dong || new Date().getFullYear());

      if (!ho_ten) {
        return NextResponse.json({ error: 'Vui lòng nhập Họ và tên BNC.' }, { status: 400 });
      }
      if (!Number.isInteger(nam_sinh) || nam_sinh < 1920 || nam_sinh > 2015) {
        return NextResponse.json({ error: 'Năm sinh không hợp lệ (1920–2015).' }, { status: 400 });
      }

      const key = bncDedupKey(ho_ten, nam_sinh);
      const dup = patients.find((p) => bncDedupKey(p.ho_ten, p.nam_sinh) === key);
      if (dup) {
        return NextResponse.json(
          {
            error: `BNC "${ho_ten}" (sinh năm ${nam_sinh}) đã tồn tại trong danh sách (${dup.bnc_id} — ${dup.trang_thai}).`,
          },
          { status: 409 }
        );
      }

      const maxStt = patients.reduce((m, p) => Math.max(m, p.stt || 0), 0);
      const created: StandardizedPatient = {
        bnc_id: generateNextBncId(patients, nam_hop_dong),
        stt: maxStt + 1,
        ho_ten,
        gioi_tinh,
        nam_sinh,
        so_dien_thoai: String(body.so_dien_thoai || '').trim(),
        ky_nang_vai_dien: String(body.ky_nang_vai_dien || '').trim(),
        nam_hop_dong,
        trang_thai: 'Đang hoạt động',
        ly_do_huy: '',
        ghi_chu: String(body.ghi_chu || `Ký hợp đồng BNC ${nam_hop_dong}`).trim(),
        tao_luc: nowIso,
        cap_nhat_luc: nowIso,
        cap_nhat_boi: user.email,
      };

      const saved = await saveBncPatients([...patients, created]);
      return NextResponse.json({ ok: true, patient: created, patients: saved });
    }

    if (action === 'bulk_import') {
      const rawText = String(body.rawText || '');
      const nam_hop_dong = Number(body.nam_hop_dong || new Date().getFullYear());
      const reactivateExisting = body.reactivateExisting !== false;
      const { rows, skipped } = parseBulkBncText(rawText);

      if (rows.length === 0) {
        return NextResponse.json(
          { error: 'Không nhận diện được dòng BNC hợp lệ nào từ nội dung đã dán.', skipped },
          { status: 400 }
        );
      }

      const nextList = [...patients];
      const byKey = new Map<string, number>();
      nextList.forEach((p, idx) => byKey.set(bncDedupKey(p.ho_ten, p.nam_sinh), idx));

      let addedCount = 0;
      let reactivatedCount = 0;
      let duplicateCount = 0;
      let maxStt = nextList.reduce((m, p) => Math.max(m, p.stt || 0), 0);

      for (const r of rows) {
        const key = bncDedupKey(r.ho_ten, r.nam_sinh);
        const existingIdx = byKey.get(key);
        if (existingIdx !== undefined) {
          const cur = nextList[existingIdx];
          if (reactivateExisting && cur.trang_thai !== 'Đang hoạt động') {
            nextList[existingIdx] = {
              ...cur,
              trang_thai: 'Đang hoạt động',
              ly_do_huy: '',
              nam_hop_dong,
              so_dien_thoai: r.so_dien_thoai || cur.so_dien_thoai,
              ghi_chu: r.ghi_chu || cur.ghi_chu || `Ký lại hợp đồng BNC ${nam_hop_dong}`,
              cap_nhat_luc: nowIso,
              cap_nhat_boi: user.email,
            };
            reactivatedCount++;
          } else {
            duplicateCount++;
          }
          continue;
        }

        maxStt += 1;
        const created: StandardizedPatient = {
          bnc_id: generateNextBncId(nextList, nam_hop_dong),
          stt: maxStt,
          ho_ten: r.ho_ten,
          gioi_tinh: r.gioi_tinh,
          nam_sinh: r.nam_sinh,
          so_dien_thoai: r.so_dien_thoai || '',
          ky_nang_vai_dien: r.ky_nang_vai_dien || '',
          nam_hop_dong,
          trang_thai: 'Đang hoạt động',
          ly_do_huy: '',
          ghi_chu: r.ghi_chu || `Ký hợp đồng BNC ${nam_hop_dong}`,
          tao_luc: nowIso,
          cap_nhat_luc: nowIso,
          cap_nhat_boi: user.email,
        };
        byKey.set(key, nextList.length);
        nextList.push(created);
        addedCount++;
      }

      const saved = await saveBncPatients(nextList);
      return NextResponse.json({
        ok: true,
        summary: { addedCount, reactivatedCount, duplicateCount, skippedCount: skipped.length },
        skipped,
        patients: saved,
      });
    }

    if (action === 'update') {
      const bnc_id = String(body.bnc_id || '').trim();
      const idx = patients.findIndex((p) => p.bnc_id === bnc_id);
      if (idx === -1) {
        return NextResponse.json({ error: 'Không tìm thấy BNC cần cập nhật.' }, { status: 404 });
      }
      const cur = patients[idx];
      const ho_ten = body.ho_ten !== undefined ? normalizeBncName(String(body.ho_ten)) : cur.ho_ten;
      const nam_sinh = body.nam_sinh !== undefined ? Number(body.nam_sinh) : cur.nam_sinh;
      if (!ho_ten) {
        return NextResponse.json({ error: 'Họ và tên không được để trống.' }, { status: 400 });
      }
      if (!Number.isInteger(nam_sinh) || nam_sinh < 1920 || nam_sinh > 2015) {
        return NextResponse.json({ error: 'Năm sinh không hợp lệ (1920–2015).' }, { status: 400 });
      }

      const updated: StandardizedPatient = {
        ...cur,
        ho_ten,
        gioi_tinh: body.gioi_tinh !== undefined ? (String(body.gioi_tinh) === 'Nam' ? 'Nam' : 'Nữ') : cur.gioi_tinh,
        nam_sinh,
        so_dien_thoai: body.so_dien_thoai !== undefined ? String(body.so_dien_thoai).trim() : cur.so_dien_thoai,
        ky_nang_vai_dien:
          body.ky_nang_vai_dien !== undefined ? String(body.ky_nang_vai_dien).trim() : cur.ky_nang_vai_dien,
        nam_hop_dong: body.nam_hop_dong !== undefined ? Number(body.nam_hop_dong) || cur.nam_hop_dong : cur.nam_hop_dong,
        ghi_chu: body.ghi_chu !== undefined ? String(body.ghi_chu).trim() : cur.ghi_chu,
        cap_nhat_luc: nowIso,
        cap_nhat_boi: user.email,
      };
      const nextList = [...patients];
      nextList[idx] = updated;
      const saved = await saveBncPatients(nextList);
      return NextResponse.json({ ok: true, patient: updated, patients: saved });
    }

    if (action === 'set_status') {
      const bnc_id = String(body.bnc_id || '').trim();
      const trang_thai = String(body.trang_thai || '').trim() as BncStatus;
      const ly_do_huy = String(body.ly_do_huy || '').trim();

      if (!['Đang hoạt động', 'Tạm ngưng', 'Đã hủy hợp đồng'].includes(trang_thai)) {
        return NextResponse.json({ error: 'Trạng thái BNC không hợp lệ.' }, { status: 400 });
      }
      if (trang_thai === 'Đã hủy hợp đồng' && !ly_do_huy) {
        return NextResponse.json(
          { error: 'Vui lòng nhập lý do hủy hợp đồng BNC để lưu lịch sử minh bạch.' },
          { status: 400 }
        );
      }

      const idx = patients.findIndex((p) => p.bnc_id === bnc_id);
      if (idx === -1) {
        return NextResponse.json({ error: 'Không tìm thấy BNC.' }, { status: 404 });
      }
      const nextList = [...patients];
      nextList[idx] = {
        ...nextList[idx],
        trang_thai,
        ly_do_huy: trang_thai === 'Đang hoạt động' ? '' : ly_do_huy || nextList[idx].ly_do_huy,
        cap_nhat_luc: nowIso,
        cap_nhat_boi: user.email,
      };
      const saved = await saveBncPatients(nextList);
      return NextResponse.json({ ok: true, patient: nextList[idx], patients: saved });
    }

    return NextResponse.json({ error: `Action không hỗ trợ: ${action}` }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: 'Lỗi xử lý dữ liệu BNC: ' + (err instanceof Error ? err.message : String(err)) },
      { status: 500 }
    );
  }
}
