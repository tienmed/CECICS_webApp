#!/usr/bin/env python3
"""
CECICS E-Office Outgoing Document Local Bridge (Draft-Only Push)
================================================================
Đọc hàng đợi văn bản đi từ CECICS WebApp (`data/eoffice_outbox.json`) và đẩy lên
trang Soạn thảo Văn bản đi của E-Office PNT:
  https://e-office.pnt.edu.vn/app/outgoing-composed-document

NGUYÊN TẮC AN TOÀN:
- Chỉ bấm nút "Lưu" (trạng thái Nháp / Draft), TUYỆT ĐỐI KHÔNG bấm "Phát hành".
- Sử dụng phiên đăng nhập bền vững tại `%LOCALAPPDATA%\\cecics-eoffice-session`
  (đăng nhập qua `scripts\\login_eoffice_session.bat`).
- Không log token/cookie nhạy cảm.
- Cập nhật kết quả thực tế (số ký hiệu, ID phản hồi, thời gian đẩy, lỗi nếu có)
  ngược lại vào `data/eoffice_outbox.json` theo cơ chế ghi nguyên tử (atomic).
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import parse_qs, urlparse
import urllib.request

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUTBOX_FILE = REPO_ROOT / "data" / "eoffice_outbox.json"
EOFFICE_OUTGOING_URL = "https://e-office.pnt.edu.vn/app/outgoing-composed-document"
VN_TZ = timezone(timedelta(hours=7))


def get_session_dir() -> Path:
    local_app_data = os.environ.get("LOCALAPPDATA")
    if local_app_data:
        return Path(local_app_data) / "cecics-eoffice-session"
    return Path.home() / ".cecics-eoffice-session"


def now_vn_iso() -> str:
    return datetime.now(VN_TZ).isoformat(timespec="seconds")


def extract_vbid_from_url(url: str) -> str:
    """Trích xuất mã vbId từ URL sau khi E-Office lưu nháp (?type=edit&vbId=...)."""
    try:
        parsed = urlparse(url or "")
        vals = parse_qs(parsed.query).get("vbId") or []
        return vals[0].strip() if vals else ""
    except Exception:
        return ""


def read_outbox(outbox_path: Path) -> List[Dict[str, Any]]:
    if not outbox_path.is_file():
        return []
    raw = outbox_path.read_text(encoding="utf-8")
    data = json.loads(raw)
    return data if isinstance(data, list) else []


def write_outbox_atomic(outbox_path: Path, items: List[Dict[str, Any]]) -> None:
    outbox_path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(
        prefix=".eoffice_outbox_", suffix=".tmp", dir=str(outbox_path.parent)
    )
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            json.dump(items, f, ensure_ascii=False, indent=2)
            f.write("\n")
        os.replace(tmp_name, outbox_path)
    finally:
        if os.path.exists(tmp_name):
            try:
                os.remove(tmp_name)
            except OSError:
                pass


def select_ant_option(page: Any, input_id: str, target_text: str, timeout_ms: int = 8000) -> str:
    """Chọn một mục trong Ant Design Select theo text khớp (exact hoặc chứa)."""
    target_clean = target_text.strip()
    target_lower = target_clean.lower()

    select_box = page.locator(f"#{input_id}").locator(
        "xpath=ancestor::div[contains(@class,'ant-select')][1]"
    )
    select_box.click(timeout=timeout_ms)
    time.sleep(0.7)

    # Tìm option trong dropdown đang mở
    matched = page.evaluate(
        """(targetLower) => {
            const dropdowns = Array.from(
                document.querySelectorAll('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
            );
            const active = dropdowns[dropdowns.length - 1];
            if (!active) return { found: false, options: [] };
            const opts = Array.from(active.querySelectorAll('.ant-select-item-option'));
            const texts = opts.map(o => (o.innerText || '').trim());
            let pick = opts.find(o => (o.innerText || '').trim().toLowerCase() === targetLower);
            if (!pick) {
                pick = opts.find(o => (o.innerText || '').trim().toLowerCase().includes(targetLower));
            }
            if (pick) {
                pick.click();
                return { found: true, chosen: (pick.innerText || '').trim(), options: texts };
            }
            return { found: false, options: texts };
        }""",
        target_lower,
    )

    if matched.get("found"):
        time.sleep(0.8)
        return str(matched.get("chosen") or target_clean)

    # Thử gõ lọc nếu là searchable select (như Loại văn bản nhiều mục)
    inp = page.locator(f"#{input_id}")
    try:
        inp.fill(target_clean, timeout=3000)
        time.sleep(0.7)
        matched2 = page.evaluate(
            """(targetLower) => {
                const dropdowns = Array.from(
                    document.querySelectorAll('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
                );
                const active = dropdowns[dropdowns.length - 1];
                if (!active) return { found: false, options: [] };
                const opts = Array.from(active.querySelectorAll('.ant-select-item-option'));
                const texts = opts.map(o => (o.innerText || '').trim());
                let pick = opts.find(o => (o.innerText || '').trim().toLowerCase() === targetLower)
                    || opts.find(o => (o.innerText || '').trim().toLowerCase().includes(targetLower));
                if (pick) {
                    pick.click();
                    return { found: true, chosen: (pick.innerText || '').trim(), options: texts };
                }
                return { found: false, options: texts };
            }""",
            target_lower,
        )
        if matched2.get("found"):
            time.sleep(0.8)
            return str(matched2.get("chosen") or target_clean)
    except Exception:
        pass

    page.keyboard.press("Escape")
    raise RuntimeError(
        f"Không tìm thấy tùy chọn '{target_clean}' trong #{input_id}. "
        f"Các mục hiện có: {matched.get('options', [])[:15]}"
    )


def push_single_item(
    item: Dict[str, Any],
    session_dir: Path,
    dry_run: bool = False,
    headless: bool = True,
) -> Dict[str, Any]:
    """Đẩy 1 phiếu từ hàng đợi lên E-Office (chỉ Lưu Nháp, tuyệt đối không Phát hành)."""
    from playwright.sync_api import sync_playwright  # type: ignore

    if not session_dir.exists():
        return {
            "ok": False,
            "error": (
                "Chưa có phiên đăng nhập E-Office. "
                "Vui lòng chạy scripts\\login_eoffice_session.bat để đăng nhập."
            ),
        }

    attachment_path = (item.get("attachment_path") or "").strip()
    if attachment_path and not Path(attachment_path).is_file():
        return {
            "ok": False,
            "error": f"Không tìm thấy tệp đính kèm: {attachment_path}",
        }

    save_api_events: List[Dict[str, Any]] = []
    listening_save = {"active": False}

    with sync_playwright() as p:
        context = p.chromium.launch_persistent_context(
            user_data_dir=str(session_dir),
            headless=headless,
            viewport={"width": 1440, "height": 900},
        )
        page = context.pages[0] if context.pages else context.new_page()

        def on_response(resp: Any) -> None:
            if not listening_save["active"]:
                return
            url = resp.url or ""
            if "eofficeapi.pnt.edu.vn/api/v1/" in url and resp.request.method in ("POST", "PUT"):
                body_preview: Any = None
                try:
                    body_preview = resp.json()
                except Exception:
                    try:
                        body_preview = (resp.text() or "")[:400]
                    except Exception:
                        body_preview = None
                save_api_events.append(
                    {
                        "method": resp.request.method,
                        "url": url,
                        "status": resp.status,
                        "body": body_preview,
                    }
                )

        page.on("response", on_response)

        try:
            page.goto(EOFFICE_OUTGOING_URL, wait_until="domcontentloaded", timeout=60000)
            try:
                page.wait_for_selector(
                    "#basic_TrichYeu, input[type='password']",
                    state="attached",
                    timeout=20000,
                )
            except Exception:
                pass
            time.sleep(1.5)

            if "/login" in (page.url or "") or (
                page.locator("input[type='password']").count() > 0
                and page.locator("#basic_TrichYeu").count() == 0
            ):
                return {
                    "ok": False,
                    "error": (
                        f"Phiên đăng nhập E-Office đã hết hạn (URL hiện tại: {page.url}). "
                        "Vui lòng chạy scripts\\login_eoffice_session.bat."
                    ),
                }

            if page.locator("#basic_TrichYeu").count() == 0:
                return {
                    "ok": False,
                    "error": f"Không tải được biểu mẫu văn bản đi tại {page.url}",
                }
            page.locator("#basic_TrichYeu").scroll_into_view_if_needed()

            # 1. Chọn Sổ văn bản*
            chosen_book = select_ant_option(page, "basic_SoVanBanId", item["book_name"])
            time.sleep(1.2)  # Chờ E-Office tự cấp số ký hiệu theo sổ

            # 2. Số / ký hiệu*
            custom_doc_num = (item.get("doc_number") or "").strip()
            if custom_doc_num:
                page.locator("#basic_SoKyHieu").fill(custom_doc_num)
            eo_doc_number = (page.locator("#basic_SoKyHieu").input_value() or "").strip()

            # 3. Chọn Loại vb*
            chosen_type = select_ant_option(page, "basic_LoaiVB", item["doc_type"])

            # 4. Điền Trích yếu*
            page.locator("#basic_TrichYeu").fill(item["title"].strip())

            # 5. Ngày ký (nếu truyền khác mặc định)
            sign_date = (item.get("sign_date") or "").strip()
            if sign_date:
                ngay_ky_el = page.locator("#basic_NgayKy")
                curr_date = (ngay_ky_el.input_value() or "").strip()
                if curr_date != sign_date:
                    ngay_ky_el.click()
                    ngay_ky_el.press("Control+a")
                    ngay_ky_el.type(sign_date)
                    ngay_ky_el.press("Enter")
                    time.sleep(0.3)

            # 6. Nơi nhận bản lưu & Ghi chú (tùy chọn)
            if (item.get("recipients_note") or "").strip():
                page.locator("#basic_NoiNhan").fill(item["recipients_note"].strip())
            if (item.get("notes") or "").strip():
                page.locator("#basic_GhiChu").fill(item["notes"].strip())

            # 7. Đính kèm tệp chính vào mục "File vb đi" (input[type="file"] đầu tiên)
            uploaded_file_name = None
            if attachment_path:
                file_inputs = page.locator('input[type="file"]')
                if file_inputs.count() == 0:
                    return {"ok": False, "error": "Không tìm thấy ô tải tệp trên form E-Office."}
                file_inputs.nth(0).set_input_files(attachment_path)
                uploaded_file_name = Path(attachment_path).name
                time.sleep(1.8)

            if dry_run:
                return {
                    "ok": True,
                    "dry_run": True,
                    "chosen_book": chosen_book,
                    "chosen_type": chosen_type,
                    "eo_doc_number": eo_doc_number,
                    "uploaded_file_name": uploaded_file_name,
                    "message": "Dry-run thành công: đã điền đầy đủ form (chưa bấm Lưu).",
                }

            # 8. Bấm đúng nút "Lưu" (CHỈ LƯU NHÁP — TUYỆT ĐỐI KHÔNG BẤM "Phát hành")
            save_btn = page.locator("button").filter(has_text="Lưu")
            target_btn = None
            for idx in range(save_btn.count()):
                txt = (save_btn.nth(idx).inner_text() or "").strip()
                if txt == "Lưu":
                    target_btn = save_btn.nth(idx)
                    break
            if target_btn is None:
                return {"ok": False, "error": "Không tìm thấy nút 'Lưu' trên trang E-Office."}

            listening_save["active"] = True
            target_btn.click()
            time.sleep(4.0)
            listening_save["active"] = False

            # Đọc thông báo từ UI Ant Design sau khi bấm Lưu
            ui_feedback = page.evaluate(
                """() => {
                    const msgs = Array.from(document.querySelectorAll('.ant-message-notice, .ant-notification-notice'))
                        .map(e => (e.innerText || '').trim()).filter(Boolean);
                    const errs = Array.from(document.querySelectorAll('.ant-form-item-explain-error'))
                        .map(e => (e.innerText || '').trim()).filter(Boolean);
                    const finalSoKyHieu = document.querySelector('#basic_SoKyHieu')?.value || '';
                    return { msgs, errs, finalSoKyHieu, url: location.href };
                }"""
            )

            if ui_feedback.get("errs"):
                return {
                    "ok": False,
                    "error": f"Lỗi kiểm tra biểu mẫu E-Office: {'; '.join(ui_feedback['errs'])}",
                    "api_events": save_api_events,
                }

            # Kiểm tra kết quả API trả về
            ok_apis = [ev for ev in save_api_events if 200 <= int(ev.get("status", 0)) < 300]
            err_apis = [ev for ev in save_api_events if int(ev.get("status", 0)) >= 400]
            if err_apis:
                return {
                    "ok": False,
                    "error": f"E-Office API trả lỗi HTTP {err_apis[0]['status']}: {err_apis[0]['url']}",
                    "api_events": save_api_events,
                    "ui_feedback": ui_feedback,
                }

            # Trích xuất ID bản ghi từ URL (?type=edit&vbId=...) hoặc API response
            final_url = str(ui_feedback.get("url") or "")
            eo_response_id = extract_vbid_from_url(final_url) or None
            api_msg = None
            for ev in ok_apis:
                body = ev.get("body")
                if isinstance(body, dict):
                    if body.get("isSuccess") is False or body.get("success") is False:
                        return {
                            "ok": False,
                            "error": f"E-Office từ chối lưu: {body.get('message') or body}",
                            "api_events": save_api_events,
                        }
                    if not eo_response_id:
                        data_val = body.get("data")
                        if isinstance(data_val, (str, int)) and str(data_val).strip():
                            eo_response_id = str(data_val).strip()
                        elif isinstance(data_val, dict):
                            for k in ("id", "vanBanId", "vanBanDiId", "Id"):
                                if data_val.get(k):
                                    eo_response_id = str(data_val[k])
                                    break
                    if body.get("message"):
                        api_msg = str(body["message"])

            if not eo_response_id and not ok_apis and not ui_feedback.get("msgs"):
                return {
                    "ok": False,
                    "error": "Không ghi nhận phản hồi lưu từ E-Office sau khi bấm nút 'Lưu'.",
                    "ui_feedback": ui_feedback,
                }

            summary_msg = (
                "; ".join(ui_feedback.get("msgs") or [])
                or api_msg
                or (f"Đã lưu nháp trên E-Office (vbId={eo_response_id})" if eo_response_id else "Đã lưu nháp thành công")
            )
            return {
                "ok": True,
                "dry_run": False,
                "chosen_book": chosen_book,
                "chosen_type": chosen_type,
                "eo_doc_number": eo_doc_number or ui_feedback.get("finalSoKyHieu") or "",
                "eo_response_id": eo_response_id or "",
                "eo_detail_url": final_url or EOFFICE_OUTGOING_URL,
                "eo_message": summary_msg,
                "uploaded_file_name": uploaded_file_name,
                "api_endpoints": [f"{e['method']} {e['url']} -> {e['status']}" for e in save_api_events],
            }
        finally:
            context.close()


def load_env_secret() -> str:
    """Đọc EOFFICE_INGEST_SECRET từ OS env hoặc .env.local."""
    val = (os.environ.get("EOFFICE_INGEST_SECRET") or "").strip()
    if val:
        return val
    for name in (".env.local", ".env"):
        p = REPO_ROOT / name
        if not p.is_file():
            continue
        for line in p.read_text(encoding="utf-8", errors="ignore").splitlines():
            s = line.strip()
            if not s or s.startswith("#") or "=" not in s:
                continue
            k, v = s.split("=", 1)
            if k.strip() == "EOFFICE_INGEST_SECRET":
                return v.strip().strip('"').strip("'")
    return ""


def fetch_outbox_from_api(api_url: str, secret: str) -> List[Dict[str, Any]]:
    endpoint = api_url.rstrip("/") + "/api/eoffice/outbox"
    req = urllib.request.Request(
        endpoint,
        headers={
            "Authorization": f"Bearer {secret}",
            "Accept": "application/json",
        },
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=25) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
        return payload.get("items") or []


def download_outbox_attachment_from_api(
    api_url: str, secret: str, outbox_id: str, filename: str
) -> Path:
    """Tải tệp đính kèm từ API về thư mục tạm để upload lên mục 'File vb đi' trên E-Office."""
    safe_name = Path(filename or "van-ban.pdf").name
    tmp_dir = Path(tempfile.mkdtemp(prefix="cecics_eo_attach_"))
    dest = tmp_dir / safe_name
    endpoint = f"{api_url.rstrip('/')}/api/eoffice/outbox/{outbox_id}/file"
    req = urllib.request.Request(
        endpoint,
        headers={"Authorization": f"Bearer {secret}"},
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        dest.write_bytes(resp.read())
    return dest


def patch_outbox_to_api(api_url: str, secret: str, patch_body: Dict[str, Any]) -> None:
    endpoint = api_url.rstrip("/") + "/api/eoffice/outbox"
    req = urllib.request.Request(
        endpoint,
        data=json.dumps(patch_body, ensure_ascii=False).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {secret}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        method="PATCH",
    )
    with urllib.request.urlopen(req, timeout=25) as resp:
        resp.read()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="CECICS Local Bridge đẩy phiếu văn bản đi dạng Nháp lên E-Office PNT."
    )
    parser.add_argument(
        "--outbox-file",
        type=Path,
        default=DEFAULT_OUTBOX_FILE,
        help="Đường dẫn tệp hàng đợi JSON (mặc định: data/eoffice_outbox.json).",
    )
    parser.add_argument(
        "--api-url",
        default="",
        help="URL CECICS WebApp (vd: https://cecicswebapp.vercel.app) để đọc/ghi hàng đợi qua API thay vì tệp local.",
    )
    parser.add_argument("--id", dest="outbox_id", default="", help="Chỉ đẩy 1 outbox_id cụ thể.")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Chỉ điền biểu mẫu và xác minh trên E-Office, KHÔNG bấm nút Lưu.",
    )
    parser.add_argument(
        "--headed",
        action="store_true",
        help="Hiển thị cửa sổ trình duyệt Chromium để quan sát trực tiếp.",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    api_url = (args.api_url or "").strip()
    api_secret = load_env_secret() if api_url else ""
    if api_url:
        if not api_secret:
            print(
                json.dumps(
                    {
                        "ok": False,
                        "error": "Thiếu EOFFICE_INGEST_SECRET trong .env.local để kết nối --api-url.",
                    },
                    ensure_ascii=False,
                )
            )
            return 1
        items = fetch_outbox_from_api(api_url, api_secret)
    else:
        items = read_outbox(args.outbox_file)

    if not items:
        print(json.dumps({"ok": True, "processed": 0, "message": "Hàng đợi trống."}, ensure_ascii=False))
        return 0

    targets = [
        it
        for it in items
        if (args.outbox_id and it.get("outbox_id") == args.outbox_id)
        or (not args.outbox_id and it.get("status") == "draft_pending")
    ]
    if not targets:
        print(
            json.dumps(
                {"ok": True, "processed": 0, "message": "Không có phiếu nào ở trạng thái draft_pending."},
                ensure_ascii=False,
            )
        )
        return 0

    session_dir = get_session_dir()
    results: List[Dict[str, Any]] = []
    any_failed = False

    for target in targets:
        temp_file_path: Optional[Path] = None
        run_item = dict(target)
        try:
            # Nếu chạy qua --api-url và phiếu có tệp đính kèm upload từ web -> tải về tạm để đẩy lên EO
            if (
                api_url
                and (target.get("attachment_filename") or "").strip()
                and not (
                    (target.get("attachment_path") or "").strip()
                    and Path(str(target.get("attachment_path"))).is_file()
                )
            ):
                temp_file_path = download_outbox_attachment_from_api(
                    api_url,
                    api_secret,
                    str(target.get("outbox_id") or ""),
                    str(target.get("attachment_filename") or "van-ban.pdf"),
                )
                run_item["attachment_path"] = str(temp_file_path)

            res = push_single_item(
                run_item,
                session_dir=session_dir,
                dry_run=args.dry_run,
                headless=not args.headed,
            )
        finally:
            if temp_file_path and temp_file_path.exists():
                try:
                    temp_file_path.unlink()
                    temp_file_path.parent.rmdir()
                except OSError:
                    pass
        results.append({"outbox_id": target.get("outbox_id"), **res})

        if not args.dry_run:
            now_iso = now_vn_iso()
            if res.get("ok"):
                patch_fields = {
                    "status": "draft_saved_on_eo",
                    "eo_doc_number": res.get("eo_doc_number") or target.get("eo_doc_number") or "",
                    "eo_response_id": res.get("eo_response_id") or "",
                    "eo_detail_url": res.get("eo_detail_url") or EOFFICE_OUTGOING_URL,
                    "eo_message": res.get("eo_message") or "Đã lưu nháp trên E-Office",
                    "last_error": "",
                    "pushed_at": now_iso,
                }
            else:
                any_failed = True
                patch_fields = {
                    "status": "failed",
                    "last_error": str(res.get("error") or "Lỗi không xác định"),
                }

            target.update(patch_fields)
            target["updated_at"] = now_iso
            if api_url:
                patch_outbox_to_api(
                    api_url,
                    api_secret,
                    {"outbox_id": target.get("outbox_id"), **patch_fields},
                )
            else:
                write_outbox_atomic(args.outbox_file, items)
        elif not res.get("ok"):
            any_failed = True

    print(
        json.dumps(
            {"ok": not any_failed, "processed": len(results), "results": results},
            ensure_ascii=False,
            indent=2,
        )
    )
    return 1 if any_failed else 0


if __name__ == "__main__":
    sys.exit(main())
