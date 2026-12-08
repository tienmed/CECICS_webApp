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

    def test_match_cecics_staff_exact_titles_and_outsiders(self):
        staff_list = mod.load_cecics_official_staff()
        self.assertGreaterEqual(len(staff_list), 18)

        # Khớp chính xác
        m_exact = mod.match_cecics_staff("Nguyễn Ngọc Phương Thư", staff_list)
        self.assertIsNotNone(m_exact)
        self.assertEqual(m_exact["email"], "nguyenngocphuongthu@pnt.edu.vn")

        # Khớp khi có học hàm / học vị
        m_title_1 = mod.match_cecics_staff("TS.BS. Nguyễn Ngọc Phương Thư", staff_list)
        self.assertIsNotNone(m_title_1)
        self.assertEqual(m_title_1["ho_ten"], "Nguyễn Ngọc Phương Thư")

        m_title_2 = mod.match_cecics_staff("ThS.ĐD. Nguyễn Hữu Nhân", staff_list)
        self.assertIsNotNone(m_title_2)
        self.assertEqual(m_title_2["email"], "huu_nhan@pnt.edu.vn")

        # Người ngoài -> trả None
        self.assertIsNone(mod.match_cecics_staff("Nguyễn Thị Xuân Phương", staff_list))
        self.assertIsNone(mod.match_cecics_staff("TK Phòng Quản lý Đào tạo Đại học", staff_list))

    def test_merge_notifications_to_proposals_lifecycle_and_dedupe(self):
        staff_list = mod.load_cecics_official_staff()
        now_vn = datetime(2026, 12, 6, 8, 0, 0, tzinfo=mod.VN_TZ)

        # 1. Phiếu do nhân sự CECICS khởi tạo (từ history_events mốc đầu tiên)
        notif_cecics_doc = mod.EOfficeNotification(
            row_id="10",
            subject="Tờ trình đề xuất mua sắm vật tư mô phỏng quý IV",
            sender="Văn Phòng Trường",
            timestamp_raw="10:30 05/12/2026",
            timestamp_dt=datetime(2026, 12, 5, 10, 30, 0, tzinfo=mod.VN_TZ),
            doc_number="88/TTR-CECICS",
            message="Văn phòng đã tiếp nhận và chuyển Phòng TCKT",
            detail_url="https://e-office.pnt.edu.vn/app/view-document?xuLyId=doc-88-step2",
            history_events=[
                mod.EOfficeHistoryEvent(
                    timestamp_raw="08:15 05/12/2026",
                    timestamp_dt=datetime(2026, 12, 5, 8, 15, 0, tzinfo=mod.VN_TZ),
                    actor_name="CN. Nguyễn Như Quỳnh",
                    recipients="Văn Phòng Trường",
                    action_label="Trình ký",
                    content="Khởi tạo tờ trình mua sắm vật tư mô phỏng",
                )
            ],
        )

        # 2. Phiếu khởi tạo trực tiếp bởi sender CECICS (khớp theo normalized_subject, không có doc_number)
        notif_cecics_subj = mod.EOfficeNotification(
            row_id="11",
            subject="Đề nghị kiểm tra sự cố máy lạnh phòng OSCE Lầu 8",
            sender="KTV. Cao Tấn Tải",
            timestamp_raw="09:00 05/12/2026",
            timestamp_dt=datetime(2026, 12, 5, 9, 0, 0, tzinfo=mod.VN_TZ),
            doc_number="",
            message="Báo hỏng máy lạnh phòng 802",
            detail_url="https://e-office.pnt.edu.vn/app/view-document?xuLyId=subj-1",
        )

        # 3. Phiếu hoàn toàn của đơn vị ngoài chưa có thread -> phải bị bỏ qua
        notif_outsider_only = mod.EOfficeNotification(
            row_id="12",
            subject="Thông báo lịch họp giao ban của Phòng Quản lý Đào tạo",
            sender="TK Phòng Quản lý Đào tạo Đại học",
            timestamp_raw="11:00 05/12/2026",
            timestamp_dt=datetime(2026, 12, 5, 11, 0, 0, tzinfo=mod.VN_TZ),
            doc_number="999/TB-QLDT",
            message="Mời các bộ môn dự họp",
            detail_url="https://e-office.pnt.edu.vn/app/view-document?xuLyId=out-1",
        )

        first_pass = mod.merge_notifications_to_proposals(
            items=[notif_cecics_doc, notif_cecics_subj, notif_outsider_only],
            existing_proposals=[],
            staff_list=staff_list,
            now_vn=now_vn,
        )

        # Chỉ có 2 phiếu CECICS được tạo, phiếu đơn vị ngoài bị bỏ qua
        self.assertEqual(len(first_pass), 2)
        by_doc = {p["doc_number"]: p for p in first_pass}
        self.assertIn("88/TTR-CECICS", by_doc)
        self.assertEqual(by_doc["88/TTR-CECICS"]["initiator_name"], "Nguyễn Như Quỳnh")
        self.assertEqual(by_doc["88/TTR-CECICS"]["initiator_email"], "quynhnn@pnt.edu.vn")
        self.assertEqual(len(by_doc["88/TTR-CECICS"]["events"]), 2)

        # Giả lập người dùng đã chỉnh tay tags và status trên UI
        by_doc["88/TTR-CECICS"]["tags"] = ["Đề xuất & Mua sắm", "Gấp"]
        by_doc["88/TTR-CECICS"]["status"] = "Đã hoàn tất"

        # Đợt cào sau: đơn vị ngoài phản hồi cùng doc_number và cùng normalized_subject
        reply_same_doc = mod.EOfficeNotification(
            row_id="20",
            subject="Re: Tờ trình đề xuất mua sắm vật tư mô phỏng quý IV",
            sender="Phòng CNTT",
            timestamp_raw="14:00 05/12/2026",
            timestamp_dt=datetime(2026, 12, 5, 14, 0, 0, tzinfo=mod.VN_TZ),
            doc_number="88/TTR-CECICS",
            message="Phòng CNTT đã xác nhận cấu hình kỹ thuật",
            detail_url="https://e-office.pnt.edu.vn/app/view-document?xuLyId=doc-88-step3",
        )
        reply_same_subj = mod.EOfficeNotification(
            row_id="21",
            subject="RE: Đề nghị kiểm tra sự cố máy lạnh phòng OSCE Lầu 8",
            sender="Văn Phòng Trường",
            timestamp_raw="15:00 05/12/2026",
            timestamp_dt=datetime(2026, 12, 5, 15, 0, 0, tzinfo=mod.VN_TZ),
            doc_number="",
            message="Đã cử tổ điện lạnh lên kiểm tra lúc 15h30",
            detail_url="https://e-office.pnt.edu.vn/app/view-document?xuLyId=subj-2",
        )

        second_pass = mod.merge_notifications_to_proposals(
            items=[notif_cecics_doc, reply_same_doc, reply_same_subj],
            existing_proposals=first_pass,
            staff_list=staff_list,
            now_vn=now_vn,
        )

        self.assertEqual(len(second_pass), 2)
        by_doc_2 = {p["doc_number"]: p for p in second_pass}

        # Nối đúng phản hồi cùng doc_number, không trùng event cũ, bảo toàn tags/status chỉnh tay
        thread_doc = by_doc_2["88/TTR-CECICS"]
        self.assertEqual(len(thread_doc["events"]), 3)
        self.assertEqual(thread_doc["events"][-1]["actor_name"], "Phòng CNTT")
        self.assertFalse(thread_doc["events"][-1]["actor_is_cecics"])
        self.assertEqual(thread_doc["tags"], ["Đề xuất & Mua sắm", "Gấp"])
        self.assertEqual(thread_doc["status"], "Đã hoàn tất")

        # Nối đúng phản hồi cùng normalized_subject
        thread_subj = by_doc_2[""]
        self.assertEqual(len(thread_subj["events"]), 2)
        self.assertEqual(thread_subj["events"][-1]["actor_name"], "Văn Phòng Trường")

        # Chạy lại cùng dữ liệu -> không tạo trùng lặp event
        third_pass = mod.merge_notifications_to_proposals(
            items=[reply_same_doc, reply_same_subj],
            existing_proposals=second_pass,
            staff_list=staff_list,
            now_vn=now_vn,
        )
        by_doc_3 = {p["doc_number"]: p for p in third_pass}
        self.assertEqual(len(by_doc_3["88/TTR-CECICS"]["events"]), 3)
        self.assertEqual(len(by_doc_3[""]["events"]), 2)

    def test_classify_proposal_tags_all_six_standard_tags(self):
        # Đề xuất & Mua sắm + CSVC & Thiết bị (đa tag)
        tags_multi = mod.classify_proposal_tags(
            subject="Tờ trình đề xuất mua sắm và bảo trì mô hình SimMan Lầu 8",
            message="Dự trù kinh phí sửa chữa thiết bị",
        )
        self.assertIn("Đề xuất & Mua sắm", tags_multi)
        self.assertIn("CSVC & Thiết bị", tags_multi)

        # Đào tạo & CME
        tags_cme = mod.classify_proposal_tags(
            subject="Kế hoạch tổ chức khóa học CME và lịch thi OSCE cho sinh viên",
        )
        self.assertEqual(tags_cme, ["Đào tạo & CME"])

        # Nhân sự & Nghỉ phép
        tags_hr = mod.classify_proposal_tags(
            subject="Đơn xin nghỉ phép và phân công lịch trực cán bộ tháng 12",
        )
        self.assertEqual(tags_hr, ["Nhân sự & Nghỉ phép"])

        # NCKH & Hội nghị
        tags_res = mod.classify_proposal_tags(
            subject="Đăng ký báo cáo đề tài nghiên cứu tại Hội nghị VAME và HNKHCN",
        )
        self.assertEqual(tags_res, ["NCKH & Hội nghị"])

        # Hành chính khác (fallback khi không khớp từ khóa nào)
        tags_other = mod.classify_proposal_tags(
            subject="Thông báo lịch tiếp khách tuần 49",
            message="Nội dung phối hợp chung",
        )
        self.assertEqual(tags_other, ["Hành chính khác"])


if __name__ == "__main__":
    unittest.main()
