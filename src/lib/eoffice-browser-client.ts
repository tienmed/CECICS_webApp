'use client';

/**
 * Client chạy trực tiếp trên trình duyệt người dùng, gọi thẳng REST API E-Office PNT
 * (https://eofficeapi.pnt.edu.vn/api/v1/ — đã xác minh hỗ trợ CORS Access-Control-Allow-Origin: *).
 *
 * Ưu điểm:
 * - Không bị firewall E-Office chặn IP máy chủ cloud Vercel.
 * - Không bị lỗi xác minh chuỗi chứng chỉ SSL trung gian của Node.js trên Linux.
 * - Tải tệp đính kèm trực tiếp từ máy người dùng lên E-Office, không qua giới hạn body 4.5 MB của Vercel.
 */

export const EO_API_BASE = 'https://eofficeapi.pnt.edu.vn/api/v1';
export const EO_WEB_BASE = 'https://e-office.pnt.edu.vn';
export const EO_CLIENT_ID = 'E0ffice';
export const EO_PUBLIC_API_KEY = 'AYZhqbi4bjzauk2bgy5Exg==';
export const EO_TOKEN_STORAGE_KEY = 'cecics_eo_token_v1';

export interface EoSessionUser {
  userId: string;
  userName: string;
  fullName: string;
  email: string;
  expires: string;
  donViId: string;
  tenDonVi: string;
}

export interface EoCatalogOption {
  id: string;
  name: string;
  donViId?: string;
  tenDonVi?: string;
}

export interface EoCatalogs {
  books: EoCatalogOption[];
  docTypes: EoCatalogOption[];
  defaultSecretCode: string;
  defaultUrgencyCode: string;
}

export interface EoRecipientOption {
  key: string;
  nguoiDungId?: string;
  tenNguoiDung?: string;
  donViId: string;
  tenDonVi: string;
  label: string;
}

export interface EoPublishRecipientInput {
  nguoiDungId?: string;
  tenNguoiDung?: string;
  donViId: string;
  tenDonVi: string;
  loaiXuLy: 1 | 2 | 3;
}

export interface EoBrowserDraftInput {
  year: number;
  bookId: string;
  bookName: string;
  docTypeId: string;
  docTypeName: string;
  docNumber?: string;
  title: string;
  signDateVn?: string;
  donViId?: string;
  donViSoan?: string;
  recipientsNote?: string;
  notes?: string;
  secretCode?: string;
  urgencyCode?: string;
  file?: File | null;
}

export interface EoBrowserDraftResult {
  vbId: string;
  soKyHieu: string;
  detailUrl: string;
  rawMessage: string;
}

export interface EoOutgoingDocument {
  id: string;
  soKyHieu: string;
  trichYeu: string;
  ngayKy: string; // ISO
  soVanBanId: string;
  tenSoVanBan: string;
  loaiVanBanId: string;
  tenLoaiVanBan: string;
  nguoiKy: string;
  donViSoan: string;
  noiNhan: string;
  ghiChu: string;
  isPublished: boolean;
  files: { id: string; fileName: string }[];
  detailUrl: string;
  createdAt: string;
}

export async function eoBrowserFetchOutgoingDocuments(
  token: string,
  options: {
    year?: number | null;
    page?: number;
    pageSize?: number;
    catalogs?: EoCatalogs | null;
  } = {}
): Promise<
  | { ok: true; documents: EoOutgoingDocument[]; totalCount: number }
  | { ok: false; expired?: boolean; error: string }
