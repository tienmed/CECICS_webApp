import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  EOFFICE_OUTBOX_FILE,
  enqueueEofficeOutboxItem,
  readEofficeOutbox,
  readEofficeOutboxAttachment,
  updateEofficeOutboxItem,
} from '@/lib/eoffice-outbox';

describe('eoffice-outbox storage', () => {
  let originalContent: string | null = null;
  let originalDataMode: string | undefined;

  beforeEach(() => {
    originalDataMode = process.env.DATA_MODE;
    process.env.DATA_MODE = 'local';
    originalContent = fs.existsSync(EOFFICE_OUTBOX_FILE)
      ? fs.readFileSync(EOFFICE_OUTBOX_FILE, 'utf-8')
      : null;
  });

  afterEach(() => {
    if (originalDataMode === undefined) {
      delete process.env.DATA_MODE;
    } else {
      process.env.DATA_MODE = originalDataMode;
    }
    if (originalContent !== null) {
      fs.writeFileSync(EOFFICE_OUTBOX_FILE, originalContent, 'utf-8');
    } else if (fs.existsSync(EOFFICE_OUTBOX_FILE)) {
      fs.unlinkSync(EOFFICE_OUTBOX_FILE);
    }
  });

  it('enqueues draft_pending item and updates status to draft_saved_on_eo', async () => {
    const { item: created, storageMode } = await enqueueEofficeOutboxItem({
      title: '[TEST] Phiếu kiểm thử outbox',
      book_name: 'Test Demo - CV đi 2026',
      doc_type: 'Văn bản hành chính',
      sign_date: '18/12/2026',
      created_by_name: 'Trịnh Trung Tiến',
      created_by_email: 'bstien@pnt.edu.vn',
    });

    expect(storageMode).toBe('local');
    expect(created.outbox_id).toMatch(/^EO-OUT-\d{8}-[A-F0-9]{6}$/);
    expect(created.status).toBe('draft_pending');

    const updatedRes = await updateEofficeOutboxItem(created.outbox_id, {
      status: 'draft_saved_on_eo',
      eo_doc_number: '462',
      eo_response_id: 'b9490106-8ead-4882-ab19-d60485afe601',
      eo_detail_url:
        'https://e-office.pnt.edu.vn/app/outgoing-composed-document?type=edit&vbId=b9490106-8ead-4882-ab19-d60485afe601',
    });

    expect(updatedRes?.item.status).toBe('draft_saved_on_eo');
    expect(updatedRes?.item.eo_doc_number).toBe('462');

    const { items } = await readEofficeOutbox();
    const reloaded = items.find((x) => x.outbox_id === created.outbox_id);
    expect(reloaded?.eo_response_id).toBe('b9490106-8ead-4882-ab19-d60485afe601');
  });

  it('stores and reads back uploaded attachment file', async () => {
    const sampleBuf = Buffer.from('%PDF-1.4\n%CECICS TEST\n', 'utf-8');
    const { item } = await enqueueEofficeOutboxItem({
      title: '[TEST] Phiếu có đính kèm PDF',
      book_name: 'Test Demo - CV đi 2026',
      doc_type: 'Văn bản hành chính',
      attachment_file: {
        filename: 'du-thao-test.pdf',
        mimeType: 'application/pdf',
        buffer: sampleBuf,
      },
      created_by_name: 'Trịnh Trung Tiến',
      created_by_email: 'bstien@pnt.edu.vn',
    });

    expect(item.attachment_filename).toBe('du-thao-test.pdf');
    expect(item.attachment_size).toBe(sampleBuf.length);

    const downloaded = await readEofficeOutboxAttachment(item.outbox_id);
    expect(downloaded?.filename).toBe('du-thao-test.pdf');
    expect(downloaded?.buffer.equals(sampleBuf)).toBe(true);

    if (item.attachment_path && fs.existsSync(item.attachment_path)) {
      fs.rmSync(item.attachment_path, { force: true });
    }
  });
});
