from pathlib import Path
import sys

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "scripts"))

import eoffice_push_outgoing as bridge


def test_extract_vbid_from_url():
    url = "https://e-office.pnt.edu.vn/app/outgoing-composed-document?type=edit&vbId=b9490106-8ead-4882-ab19-d60485afe601"
    assert bridge.extract_vbid_from_url(url) == "b9490106-8ead-4882-ab19-d60485afe601"
    assert bridge.extract_vbid_from_url("https://e-office.pnt.edu.vn/app/outgoing-composed-document") == ""
    assert bridge.extract_vbid_from_url("") == ""


def test_read_write_outbox_atomic(tmp_path: Path):
    outbox_file = tmp_path / "outbox.json"
    sample = [{"outbox_id": "EO-OUT-1", "title": "Văn bản thử", "status": "draft_pending"}]
    bridge.write_outbox_atomic(outbox_file, sample)
    reloaded = bridge.read_outbox(outbox_file)
    assert reloaded == sample
