import { NextResponse } from 'next/server';
import { z } from 'zod';
import { canPerform } from '@/core/permissions';
import { ROLES, type RoomRecord } from '@/core/types';
import { getCurrentUser } from '@/lib/auth';
import { getSnapshot, runAction } from '@/lib/repository';
import {
  inferCampusFromRoom,
  listIncomingScheduleEmails,
  matchRoomInSnapshot,
  scanIncomingScheduleEmail,
} from '@/lib/email-schedule-sync';

const ListSchema = z.object({
  action: z.literal('list'),
  source: z.enum(['excel', 'pdf', 'both']).default('both'),
  daysBack: z.number().int().min(7).max(1100).default(365),
  limit: z.number().int().min(1).max(60).default(25),
});

const ScanSchema = z.object({
  action: z.literal('scan'),
  uid: z.number().int().positive(),
  source: z.enum(['excel', 'pdf', 'both']).default('both'),
});

const ApplyOperationSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('update_session'),
    session_id: z.string().min(1),
    gio_bd: z.string().optional(),
    gio_kt: z.string().optional(),
    room_id: z.string().optional(),
    room_name: z.string().optional(),
    campus_id: z.string().optional(),
    create_room_if_missing: z.boolean().default(true),
  }),
  z.object({
    op: z.literal('import_session'),
    loai: z.enum(['Giảng dạy', 'Coi thi', 'Họp']).default('Giảng dạy'),
    he: z.enum(['ĐH', 'SĐH', 'CME', 'Hành chính']).default('ĐH'),
    hoc_phan: z.string().min(1),
    bai_giang: z.string().default(''),
    lop: z.string().default(''),
    ngay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    gio_bd: z.string().regex(/^\d{2}:\d{2}$/),
    gio_kt: z.string().regex(/^\d{2}:\d{2}$/),
    campus_id: z.string().default('HH'),
    giang_vien_id: z.string().default('U-CECICS-ALL'),
    room_id: z.string().optional(),
    room_name: z.string().optional(),
    ghi_chu: z.string().default(''),
    create_room_if_missing: z.boolean().default(true),
  }),
]);

const ApplySchema = z.object({
  action: z.literal('apply'),
  operations: z.array(ApplyOperationSchema).min(1).max(50),
});

const RequestSchema = z.discriminatedUnion('action', [ListSchema, ScanSchema, ApplySchema]);

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: 'Vui lòng đăng nhập.' }, { status: 401 });
  }

  const allowed =
    user.vai_tro.includes(ROLES.ADMIN) ||
    user.vai_tro.includes(ROLES.HANH_CHINH) ||
    user.vai_tro.includes(ROLES.DAO_TAO) ||
    user.vai_tro.includes(ROLES.LANH_DAO) ||
    canPerform(user, 'create_session') ||
    canPerform(user, 'edit_session');

  if (!allowed) {
    return NextResponse.json(
      { ok: false, error: 'Chỉ Admin, Hành chính, Đào tạo hoặc Ban Lãnh đạo mới có quyền đối soát email lịch giảng.' },
      { status: 403 }
    );
  }

  let parsed: z.infer<typeof RequestSchema>;
  try {
    const body = await request.json();
    parsed = RequestSchema.parse(body);
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: 'Tham số gửi lên không hợp lệ.', details: String(err) },
      { status: 400 }
    );
  }

  try {
    if (parsed.action === 'list') {
      const emails = await listIncomingScheduleEmails({
        source: parsed.source,
        daysBack: parsed.daysBack,
        limit: parsed.limit,
      });
      return NextResponse.json({ ok: true, emails });
    }

    if (parsed.action === 'scan') {
      const diff = await scanIncomingScheduleEmail({
        uid: parsed.uid,
        source: parsed.source,
      });
      return NextResponse.json({ ok: true, diff });
    }

    // action === 'apply'
    let snapshot = await getSnapshot(true);
    const results: Array<{ index: number; op: string; ok: boolean; id?: string; error?: string }> = [];

    for (let i = 0; i < parsed.operations.length; i++) {
      const item = parsed.operations[i];
      try {
        let resolvedRoomId = item.room_id || '';
        const campusId = item.campus_id || inferCampusFromRoom(item.room_name || '');

        if (!resolvedRoomId && item.room_name && item.create_room_if_missing) {
          resolvedRoomId = matchRoomInSnapshot(item.room_name, snapshot);
          if (!resolvedRoomId && user.vai_tro.includes(ROLES.ADMIN)) {
            const newRoom = await runAction<RoomRecord>(
              'upsertRoom',
              {
                ten: item.room_name.trim(),
                campus_id: campusId,
                loai: 'Kỹ năng',
                suc_chua: 30,
                kich_hoat: true,
              },
              user.email
            );
            resolvedRoomId = newRoom?.room_id || '';
            snapshot = await getSnapshot(true);
          }
        }

        if (item.op === 'update_session') {
          const payload: Record<string, unknown> = { session_id: item.session_id };
          if (item.gio_bd) payload.gio_bd = item.gio_bd;
          if (item.gio_kt) payload.gio_kt = item.gio_kt;
          if (resolvedRoomId) payload.room_id = resolvedRoomId;
          if (campusId) payload.campus_id = campusId;

          await runAction('updateSession', payload, user.email);
          results.push({ index: i, op: item.op, ok: true, id: item.session_id });
        } else {
          const created = await runAction<Array<{ session_id: string }>>(
            'createSession',
            {
              loai: item.loai,
              he: item.he,
              hoc_phan: item.hoc_phan,
              bai_giang: item.bai_giang || item.hoc_phan,
              lop: item.lop,
              ngay: item.ngay,
              gio_bd: item.gio_bd,
              gio_kt: item.gio_kt,
              campus_id: campusId,
              giang_vien_id: item.giang_vien_id || 'U-CECICS-ALL',
              room_id: resolvedRoomId,
              ghi_chu: item.ghi_chu,
              repeatWeeks: 1,
            },
            user.email
          );
          const createdId = Array.isArray(created) ? created[0]?.session_id : undefined;
          results.push({ index: i, op: item.op, ok: true, id: createdId });
        }
      } catch (err) {
        results.push({
          index: i,
          op: item.op,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const successCount = results.filter((r) => r.ok).length;
    return NextResponse.json({
      ok: successCount > 0,
      successCount,
      failedCount: results.length - successCount,
      results,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Lỗi không xác định khi đối soát email.' },
      { status: 500 }
    );
  }
}