> {
  const { status, json } = await postEoJson(
    'VanBanDis/Page',
    {
      page: options.page ?? 1,
      pageSize: options.pageSize ?? 100,
      getFileUpload: true,
      getCongViec: true,
      nam: options.year ?? null,
      soVanBanId: null,
      nguoiKy: null,
      soKyHieu: null,
      noiNhan: null,
      loaiVanBanId: null,
      NhanVanBan: null,
      trichYeu: null,
      phongBanId: null,
      giaoViec: null,
      luuTru: null,
      phatHanh: null,
      dongBo: null,
      getSoTong: true,
      getSoVanThuDonVi: true,
      getSoTruong: false,
      getSoNhanVienDonVi: true,
      fromNgayKy: null,
      toNgayKy: null,
    },
    token
  );

  if (status === 401 || status === 403) {
    saveStoredEoToken('');
    return {
      ok: false,
      expired: true,
      error: 'Phiên đăng nhập E-Office đã hết hạn. Vui lòng kích hoạt lại bằng Google.',
    };
  }
  if (status !== 200) {
    return {
      ok: false,
      error: extractError(json, `Không thể tải danh sách văn bản đi từ E-Office (HTTP ${status}).`),
    };
  }

  const bookMap = new Map<string, string>();
  for (const b of options.catalogs?.books || []) bookMap.set(b.id, b.name);
  const typeMap = new Map<string, string>();
  for (const t of options.catalogs?.docTypes || []) typeMap.set(t.id, t.name);

  const obj = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
  const rows = extractArray(json);
  const pageInfo = (obj.PageInfo && typeof obj.PageInfo === 'object'
    ? obj.PageInfo
    : {}) as Record<string, unknown>;
  const totalCount = Number(pageInfo.TotalRecordCount ?? pageInfo.totalRecordCount ?? rows.length) || rows.length;

  const documents: EoOutgoingDocument[] = rows
    .map((r) => {
      const id = String(r.Id ?? r.id ?? '').trim();
      if (!id) return null;
      const soVanBanId = String(r.SoVanBanId ?? r.soVanBanId ?? '').trim();
      const loaiVanBanId = String(r.LoaiVanBanId ?? r.loaiVanBanId ?? '').trim();
      const tenSoVanBan =
        String(r.TenSoVanBan ?? r.TenSo ?? '').trim() ||
        bookMap.get(soVanBanId) ||
        'Sổ văn bản khác';
      const tenLoaiVanBan =
        String(r.TenLoaiVanBan ?? r.TenLoaiVB ?? '').trim() ||
        typeMap.get(loaiVanBanId) ||
        'Loại văn bản khác';

      const rawFiles = Array.isArray(r.UploadFileVanBans)
        ? (r.UploadFileVanBans as Record<string, unknown>[])
        : [];
      const files = rawFiles
        .map((f) => ({
          id: String(f.Id ?? f.FileUploadId ?? f.id ?? ''),
          fileName: String(f.FileName ?? f.fileName ?? f.TenFile ?? '').trim(),
        }))
        .filter((f) => f.fileName);

      const congViecId = String(r.CongViecId ?? r.congViecId ?? '').trim();
      const isPublished =
        r.IsPhatHanh === true ||
        r.isPhatHanh === true ||
        r.DaPhatHanh === true ||
        Number(r.TrangThai ?? 0) === 2 ||
        Boolean(congViecId);

      return {
        id,
        soKyHieu: String(r.SoKyHieu ?? r.soKyHieu ?? '').trim(),
        trichYeu: String(r.TrichYeu ?? r.trichYeu ?? '(Chưa có trích yếu)').trim(),
        ngayKy: String(r.NgayKy ?? r.ngayKy ?? '').trim(),
        soVanBanId,
        tenSoVanBan,
        loaiVanBanId,
        tenLoaiVanBan,
        nguoiKy: String(r.NguoiKy ?? r.nguoiKy ?? '').trim(),
        donViSoan: String(r.DonViSoan ?? r.TenDonVi ?? '').trim(),
        noiNhan: String(r.NoiNhan ?? r.noiNhan ?? '').trim(),
        ghiChu: String(r.GhiChu ?? r.ghiChu ?? '').trim(),
        isPublished,
        files,
        detailUrl: `${EO_WEB_BASE}/app/outgoing-composed-document?type=edit&vbId=${encodeURIComponent(id)}`,
        createdAt: String(r.CreatedDate ?? r.NgayTao ?? r.NgayKy ?? '').trim(),
      };
    })
    .filter((d): d is EoOutgoingDocument => d !== null);

  return { ok: true, documents, totalCount };
}

