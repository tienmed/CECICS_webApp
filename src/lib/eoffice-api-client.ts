/**
 * Client gọi trực tiếp REST API E-Office PNT (https://eofficeapi.pnt.edu.vn/api/v1/)
 * phục vụ tạo phiên trên trình duyệt (HttpOnly cookie) và đẩy thẳng văn bản đi
 * dạng Lưu Nháp (Draft-Only, tuyệt đối không phát hành) từ Vercel Serverless.
 */

export const EOFFICE_API_BASE = 'https://eofficeapi.pnt.edu.vn/api/v1';
export const EOFFICE_WEB_BASE = 'https://e-office.pnt.edu.vn';
export const EOFFICE_CLIENT_ID = 'E0ffice';
export const EOFFICE_SESSION_COOKIE = 'cecics_eo_token';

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

export interface EoInsertDraftInput {
  year: number;
  bookId: string;
  bookName: string;
  docTypeId: string;
  docTypeName: string;
  docNumber?: string;
  title: string;
  signDateVn?: string; // dd/MM/yyyy
  donViSoan?: string;
  donViId?: string;
  recipientsNote?: string;
  notes?: string;
  secretCode?: string;
  urgencyCode?: string;
  file?: {
    filename: string;
    mimeType: string;
    buffer: Buffer;
  };
}

export interface EoInsertDraftResult {
  vbId: string;
  soKyHieu: string;
  detailUrl: string;
  rawMessage: string;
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

function extractUserFromAuthData(data: Record<string, unknown>): EoSessionUser {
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

function extractArrayItems(json: unknown): Record<string, unknown>[] {
  if (Array.isArray(json)) return json as Record<string, unknown>[];
  if (json && typeof json === 'object') {
    const obj = json as Record<string, unknown>;
    if (Array.isArray(obj.data)) return obj.data as Record<string, unknown>[];
    if (Array.isArray(obj.Data)) return obj.Data as Record<string, unknown>[];
    if (Array.isArray(obj.items)) return obj.items as Record<string, unknown>[];
  }
  return [];
}

function extractErrorMessage(json: unknown, fallback: string): string {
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
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  } else {
    headers['X-Not-Use-Token'] = 'true';
  }

  const res = await fetch(`${EOFFICE_API_BASE}/${path.replace(/^\/+/, '')}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    cache: 'no-store',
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

export async function eoLogin(
  username: string,
  password: string
): Promise<{ ok: true; token: string; user: EoSessionUser } | { ok: false; error: string }> {
  const { status, json } = await postEoJson('Authentication/Login', {
    username: username.trim(),
    password,
    clientId: EOFFICE_CLIENT_ID,
  });

  if (status !== 200 || !json || typeof json !== 'object') {
    return {
      ok: false,
      error: extractErrorMessage(
        json,
        status === 401 || status === 400
          ? 'Sai tên đăng nhập hoặc mật khẩu E-Office.'
          : `Đăng nhập E-Office thất bại (HTTP ${status}).`
      ),
    };
  }

  const data = json as Record<string, unknown>;
  const token = String(data.Token ?? data.token ?? '').trim();
  if (!token) {
    return {
      ok: false,
      error: extractErrorMessage(json, 'E-Office không trả về mã phiên đăng nhập.'),
    };
  }

  return {
    ok: true,
    token,
    user: extractUserFromAuthData(data),
  };
}

export async function eoVerifySession(
  token: string
): Promise<{ ok: true; user: EoSessionUser } | { ok: false; status: number }> {
  if (!token.trim()) return { ok: false, status: 401 };
  const { status, json } = await postEoJson(
    'Authentication/verify',
    { clientId: EOFFICE_CLIENT_ID },
    token
  );
  if (status !== 200 || !json || typeof json !== 'object') {
    return { ok: false, status };
  }
  return { ok: true, user: extractUserFromAuthData(json as Record<string, unknown>) };
}

export async function eoFetchCatalogs(token: string, year: number): Promise<EoCatalogs> {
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

  const books = extractArrayItems(booksRes.json)
    .map((item) => ({
      id: String(item.Id ?? item.id ?? ''),
      name: String(item.Ten ?? item.TenSo ?? item.name ?? '').trim(),
      donViId: item.DonViId ? String(item.DonViId) : undefined,
      tenDonVi: item.TenDonVi ? String(item.TenDonVi) : undefined,
    }))
    .filter((b) => b.id && b.name);

  const docTypes = extractArrayItems(typesRes.json)
    .map((item) => ({
      id: String(item.Id ?? item.id ?? ''),
      name: String(item.Ten ?? item.TenLoai ?? item.name ?? '').trim(),
    }))
    .filter((t) => t.id && t.name);

  const secrets = extractArrayItems(secretRes.json);
  const urgencies = extractArrayItems(urgencyRes.json);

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
    defaultSecretCode: pickNormalCode(secrets, '1'),
    defaultUrgencyCode: pickNormalCode(urgencies, '1'),
  };
}

export async function eoInsertOutgoingDraft(
  token: string,
  input: EoInsertDraftInput
): Promise<
  | { ok: true; data: EoInsertDraftResult }
  | { ok: false; status: number; error: string }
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
  if (input.donViSoan?.trim()) {
    form.append('DonViSoan', input.donViSoan.trim());
  }
  if (input.donViId?.trim()) {
    form.append('DonViId', input.donViId.trim());
  }
  if (input.recipientsNote?.trim()) {
    form.append('NoiNhan', input.recipientsNote.trim());
  }
  if (input.notes?.trim()) {
    form.append('GhiChu', input.notes.trim());
  }
  if (input.secretCode?.trim()) {
    form.append('MaMucDoMat', input.secretCode.trim());
  }
  if (input.urgencyCode?.trim()) {
    form.append('MaMucDoKhan', input.urgencyCode.trim());
  }
  form.append('TuKetThuc', 'false');

  if (input.file && input.file.buffer.length > 0) {
    const blob = new Blob([new Uint8Array(input.file.buffer)], {
      type: input.file.mimeType || 'application/octet-stream',
    });
    form.append('UploadFileVanBans[0].FileName', input.file.filename);
    form.append('UploadFileVanBans[0].File', blob, input.file.filename);
  }

  const res = await fetch(`${EOFFICE_API_BASE}/VanBanDis/Insert`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
    body: form,
    cache: 'no-store',
  });

  const rawText = await res.text();
  let json: unknown = null;
  try {
    json = rawText ? JSON.parse(rawText) : null;
  } catch {
    json = rawText;
  }

  if (res.status === 401 || res.status === 403) {
    return {
      ok: false,
      status: res.status,
      error: 'Phiên đăng nhập E-Office đã hết hạn. Vui lòng đăng nhập lại E-Office.',
    };
  }

  if (res.status !== 200 || !json || typeof json !== 'object') {
    return {
      ok: false,
      status: res.status,
      error: extractErrorMessage(json, `E-Office từ chối lưu Nháp (HTTP ${res.status}).`),
    };
  }

  const obj = json as Record<string, unknown>;
  const vbId = String(obj.Id ?? obj.id ?? '').trim();
  if (!vbId) {
    return {
      ok: false,
      status: 422,
      error: extractErrorMessage(json, 'E-Office không trả về mã văn bản (Id) sau khi lưu.'),
    };
  }

  const soKyHieu = String(obj.SoKyHieu ?? obj.soKyHieu ?? input.docNumber ?? '').trim();
  const detailUrl = `${EOFFICE_WEB_BASE}/app/outgoing-composed-document?type=edit&vbId=${encodeURIComponent(vbId)}`;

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
