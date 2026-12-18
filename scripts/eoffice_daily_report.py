#!/usr/bin/env python3
"""
CECICS E-Office Daily Notification Crawler & HTML Report Pipeline
=================================================================
- Cào thông báo từ https://e-office.pnt.edu.vn/app/job/notification trong vòng 24h (mặc định).
- Lưu phiên đăng nhập bền vững tại %LOCALAPPDATA%\\cecics-eoffice-session (ngoài Git & OneDrive).
- Phân nhóm thông báo trực quan theo nghiệp vụ.
- Tải tạm tệp PDF đính kèm (cả mục File đính kèm & Dự thảo văn bản), trích xuất text bằng PyMuPDF,
  phân tích tóm tắt bằng AI Nội bộ Tầng 1 (Gemma 4 / fallback rule-based, 0đ), sau đó XÓA SẠCH file PDF tạm.
- Xuất báo cáo hàng ngày định dạng HTML chuẩn ngày giờ Việt Nam (dd/mm/yyyy, hh:mm:ss - GMT+7).
- Gửi email qua SMTP duy nhất cecics@pnt.edu.vn -> tienmed@gmail.com (07:00 hàng ngày).
- Sau khi gửi thành công: tự động XÓA bản sao trong Thư đã gửi (Sent) VÀ XÓA VĨNH VIỄN trong Thùng rác (Trash) qua IMAP.

Cách dùng:
  1. Lưu phiên đăng nhập lần đầu (mở trình duyệt để đăng nhập):
       python scripts/eoffice_daily_report.py --login
  2. Chạy cào 24h + xuất HTML + gửi email + xóa Sent & Trash:
       python scripts/eoffice_daily_report.py
  3. Chạy thử không gửi email (chỉ xuất HTML):
       python scripts/eoffice_daily_report.py --dry-run
  4. Mở rộng khung thời gian (ví dụ 168 giờ = 7 ngày để kiểm thử cuối tuần):
       python scripts/eoffice_daily_report.py --hours=168 --dry-run
"""

from __future__ import annotations

import argparse
import dataclasses
import email.utils
import hashlib
import html
import imaplib
import json
import os
import re
import shutil
import smtplib
import sys
import tempfile
import time
import unicodedata
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone
from email.header import Header
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

# Đảm bảo import được scripts/llm_client.py khi chạy từ mọi thư mục
REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
if str(REPO_ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "scripts"))

VN_TZ = timezone(timedelta(hours=7))
EOFFICE_BASE_URL = "https://e-office.pnt.edu.vn"
EOFFICE_NOTIF_URL = f"{EOFFICE_BASE_URL}/app/job/notification"
OFFICIAL_SENDER_EMAIL = "cecics@pnt.edu.vn"
OFFICIAL_SENDER_NAME = "Trung tâm CECICS - ĐH Y khoa Phạm Ngọc Thạch"
DEFAULT_RECIPIENT_EMAIL = "tienmed@gmail.com"


def get_session_dir() -> Path:
    """Thư mục lưu phiên đăng nhập Playwright ngoài OneDrive & Git."""
    local_app_data = os.environ.get("LOCALAPPDATA")
    if local_app_data:
        return Path(local_app_data) / "cecics-eoffice-session"
    return Path.home() / ".cecics-eoffice-session"


def load_env_local(repo_root: Path = REPO_ROOT) -> None:
    """Nạp biến môi trường từ .env.local (ưu tiên ghi đè OS env dự án khác) và .env."""
    for name in (".env.local", ".env"):
        env_path = repo_root / name
        if not env_path.is_file():
            continue
        try:
            for raw_line in env_path.read_text(encoding="utf-8").splitlines():
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                if k and (name == ".env.local" or k not in os.environ):
                    os.environ[k] = v
        except OSError:
            pass


def format_vn_datetime(dt: datetime, include_seconds: bool = True) -> str:
    """Định dạng chuẩn Việt Nam: dd/mm/yyyy, hh:mm:ss (24h, GMT+7)."""
    vn_dt = dt.astimezone(VN_TZ) if dt.tzinfo else dt.replace(tzinfo=VN_TZ)
    if include_seconds:
        return vn_dt.strftime("%d/%m/%Y, %H:%M:%S")
    return vn_dt.strftime("%d/%m/%Y, %H:%M")


def format_vn_date(dt: datetime) -> str:
    vn_dt = dt.astimezone(VN_TZ) if dt.tzinfo else dt.replace(tzinfo=VN_TZ)
    return vn_dt.strftime("%d/%m/%Y")


def parse_eoffice_timestamp(raw: str) -> Optional[datetime]:
    """
    Phân tích chuỗi thời gian E-Office dạng 'HH:mm DD/MM/YYYY' hoặc 'DD/MM/YYYY HH:mm'
    thành datetime có múi giờ GMT+7.
    """
    if not raw:
        return None
    text = raw.strip()
    m1 = re.search(r"(\d{1,2}):(\d{2})\s+(\d{1,2})/(\d{1,2})/(\d{4})", text)
    if m1:
        hh, mm, dd, mo, yyyy = (int(x) for x in m1.groups())
        try:
            return datetime(yyyy, mo, dd, hh, mm, 0, tzinfo=VN_TZ)
        except ValueError:
            return None
    m2 = re.search(r"(\d{1,2})/(\d{1,2})/(\d{4})\s+(\d{1,2}):(\d{2})", text)
    if m2:
        dd, mo, yyyy, hh, mm = (int(x) for x in m2.groups())
        try:
            return datetime(yyyy, mo, dd, hh, mm, 0, tzinfo=VN_TZ)
        except ValueError:
            return None
    return None


def parse_eoffice_date_or_timestamp(raw: str) -> Optional[datetime]:
    """Phân tích ngày giờ đầy đủ hoặc ngày đơn 'DD/MM/YYYY' (mặc định 08:00 GMT+7)."""
    dt = parse_eoffice_timestamp(raw)
    if dt is not None:
        return dt
    if not raw:
        return None
    m = re.search(r"(\d{1,2})/(\d{1,2})/(\d{4})", raw.strip())
    if m:
        dd, mo, yyyy = (int(x) for x in m.groups())
        try:
            return datetime(yyyy, mo, dd, 8, 0, 0, tzinfo=VN_TZ)
        except ValueError:
            return None
    return None


@dataclasses.dataclass
class PdfAttachmentSummary:
    filename: str
    section: str  # "File đính kèm" hoặc "Dự thảo văn bản"
    uploaded_by: str = ""
    page_count: int = 0
    char_count: int = 0
    is_scanned: bool = False
    summary: str = ""
    summary_source: str = "rule_based"  # "tier1_gemma4" | "rule_based" | "scanned_notice" | "error"
    temp_deleted: bool = False
    error: Optional[str] = None


@dataclasses.dataclass
class EOfficeHistoryEvent:
    timestamp_raw: str
    timestamp_dt: Optional[datetime]
    actor_name: str
    recipients: str = ""
    action_label: str = ""
    content: str = ""


@dataclasses.dataclass
class EOfficeNotification:
    row_id: str
    subject: str
    sender: str
    timestamp_raw: str
    timestamp_dt: Optional[datetime]
    status: str = ""
    doc_number: str = ""
    category_tag: str = ""
    message: str = ""
    recipients: str = ""
    interactions: str = ""
    detail_url: str = ""
    issued_date: str = ""
    group_key: str = "cong_viec_khac"
    pdfs: List[PdfAttachmentSummary] = dataclasses.field(default_factory=list)
    history_events: List[EOfficeHistoryEvent] = dataclasses.field(default_factory=list)


EOFFICE_STANDARD_TAGS: Tuple[str, ...] = (
    "Đề xuất & Mua sắm",
    "CSVC & Thiết bị",
    "Đào tạo & CME",
    "Nhân sự & Nghỉ phép",
    "NCKH & Hội nghị",
    "Hành chính khác",
)

_TITLE_PREFIX_RE = re.compile(
    r"^(?:pgs|gs|ts|ths|bs|cki|ckii|ck1|ck2|đd|dd|cn|ktv|ds|ks|cv|ông|bà|cô|thầy)(?:\.|\s+)+",
    re.IGNORECASE,
)


def load_cecics_official_staff(repo_root: Path = REPO_ROOT) -> List[Dict[str, Any]]:
    """Nạp danh sách 18 nhân sự cơ hữu CECICS từ data/cecics_official_staff.json."""
    staff_path = repo_root / "data" / "cecics_official_staff.json"
    if not staff_path.is_file():
        return []
    try:
        data = json.loads(staff_path.read_text(encoding="utf-8"))
        if isinstance(data, list):
            return [item for item in data if isinstance(item, dict)]
    except (OSError, json.JSONDecodeError) as err:
        print(f"[WARN] Không đọc được danh sách nhân sự CECICS ({staff_path}): {err}")
    return []


def normalize_person_name(name: str) -> str:
    """Chuẩn hóa họ tên: bỏ học hàm/học vị (TS., BS., ThS., ĐD., CN., PGS., GS., KTV.), thu gọn khoảng trắng."""
    if not name:
        return ""
    text = unicodedata.normalize("NFC", str(name)).strip()
    # Bỏ chú thích đơn vị trong ngoặc cuối chuỗi, ví dụ "(CECICS)"
    text = re.sub(r"\([^)]*\)\s*$", "", text).strip()
    # Bỏ các học hàm/học vị lặp đầu chuỗi (ví dụ "PGS.TS.BS.", "ThS.ĐD.")
    while True:
        cleaned = _TITLE_PREFIX_RE.sub("", text).strip()
        if cleaned == text:
            break
        text = cleaned
    text = re.sub(r"\s+", " ", text).strip().lower()
    return text


