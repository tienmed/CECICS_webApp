import { NextRequest, NextResponse } from 'next/server';
import { getSnapshot } from '@/lib/repository';
import { lookupStudentLearningTranscript } from '@/core/cme';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const query = searchParams.get('query') || searchParams.get('cccd') || searchParams.get('email') || searchParams.get('phone') || searchParams.get('sdt') || '';
    const dob = searchParams.get('dob') || '';

    if (!query || query.trim().length < 3) {
      return NextResponse.json({ error: 'Vui lòng cung cấp thông tin tra cứu hợp lệ (CCCD, SĐT, Email hoặc Họ tên).' }, { status: 400 });
    }

    const db = await getSnapshot(false);
    const transcript = lookupStudentLearningTranscript(db, { query: query.trim(), dob: dob.trim() });

    return NextResponse.json({
      found: transcript.found,
      student: transcript.student,
      la_nhan_su_cecics: transcript.la_nhan_su_cecics,
      total_courses_enrolled: transcript.total_courses_enrolled,
      total_courses_completed: transcript.total_courses_completed,
      total_cme_hours_accumulated: transcript.total_cme_hours_accumulated,
      historyRegistrations: transcript.historyRegistrations,
      _debug: {
        total_students_in_db: db.CmeStudents?.length || 0,
        total_courses_in_db: db.CmeCourses?.length || 0,
      },
    });
  } catch (err: any) {
    console.error('Lỗi API lookup-student:', err);
    return NextResponse.json({ error: err?.message || 'Lỗi máy chủ nội bộ' }, { status: 500 });
  }
}
