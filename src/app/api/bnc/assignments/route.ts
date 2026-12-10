import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import {
  type BncAssignment,
  type BncTargetKind,
  findBncScheduleConflicts,
} from '@/core/bnc-types';
import {
  generateAssignmentId,
  loadBncAssignments,
  loadBncPatients,
  makeBncTimestamp,
  saveBncAssignments,
} from '@/lib/bnc-storage';
import { canManageBnc } from '../route';

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  }
  if (!canManageBnc(user)) {
    return NextResponse.json(
      { error: 'Bạn không có quyền điều phối Bệnh nhân chuẩn vào buổi học.' },
      { status: 403 }
    );
  }

  try {
    const body = (await req.json()) as {
      target_kind?: BncTargetKind;
      target_id?: string;
      ngay?: string;
      gio_bd?: string;
      gio_kt?: string;
      tieu_de_buoi?: string;
      lop?: string;
      phong?: string;
      bnc_ids?: string[];
      vai_dien?: string;
      ghi_chu?: string;
      roles_by_bnc?: Record<string, string>;
    };

    const target_kind: BncTargetKind = body.target_kind === 'sim_class' ? 'sim_class' : 'session';
    const target_id = String(body.target_id || '').trim();
    const ngay = String(body.ngay || '').trim();
    const gio_bd = String(body.gio_bd || '').trim();
    const gio_kt = String(body.gio_kt || '').trim();
    const bnc_ids = Array.from(new Set((body.bnc_ids || []).map((x) => String(x).trim()).filter(Boolean)));

    if (!target_id || !ngay || !gio_bd || !gio_kt) {
      return NextResponse.json(
        { error: 'Thiếu thông tin buổi học (mã buổi, ngày, giờ bắt đầu, giờ kết thúc).' },
        { status: 400 }
      );
    }

    const [patients, assignments] = await Promise.all([
      loadBncPatients(),
      loadBncAssignments(),
    ]);
    const patientMap = new Map(patients.map((p) => [p.bnc_id, p]));

    // Kiểm tra trạng thái hoạt động của từng BNC được chọn
    for (const id of bnc_ids) {
      const p = patientMap.get(id);
      if (!p) {
        return NextResponse.json({ error: `Không tìm thấy BNC mã ${id}.` }, { status: 404 });
      }
      if (p.trang_thai !== 'Đang hoạt động') {
        return NextResponse.json(
          { error: `BNC "${p.ho_ten}" hiện ở trạng thái "${p.trang_thai}", không thể điều phối.` },
          { status: 400 }
        );
      }
    }

    // Kiểm tra xung đột lịch điều phối (giao thoa khung giờ trên cùng ngày)
    const conflicts = findBncScheduleConflicts(
      assignments,
      bnc_ids,
      ngay,
      gio_bd,
      gio_kt,
      { target_kind, target_id },
      patientMap
    );
    if (conflicts.length > 0) {
      const detail = conflicts
        .map(
          (c) =>
            `${c.bnc_name} trùng với "${c.conflicting_assignment.tieu_de_buoi}" (${c.conflicting_assignment.gio_bd}–${c.conflicting_assignment.gio_kt})`
        )
        .join('; ');
      return NextResponse.json(
        {
          error: `Phát hiện trùng lịch BNC: ${detail}`,
          conflicts,
        },
        { status: 409 }
      );
    }

    const now = new Date();
    const nowIso = makeBncTimestamp(now);

    // Giữ lại các phân công của buổi khác; thay thế phân công cho đúng buổi này
    const remaining = assignments.filter(
      (a) => !(a.target_kind === target_kind && a.target_id === target_id)
    );

    const created: BncAssignment[] = bnc_ids.map((bnc_id, i) => ({
      assignment_id: generateAssignmentId(new Date(now.getTime() + i)),
      target_kind,
      target_id,
      ngay,
      gio_bd,
      gio_kt,
      tieu_de_buoi: String(body.tieu_de_buoi || '').trim(),
      lop: String(body.lop || '').trim(),
      phong: String(body.phong || '').trim(),
      bnc_id,
      vai_dien: String(body.roles_by_bnc?.[bnc_id] ?? body.vai_dien ?? '').trim(),
      ghi_chu: String(body.ghi_chu || '').trim(),
      trang_thai: 'Đã điều phối',
      tao_boi: user.email,
      tao_luc: nowIso,
      cap_nhat_luc: nowIso,
    }));

    const saved = await saveBncAssignments([...remaining, ...created]);
    return NextResponse.json({
      ok: true,
      assigned: created,
      assignments: saved.filter((a) => a.trang_thai !== 'Đã hủy'),
    });
  } catch (err) {
    return NextResponse.json(
      { error: 'Lỗi điều phối BNC: ' + (err instanceof Error ? err.message : String(err)) },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  }
  if (!canManageBnc(user)) {
    return NextResponse.json({ error: 'Bạn không có quyền gỡ phân công BNC.' }, { status: 403 });
  }

  try {
    const url = new URL(req.url);
    const assignment_id = String(url.searchParams.get('assignment_id') || '').trim();
    if (!assignment_id) {
      return NextResponse.json({ error: 'Thiếu assignment_id.' }, { status: 400 });
    }
    const assignments = await loadBncAssignments();
    const next = assignments.filter((a) => a.assignment_id !== assignment_id);
    const saved = await saveBncAssignments(next);
    return NextResponse.json({
      ok: true,
      assignments: saved.filter((a) => a.trang_thai !== 'Đã hủy'),
    });
  } catch (err) {
    return NextResponse.json(
      { error: 'Lỗi gỡ phân công BNC: ' + (err instanceof Error ? err.message : String(err)) },
      { status: 500 }
    );
  }
}