def match_cecics_staff(name: str, staff_list: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """So khớp tên/email với danh sách 18 nhân sự cơ hữu CECICS."""
    if not name or not staff_list:
        return None
    raw_lower = str(name).strip().lower()
    norm_input = normalize_person_name(name)
    if len(norm_input) < 4 and "@" not in raw_lower:
        return None

    for staff in staff_list:
        staff_email = str(staff.get("email", "")).strip().lower()
        if staff_email and staff_email in raw_lower:
            return staff

        staff_name_norm = normalize_person_name(str(staff.get("ho_ten", "")))
        if not staff_name_norm:
            continue
        if norm_input == staff_name_norm:
            return staff
        if staff_name_norm in norm_input:
            return staff
        if len(norm_input.split()) >= 3 and norm_input in staff_name_norm:
            return staff
    return None


def normalize_thread_key(subject: str, doc_number: str = "") -> str:
    """Tạo khóa gom nhóm ổn định ưu tiên theo số văn bản, fallback trích yếu chuẩn hóa."""
    doc_clean = re.sub(r"\s+", " ", str(doc_number or "").strip())
    if doc_clean and doc_clean.lower() not in ("-", "—", "n/a", "không có", "chưa có"):
        return f"doc:{doc_clean.upper()}"
    subj = unicodedata.normalize("NFC", str(subject or "")).strip()
    subj = re.sub(r"^(?:(?:re|fwd|fw)\s*:\s*)+", "", subj, flags=re.IGNORECASE).strip()
    subj = re.sub(r"\s+", " ", subj).lower()
    return f"subj:{subj}"


def build_proposal_id(thread_key: str) -> str:
    """Sinh proposal_id ổn định theo sha1 prefix của thread_key."""
    digest = hashlib.sha1(str(thread_key).encode("utf-8")).hexdigest()[:12]
    return f"eo-{digest}"


def build_event_id(ts_iso: str, actor: str, content: str, detail_url: str = "") -> str:
    """Sinh event_id deterministic chống trùng lặp giữa các đợt cào."""
    xuly_match = re.search(r"xuLyId=([^&]+)", str(detail_url or ""), re.IGNORECASE)
    xuly_id = xuly_match.group(1).strip() if xuly_match else ""
    norm_actor = normalize_person_name(actor)
    norm_content = re.sub(r"\s+", " ", str(content or "").strip())[:160].lower()
    seed = f"{ts_iso}|{norm_actor}|{norm_content}|{xuly_id}"
    digest = hashlib.sha1(seed.encode("utf-8")).hexdigest()[:14]
    return f"ev-{digest}"


def classify_proposal_tags(
    subject: str,
    message: str = "",
    doc_number: str = "",
    category_tag: str = "",
) -> List[str]:
    """Tự động gắn 1 hoặc nhiều tag trong bộ 6 tag chuẩn hành chính CECICS."""
    text = " ".join(
        part for part in (subject, message, doc_number, category_tag) if part
    ).lower()

    rules: List[Tuple[str, Tuple[str, ...]]] = [
        (
            "Đề xuất & Mua sắm",
            (
                "đề xuất",
                "mua sắm",
                "dự trù",
                "báo giá",
                "kinh phí",
                "thanh toán",
                "tạm ứng",
                "quyết toán",
                "hợp đồng",
                "vật tư",
                "văn phòng phẩm",
                "tờ trình",
                "đấu thầu",
                "chào giá",
                "ngân sách",
            ),
        ),
        (
            "CSVC & Thiết bị",
            (
                "csvc",
                "cơ sở vật chất",
                "thiết bị",
                "mô hình",
                "simman",
                "sửa chữa",
                "bảo trì",
                "bảo dưỡng",
                "hỏng",
                "sự cố",
                "phòng học",
                "lầu 7",
                "lầu 8",
                "lầu 9",
                "tân nhựt",
                "máy lạnh",
                "máy tính",
                "phần mềm",
                "hệ thống",
                "âm thanh",
                "camera",
                "kiểm kê",
                "tài sản",
                "hạ tầng",
            ),
        ),
        (
            "Đào tạo & CME",
            (
                "đào tạo",
                "cme",
                "lớp học",
                "lớp mô phỏng",
                "giảng dạy",
                "lịch giảng",
                "lịch thi",
                "osce",
                "coi thi",
                "sinh viên",
                "học viên",
                "chứng chỉ",
                "train-the-trainer",
                "tập huấn",
                "kỹ năng lâm sàng",
                "tiền lâm sàng",
                "bộ môn",
                "học phần",
                "khóa học",
            ),
        ),
        (
            "Nhân sự & Nghỉ phép",
            (
                "nhân sự",
                "nghỉ phép",
                "công tác",
                "phân công",
                "tuyển dụng",
                "bổ nhiệm",
                "khen thưởng",
                "kỷ luật",
                "chấm công",
                "lịch trực",
                "hợp đồng lao động",
                "viên chức",
                "cán bộ",
                "phụ cấp",
                "thi đua",
            ),
        ),
        (
            "NCKH & Hội nghị",
            (
                "nckh",
                "nghiên cứu",
                "đề tài",
                "hội nghị",
                "hội thảo",
                "vame",
                "hnkhcn",
                "imsh",
                "sesam",
                "aspih",
                "sáng kiến",
                "bài báo",
                "công bố",
                "khoa học",
                "cvi",
                "cvr",
            ),
        ),
    ]

    tags: List[str] = []
    for tag_label, keywords in rules:
        if any(kw in text for kw in keywords):
            tags.append(tag_label)

    return tags if tags else ["Hành chính khác"]


def extract_document_history(page: Any) -> List[EOfficeHistoryEvent]:
    """
    Quét DOM trang chi tiết /app/view-document để trích xuất lịch sử xử lý / ý kiến / luồng tương tác.
    An toàn tuyệt đối với try/except nếu trang không có bảng lịch sử.
    """
    events: List[EOfficeHistoryEvent] = []
    try:
        raw_entries = page.evaluate(
            """() => {
                const tsRe = /(\\d{1,2}:\\d{2}\\s+\\d{1,2}\\/\\d{1,2}\\/\\d{4}|\\d{1,2}\\/\\d{1,2}\\/\\d{4}\\s+\\d{1,2}:\\d{2})/;
                const results = [];
                const seen = new Set();

                // 1. Quét các bảng lịch sử xử lý / luồng tương tác (bỏ bảng thông tin chính có tr[data-row-key^="row-"])
                const tables = Array.from(document.querySelectorAll('table'));
                for (const tbl of tables) {
                    if (tbl.querySelector('tr[data-row-key="row-0"]')) continue;
                    const rows = Array.from(tbl.querySelectorAll('tbody tr'));
                    for (const tr of rows) {
                        const txt = (tr.innerText || '').trim();
                        const m = txt.match(tsRe);
                        if (!m) continue;
                        const cells = Array.from(tr.querySelectorAll('td')).map(td => (td.innerText || '').trim()).filter(Boolean);
                        const key = cells.join('|');
                        if (seen.has(key)) continue;
                        seen.add(key);
                        results.push({
                            kind: 'table',
                            timestamp_raw: m[1],
                            cells,
                            full_text: txt,
                        });
                    }
                }

                // 2. Quét Ant Design timeline / list / comment items nếu chưa có từ bảng
                if (results.length === 0) {
                    const blocks = Array.from(
                        document.querySelectorAll('.ant-timeline-item, .ant-list-item, .ant-comment, [class*="history"] li, [class*="timeline"] > div')
                    );
                    for (const el of blocks) {
                        const txt = (el.innerText || '').trim();
                        if (!txt || txt.length > 2000) continue;
                        const m = txt.match(tsRe);
                        if (!m) continue;
                        const lines = txt.split(/\\r?\\n/).map(s => s.trim()).filter(Boolean);
                        const key = lines.join('|');
                        if (seen.has(key)) continue;
                        seen.add(key);
                        results.push({
                            kind: 'block',
                            timestamp_raw: m[1],
                            cells: lines,
                            full_text: txt,
                        });
                    }
                }
                return results.slice(0, 80);
            }"""
        )

        for entry in raw_entries or []:
            ts_raw = str(entry.get("timestamp_raw", "")).strip()
            ts_dt = parse_eoffice_timestamp(ts_raw)
            if ts_dt is None:
                continue
            cells = [str(c).strip() for c in (entry.get("cells") or []) if str(c).strip()]
            non_ts_cells = [c for c in cells if ts_raw not in c and not re.fullmatch(r"\d+", c)]

            actor_name = ""
            recipients = ""
            action_label = ""
            content_parts: List[str] = []

            for c in non_ts_cells:
                low = c.lower()
                if low.startswith("người gửi:") or low.startswith("người chuyển:"):
                    actor_name = c.split(":", 1)[1].strip()
                elif low.startswith("người nhận:") or low.startswith("đơn vị nhận:"):
                    recipients = c.split(":", 1)[1].strip()
                elif low.startswith("nội dung:") or low.startswith("ý kiến:") or low.startswith("thông điệp:"):
                    content_parts.append(c.split(":", 1)[1].strip())
                elif not actor_name and len(c) <= 80:
                    actor_name = c
                elif not action_label and len(c) <= 40 and any(
                    kw in low for kw in ("chuyển", "duyệt", "ý kiến", "ký", "trả lại", "hoàn thành", "thông báo")
                ):
                    action_label = c
                else:
                    content_parts.append(c)

            if not actor_name:
                continue
            content = " — ".join(content_parts).strip() or action_label or "Cập nhật xử lý văn bản"
            events.append(
                EOfficeHistoryEvent(
                    timestamp_raw=ts_raw,
                    timestamp_dt=ts_dt,
                    actor_name=actor_name,
                    recipients=recipients,
                    action_label=action_label or "Xử lý văn bản",
                    content=content,
                )
            )
    except Exception as err:
        print(f"[WARN] Không bóc tách được lịch sử xử lý DOM: {err}")
        return []

    events.sort(key=lambda e: e.timestamp_dt or datetime.min.replace(tzinfo=VN_TZ))
    return events


def _pdf_to_dict(pdf: PdfAttachmentSummary) -> Dict[str, Any]:
    return {
        "filename": pdf.filename,
        "section": pdf.section,
        "uploaded_by": pdf.uploaded_by or "",
        "page_count": pdf.page_count,
        "summary": pdf.summary,
        "summary_source": pdf.summary_source,
    }


def _dedupe_sort_events(events: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    by_id: Dict[str, Dict[str, Any]] = {}
    for ev in events:
        eid = str(ev.get("event_id", "")).strip()
        if not eid:
            continue
        if eid not in by_id:
            by_id[eid] = ev
        elif ev.get("pdfs") and not by_id[eid].get("pdfs"):
            by_id[eid] = {**by_id[eid], "pdfs": ev["pdfs"]}
    return sorted(by_id.values(), key=lambda e: str(e.get("timestamp_iso", "")))


CECICS_UNIT_KEYWORDS: Tuple[str, ...] = (
    "cecics",
    "knstmpls",
    "ttmpls",
    "mo phong lam sang",
    "ky nang va sang tao mo phong",
    "ky nang & sang tao mo phong",
    "nguoi benh chuan",
    "osce",
)

CECICS_OWNED_FOLDERS: Tuple[str, ...] = (
    "Chủ trì",
    "DS công việc đã tạo",
    "Văn bản đi",
)


def match_cecics_relevance(
    notif: EOfficeNotification,
    staff_list: List[Dict[str, Any]],
    folder_name: str = "",
) -> Tuple[bool, Optional[Dict[str, Any]]]:
    """
    Kiểm tra thông báo / văn bản có liên quan đến CECICS hoặc 18 nhân sự cơ hữu CECICS không:
    1. Thư mục do CECICS chủ trì/khởi tạo (Chủ trì, DS công việc đã tạo, Văn bản đi) -> luôn liên quan.
    2. Người gửi hoặc bất kỳ diễn giả trong lịch sử xử lý thuộc 18 nhân sự cơ hữu CECICS.
    3. Trích yếu / số văn bản / thông điệp / người gửi nhắc đến từ khóa CECICS (KNSTMPLS, TTMPLS,
       Mô phỏng Lâm sàng, Người bệnh chuẩn, OSCE) hoặc họ tên 1 trong 18 nhân sự cơ hữu.
       (Không khớp 'Trung tâm Cecics' ở cột Nơi nhận chung để tránh nhiễu thông báo toàn trường.)
    """
    # 1. Tìm nhân sự cơ hữu trong lịch sử xử lý hoặc người gửi
    matched_staff: Optional[Dict[str, Any]] = None
    for hev in notif.history_events or []:
        st = match_cecics_staff(hev.actor_name, staff_list)
        if st is not None:
            matched_staff = st
            break
    if matched_staff is None:
        matched_staff = match_cecics_staff(notif.sender, staff_list)

    if matched_staff is not None:
        return True, matched_staff

    # 2. Thư mục sở hữu trực tiếp của CECICS
    folder_clean = (folder_name or "").strip().strip("[]")
    if folder_clean in CECICS_OWNED_FOLDERS:
        return True, None

    # 3. Kiểm tra từ khóa đơn vị & tên 18 nhân sự trong trích yếu / số hiệu / thông điệp / người gửi
    haystack = normalize_person_name(
        f"{notif.subject} {notif.doc_number} {notif.message} {notif.sender}"
    )
    if any(kw in haystack for kw in CECICS_UNIT_KEYWORDS):
        return True, None

    for staff in staff_list or []:
        full_name = normalize_person_name(str(staff.get("ho_ten", "")))
        if len(full_name) >= 6 and full_name in haystack:
            return True, staff

    return False, None


def merge_notifications_to_proposals(
    items: List[EOfficeNotification],
    existing_proposals: List[Dict[str, Any]],
    staff_list: List[Dict[str, Any]],
    now_vn: Optional[datetime] = None,
    include_cecics_related: bool = False,
) -> List[Dict[str, Any]]:
    """
    Lọc và hợp nhất danh sách thông báo E-Office thành các phiếu đề xuất CECICS (threads):
    - Người khởi tạo gốc thuộc 18 nhân sự cơ hữu CECICS -> tạo thread mới (hoặc cập nhật nếu đã có).
    - Thread đã tồn tại (cùng thread_key) -> nối mọi phản hồi mới từ bất kỳ bên nào vào events,
      khử trùng lặp theo event_id và bảo toàn tuyệt đối tags/status đã chỉnh tay.
    """
    now_iso = (now_vn or datetime.now(VN_TZ)).astimezone(VN_TZ).isoformat()
    by_id: Dict[str, Dict[str, Any]] = {}
    id_by_key: Dict[str, str] = {}

    for p in existing_proposals or []:
        if not isinstance(p, dict):
            continue
        pid = str(p.get("proposal_id", "")).strip()
        tkey = str(p.get("thread_key", "")).strip()
        if not pid:
            continue
        cloned = dict(p)
        cloned["events"] = _dedupe_sort_events(list(p.get("events") or []))
        cloned["tags"] = list(p.get("tags") or ["Hành chính khác"])
        cloned["status"] = "Đã hoàn tất" if p.get("status") == "Đã hoàn tất" else "Đang theo dõi"
        by_id[pid] = cloned
        if tkey:
            id_by_key[tkey] = pid

    # Sắp xếp thông báo tăng dần theo thời gian để phiếu khởi tạo đi trước phản hồi
    sorted_items = sorted(
        items or [],
        key=lambda n: n.timestamp_dt or datetime.min.replace(tzinfo=VN_TZ),
    )

    for notif in sorted_items:
        thread_key = normalize_thread_key(notif.subject, notif.doc_number)
        proposal_id = build_proposal_id(thread_key)

        candidate_events: List[Dict[str, Any]] = []
        for hev in notif.history_events or []:
            if hev.timestamp_dt is None:
                continue
            ev_iso = hev.timestamp_dt.astimezone(VN_TZ).isoformat()
            ev_vn = format_vn_datetime(hev.timestamp_dt, include_seconds=True)
            is_cecics = match_cecics_staff(hev.actor_name, staff_list) is not None
            candidate_events.append(
                {
                    "event_id": build_event_id(ev_iso, hev.actor_name, hev.content, notif.detail_url),
                    "timestamp_iso": ev_iso,
                    "timestamp_vn": ev_vn,
                    "actor_name": hev.actor_name,
                    "actor_is_cecics": is_cecics,
                    "recipients": hev.recipients or "",
                    "action_label": hev.action_label or "Xử lý văn bản",
                    "content": hev.content,
                    "detail_url": notif.detail_url or "",
                }
            )

        # Luôn bảo đảm chính mốc thông báo hiện tại (kèm PDF tóm tắt nếu có) xuất hiện trong timeline
        notif_dt = notif.timestamp_dt or (now_vn or datetime.now(VN_TZ))
        notif_iso = notif_dt.astimezone(VN_TZ).isoformat()
        notif_vn = format_vn_datetime(notif_dt, include_seconds=True)
        notif_content = (notif.message or "").strip() or (notif.status or "").strip() or notif.subject
        notif_event: Dict[str, Any] = {
            "event_id": build_event_id(notif_iso, notif.sender, notif_content, notif.detail_url),
            "timestamp_iso": notif_iso,
            "timestamp_vn": notif_vn,
            "actor_name": notif.sender or "Không rõ",
            "actor_is_cecics": match_cecics_staff(notif.sender, staff_list) is not None,
            "recipients": notif.recipients or "",
            "action_label": notif.category_tag or "Thông báo E-Office",
            "content": notif_content,
            "detail_url": notif.detail_url or "",
        }
        if notif.pdfs:
            notif_event["pdfs"] = [_pdf_to_dict(pdf) for pdf in notif.pdfs]
        candidate_events.append(notif_event)
        candidate_events = _dedupe_sort_events(candidate_events)

        matched_id = (
            proposal_id
            if proposal_id in by_id
            else id_by_key.get(thread_key)
        )

        if matched_id:
            curr = by_id[matched_id]
            merged_events = _dedupe_sort_events(list(curr.get("events") or []) + candidate_events)
            created_at = merged_events[0]["timestamp_iso"] if merged_events else curr.get("created_at", notif_iso)
            last_event_at = merged_events[-1]["timestamp_iso"] if merged_events else curr.get("last_event_at", notif_iso)
            curr["doc_number"] = curr.get("doc_number") or notif.doc_number or ""
            curr["subject"] = curr.get("subject") or notif.subject
            curr["detail_url"] = notif.detail_url or curr.get("detail_url", "")
            curr["created_at"] = created_at
            curr["last_event_at"] = last_event_at
            curr["events"] = merged_events
            curr["updated_at"] = now_iso
            # Bảo toàn tags & status của bản existing
            by_id[matched_id] = curr
            continue

        # Thread mới: mặc định chỉ tạo khi người khởi tạo gốc thuộc 18 nhân sự cơ hữu CECICS;
        # khi include_cecics_related=True, chấp nhận mọi phiếu/văn bản liên quan CECICS hoặc 18 nhân sự cơ hữu.
        root_actor = candidate_events[0]["actor_name"] if candidate_events else notif.sender
        initiator_staff = match_cecics_staff(root_actor, staff_list)
        if initiator_staff is None:
            if not include_cecics_related:
                continue
            is_rel, rel_staff = match_cecics_relevance(
                notif, staff_list, folder_name=notif.category_tag
            )
            if not is_rel:
                continue
            initiator_staff = rel_staff

        created_at = candidate_events[0]["timestamp_iso"] if candidate_events else notif_iso
        last_event_at = candidate_events[-1]["timestamp_iso"] if candidate_events else notif_iso
        auto_tags = classify_proposal_tags(
            subject=notif.subject,
            message=notif.message,
            doc_number=notif.doc_number,
            category_tag=notif.category_tag,
        )
        init_name = (
            str(initiator_staff.get("ho_ten", root_actor)).strip()
            if initiator_staff
            else (root_actor or notif.sender or "Trung tâm CECICS").strip()
        )
        init_email = (
            str(initiator_staff.get("email", "")).strip()
            if initiator_staff
            else OFFICIAL_SENDER_EMAIL
        )
        new_thread: Dict[str, Any] = {
            "proposal_id": proposal_id,
            "thread_key": thread_key,
            "subject": notif.subject,
            "doc_number": notif.doc_number or "",
            "initiator_name": init_name,
            "initiator_email": init_email,
            "tags": auto_tags,
            "status": "Đang theo dõi",
            "detail_url": notif.detail_url or "",
            "created_at": created_at,
            "last_event_at": last_event_at,
            "events": candidate_events,
            "updated_at": now_iso,
        }
        by_id[proposal_id] = new_thread
        id_by_key[thread_key] = proposal_id

    return sorted(
        by_id.values(),
        key=lambda p: str(p.get("last_event_at", "")),
        reverse=True,
    )


def load_existing_proposals_file(repo_root: Path = REPO_ROOT) -> List[Dict[str, Any]]:
    """Đọc danh sách phiếu E-Office hiện có từ data/eoffice_proposals.json."""
    json_path = repo_root / "data" / "eoffice_proposals.json"
    if not json_path.is_file():
        return []
    try:
        data = json.loads(json_path.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except (OSError, json.JSONDecodeError) as err:
        print(f"[WARN] Không đọc được {json_path}: {err}")
        return []


def sync_proposals_to_local_and_api(
    proposals: List[Dict[str, Any]],
    repo_root: Path = REPO_ROOT,
    dry_run: bool = False,
) -> Dict[str, Any]:
    """
    Đồng bộ danh sách phiếu E-Office CECICS theo 2 lớp:
    - Lớp 1 (Local): Ghi atomic vào data/eoffice_proposals.json.
    - Lớp 2 (Production): Nếu không dry_run và có đủ CECICS_APP_URL + EOFFICE_INGEST_SECRET,
      gửi POST /api/eoffice/ingest với Bearer token (không làm gián đoạn luồng email nếu mạng lỗi).
    """
    data_dir = repo_root / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    target_path = data_dir / "eoffice_proposals.json"
    temp_path = data_dir / f"eoffice_proposals.{os.getpid()}.{uuid.uuid4().hex[:8]}.tmp"
    temp_path.write_text(
        json.dumps(proposals, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    os.replace(temp_path, target_path)
    print(f"[APP-SYNC] Đã lưu {len(proposals)} phiếu CECICS vào {target_path}")

    result: Dict[str, Any] = {
        "local_path": str(target_path),
        "total": len(proposals),
        "remote_synced": False,
        "remote_status": None,
        "remote_error": None,
    }

    if dry_run:
        print("[APP-SYNC] Chế độ --dry-run: bỏ qua POST lên API Production.")
        return result

    app_url = os.environ.get("CECICS_APP_URL", "").strip().rstrip("/")
    ingest_secret = os.environ.get("EOFFICE_INGEST_SECRET", "").strip()
    if not app_url or not ingest_secret:
        print(
            "[APP-SYNC] Bỏ qua đồng bộ API Production (chưa cấu hình đủ CECICS_APP_URL và EOFFICE_INGEST_SECRET)."
        )
        return result

    endpoint = f"{app_url}/api/eoffice/ingest"
    payload_bytes = json.dumps({"proposals": proposals}, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        endpoint,
        data=payload_bytes,
        method="POST",
        headers={
            "Authorization": f"Bearer {ingest_secret}",
            "Content-Type": "application/json; charset=utf-8",
            "User-Agent": "CECICS-EOffice-Crawler/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            status_code = getattr(resp, "status", 200)
            body_text = resp.read().decode("utf-8", errors="replace")
            result["remote_synced"] = 200 <= status_code < 300
            result["remote_status"] = status_code
            print(f"[APP-SYNC] POST {endpoint} -> HTTP {status_code}: {body_text[:240]}")
    except urllib.error.HTTPError as http_err:
        err_body = ""
        try:
            err_body = http_err.read().decode("utf-8", errors="replace")[:240]
        except Exception:
            pass
        result["remote_status"] = http_err.code
        result["remote_error"] = f"HTTP {http_err.code}: {err_body}"
        print(f"[WARN][APP-SYNC] Đồng bộ API thất bại ({endpoint}) -> {result['remote_error']}")
    except Exception as net_err:
        result["remote_error"] = str(net_err)
        print(f"[WARN][APP-SYNC] Lỗi kết nối API Production ({endpoint}): {net_err}")

    return result


GROUP_META: List[Tuple[str, str, str, str]] = [
    (
        "thong_bao_van_ban",
        "Thông báo & Văn bản Trường",
        "#1d4ed8",
        "#eff6ff",
    ),
    (
        "de_xuat_csvc",
        "Đề xuất, Mua sắm & Cơ sở vật chất",
        "#0f766e",
        "#f0fdfa",
    ),
    (
        "dao_tao_su_kien",
        "Hội nghị, Đào tạo & Sự kiện",
        "#7c3aed",
        "#f5f3ff",
    ),
    (
        "cong_viec_khac",
        "Công việc & Thông báo khác",
        "#475569",
        "#f8fafc",
    ),
]


def categorize_notification(item: EOfficeNotification) -> str:
    """Phân nhóm thông báo tự động theo từ khóa nghiệp vụ E-Office PNT."""
    haystack = " ".join(
        [
            item.subject or "",
            item.sender or "",
            item.doc_number or "",
            item.message or "",
            item.category_tag or "",
        ]
    ).lower()

    # 1. Hội nghị, Đào tạo & Sự kiện
    if any(
        kw in haystack
        for kw in (
            "giấy mời",
            "hội nghị",
            "hội thảo",
            "lớp ",
            "cme",
            "tập huấn",
            "giảng dạy",
            "coi thi",
            "phái đoàn",
            "chuyên gia",
            "chiêu đãi",
            "vé máy bay",
            "công tác",
        )
    ):
        return "dao_tao_su_kien"

    # 2. Đề xuất, Mua sắm & Cơ sở vật chất
    if any(
        kw in haystack
        for kw in (
            "đề xuất",
            "khảo sát",
            "báo giá",
            "mua sắm",
            "cung ứng",
            "cung cấp",
            "đồng phục",
            "hàng hóa",
            "tài sản",
            "bàn giao phòng",
            "bảng tên phòng",
            "tạm ngưng cung cấp điện",
            "tiết kiệm điện",
            "vật tư",
            "thiết bị",
        )
    ):
        return "de_xuat_csvc"

    # 3. Thông báo & Văn bản Trường
    if (
        item.doc_number.strip()
        or "văn phòng" in (item.sender or "").lower()
        or any(
            kw in haystack
            for kw in (
                "thông báo",
                "giao ban",
                "ký số",
                "quyết định",
                "công văn",
                "báo cáo năm",
                "giới thiệu chữ ký",
                "tb-",
                "pc-",
                "qđ-",
            )
        )
    ):
        return "thong_bao_van_ban"

    return "cong_viec_khac"


def filter_within_hours(
    items: List[EOfficeNotification],
    now: datetime,
    hours: float = 24.0,
) -> List[EOfficeNotification]:
    """Chỉ giữ các thông báo có thời gian trong vòng `hours` giờ gần nhất."""
    cutoff = now - timedelta(hours=hours)
    upper = now + timedelta(minutes=10)
    result: List[EOfficeNotification] = []
    for item in items:
        if item.timestamp_dt is None:
            continue
        if cutoff <= item.timestamp_dt <= upper:
            result.append(item)
    return result


def extract_pdf_text(pdf_path: Path) -> Tuple[str, int, bool]:
    """
    Trích xuất text từ file PDF bằng PyMuPDF.
    Trả về: (text, page_count, is_scanned).
    Theo quy tắc toàn cục: nếu text < 50 ký tự trên tài liệu >= 1 trang -> đánh dấu PDF Scan.
    """
    import pymupdf  # type: ignore

    doc = pymupdf.open(str(pdf_path))
    try:
        page_count = len(doc)
        chunks: List[str] = []
        for i in range(min(page_count, 15)):  # Giới hạn 15 trang đầu cho báo cáo nhanh
            page_txt = doc[i].get_text("text") or ""
            if page_txt.strip():
                chunks.append(page_txt.strip())
        full_text = "\n\n".join(chunks).strip()
        is_scanned = page_count >= 1 and len(full_text) < 50
        return full_text, page_count, is_scanned
    finally:
        doc.close()


def rule_based_summarize_pdf(text: str, filename: str, subject: str = "") -> str:
    """Fallback tóm tắt trích xuất theo luật (0đ, không gọi Cloud) khi AI nội bộ không khả dụng."""
    lines = [re.sub(r"\s+", " ", ln).strip() for ln in text.splitlines() if ln.strip()]
    if not lines:
        return f"Tệp {filename} không trích xuất được nội dung văn bản."

    doc_no = ""
    deadlines: List[str] = []
    key_sentences: List[str] = []

    for ln in lines[:40]:
        if not doc_no and re.search(r"(?:Số|So)\s*:\s*[\w/\-.]+", ln, re.IGNORECASE):
            m = re.search(r"(?:Số|So)\s*:\s*[\w/\-.]+", ln, re.IGNORECASE)
            if m:
                doc_no = m.group(0)
        if re.search(
            r"(hạn\s*chót|trước\s*ngày|chậm\s*nhất|thời\s*gian|ngày\s+\d{1,2}/\d{1,2}/\d{4}|đề\s*nghị|kính\s*gửi)",
            ln,
            re.IGNORECASE,
        ):
            if len(ln) <= 220 and ln not in deadlines:
                deadlines.append(ln)

    # Lọc các dòng nội dung có ý nghĩa (bỏ quốc hiệu/tiêu ngữ lặp)
    skip_patterns = (
        "cộng hòa xã hội chủ nghĩa",
        "độc lập - tự do - hạnh phúc",
        "ủy ban nhân dân",
        "trường đại học y khoa phạm ngọc thạch",
    )
    for ln in lines:
        low = ln.lower()
        if any(p in low for p in skip_patterns):
            continue
        if len(ln) >= 25:
            key_sentences.append(ln)
        if len(key_sentences) >= 4:
            break

    parts: List[str] = []
    if doc_no:
        parts.append(f"• Văn bản: {doc_no}")
    if deadlines:
        parts.append(f"• Mốc/Yêu cầu chính: {deadlines[0]}")
    if key_sentences:
        snippet = " ".join(key_sentences[:3])
        if len(snippet) > 420:
            snippet = snippet[:417].rstrip() + "..."
        parts.append(f"• Nội dung tóm lược: {snippet}")

    return "\n".join(parts) if parts else (lines[0][:300])


def summarize_pdf_tier1_local(
    text: str,
    filename: str,
    subject: str,
    use_local_ai: bool = True,
) -> Tuple[str, str]:
    """
    Tóm tắt nội dung PDF BẮT BUỘC CHỈ DÙNG TẦNG 1 LOCAL (Gemma 4 nội bộ) hoặc Rule-based fallback.
    Tuân thủ tuyệt đối [P0-TIER1-ADVICE-REPORT-INVARIANT]: KHÔNG gọi API Cloud.
    """
    if use_local_ai:
        try:
            from llm_client import call_gemma  # type: ignore

            truncated = text[:4500]
            prompt = (
                f"Hãy đọc trích đoạn văn bản PDF từ hệ thống E-Office ĐH Y khoa Phạm Ngọc Thạch và tóm tắt ngắn gọn "
                f"bằng tiếng Việt (3–4 gạch đầu dòng súc tích, nêu rõ: Số văn bản/Chủ thể ban hành nếu có, Nội dung cốt lõi, "
                f"Yêu cầu cần thực hiện & Hạn chót nếu có). Không bịa thêm thông tin.\n\n"
                f"Tiêu đề công việc: {subject}\n"
                f"Tên tệp PDF: {filename}\n\n"
                f"Nội dung trích xuất:\n{truncated}"
            )
            res = call_gemma(
                prompt=prompt,
                system_prompt="Bạn là trợ lý hành chính chuyên nghiệp của Trung tâm CECICS. Tóm tắt chính xác, ngắn gọn, giữ nguyên số liệu và ngày tháng dd/mm/yyyy.",
                max_tokens=400,
                temperature=0.1,
                task="eoffice_pdf_summary",
            )
            if res.get("success") and str(res.get("text", "")).strip():
                return str(res["text"]).strip(), "tier1_gemma4"
        except Exception:
            pass

    return rule_based_summarize_pdf(text, filename, subject), "rule_based"


def process_temp_pdf_and_delete(
    pdf_path: Path,
    filename: str,
    section: str,
    uploaded_by: str,
    subject: str,
    use_local_ai: bool = True,
) -> PdfAttachmentSummary:
    """
    Đọc, phân tích, tóm tắt tệp PDF tạm và BẮT BUỘC XÓA tệp ngay trong khối finally.
    """
    summary_obj = PdfAttachmentSummary(
        filename=filename,
        section=section,
        uploaded_by=uploaded_by,
    )
    try:
        text, page_count, is_scanned = extract_pdf_text(pdf_path)
        summary_obj.page_count = page_count
        summary_obj.char_count = len(text)
        summary_obj.is_scanned = is_scanned

        if is_scanned:
            summary_obj.summary = (
                f"Tài liệu PDF dạng ảnh scan ({page_count} trang, không có lớp text nhúng). "
                f"Vui lòng mở trực tiếp trên E-Office để xem chi tiết bản scan."
            )
            summary_obj.summary_source = "scanned_notice"
        else:
            sum_text, src = summarize_pdf_tier1_local(
                text=text,
                filename=filename,
                subject=subject,
                use_local_ai=use_local_ai,
            )
            summary_obj.summary = sum_text
            summary_obj.summary_source = src
    except Exception as exc:
        summary_obj.error = str(exc)
        summary_obj.summary = f"Không thể đọc nội dung tệp PDF ({exc})."
        summary_obj.summary_source = "error"
    finally:
        try:
            if pdf_path.exists():
                pdf_path.unlink()
        except OSError:
            pass
        summary_obj.temp_deleted = not pdf_path.exists()

    return summary_obj


def run_login_mode(session_dir: Path) -> None:
    """Mở trình duyệt Chromium có giao diện để người dùng đăng nhập E-Office và lưu phiên."""
    from playwright.sync_api import sync_playwright  # type: ignore

    session_dir.mkdir(parents=True, exist_ok=True)
    print(f"[LOGIN] Đang mở trình duyệt để lưu phiên E-Office tại: {session_dir}", flush=True)
    print("[LOGIN] Vui lòng đăng nhập (Tài khoản hoặc Google SSO). Cửa sổ sẽ tự đóng sau khi vào được trang Thông báo.", flush=True)

    with sync_playwright() as p:
        context = p.chromium.launch_persistent_context(
            user_data_dir=str(session_dir),
            headless=False,
            viewport={"width": 1366, "height": 860},
            accept_downloads=True,
        )
        page = context.pages[0] if context.pages else context.new_page()
        page.goto(EOFFICE_NOTIF_URL, wait_until="domcontentloaded", timeout=60000)
        time.sleep(3)

        # Đợi người dùng đăng nhập thành công (tối đa 5 phút)
        deadline = time.time() + 300
        logged_in = False
        while time.time() < deadline:
            if page.is_closed():
                break
            try:
                cur_url = page.url or ""
                if cur_url.startswith(EOFFICE_BASE_URL) and "/app/" in cur_url and "/login" not in cur_url:
                    if "/app/job/notification" not in cur_url:
                        page.goto(EOFFICE_NOTIF_URL, wait_until="domcontentloaded", timeout=30000)
                        time.sleep(2)
                    has_grid = page.locator('[role="treegrid"]').count() > 0
                    body_text = page.evaluate("() => document.body ? document.body.innerText : ''") or ""
                    if has_grid and "Số công việc" in body_text and "/login" not in (page.url or ""):
                        logged_in = True
                        break
            except Exception:
                pass
            time.sleep(2)

        if not logged_in:
            context.close()
            raise RuntimeError("Chưa hoàn tất đăng nhập E-Office (hết thời gian 5 phút hoặc cửa sổ đã bị đóng). Vui lòng chạy lại --login.")

        # Đợi thêm 2.5s để browser flush cookies/localStorage xuống đĩa
        time.sleep(2.5)
        context.close()
        print("[LOGIN] Đã lưu phiên đăng nhập E-Office thành công!", flush=True)


def crawl_eoffice_notifications(
    session_dir: Path,
    hours: float = 24.0,
    now: Optional[datetime] = None,
    use_local_ai: bool = True,
    headless: bool = True,
) -> Dict[str, Any]:
    """
    Cào thông báo trên https://e-office.pnt.edu.vn/app/job/notification bằng phiên đã lưu,
    lọc trong vòng `hours` giờ gần nhất, tải tạm PDF để đọc & tóm tắt, rồi xóa sạch PDF tạm.
    """
    from playwright.sync_api import sync_playwright  # type: ignore

    now_vn = now or datetime.now(VN_TZ)
    cutoff_vn = now_vn - timedelta(hours=hours)

    if not session_dir.exists():
        return {
            "session_expired": True,
            "error": "Chưa có phiên đăng nhập E-Office. Vui lòng chạy: python scripts/eoffice_daily_report.py --login",
            "crawled_at": now_vn,
            "cutoff_at": cutoff_vn,
            "hours": hours,
            "user_name": "Trung tâm Cecics",
            "sidebar_counts": {},
            "items": [],
            "total_in_table": 0,
            "pdfs_processed": 0,
            "pdfs_deleted": 0,
        }

    temp_pdf_root = Path(tempfile.mkdtemp(prefix="cecics_eoffice_pdf_"))
    all_items: List[EOfficeNotification] = []
    sidebar_counts: Dict[str, str] = {}
    user_name = "Trung tâm Cecics"
    total_in_table = 0

    try:
        with sync_playwright() as p:
            context = p.chromium.launch_persistent_context(
                user_data_dir=str(session_dir),
                headless=headless,
                viewport={"width": 1440, "height": 900},
                accept_downloads=True,
            )
            page = context.pages[0] if context.pages else context.new_page()
            page.goto(EOFFICE_NOTIF_URL, wait_until="networkidle", timeout=60000)
            time.sleep(2)

            if "/login" in page.url:
                context.close()
                return {
                    "session_expired": True,
                    "error": "Phiên đăng nhập E-Office đã hết hạn (chuyển hướng về /login). Vui lòng chạy lại --login.",
                    "crawled_at": now_vn,
                    "cutoff_at": cutoff_vn,
                    "hours": hours,
                    "user_name": user_name,
                    "sidebar_counts": {},
                    "items": [],
                    "total_in_table": 0,
                    "pdfs_processed": 0,
                    "pdfs_deleted": 0,
                }

            page.wait_for_selector('[role="treegrid"]', timeout=30000)
            time.sleep(1.5)

            # Đọc tổng số công việc và badge sidebar
            meta_info = page.evaluate(
                """() => {
                    const text = document.body.innerText || '';
                    const totalMatch = text.match(/Số công việc\\s*:\\s*(\\d+)/);
                    const badges = {};
                    for (const label of ['Chủ trì', 'Phối hợp', 'Thông báo', 'DS Phiếu yêu cầu']) {
                        const re = new RegExp(label + '\\\\s*\\\\((\\\\d+)\\\\)');
                        const m = text.match(re);
                        if (m) badges[label] = m[1];
                    }
                    return {
                        total: totalMatch ? parseInt(totalMatch[1], 10) : 0,
                        badges
                    };
                }"""
            )
            total_in_table = int(meta_info.get("total", 0))
            sidebar_counts = meta_info.get("badges", {})

            # Quét từng trang (dừng ngay khi gặp dòng cũ hơn cutoff_vn)
            max_pages = max(5, min(40, int(hours / 12) + 5))
            collected_rows: List[Tuple[int, EOfficeNotification]] = []

            for page_num in range(1, max_pages + 1):
                rows_raw = page.evaluate(
                    """() => {
                        const rows = Array.from(document.querySelectorAll('[role="treegrid"] [role="row"][row-id]'));
                        return rows.map((row) => {
                            const rowId = row.getAttribute('row-id') || '';
                            const getCol = (cid) => {
                                const cell = row.querySelector(`[role="gridcell"][col-id="${cid}"]`);
                                return cell ? (cell.innerText || '').trim() : '';
                            };
                            return {
                                row_id: rowId,
                                col3: getCol('3'),
                                col4: getCol('4'),
                                col5: getCol('5'),
                                col6: getCol('6'),
                                col7: getCol('7'),
                            };
                        });
                    }"""
                )

                reached_older = False
                for r in rows_raw:
                    col7 = r.get("col7", "")
                    ts_dt = parse_eoffice_timestamp(col7)
                    if ts_dt is None:
                        continue
                    if ts_dt < cutoff_vn:
                        reached_older = True
                        continue

                    # Parse sender & message from col4
                    col4_lines = [ln.strip() for ln in r.get("col4", "").splitlines() if ln.strip()]
                    sender = ""
                    msg_lines: List[str] = []
                    for ln in col4_lines:
                        if ln.lower().startswith("người gửi:"):
                            sender = ln.split(":", 1)[1].strip()
                        elif ln.lower().startswith("thông điệp:"):
                            msg_lines.append(ln.split(":", 1)[1].strip())
                        elif not sender:
                            sender = ln

                    # Parse subject & interactions from col6
                    col6_lines = [ln.strip() for ln in r.get("col6", "").splitlines() if ln.strip()]
                    interactions = ""
                    category_tag = ""
                    subject_parts: List[str] = []
                    for ln in col6_lines:
                        if re.match(r"^\[\d+\s+tương tác\]$", ln):
                            interactions = ln
                        elif ln in ("Công việc",) or "· Đi" in ln or "· Đến" in ln:
                            category_tag = ln
                        else:
                            subject_parts.append(ln)
                    subject = " ".join(subject_parts).strip() or r.get("col6", "").strip()

                    # Parse status from col7
                    status_lines = [ln.strip() for ln in col7.splitlines() if ln.strip()]
                    status = status_lines[-1] if len(status_lines) > 1 else ""
                    ts_raw = status_lines[0] if status_lines else col7

                    notif = EOfficeNotification(
                        row_id=str(r.get("row_id", "")),
                        subject=subject,
                        sender=sender or "Không rõ",
                        timestamp_raw=ts_raw,
                        timestamp_dt=ts_dt,
                        status=status,
                        doc_number=r.get("col3", "").strip(),
                        category_tag=category_tag,
                        message=" ".join(msg_lines).strip(),
                        recipients=r.get("col5", "").strip(),
                        interactions=interactions,
                    )
                    notif.group_key = categorize_notification(notif)
                    collected_rows.append((page_num, notif))

                if reached_older or not rows_raw:
                    break

                # Chuyển sang trang tiếp theo nếu tất cả dòng trang hiện tại vẫn nằm trong khung 24h
                next_btn = page.locator("li.ant-pagination-next:not(.ant-pagination-disabled) button")
                if next_btn.count() > 0:
                    next_btn.first.click()
                    time.sleep(2)
                else:
                    break

            # Mở chi tiết từng thông báo trong khung thời gian để lấy link & tải tạm PDF phân tích rồi xóa
            pdfs_processed = 0
            pdfs_deleted = 0

            # Nhóm theo page_num để mở trực tiếp
            for idx, (target_page, notif) in enumerate(collected_rows):
                try:
                    # Quay lại trang danh sách đúng page_num
                    if "/app/job/notification" not in page.url:
                        page.goto(EOFFICE_NOTIF_URL, wait_until="networkidle", timeout=45000)
                        page.wait_for_selector('[role="treegrid"]', timeout=20000)
                        time.sleep(1)

                    if target_page > 1:
                        pg_btn = page.locator(f'li.ant-pagination-item[title="{target_page}"]')
                        if pg_btn.count() > 0:
                            pg_btn.first.click()
                            time.sleep(1.5)

                    # Click vào ô Trích yếu của row_id tương ứng
                    row_cell = page.locator(
                        f'[role="treegrid"] [role="row"][row-id="{notif.row_id}"] [role="gridcell"][col-id="6"]'
                    )
                    if row_cell.count() == 0:
                        all_items.append(notif)
                        continue

                    row_cell.first.scroll_into_view_if_needed()
                    clickable = row_cell.first.locator(".cursor-pointer, span, div").first
                    clickable.click()
                    page.wait_for_url("**/app/view-document**", timeout=20000)
                    time.sleep(1.5)

                    notif.detail_url = page.url

                    # Lấy Ngày ban hành (row-4) & Trích yếu đầy đủ (row-0)
                    detail_meta = page.evaluate(
                        """() => {
                            const getRowText = (key) => {
                                const tr = document.querySelector(`tr[data-row-key="${key}"]`);
                                if (!tr) return '';
                                const tds = tr.querySelectorAll('td');
                                return tds.length > 1 ? (tds[1].innerText || '').trim() : (tr.innerText || '').trim();
                            };
                            return {
                                full_subject: getRowText('row-0'),
                                issued_date: getRowText('row-4'),
                            };
                        }"""
                    )
                    if detail_meta.get("issued_date"):
                        notif.issued_date = detail_meta["issued_date"]

                    # Bóc tách lịch sử xử lý / luồng tương tác trên trang chi tiết
                    notif.history_events = extract_document_history(page)

                    # Quét File VB (row-1), File đính kèm (row-2) và Dự thảo văn bản (row-3) để tải tạm PDF gốc
                    for row_key, default_section in (
                        ("row-1", "File VB"),
                        ("row-2", "File đính kèm"),
                        ("row-3", "Dự thảo văn bản"),
                    ):
                        section_tr = page.locator(f'tr[data-row-key="{row_key}"]')
                        if section_tr.count() == 0:
                            continue
                        label_td = section_tr.locator("td").first
                        section_label = (label_td.inner_text() or "").strip() if label_td.count() > 0 else default_section
                        if not any(k in section_label.lower() for k in ("file", "dự thảo", "đính kèm", "vb")):
                            continue

                        file_entries = section_tr.locator("div.flex.w-full.flex-wrap.items-center.gap-x-2")
                        entry_count = file_entries.count()
                        for f_idx in range(entry_count):
                            entry = file_entries.nth(f_idx)
                            entry_text = (entry.inner_text() or "").strip()
                            # Gộp xuống dòng vì E-Office tách tên file thành <div>4866.KH.</div><span>pdf</span>
                            flat_text = re.sub(r"\s*\n\s*", "", entry_text)
                            if ".pdf" not in flat_text.lower():
                                continue

                            # Trích tên file & người tải lên
                            name_match = re.search(r"(?:^\d+\.)?([^(\n]+?\.pdf)", flat_text, re.IGNORECASE)
                            filename = name_match.group(1).strip() if name_match else f"attachment_{idx}_{f_idx}.pdf"
                            by_match = re.search(r"\(Bởi:\s*([^)]+)\)", entry_text)
                            uploaded_by = by_match.group(1).strip() if by_match else ""

                            tai_ve = entry.locator("span.text-blue-500 span.hover\\:underline", has_text="Tải về")
                            if tai_ve.count() == 0:
                                tai_ve = entry.get_by_text("Tải về", exact=True)
                            if tai_ve.count() == 0:
                                continue

                            temp_file = temp_pdf_root / f"{uuid.uuid4().hex}_{re.sub(r'[^A-Za-z0-9._-]', '_', filename)}"
                            try:
                                with page.expect_download(timeout=30000) as dl_info:
                                    tai_ve.first.click()
                                download = dl_info.value
                                download.save_as(str(temp_file))

                                pdf_sum = process_temp_pdf_and_delete(
                                    pdf_path=temp_file,
                                    filename=filename,
                                    section=section_label,
                                    uploaded_by=uploaded_by,
                                    subject=notif.subject,
                                    use_local_ai=use_local_ai,
                                )
                                notif.pdfs.append(pdf_sum)
                                pdfs_processed += 1
                                if pdf_sum.temp_deleted:
                                    pdfs_deleted += 1
                            except Exception as dl_err:
                                # Đảm bảo xóa nếu file tạm đã tạo dở
                                if temp_file.exists():
                                    try:
                                        temp_file.unlink()
                                    except OSError:
                                        pass
                                notif.pdfs.append(
                                    PdfAttachmentSummary(
                                        filename=filename,
                                        section=section_label,
                                        uploaded_by=uploaded_by,
                                        summary=f"Lỗi tải tạm PDF: {dl_err}",
                                        summary_source="error",
                                        temp_deleted=not temp_file.exists(),
                                        error=str(dl_err),
                                    )
                                )
                except Exception as item_err:
                    print(f"[WARN] Không mở được chi tiết dòng {notif.row_id}: {item_err}")

                all_items.append(notif)

            context.close()
    finally:
        # Đảm bảo XÓA SẠCH thư mục tạm chứa PDF sau khi hoàn tất
        shutil.rmtree(temp_pdf_root, ignore_errors=True)

    return {
        "session_expired": False,
        "error": None,
        "crawled_at": now_vn,
        "cutoff_at": cutoff_vn,
        "hours": hours,
        "user_name": user_name,
        "sidebar_counts": sidebar_counts,
        "items": all_items,
        "total_in_table": total_in_table,
        "pdfs_processed": pdfs_processed,
        "pdfs_deleted": pdfs_deleted,
    }


EOFFICE_ALL_FOLDERS: Tuple[Tuple[str, str, str], ...] = (
    ("Chủ trì", f"{EOFFICE_BASE_URL}/app/job/preside", "job"),
    ("Phối hợp", f"{EOFFICE_BASE_URL}/app/job/coop", "job"),
    ("Thông báo", f"{EOFFICE_BASE_URL}/app/job/notification", "job"),
    ("DS công việc đã tạo", f"{EOFFICE_BASE_URL}/app/job-created", "job_created"),
    ("Văn bản đi", f"{EOFFICE_BASE_URL}/app/outgoing-document", "outgoing"),
    ("Văn bản cá nhân", f"{EOFFICE_BASE_URL}/app/personal-document", "personal"),
)


def crawl_eoffice_all_folders(
    session_dir: Path,
    staff_list: List[Dict[str, Any]],
    hours: float = 720.0,
    now: Optional[datetime] = None,
    headless: bool = True,
) -> Dict[str, Any]:
    """
    Cào toàn bộ 6 thư mục chính trên E-Office trong khung `hours` giờ gần nhất
    và lọc các phiếu/văn bản liên quan đến CECICS hoặc 18 nhân sự cơ hữu CECICS.
    """
    from playwright.sync_api import sync_playwright  # type: ignore

    now_vn = now or datetime.now(VN_TZ)
    cutoff_vn = now_vn - timedelta(hours=hours)

    if not session_dir.exists():
        return {
            "session_expired": True,
            "error": "Chưa có phiên đăng nhập E-Office. Vui lòng chạy: python scripts/eoffice_daily_report.py --login",
            "crawled_at": now_vn,
            "cutoff_at": cutoff_vn,
            "hours": hours,
            "user_name": "Trung tâm Cecics",
            "sidebar_counts": {},
            "items": [],
            "total_in_table": 0,
            "pdfs_processed": 0,
            "pdfs_deleted": 0,
            "folder_stats": {},
        }

    all_items: List[EOfficeNotification] = []
    folder_stats: Dict[str, Dict[str, int]] = {}
    max_pages = max(5, min(40, int(hours / 12) + 5))

    with sync_playwright() as p:
        context = p.chromium.launch_persistent_context(
            user_data_dir=str(session_dir),
            headless=headless,
            viewport={"width": 1440, "height": 900},
            accept_downloads=True,
        )
        page = context.pages[0] if context.pages else context.new_page()

        for folder_label, folder_url, kind in EOFFICE_ALL_FOLDERS:
            scanned_in_window = 0
            matched_rows: List[Tuple[int, EOfficeNotification]] = []
            try:
                page.goto(folder_url, wait_until="domcontentloaded", timeout=60000)
                time.sleep(2.5)
                if "/login" in (page.url or ""):
                    context.close()
                    return {
                        "session_expired": True,
                        "error": "Phiên đăng nhập E-Office đã hết hạn (chuyển hướng về /login).",
                        "crawled_at": now_vn,
                        "cutoff_at": cutoff_vn,
                        "hours": hours,
                        "user_name": "Trung tâm Cecics",
                        "sidebar_counts": {},
                        "items": [],
                        "total_in_table": 0,
                        "pdfs_processed": 0,
                        "pdfs_deleted": 0,
                        "folder_stats": folder_stats,
                    }

                try:
                    page.wait_for_selector('[role="treegrid"]', timeout=15000)
                    time.sleep(1.5)
                except Exception:
                    print(f"[FOLDER] {folder_label}: không có bảng dữ liệu, bỏ qua.", flush=True)
                    folder_stats[folder_label] = {"in_window": 0, "matched": 0}
                    continue

                for page_num in range(1, max_pages + 1):
                    rows_raw = page.evaluate(
                        """() => {
                            const rows = Array.from(document.querySelectorAll('[role="treegrid"] [role="row"][row-id]'));
                            return rows.map((row) => {
                                const cells = {};
                                for (const c of row.querySelectorAll('[role="gridcell"]')) {
                                    const cid = c.getAttribute('col-id') || '';
                                    if (cid) cells[cid] = (c.innerText || '').trim();
                                }
                                return { row_id: row.getAttribute('row-id') || '', cells };
                            });
                        }"""
                    )

                    if not rows_raw:
                        break

                    reached_older = False
                    valid_ts_on_page = 0

                    for r in rows_raw:
                        c = r.get("cells") or {}
                        row_id = str(r.get("row_id", ""))
                        notif: Optional[EOfficeNotification] = None

                        if kind == "job":
                            col7 = c.get("7", "")
                            ts_dt = parse_eoffice_date_or_timestamp(col7)
                            if ts_dt is None:
                                continue
                            valid_ts_on_page += 1
                            if ts_dt < cutoff_vn:
                                reached_older = True
                                continue
                            scanned_in_window += 1

                            col4_lines = [ln.strip() for ln in c.get("4", "").splitlines() if ln.strip()]
                            sender = ""
                            msg_lines: List[str] = []
                            for ln in col4_lines:
                                if ln.lower().startswith("người gửi:"):
                                    sender = ln.split(":", 1)[1].strip()
                                elif ln.lower().startswith("thông điệp:"):
                                    msg_lines.append(ln.split(":", 1)[1].strip())
                                elif not sender:
                                    sender = ln

                            col6_lines = [ln.strip() for ln in c.get("6", "").splitlines() if ln.strip()]
                            interactions = ""
                            subject_parts: List[str] = []
                            for ln in col6_lines:
                                if re.match(r"^\[\d+\s+tương tác\]$", ln):
                                    interactions = ln
                                elif ln in ("Công việc",) or "· Đi" in ln or "· Đến" in ln:
                                    continue
                                else:
                                    subject_parts.append(ln)
                            subject = " ".join(subject_parts).strip() or c.get("6", "").strip()
                            status_lines = [ln.strip() for ln in col7.splitlines() if ln.strip()]
                            status = status_lines[-1] if len(status_lines) > 1 else ""
                            ts_raw = status_lines[0] if status_lines else col7

                            notif = EOfficeNotification(
                                row_id=row_id,
                                subject=subject,
                                sender=sender or "Không rõ",
                                timestamp_raw=ts_raw,
                                timestamp_dt=ts_dt,
                                status=status,
                                doc_number=c.get("3", "").strip(),
                                category_tag=folder_label,
                                message=" ".join(msg_lines).strip(),
                                recipients=c.get("5", "").strip(),
                                interactions=interactions,
                            )

                        elif kind == "job_created":
                            raw_date = c.get("3", "") or c.get("2", "")
                            ts_dt = parse_eoffice_date_or_timestamp(raw_date)
                            if ts_dt is None:
                                continue
                            valid_ts_on_page += 1
                            if ts_dt < cutoff_vn:
                                reached_older = True
                                continue
                            scanned_in_window += 1
                            subj = re.sub(r"^Công việc\s*", "", c.get("1", "").strip())
                            notif = EOfficeNotification(
                                row_id=row_id,
                                subject=subj or c.get("1", "").strip(),
                                sender="Trung tâm CECICS",
                                timestamp_raw=raw_date,
                                timestamp_dt=ts_dt,
                                status=c.get("4", "").strip(),
                                doc_number="",
                                category_tag=folder_label,
                                message=f"[{folder_label}] Trạng thái: {c.get('4', '').strip()}",
                            )

                        elif kind in ("outgoing", "personal"):
                            raw_date = c.get("2", "")
                            ts_dt = parse_eoffice_date_or_timestamp(raw_date)
                            if ts_dt is None:
                                continue
                            valid_ts_on_page += 1
                            if ts_dt < cutoff_vn:
                                reached_older = True
                                continue
                            scanned_in_window += 1
                            doc_num = c.get("1", "").strip()
                            subj_raw = c.get("3", "").strip()
                            subj = re.sub(
                                r"^(Phiếu trình|Kế hoạch|Thông báo|Công văn|Quyết định|Tờ trình|Báo cáo|Giấy mời)\s*",
                                lambda m: f"{m.group(1)} - ",
                                subj_raw,
                            )
                            signer = (c.get("4", "") if kind == "outgoing" else c.get("5", "")).strip()
                            recips = (c.get("5", "") if kind == "outgoing" else c.get("6", "")).strip()
                            status = (c.get("7", "") if kind == "outgoing" else c.get("8", "")).strip()
                            notif = EOfficeNotification(
                                row_id=row_id,
                                subject=subj or subj_raw,
                                sender=signer or "Trung tâm CECICS",
                                timestamp_raw=raw_date,
                                timestamp_dt=ts_dt,
                                status=status,
                                doc_number=doc_num,
                                category_tag=folder_label,
                                message=f"[{folder_label}] {status}".strip(),
                                recipients=recips,
                            )

                        if notif is None:
                            continue
                        is_rel, _ = match_cecics_relevance(notif, staff_list, folder_name=folder_label)
                        if is_rel:
                            notif.group_key = categorize_notification(notif)
                            matched_rows.append((page_num, notif))

                    if reached_older or valid_ts_on_page == 0:
                        break

                    next_btn = page.locator("li.ant-pagination-next:not(.ant-pagination-disabled) button")
                    if next_btn.count() > 0:
                        next_btn.first.click()
                        time.sleep(1.8)
                    else:
                        break

                # Mở trang chi tiết cho các mục thuộc nhóm Công việc để lấy detail_url & lịch sử xử lý
                if kind == "job" and matched_rows:
                    for target_page, notif in matched_rows:
                        try:
                            if folder_url not in (page.url or ""):
                                page.goto(folder_url, wait_until="domcontentloaded", timeout=45000)
                                page.wait_for_selector('[role="treegrid"]', timeout=15000)
                                time.sleep(1.0)
                            if target_page > 1:
                                pg_btn = page.locator(f'li.ant-pagination-item[title="{target_page}"]')
                                if pg_btn.count() > 0:
                                    pg_btn.first.click()
                                    time.sleep(1.2)
                            row_cell = page.locator(
                                f'[role="treegrid"] [role="row"][row-id="{notif.row_id}"] [role="gridcell"][col-id="6"]'
                            )
                            if row_cell.count() > 0:
                                row_cell.first.scroll_into_view_if_needed()
                                row_cell.first.locator(".cursor-pointer, span, div").first.click()
                                page.wait_for_url("**/app/view-document**", timeout=15000)
                                time.sleep(1.2)
                                notif.detail_url = page.url
                                notif.history_events = extract_document_history(page)
                        except Exception:
                            pass
                        all_items.append(notif)
                else:
                    for _, notif in matched_rows:
                        all_items.append(notif)

                folder_stats[folder_label] = {
                    "in_window": scanned_in_window,
                    "matched": len(matched_rows),
                }
                print(
                    f"[FOLDER] {folder_label}: {len(matched_rows)} mục liên quan CECICS / {scanned_in_window} mục trong {int(hours/24)} ngày",
                    flush=True,
                )
            except Exception as ferr:
                print(f"[WARN][FOLDER] Lỗi quét {folder_label}: {ferr}", flush=True)
                folder_stats[folder_label] = {"in_window": scanned_in_window, "matched": len(matched_rows)}

        context.close()

    return {
        "session_expired": False,
        "error": None,
        "crawled_at": now_vn,
        "cutoff_at": cutoff_vn,
        "hours": hours,
        "user_name": "Trung tâm Cecics",
        "sidebar_counts": {},
        "items": all_items,
        "total_in_table": len(all_items),
        "pdfs_processed": 0,
        "pdfs_deleted": 0,
        "folder_stats": folder_stats,
    }


def build_daily_html_report(report_data: Dict[str, Any]) -> Tuple[str, str]:
    """
    Tạo báo cáo HTML hàng ngày (tương thích Gmail Desktop/Mobile và trình duyệt).
    Trả về: (subject_email, html_content).
    """
    crawled_at: datetime = report_data["crawled_at"]
    cutoff_at: datetime = report_data["cutoff_at"]
    hours: float = report_data.get("hours", 24.0)
    items: List[EOfficeNotification] = report_data.get("items", [])
    sidebar_counts: Dict[str, str] = report_data.get("sidebar_counts", {})
    session_expired: bool = bool(report_data.get("session_expired", False))
    error_msg: Optional[str] = report_data.get("error")
    pdfs_processed: int = int(report_data.get("pdfs_processed", 0))
    pdfs_deleted: int = int(report_data.get("pdfs_deleted", 0))

    date_str = format_vn_date(crawled_at)
    crawled_str = format_vn_datetime(crawled_at, include_seconds=True)
    window_str = f"{format_vn_datetime(cutoff_at, include_seconds=False)} → {format_vn_datetime(crawled_at, include_seconds=False)}"

    if session_expired:
        email_subject = f"[CECICS E-Office] ⚠️ Cần đăng nhập lại phiên E-Office ({date_str})"
    else:
        email_subject = f"[CECICS E-Office] Báo cáo thông báo hàng ngày {date_str} ({len(items)} mục / {int(hours)}h)"

    # Nhóm các thông báo
    grouped: Dict[str, List[EOfficeNotification]] = {k: [] for k, _, _, _ in GROUP_META}
    for it in items:
        key = it.group_key if it.group_key in grouped else "cong_viec_khac"
        grouped[key].append(it)

    active_groups = sum(1 for v in grouped.values() if v)
    unread_count = sum(1 for it in items if "chưa xem" in (it.status or "").lower())

    # Dựng các khối nhóm
    sections_html: List[str] = []
    if session_expired:
        sections_html.append(
            f"""
            <div style="background:#fef2f2;border:1px solid #fecaca;border-left:4px solid #dc2626;border-radius:8px;padding:16px 18px;margin-bottom:18px;">
              <div style="font-size:15px;font-weight:700;color:#991b1b;margin-bottom:6px;">⚠️ Phiên đăng nhập E-Office đã hết hạn hoặc chưa được lưu</div>
              <div style="font-size:13px;color:#7f1d1d;line-height:1.55;">
                {html.escape(error_msg or 'Hệ thống bị chuyển hướng về trang đăng nhập E-Office.')}<br/>
                Vui lòng chạy lệnh sau trên máy để gia hạn phiên đăng nhập:<br/>
                <code style="display:inline-block;margin-top:6px;background:#fee2e2;padding:4px 8px;border-radius:4px;font-family:Consolas,monospace;font-size:12px;">python scripts/eoffice_daily_report.py --login</code>
              </div>
            </div>
            """
        )
    elif not items:
        sections_html.append(
            f"""
            <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:24px 20px;text-align:center;margin-bottom:18px;">
              <div style="font-size:15px;font-weight:700;color:#0f172a;margin-bottom:6px;">Không có thông báo mới trong {int(hours)} giờ qua</div>
              <div style="font-size:13px;color:#475569;line-height:1.5;">
                Hệ thống đã kiểm tra thành công <strong>https://e-office.pnt.edu.vn/app/job/notification</strong> trong khung giờ <strong>{html.escape(window_str)}</strong> và ghi nhận <strong>0 thông báo mới</strong>.
              </div>
            </div>
            """
        )
    else:
        for g_key, g_title, g_color, g_bg in GROUP_META:
            g_items = grouped.get(g_key, [])
            if not g_items:
                continue

            cards_html: List[str] = []
            for it in g_items:
                ts_display = (
                    format_vn_datetime(it.timestamp_dt, include_seconds=False)
                    if it.timestamp_dt
                    else it.timestamp_raw
                )
                status_low = (it.status or "").lower()
                if "chưa xem" in status_low:
                    st_bg, st_color = "#fef3c7", "#92400e"
                elif "kết thúc" in status_low:
                    st_bg, st_color = "#e2e8f0", "#334155"
                else:
                    st_bg, st_color = "#dcfce7", "#166534"

                doc_badge = (
                    f'<span style="display:inline-block;background:#e0e7ff;color:#3730a3;font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;margin-right:6px;">{html.escape(it.doc_number)}</span>'
                    if it.doc_number
                    else ""
                )
                status_badge = (
                    f'<span style="display:inline-block;background:{st_bg};color:{st_color};font-size:11px;font-weight:600;padding:2px 8px;border-radius:999px;">{html.escape(it.status or "Đã ghi nhận")}</span>'
                )
                msg_block = (
                    f'<div style="margin-top:6px;font-size:12.5px;color:#475569;background:#f8fafc;border-left:3px solid #cbd5e1;padding:6px 10px;border-radius:4px;"><strong>Thông điệp:</strong> {html.escape(it.message)}</div>'
                    if it.message
                    else ""
                )
                link_btn = (
                    f'<a href="{html.escape(it.detail_url)}" target="_blank" style="display:inline-block;margin-top:8px;font-size:12px;font-weight:600;color:#1d4ed8;text-decoration:none;">Mở chi tiết trên E-Office →</a>'
                    if it.detail_url
                    else ""
                )

                pdfs_html = ""
                if it.pdfs:
                    pdf_blocks: List[str] = []
                    for pdf in it.pdfs:
                        sum_lines = "<br/>".join(
                            html.escape(ln) for ln in (pdf.summary or "").splitlines() if ln.strip()
                        )
                        src_label = (
                            "AI Nội bộ (Gemma 4)"
                            if pdf.summary_source == "tier1_gemma4"
                            else ("PDF Scan" if pdf.summary_source == "scanned_notice" else "Trích xuất tự động")
                        )
                        del_badge = (
                            '<span style="color:#15803d;font-weight:600;">✓ Đã xóa file tạm</span>'
                            if pdf.temp_deleted
                            else '<span style="color:#b91c1c;font-weight:600;">⚠ Chưa xác nhận xóa</span>'
                        )
                        pdf_blocks.append(
                            f"""
                            <div style="margin-top:8px;padding:10px 12px;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;">
                              <div style="font-size:12.5px;font-weight:700;color:#92400e;">
                                📄 {html.escape(pdf.filename)}
                                <span style="font-weight:400;color:#78350f;">({html.escape(pdf.section)} · {pdf.page_count} trang)</span>
                              </div>
                              <div style="font-size:12.5px;color:#1e293b;line-height:1.55;margin-top:5px;">{sum_lines}</div>
                              <div style="font-size:11px;color:#64748b;margin-top:6px;">Nguồn phân tích: {src_label} · {del_badge}</div>
                            </div>
                            """
                        )
                    pdfs_html = "".join(pdf_blocks)

                cards_html.append(
                    f"""
                    <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;padding:13px 15px;margin-bottom:10px;">
                      <div style="margin-bottom:5px;">{doc_badge}{status_badge}</div>
                      <div style="font-size:14px;font-weight:700;color:#0f172a;line-height:1.45;">{html.escape(it.subject)}</div>
                      <div style="font-size:12px;color:#64748b;margin-top:5px;">
                        <strong>Người gửi:</strong> {html.escape(it.sender)} &nbsp;|&nbsp;
                        <strong>Thời gian:</strong> {html.escape(ts_display)}
                        {f' &nbsp;|&nbsp; <strong>Tương tác:</strong> {html.escape(it.interactions)}' if it.interactions else ''}
                      </div>
                      {msg_block}
                      {pdfs_html}
                      {link_btn}
                    </div>
                    """
                )

            sections_html.append(
                f"""
                <div style="margin-bottom:20px;">
                  <div style="background:{g_bg};border-left:4px solid {g_color};padding:9px 14px;border-radius:6px;margin-bottom:10px;">
                    <span style="font-size:14px;font-weight:700;color:{g_color};">{html.escape(g_title)}</span>
                    <span style="float:right;font-size:12px;font-weight:700;color:{g_color};">{len(g_items)} mục</span>
                  </div>
                  {"".join(cards_html)}
                </div>
                """
            )

    sidebar_pills = ""
    if sidebar_counts:
        pills = [
            f'<span style="display:inline-block;background:#f1f5f9;color:#334155;font-size:12px;padding:4px 10px;border-radius:999px;margin:2px 4px 2px 0;">{html.escape(k)}: <strong>{html.escape(str(v))}</strong></span>'
            for k, v in sidebar_counts.items()
        ]
        sidebar_pills = f'<div style="margin-top:10px;">{"".join(pills)}</div>'

    html_doc = f"""<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{html.escape(email_subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f1f5f9;padding:20px 10px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:760px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
          <!-- Header -->
          <tr>
            <td style="background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%);padding:22px 24px;color:#ffffff;">
              <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#93c5fd;font-weight:700;">
                TRUNG TÂM CECICS · ĐẠI HỌC Y KHOA PHẠM NGỌC THẠCH
              </div>
              <h1 style="margin:6px 0 6px 0;font-size:20px;line-height:1.3;font-weight:800;color:#ffffff;">
                Báo cáo Thông báo E-Office Hàng ngày ({html.escape(date_str)})
              </h1>
              <div style="font-size:12.5px;color:#cbd5e1;line-height:1.5;">
                Khung thời gian lọc ({int(hours)}h): <strong>{html.escape(window_str)}</strong><br/>
                Thời điểm tổng hợp: <strong>{html.escape(crawled_str)}</strong> (GMT+7)
              </div>
            </td>
          </tr>

          <!-- KPI Summary -->
          <tr>
            <td style="padding:16px 24px 8px 24px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td width="25%" style="padding:4px;">
                    <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;padding:10px;text-align:center;">
                      <div style="font-size:20px;font-weight:800;color:#1d4ed8;">{len(items)}</div>
                      <div style="font-size:11px;color:#1e40af;margin-top:2px;">Thông báo {int(hours)}h</div>
                    </div>
                  </td>
                  <td width="25%" style="padding:4px;">
                    <div style="background:#f5f3ff;border:1px solid #ddd6fe;border-radius:8px;padding:10px;text-align:center;">
                      <div style="font-size:20px;font-weight:800;color:#6d28d9;">{active_groups}</div>
                      <div style="font-size:11px;color:#5b21b6;margin-top:2px;">Nhóm nghiệp vụ</div>
                    </div>
                  </td>
                  <td width="25%" style="padding:4px;">
                    <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:10px;text-align:center;">
                      <div style="font-size:20px;font-weight:800;color:#b45309;">{pdfs_processed}</div>
                      <div style="font-size:11px;color:#92400e;margin-top:2px;">PDF đã tóm tắt</div>
                    </div>
                  </td>
                  <td width="25%" style="padding:4px;">
                    <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:10px;text-align:center;">
                      <div style="font-size:20px;font-weight:800;color:#dc2626;">{unread_count}</div>
                      <div style="font-size:11px;color:#991b1b;margin-top:2px;">Chưa xem</div>
                    </div>
                  </td>
                </tr>
              </table>
              {sidebar_pills}
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td style="padding:12px 24px 16px 24px;">
              {"".join(sections_html)}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:14px 24px;font-size:11.5px;color:#64748b;line-height:1.55;">
              <div>Nguồn dữ liệu: <a href="{EOFFICE_NOTIF_URL}" style="color:#1d4ed8;text-decoration:none;">{EOFFICE_NOTIF_URL}</a> (Tài khoản: cecics@pnt.edu.vn)</div>
              <div>Tệp PDF tạm đã xử lý &amp; xóa sạch: <strong>{pdfs_deleted}/{pdfs_processed}</strong> · Phân tích nội dung: AI nội bộ Tầng 1 (0đ).</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""

    return email_subject, html_doc


def _extract_imap_mailbox_name(list_line: bytes) -> Optional[str]:
    """Tách tên thư mục từ dòng phản hồi IMAP LIST."""
    text = list_line.decode("utf-8", errors="replace").strip()
    # Dạng: (\HasNoChildren \Sent) "/" "[Gmail]/Sent Mail" hoặc "[Gmail]/Th&AbA- &AREA4w- g&Hu0-i"
    m = re.search(r'\)\s+"[^"]+"\s+(".*"|\S+)$', text)
    if not m:
        return None
    return m.group(1)


def find_gmail_special_folders(imap_conn: imaplib.IMAP4_SSL) -> Tuple[Optional[str], Optional[str]]:
    """Tìm chính xác tên thư mục \\Sent và \\Trash trên Gmail IMAP (hỗ trợ cả tiếng Anh và tiếng Việt)."""
    status, data = imap_conn.list()
    if status != "OK" or not data:
        return None, None

    sent_folder: Optional[str] = None
    trash_folder: Optional[str] = None
    for raw_line in data:
        if not isinstance(raw_line, bytes):
            continue
        decoded = raw_line.decode("utf-8", errors="replace")
        folder_name = _extract_imap_mailbox_name(raw_line)
        if not folder_name:
            continue
        if "\\Sent" in decoded and not sent_folder:
            sent_folder = folder_name
        if "\\Trash" in decoded and not trash_folder:
            trash_folder = folder_name
    return sent_folder, trash_folder


def _imap_search_by_message_id(imap_conn: imaplib.IMAP4_SSL, message_id: str) -> List[bytes]:
    clean_id = message_id.strip()
    typ, data = imap_conn.uid("SEARCH", None, "HEADER", "Message-ID", f'"{clean_id}"')
    if typ != "OK" or not data or not data[0]:
        return []
    return [uid for uid in data[0].split() if uid]


def purge_sent_and_trash_email(
    user: str,
    password: str,
    message_id: str,
    max_wait_sec: int = 20,
) -> Dict[str, Any]:
    """
    Xóa bản sao email vừa gửi khỏi cả thư mục Đã gửi (Sent) VÀ xóa vĩnh viễn khỏi Thùng rác (Trash) trên Gmail IMAP.
    """
    result = {
        "sent_folder": None,
        "trash_folder": None,
        "deleted_from_sent": 0,
        "purged_from_trash": 0,
        "verified_clean": False,
    }

    imap = imaplib.IMAP4_SSL("imap.gmail.com", 993)
    try:
        imap.login(user, password)
        sent_folder, trash_folder = find_gmail_special_folders(imap)
        result["sent_folder"] = sent_folder
        result["trash_folder"] = trash_folder

        if not sent_folder:
            raise RuntimeError("Không tìm thấy thư mục \\Sent trên Gmail IMAP.")

        # 1. Đợi Gmail lập chỉ mục thư vừa gửi trong \Sent rồi chuyển sang \Trash + xóa khỏi \Sent
        sent_uids: List[bytes] = []
        deadline = time.time() + max_wait_sec
        while time.time() < deadline:
            typ, _ = imap.select(sent_folder, readonly=False)
            if typ == "OK":
                sent_uids = _imap_search_by_message_id(imap, message_id)
                if sent_uids:
                    break
            time.sleep(2)

        for uid in sent_uids:
            if trash_folder:
                imap.uid("COPY", uid, trash_folder)
            imap.uid("STORE", uid, "+FLAGS", r"(\Deleted)")
        if sent_uids:
            imap.expunge()
            result["deleted_from_sent"] = len(sent_uids)

        # 2. Vào \Trash xóa vĩnh viễn (\Deleted + EXPUNGE) để không còn dấu vết trong Thùng rác
        if trash_folder:
            time.sleep(1.5)
            typ, _ = imap.select(trash_folder, readonly=False)
            if typ == "OK":
                trash_uids = _imap_search_by_message_id(imap, message_id)
                for uid in trash_uids:
                    imap.uid("STORE", uid, "+FLAGS", r"(\Deleted)")
                if trash_uids:
                    imap.expunge()
                    result["purged_from_trash"] = len(trash_uids)

        # 3. Xác minh cả Sent và Trash đều còn 0 bản ghi khớp Message-ID
        sent_remaining = 0
        trash_remaining = 0
        if sent_folder and imap.select(sent_folder, readonly=True)[0] == "OK":
            sent_remaining = len(_imap_search_by_message_id(imap, message_id))
        if trash_folder and imap.select(trash_folder, readonly=True)[0] == "OK":
            trash_remaining = len(_imap_search_by_message_id(imap, message_id))

        result["verified_clean"] = (sent_remaining == 0 and trash_remaining == 0)
        return result
    finally:
        try:
            imap.logout()
        except Exception:
            pass


def send_email_and_purge(
    recipient: str,
    subject: str,
    html_body: str,
) -> Dict[str, Any]:
    """
    Gửi báo cáo HTML từ DUY NHẤT cecics@pnt.edu.vn ([P0-CECICS-EMAIL-SENDER-INVARIANT]),
    sau đó xóa vĩnh viễn bản sao trong cả Sent và Trash.
    """
    smtp_user = (os.environ.get("SMTP_USER") or "").strip()
    smtp_pass = re.sub(r"\s+", "", os.environ.get("SMTP_PASS") or "")

    if smtp_user.lower() != OFFICIAL_SENDER_EMAIL or not smtp_pass:
        raise RuntimeError(
            f"BLOCKED_MISSING_ENV: SMTP_USER phải là '{OFFICIAL_SENDER_EMAIL}' và cần có SMTP_PASS trong .env.local."
        )

    msg_id = f"<eoffice-daily-{int(time.time())}-{uuid.uuid4().hex[:10]}@pnt.edu.vn>"
    msg = MIMEMultipart("alternative")
    msg["From"] = f'"{Header(OFFICIAL_SENDER_NAME, "utf-8").encode()}" <{OFFICIAL_SENDER_EMAIL}>'
    msg["To"] = recipient
    msg["Subject"] = Header(subject, "utf-8")
    msg["Date"] = email.utils.formatdate(localtime=True)
    msg["Message-ID"] = msg_id
    msg.attach(MIMEText(html_body, "html", "utf-8"))

    with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=30) as server:
        server.login(smtp_user, smtp_pass)
        server.sendmail(OFFICIAL_SENDER_EMAIL, [recipient], msg.as_string())

    purge_res = purge_sent_and_trash_email(
        user=smtp_user,
        password=smtp_pass,
        message_id=msg_id,
    )
    return {
        "sent": True,
        "from": OFFICIAL_SENDER_EMAIL,
        "to": recipient,
        "message_id": msg_id,
        "purge": purge_res,
    }


def parse_cli_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="CECICS E-Office Daily Notification HTML Report")
    parser.add_argument("--login", action="store_true", help="Mở trình duyệt đăng nhập E-Office để lưu phiên")
    parser.add_argument("--hours", type=float, default=24.0, help="Khung thời gian lọc (mặc định: 24 giờ)")
    parser.add_argument("--to", type=str, default=DEFAULT_RECIPIENT_EMAIL, help="Email nhận báo cáo")
    parser.add_argument("--dry-run", action="store_true", help="Chỉ xuất HTML, không gửi email")
    parser.add_argument("--no-local-ai", action="store_true", help="Tắt Gemma 4 nội bộ, chỉ dùng tóm tắt rule-based")
    parser.add_argument("--headed", action="store_true", help="Chạy trình duyệt có giao diện thay vì headless")
    parser.add_argument("--output", type=str, default="", help="Đường dẫn file HTML đầu ra tùy chọn")
    parser.add_argument(
        "--skip-app-sync",
        action="store_true",
        help="Bỏ qua bước đồng bộ phiếu E-Office CECICS vào data/eoffice_proposals.json và API WebApp",
    )
    parser.add_argument(
        "--all-folders",
        action="store_true",
        help="Cào toàn bộ 6 thư mục E-Office (Chủ trì, Phối hợp, Thông báo, DS việc đã tạo, VB đi, VB cá nhân) và lọc mọi phiếu liên quan CECICS hoặc 18 nhân sự cơ hữu",
    )
    return parser.parse_args(argv)


def main(argv: Optional[List[str]] = None) -> int:
    load_env_local(REPO_ROOT)
    args = parse_cli_args(argv)
    session_dir = get_session_dir()

    if args.login:
        run_login_mode(session_dir)
        return 0

    now_vn = datetime.now(VN_TZ)
    mode_label = "TẤT CẢ THƯ MỤC (CECICS + 18 nhân sự cơ hữu)" if args.all_folders else "Thông báo"
    print(f"[{format_vn_datetime(now_vn)}] Bắt đầu cào E-Office [{mode_label}] (khung {args.hours}h)...")

    staff_list = load_cecics_official_staff(REPO_ROOT)
    if args.all_folders:
        report_data = crawl_eoffice_all_folders(
            session_dir=session_dir,
            staff_list=staff_list,
            hours=args.hours,
            now=now_vn,
            headless=not args.headed,
        )
    else:
        report_data = crawl_eoffice_notifications(
            session_dir=session_dir,
            hours=args.hours,
            now=now_vn,
            use_local_ai=not args.no_local_ai,
            headless=not args.headed,
        )

    subject, html_doc = build_daily_html_report(report_data)

    # Lưu file HTML báo cáo
    out_dir = REPO_ROOT / "public" / "reports"
    out_dir.mkdir(parents=True, exist_ok=True)
    date_slug = now_vn.strftime("%Y-%m-%d")
    out_path = Path(args.output) if args.output else (out_dir / f"eoffice_daily_{date_slug}.html")
    latest_path = out_dir / "eoffice_daily_latest.html"

    out_path.write_text(html_doc, encoding="utf-8")
    latest_path.write_text(html_doc, encoding="utf-8")
    print(
        f"[HTML] Đã xuất báo cáo: {out_path} "
        f"({len(report_data['items'])} thông báo, {report_data['pdfs_processed']} PDF đã tóm tắt & xóa {report_data['pdfs_deleted']}/{report_data['pdfs_processed']})"
    )

    if not args.skip_app_sync and not report_data.get("session_expired"):
        try:
            existing_proposals = load_existing_proposals_file(REPO_ROOT)
            merged_proposals = merge_notifications_to_proposals(
                items=report_data["items"],
                existing_proposals=existing_proposals,
                staff_list=staff_list,
                now_vn=now_vn,
                include_cecics_related=bool(args.all_folders),
            )
            sync_proposals_to_local_and_api(
                proposals=merged_proposals,
                repo_root=REPO_ROOT,
                dry_run=args.dry_run,
            )
        except Exception as sync_err:
            print(f"[WARN][APP-SYNC] Lỗi đồng bộ phiếu E-Office CECICS: {sync_err}")

    if args.dry_run:
        print("[DRY-RUN] Bỏ qua bước gửi email.")
        return 0

    send_res = send_email_and_purge(
        recipient=args.to,
        subject=subject,
        html_body=html_doc,
    )
    purge = send_res["purge"]
    print(
        f"[EMAIL] Đã gửi thành công tới {args.to} (Message-ID: {send_res['message_id']}) | "
        f"Xóa Sent: {purge['deleted_from_sent']} | Xóa vĩnh viễn Trash: {purge['purged_from_trash']} | "
        f"Sạch hoàn toàn: {purge['verified_clean']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
