"""
Unit tests for scripts/eoffice_daily_report.py
Kiểm thử: lọc 24h, chuẩn ngày giờ VN, phân nhóm, đọc & tóm tắt & XÓA file PDF tạm,
tạo báo cáo HTML, cưỡng chế sender cecics@pnt.edu.vn, và xóa email trong Sent + Trash.
"""

from __future__ import annotations

import os
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import MagicMock, patch

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "scripts"))

import eoffice_daily_report as mod


class TestEOfficeDailyReport(unittest.TestCase):
    def test_parse_and_format_vn_datetime(self):
        dt = mod.parse_eoffice_timestamp("16:45 03/12/2026\nĐã xem")
        self.assertIsNotNone(dt)
        self.assertEqual(mod.format_vn_datetime(dt, include_seconds=False), "03/12/2026, 16:45")
        self.assertEqual(mod.format_vn_datetime(dt, include_seconds=True), "03/12/2026, 16:45:00")

    def test_filter_within_24_hours(self):
        now = datetime(2026, 12, 5, 7, 0, 0, tzinfo=mod.VN_TZ)
        items = [
            mod.EOfficeNotification(
                row_id="0",
                subject="Mới 2 giờ trước",
                sender="Văn Phòng",
                timestamp_raw="05:00 05/12/2026",
                timestamp_dt=datetime(2026, 12, 5, 5, 0, 0, tzinfo=mod.VN_TZ),
            ),
            mod.EOfficeNotification(
                row_id="1",
                subject="Đúng 23 giờ trước",
                sender="Văn Phòng",
                timestamp_raw="08:00 04/12/2026",
                timestamp_dt=datetime(2026, 12, 4, 8, 0, 0, tzinfo=mod.VN_TZ),
            ),
            mod.EOfficeNotification(
                row_id="2",
                subject="Quá hạn 25 giờ trước",
                sender="Văn Phòng",
                timestamp_raw="06:00 04/12/2026",
                timestamp_dt=datetime(2026, 12, 4, 6, 0, 0, tzinfo=mod.VN_TZ),
            ),
        ]
        filtered = mod.filter_within_hours(items, now=now, hours=24.0)
        self.assertEqual([i.row_id for i in filtered], ["0", "1"])

    def test_categorize_notification(self):
        n_vanban = mod.EOfficeNotification(
            row_id="0",
            subject="Về việc không họp Giao ban Cán bộ quản lý ngày 07/12/2026",
            sender="Văn Phòng",
            timestamp_raw="14:45 01/12/2026",
            timestamp_dt=None,
        )
        n_dexuat = mod.EOfficeNotification(
            row_id="1",
            subject="Báo cáo khảo sát đề xuất: Cung ứng đồng phục cho bệnh nhân chuẩn",
            sender="Nguyễn Thị Xuân Phương",
            timestamp_raw="16:45 03/12/2026",
            timestamp_dt=None,
        )
        n_hoinghi = mod.EOfficeNotification(
            row_id="2",
            subject="GIẤY MỜI tham dự Hội nghị Bảo đảm chất lượng và Khảo thí",
            sender="Phòng ĐBCL",
            timestamp_raw="11:08 13/11/2026",
            timestamp_dt=None,
        )
        n_other = mod.EOfficeNotification(
            row_id="3",
            subject="Trao đổi nội bộ tuần",
            sender="Nhân sự A",
            timestamp_raw="09:00 05/12/2026",
            timestamp_dt=None,
        )

        self.assertEqual(mod.categorize_notification(n_vanban), "thong_bao_van_ban")
        self.assertEqual(mod.categorize_notification(n_dexuat), "de_xuat_csvc")
        self.assertEqual(mod.categorize_notification(n_hoinghi), "dao_tao_su_kien")
        self.assertEqual(mod.categorize_notification(n_other), "cong_viec_khac")

    def test_process_temp_pdf_extracts_and_always_deletes(self):
        import pymupdf  # type: ignore

        tmp_dir = Path(tempfile.mkdtemp(prefix="test_eoffice_pdf_"))
        pdf_path = tmp_dir / "thong_bao_mau.pdf"
        try:
            doc = pymupdf.open()
            page = doc.new_page()
            page.insert_text(
                (72, 72),
                "So: 1344/TB-VPT\n"
                "THONG BAO Ve viec khong hop Giao ban Can bo quan ly ngay 07/12/2026.\n"
                "De nghi cac don vi chu dong sap xep cong viec truoc ngay 06/12/2026.",
            )
            doc.save(str(pdf_path))
            doc.close()
            self.assertTrue(pdf_path.exists())

            res = mod.process_temp_pdf_and_delete(
                pdf_path=pdf_path,
                filename="thong_bao_mau.pdf",
                section="Dự thảo văn bản",
                uploaded_by="Văn Phòng",
                subject="Thông báo giao ban",
                use_local_ai=False,
            )

            self.assertFalse(pdf_path.exists(), "Tệp PDF tạm phải bị xóa ngay sau khi phân tích")
            self.assertTrue(res.temp_deleted)
            self.assertEqual(res.page_count, 1)
            self.assertFalse(res.is_scanned)
            self.assertIn("1344/TB-VPT", res.summary)
        finally:
            if tmp_dir.exists():
                for child in tmp_dir.iterdir():
                    child.unlink(missing_ok=True)
                tmp_dir.rmdir()

    def test_process_corrupt_pdf_still_deletes_temp_file(self):
        tmp_dir = Path(tempfile.mkdtemp(prefix="test_eoffice_badpdf_"))
        bad_pdf = tmp_dir / "broken.pdf"
        try:
            bad_pdf.write_bytes(b"not a valid pdf content")
            res = mod.process_temp_pdf_and_delete(
                pdf_path=bad_pdf,
                filename="broken.pdf",
                section="File đính kèm",
                uploaded_by="",
                subject="Test",
                use_local_ai=False,
            )
            self.assertFalse(bad_pdf.exists(), "Tệp PDF lỗi vẫn phải bị xóa sạch")
            self.assertTrue(res.temp_deleted)
            self.assertEqual(res.summary_source, "error")
        finally:
            if tmp_dir.exists():
                tmp_dir.rmdir()

    def test_build_daily_html_report_grouped_and_empty(self):
        now = datetime(2026, 12, 5, 7, 0, 0, tzinfo=mod.VN_TZ)
        cutoff = datetime(2026, 12, 4, 7, 0, 0, tzinfo=mod.VN_TZ)

        # Case 1: Empty 24h
        subj_empty, html_empty = mod.build_daily_html_report(
            {
                "session_expired": False,
                "crawled_at": now,
                "cutoff_at": cutoff,
                "hours": 24,
                "items": [],
                "sidebar_counts": {"Thông báo": "94"},
                "pdfs_processed": 0,
                "pdfs_deleted": 0,
            }
        )
        self.assertIn("05/12/2026", subj_empty)
        self.assertIn("0 mục", subj_empty)
        self.assertIn("Không có thông báo mới trong 24 giờ qua", html_empty)

        # Case 2: With item & PDF summary
        item = mod.EOfficeNotification(
            row_id="0",
            subject="Về việc không họp Giao ban ngày 07/12/2026",
            sender="Văn Phòng",
            timestamp_raw="06:30 05/12/2026",
            timestamp_dt=datetime(2026, 12, 5, 6, 30, 0, tzinfo=mod.VN_TZ),
            status="Chưa xem",
            detail_url="https://e-office.pnt.edu.vn/app/view-document?xuLyId=abc-123",
            group_key="thong_bao_van_ban",
            pdfs=[
                mod.PdfAttachmentSummary(
                    filename="TB-signed.pdf",
                    section="Dự thảo văn bản",
                    page_count=1,
                    summary="• Không họp giao ban sáng thứ 2 ngày 07/12/2026.",
                    summary_source="rule_based",
                    temp_deleted=True,
                )
            ],
        )
        subj, html_doc = mod.build_daily_html_report(
            {
                "session_expired": False,
                "crawled_at": now,
                "cutoff_at": cutoff,
                "hours": 24,
                "items": [item],
                "sidebar_counts": {"Chủ trì": "0", "Phối hợp": "153", "Thông báo": "94"},
                "pdfs_processed": 1,
                "pdfs_deleted": 1,
            }
        )
        self.assertIn("1 mục", subj)
        self.assertIn("Thông báo &amp; Văn bản Trường", html_doc)
        self.assertIn("TB-signed.pdf", html_doc)
        self.assertIn("✓ Đã xóa file tạm", html_doc)
        self.assertIn("05/12/2026, 06:30", html_doc)

    def test_find_gmail_special_folders_vietnamese_and_english(self):
        fake_imap = MagicMock()
        fake_imap.list.return_value = (
            "OK",
            [
                rb'(\HasNoChildren \Sent) "/" "[Gmail]/Th&AbA- &AREA4w- g&Hu0-i"',
                rb'(\HasNoChildren \Trash) "/" "[Gmail]/Th&APk-ng r&AOE-c"',
            ],
        )
        sent_f, trash_f = mod.find_gmail_special_folders(fake_imap)
        self.assertEqual(sent_f, '"[Gmail]/Th&AbA- &AREA4w- g&Hu0-i"')
        self.assertEqual(trash_f, '"[Gmail]/Th&APk-ng r&AOE-c"')

    def test_purge_sent_and_trash_email_removes_both(self):
        fake_imap = MagicMock()
        fake_imap.login.return_value = ("OK", [b"Logged in"])
        fake_imap.list.return_value = (
            "OK",
            [
                rb'(\HasNoChildren \Sent) "/" "[Gmail]/Sent Mail"',
                rb'(\HasNoChildren \Trash) "/" "[Gmail]/Trash"',
            ],
        )
        fake_imap.select.return_value = ("OK", [b"1"])

        # Sequence of uid SEARCH calls:
        # 1) Sent search -> finds UID 101
        # 2) Trash search -> finds UID 202
        # 3) Verify Sent -> empty
        # 4) Verify Trash -> empty
        search_results = [
            ("OK", [b"101"]),
            ("OK", [b"202"]),
            ("OK", [b""]),
            ("OK", [b""]),
        ]

        def uid_side_effect(cmd, *args):
            if cmd == "SEARCH":
                return search_results.pop(0)
            return ("OK", [b"done"])

        fake_imap.uid.side_effect = uid_side_effect

        with patch("eoffice_daily_report.imaplib.IMAP4_SSL", return_value=fake_imap), patch(
            "eoffice_daily_report.time.sleep", return_value=None
        ):
            res = mod.purge_sent_and_trash_email(
                user="cecics@pnt.edu.vn",
                password="dummy",
                message_id="<eoffice-test@pnt.edu.vn>",
                max_wait_sec=5,
            )

        self.assertEqual(res["deleted_from_sent"], 1)
        self.assertEqual(res["purged_from_trash"], 1)
        self.assertTrue(res["verified_clean"])
        self.assertEqual(fake_imap.expunge.call_count, 2)

    def test_sender_invariant_blocks_wrong_email(self):
        with patch.dict(os.environ, {"SMTP_USER": "personal@gmail.com", "SMTP_PASS": "abc"}, clear=False):
            with self.assertRaises(RuntimeError) as ctx:
                mod.send_email_and_purge("tienmed@gmail.com", "Subj", "<p>Hi</p>")
            self.assertIn("BLOCKED_MISSING_ENV", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
