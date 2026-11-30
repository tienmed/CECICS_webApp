import { JWT } from 'google-auth-library';
import { columnsOf, toRow } from '../src/core/schema';
import realCmeCourses from '../data/cme_courses.json';
import { readAllFromSheets, invalidateSheetsCache } from '../src/lib/sheets';

const CME_TABLES = [
  'CmeCourses',
  'CmeStudents',
  'CmeRegistrations',
  'CmeAttendance',
  'CmeAssessments',
  'CmeSurveys',
  'CmeSettlements',
] as const;

async function syncCmeToSheets() {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const key = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/g, '\n');
  const sheetId = process.env.GOOGLE_SHEETS_ID;

  if (!email || !key || !sheetId) {
    throw new Error('Thiếu cấu hình GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY hoặc GOOGLE_SHEETS_ID');
  }

  const auth = new JWT({
    email,
    key,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  const { token } = await auth.getAccessToken();
  if (!token) throw new Error('Không lấy được access token từ Service Account');

  console.log('🔗 Đang kết nối tới Google Sheets:', sheetId);

  // 1. Kiểm tra các tab hiện có
  const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}`;
  const metaRes = await fetch(metaUrl, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!metaRes.ok) {
    throw new Error(`Lỗi đọc metadata Google Sheets: ${metaRes.status} - ${await metaRes.text()}`);
  }
  const meta = await metaRes.json();
  const existingSheetNames = new Set<string>(
    (meta.sheets || []).map((s: any) => s.properties?.title).filter(Boolean)
  );
  console.log('📋 Danh sách tab hiện có:', Array.from(existingSheetNames).join(', '));

  // 2. Tạo các tab CME nếu chưa có
  const addSheetRequests = [];
  for (const table of CME_TABLES) {
    if (!existingSheetNames.has(table)) {
      console.log(`➕ Cần tạo tab mới: ${table}`);
      addSheetRequests.push({
        addSheet: {
          properties: {
            title: table,
          },
        },
      });
    }
  }

  if (addSheetRequests.length > 0) {
    const batchUpdateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}:batchUpdate`;
    const addRes = await fetch(batchUpdateUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ requests: addSheetRequests }),
    });
    if (!addRes.ok) {
      throw new Error(`Lỗi tạo tab mới: ${addRes.status} - ${await addRes.text()}`);
    }
    console.log(`✅ Đã tạo thành công ${addSheetRequests.length} tab mới trên Google Sheets.`);
  }

  // 3. Chuẩn bị payload: Đặt Header dòng 1 cho tất cả các tab CME
  const updatePayload = [];
  for (const table of CME_TABLES) {
    const cols = columnsOf(table as any);
    updatePayload.push({
      range: `${table}!A1`,
      values: [cols],
    });
  }

  // 4. Chuẩn bị dữ liệu 19 khóa học & hội thảo thực tế ghi vào CmeCourses!A2
  const courseRows = realCmeCourses.map((c) => toRow('CmeCourses', c as any));
  updatePayload.push({
    range: `CmeCourses!A2`,
    values: courseRows,
  });

  const valuesBatchUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values:batchUpdate`;
  const valRes = await fetch(valuesBatchUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data: updatePayload,
    }),
  });

  if (!valRes.ok) {
    throw new Error(`Lỗi cập nhật dữ liệu Google Sheets: ${valRes.status} - ${await valRes.text()}`);
  }

  const valResult = await valRes.json();
  console.log('✅ Đã ghi thành công dữ liệu CME lên Google Sheets!');
  console.log(`Số ô cập nhật: ${valResult.totalUpdatedCells}, số dòng: ${valResult.totalUpdatedRows}`);

  // 5. Kiểm tra đọc lại qua readAllFromSheets để đảm bảo Vercel đọc được ngay lập tức
  invalidateSheetsCache();
  console.log('🔍 Đang kiểm tra đọc lại từ Google Sheets API (chế độ DATA_MODE=sheets)...');
  const liveDb = await readAllFromSheets(true);
  const liveCourses = liveDb.CmeCourses || [];
  console.log(`🎉 Đọc thành công ${liveCourses.length} khóa học CME từ Google Sheets!`);

  for (const c of liveCourses) {
    console.log(`  - [${c.ma_khoa}] ${c.ten_khoa} (${c.ngay_khai_giang}) [${c.trang_thai}]`);
  }
}

syncCmeToSheets().catch((err) => {
  console.error('❌ Thất bại:', err);
  process.exit(1);
});