export function readStoredEoToken(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(EO_TOKEN_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function saveStoredEoToken(token: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (token.trim()) {
      window.localStorage.setItem(EO_TOKEN_STORAGE_KEY, token.trim());
    } else {
      window.localStorage.removeItem(EO_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

function parseVnDateToIso(vnDate?: string): string {
  const clean = (vnDate || '').trim();
  const match = clean.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (match) {
    const [, dd, mm, yyyy] = match;
    return `${yyyy}-${mm}-${dd}T00:00:00.000Z`;
  }
  return new Date().toISOString();
}

function extractUser(data: Record<string, unknown>): EoSessionUser {
  const units = Array.isArray(data.NguoiDungDonVis)
    ? (data.NguoiDungDonVis as Record<string, unknown>[])
    : [];
  const defaultUnit =
    units.find((u) => u.IsDefault === true) || units[0] || ({} as Record<string, unknown>);

  return {
    userId: String(data.UserId ?? data.Id ?? ''),
    userName: String(data.UserName ?? ''),
    fullName: String(data.FullName ?? data.UserName ?? ''),
    email: String(data.Email ?? ''),
    expires: String(data.Expires ?? ''),
    donViId: String(defaultUnit.DonViId ?? defaultUnit.Id ?? ''),
    tenDonVi: String(
      defaultUnit.TenDonVi ?? 'Trung tâm Kỹ năng và Sáng tạo Mô phỏng Lâm sàng'
    ),
  };
}

function extractArray(json: unknown): Record<string, unknown>[] {
  if (Array.isArray(json)) return json as Record<string, unknown>[];
  if (json && typeof json === 'object') {
    const obj = json as Record<string, unknown>;
    if (Array.isArray(obj.data)) return obj.data as Record<string, unknown>[];
    if (Array.isArray(obj.Data)) return obj.Data as Record<string, unknown>[];
    if (Array.isArray(obj.items)) return obj.items as Record<string, unknown>[];
  }
  return [];
}

function extractError(json: unknown, fallback: string): string {
  if (!json) return fallback;
  if (typeof json === 'string' && json.trim()) return json.trim();
  if (typeof json === 'object') {
    const obj = json as Record<string, unknown>;
    if (Array.isArray(obj.errors) && obj.errors.length > 0) {
      return obj.errors.map((e) => String(e)).join('; ');
    }
    if (typeof obj.message === 'string' && obj.message.trim()) return obj.message.trim();
    if (typeof obj.Message === 'string' && obj.Message.trim()) return obj.Message.trim();
    if (typeof obj.title === 'string' && obj.title.trim()) return obj.title.trim();
  }
  return fallback;
}

async function postEoJson(
  path: string,
  body: Record<string, unknown>,
  token?: string
): Promise<{ status: number; json: unknown; rawText: string }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    apiKey: EO_PUBLIC_API_KEY,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  } else {
    headers['X-Not-Use-Token'] = 'true';
  }

  const res = await fetch(`${EO_API_BASE}/${path.replace(/^\/+/, '')}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const rawText = await res.text();
  let json: unknown = null;
  try {
    json = rawText ? JSON.parse(rawText) : null;
  } catch {
    json = rawText;
  }
  return { status: res.status, json, rawText };
}

export async function eoBrowserVerifySession(
  token: string
): Promise<{ ok: true; user: EoSessionUser } | { ok: false; status: number }> {
  if (!token.trim()) return { ok: false, status: 401 };
  const { status, json } = await postEoJson(
    'Authentication/verify',
    { clientId: EO_CLIENT_ID },
    token
  );
  if (status !== 200 || !json || typeof json !== 'object') {
    return { ok: false, status };
  }
  return { ok: true, user: extractUser(json as Record<string, unknown>) };
}

export async function eoBrowserLoginWithGoogle(
  googleAccessToken: string
): Promise<{ ok: true; token: string; user: EoSessionUser } | { ok: false; error: string }> {
  const clean = googleAccessToken.trim();
  if (!clean) {
    return { ok: false, error: 'Thiếu mã xác thực Google (access_token).' };
  }

  const res = await fetch(
    `${EO_API_BASE}/Authentication/LoginGoogle?token=${encodeURIComponent(clean)}`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        apiKey: EO_PUBLIC_API_KEY,
        'X-Not-Use-Token': 'true',
      },
    }
  );
  const rawText = await res.text();
  let json: unknown = null;
  try {
    json = rawText ? JSON.parse(rawText) : null;
  } catch {
    json = rawText;
  }

  if (res.status !== 200 || !json || typeof json !== 'object') {
    const rawStr = typeof json === 'string' ? json : rawText;
    if (rawStr.includes('#0 - Không tìm được kết quả')) {
      return {
        ok: false,
        error:
          'Email Google đang đăng nhập chưa có tài khoản trên E-Office PNT. Hãy bấm nút Google và chọn đúng tài khoản cecics@pnt.edu.vn.',
      };
    }
    return {
      ok: false,
      error: extractError(
        json,
        `Đăng nhập E-Office bằng Google thất bại (HTTP ${res.status}).`
      ),
    };
  }

  const data = json as Record<string, unknown>;
  const token = String(data.Token ?? data.token ?? '').trim();
  if (!token) {
    return {
      ok: false,
      error: extractError(json, 'E-Office không trả về mã phiên đăng nhập cho tài khoản Google này.'),
    };
  }

  saveStoredEoToken(token);
  return { ok: true, token, user: extractUser(data) };
}

export async function eoBrowserFetchCatalogs(token: string, year: number): Promise<EoCatalogs> {
  const [booksRes, typesRes, secretRes, urgencyRes] = await Promise.all([
    postEoJson(
      'SoVanBans/GetAll',
      {
        loaiSoVb: 1,
        nam: year,
        getSoVanThuDonVi: true,
        getSoNhanVienDonVi: false,
        getSoTruong: false,
        getSoTong: true,
      },
      token
    ),
    postEoJson('LoaiVanBans/GetAll', {}, token),
    postEoJson('MucDoMatVanBans/GetAll', {}, token),
    postEoJson('MucDoKhanVanBans/GetAll', {}, token),
  ]);

  const books = extractArray(booksRes.json)
    .map((item) => ({
      id: String(item.Id ?? item.id ?? ''),
      name: String(item.Ten ?? item.TenSo ?? item.name ?? '').trim(),
      donViId: item.DonViId ? String(item.DonViId) : undefined,
      tenDonVi: item.TenDonVi ? String(item.TenDonVi) : undefined,
    }))
    .filter((b) => b.id && b.name);

  const docTypes = extractArray(typesRes.json)
    .map((item) => ({
      id: String(item.Id ?? item.id ?? ''),
      name: String(item.Ten ?? item.TenLoai ?? item.name ?? '').trim(),
    }))
    .filter((t) => t.id && t.name);

  const pickNormalCode = (rows: Record<string, unknown>[], fallback: string) => {
    const normal = rows.find((r) =>
      String(r.Ten ?? r.Name ?? '').toLowerCase().includes('bình thường')
    );
    const chosen = normal || rows[0];
    return chosen ? String(chosen.Ma ?? chosen.Id ?? chosen.Code ?? fallback) : fallback;
  };

  return {
    books,
    docTypes,
    defaultSecretCode: pickNormalCode(extractArray(secretRes.json), '1'),
    defaultUrgencyCode: pickNormalCode(extractArray(urgencyRes.json), '1'),
  };
}

export async function eoBrowserInsertDraft(
  token: string,
  input: EoBrowserDraftInput
): Promise<
  | { ok: true; data: EoBrowserDraftResult }
  | { ok: false; expired?: boolean; error: string }
> {
  const form = new FormData();
  form.append('Nam', String(input.year));
  form.append('SoVanBanId', input.bookId);
  if (input.docNumber?.trim()) {
    form.append('SoKyHieu', input.docNumber.trim());
  }
  form.append('LoaiVanBanId', input.docTypeId);
  form.append('TrichYeu', input.title.trim());
  form.append('NgayKy', parseVnDateToIso(input.signDateVn));
  if (input.donViSoan?.trim()) form.append('DonViSoan', input.donViSoan.trim());
  if (input.donViId?.trim()) form.append('DonViId', input.donViId.trim());
  if (input.recipientsNote?.trim()) form.append('NoiNhan', input.recipientsNote.trim());
  if (input.notes?.trim()) form.append('GhiChu', input.notes.trim());
  if (input.secretCode?.trim()) form.append('MaMucDoMat', input.secretCode.trim());
  if (input.urgencyCode?.trim()) form.append('MaMucDoKhan', input.urgencyCode.trim());
  form.append('TuKetThuc', 'false');

  if (input.file && input.file.size > 0) {
    form.append('UploadFileVanBans[0].FileName', input.file.name);
    form.append('UploadFileVanBans[0].File', input.file, input.file.name);
  }

  const res = await fetch(`${EO_API_BASE}/VanBanDis/Insert`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      apiKey: EO_PUBLIC_API_KEY,
    },
    body: form,
  });

  const rawText = await res.text();
  let json: unknown = null;
  try {
    json = rawText ? JSON.parse(rawText) : null;
  } catch {
    json = rawText;
  }

  if (res.status === 401 || res.status === 403) {
    saveStoredEoToken('');
    return {
      ok: false,
      expired: true,
      error: 'Phiên đăng nhập E-Office đã hết hạn. Vui lòng kích hoạt lại bằng Google.',
    };
  }

  if (res.status !== 200 || !json || typeof json !== 'object') {
    return {
      ok: false,
      error: extractError(json, `E-Office từ chối lưu Nháp (HTTP ${res.status}).`),
    };
  }

  const obj = json as Record<string, unknown>;
  const vbId = String(obj.Id ?? obj.id ?? '').trim();
  if (!vbId) {
    return {
      ok: false,
      error: extractError(json, 'E-Office không trả về mã văn bản (Id) sau khi lưu.'),
    };
  }

  const soKyHieu = String(obj.SoKyHieu ?? obj.soKyHieu ?? input.docNumber ?? '').trim();
  const detailUrl = `${EO_WEB_BASE}/app/outgoing-composed-document?type=edit&vbId=${encodeURIComponent(vbId)}`;

  return {
    ok: true,
    data: {
      vbId,
      soKyHieu,
      detailUrl,
      rawMessage: `Đã lưu Nháp trực tiếp trên E-Office (vbId=${vbId})`,
    },
  };
}

export async function eoBrowserFetchRecipients(
  token: string
): Promise<
  | { ok: true; recipients: EoRecipientOption[] }
  | { ok: false; expired?: boolean; error: string }
> {
  const { status, json } = await postEoJson('DonVis/GetDepartmentAndUser', {}, token);
  if (status === 401 || status === 403) {
    saveStoredEoToken('');
    return {
      ok: false,
      expired: true,
      error: 'Phiên đăng nhập E-Office đã hết hạn. Vui lòng kích hoạt lại bằng Google.',
    };
  }
  if (status !== 200) {
    return {
      ok: false,
      error: extractError(json, `Không thể tải danh sách người nhận từ E-Office (HTTP ${status}).`),
    };
  }

  const rows = extractArray(json);
  const seen = new Set<string>();
  const out: EoRecipientOption[] = [];

  for (const r of rows) {
    const donViId = String(r.DonViId ?? r.donViId ?? r.Id ?? '').trim();
    const tenDonVi = String(r.TenDonVi ?? r.tenDonVi ?? r.Ten ?? '').trim();
    const nguoiDungId = String(r.NguoiDungId ?? r.nguoiDungId ?? '').trim() || undefined;
    const tenNguoiDung = String(r.TenNguoiDung ?? r.tenNguoiDung ?? r.FullName ?? '').trim() || undefined;
    if (!donViId && !nguoiDungId) continue;

    const key = `${nguoiDungId || 'DV'}:${donViId}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const label = tenNguoiDung
      ? tenDonVi
        ? `${tenNguoiDung} — ${tenDonVi}`
        : tenNguoiDung
      : tenDonVi || donViId;

    out.push({ key, nguoiDungId, tenNguoiDung, donViId, tenDonVi, label });
  }

  return { ok: true, recipients: out };
}

export async function eoBrowserPublishDocument(
  token: string,
  input: {
    vbId: string;
    donViNguoiTaoViecId?: string;
    donViNguoiTaoViec?: string;
    noiDung?: string;
    recipients: EoPublishRecipientInput[];
  }
): Promise<{ ok: true; message: string } | { ok: false; expired?: boolean; error: string }> {
  const form = new FormData();
  form.append('vanBanDiId', input.vbId.trim());
  form.append('isPhatHanh', 'true');
  if (input.donViNguoiTaoViecId?.trim()) {
    form.append('donViNguoiTaoViecId', input.donViNguoiTaoViecId.trim());
  }
  if (input.donViNguoiTaoViec?.trim()) {
    form.append('donViNguoiTaoViec', input.donViNguoiTaoViec.trim());
  }

  const note = (input.noiDung || '').trim();
  input.recipients.forEach((rec, idx) => {
    const prefix = `xuLysInput.congViecXuLys[${idx}]`;
    if (rec.nguoiDungId) form.append(`${prefix}.nguoiXuLyId`, rec.nguoiDungId);
    if (rec.tenNguoiDung) form.append(`${prefix}.tenNguoiDung`, rec.tenNguoiDung);
    if (rec.donViId) form.append(`${prefix}.donViId`, rec.donViId);
    if (rec.tenDonVi) form.append(`${prefix}.tenDonVi`, rec.tenDonVi);
    form.append(`${prefix}.loaiXuLy`, String(rec.loaiXuLy));
    form.append(`${prefix}.isSendMail`, 'true');
    if (note) form.append(`${prefix}.noiDung`, note);
  });

  const res = await fetch(`${EO_API_BASE}/CongViecs/Insert`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      apiKey: EO_PUBLIC_API_KEY,
    },
    body: form,
  });

  const rawText = await res.text();
  let json: unknown = null;
  try {
    json = rawText ? JSON.parse(rawText) : null;
  } catch {
    json = rawText;
  }

  if (res.status === 401 || res.status === 403) {
    saveStoredEoToken('');
    return {
      ok: false,
      expired: true,
      error: 'Phiên đăng nhập E-Office đã hết hạn. Vui lòng kích hoạt lại bằng Google.',
    };
  }
  if (res.status < 200 || res.status >= 300) {
    return {
      ok: false,
      error: extractError(json, `Lưu hành trên E-Office thất bại (HTTP ${res.status}).`),
    };
  }

  return {
    ok: true,
    message: `Đã lưu hành (phát hành) văn bản tới ${input.recipients.length} người/đơn vị nhận trên E-Office.`,
  };
}
