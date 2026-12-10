import { describe, expect, it } from 'vitest';
import { executeAction } from '../src/core/mutations';
import { computeConsumablesForecast, sortForecastByUrgency } from '../src/core/consumables-forecast';
import type { DatabaseSnapshot } from '../src/core/types';
import type { TableName } from '../src/core/schema';
import { buildMockSeed } from '../src/lib/mock-seed';

function createMockStore(initialDb: DatabaseSnapshot) {
  const db: Record<string, any[]> = JSON.parse(JSON.stringify(initialDb));
  return {
    getAll: () => db as unknown as DatabaseSnapshot,
    append: (table: TableName, record: any) => {
      if (!db[table]) db[table] = [];
      db[table].push(record);
    },
    update: (table: TableName, id: string, patch: any) => {
      const list = db[table] || [];
      const idx = list.findIndex((item: any) => Object.values(item)[0] === id);
      if (idx >= 0) {
        list[idx] = { ...list[idx], ...patch };
        return list[idx];
      }
      return patch;
    },
    removeByPredicate: (table: TableName, predicate: any) => {
      db[table] = (db[table] || []).filter((item: any) => !predicate(item));
    },
  };
}

describe('Consumables Deduction, Refund, Stock-In & Forecasting Engine', () => {
  const seed = buildMockSeed();
  const ktvUser = seed.Users.find((u) => u.vai_tro.includes('KY_THUAT') || u.don_vi === 'KY_THUAT') || {
    user_id: 'U-KTV-TEST',
    email: 'ktv-test@pnt.edu.vn',
    ho_ten: 'Kỹ Thuật Viên Test',
    vai_tro: ['KY_THUAT'],
    don_vi: 'KY_THUAT',
    co_so: 'HH',
    bo_mon_id: '',
    la_nguoi_ngoai: false,
    kich_hoat: true,
  };
  if (!seed.Users.some((u) => u.user_id === ktvUser.user_id)) {
    seed.Users.push(ktvUser);
  }
  const now = new Date('2026-12-10T03:00:00Z'); // 10:00 GMT+7

  it('nhập kho bổ sung cập nhật đúng tồn kho, tổng nhập đầu vào và ghi sổ cái', () => {
    const store = createMockStore(seed);
    const before = store.getAll().Consumables.find((c) => c.consumable_id === 'VT-GEL-01')!;
    const initStock = before.ton_kho;
    const initInput = before.tong_nhap_dau_vao;

    const res = executeAction(
      store,
      'recordConsumableStockIn',
      {
        consumable_id: 'VT-GEL-01',
        so_luong: 15,
        nha_cung_cap: 'Phòng Vật tư TTB',
        so_chung_tu: 'PN-2026-099',
        ghi_chu: 'Nhập bổ sung quý IV',
      },
      ktvUser.email,
      now
    );

    expect(res.data).toBeDefined();
    const after = store.getAll().Consumables.find((c) => c.consumable_id === 'VT-GEL-01')!;
    expect(after.ton_kho).toBe(initStock + 15);
    expect(after.tong_nhap_dau_vao).toBe(initInput + 15);

    const txs = store.getAll().ConsumableTransactions.filter((t) => t.consumable_id === 'VT-GEL-01');
    expect(txs).toHaveLength(1);
    expect(txs[0].loai).toBe('Nhập kho');
    expect(txs[0].so_luong).toBe(15);
    expect(txs[0].ton_truoc).toBe(initStock);
    expect(txs[0].ton_sau).toBe(initStock + 15);
  });

  it('áp vật tư vào lớp khấu trừ tự động, chặn vượt tồn kho (atomic) và hỗ trợ hoàn trả', () => {
    const store = createMockStore(seed);
    const sim = store.getAll().SimClasses[0];
    const gelBefore = store.getAll().Consumables.find((c) => c.consumable_id === 'VT-GEL-01')!;
    const gangBefore = store.getAll().Consumables.find((c) => c.consumable_id === 'VT-GANG-01')!;

    // 1. Vượt tồn kho -> ném lỗi INSUFFICIENT_STOCK và KHÔNG trừ bất kỳ vật tư nào
    expect(() =>
      executeAction(
        store,
        'deductConsumablesForClass',
        {
          target_type: 'sim_class',
          target_id: sim.sim_id,
          items: [
            { consumable_id: 'VT-GANG-01', so_luong: 5 },
            { consumable_id: 'VT-GEL-01', so_luong: gelBefore.ton_kho + 10 },
          ],
        },
        ktvUser.email,
        now
      )
    ).toThrow(/Không đủ tồn kho/);

    expect(store.getAll().Consumables.find((c) => c.consumable_id === 'VT-GANG-01')!.ton_kho).toBe(gangBefore.ton_kho);

    // 2. Khấu trừ hợp lệ
    const deductRes = executeAction(
      store,
      'deductConsumablesForClass',
      {
        target_type: 'sim_class',
        target_id: sim.sim_id,
        items: [
          { consumable_id: 'VT-GEL-01', so_luong: 4 },
          { consumable_id: 'VT-GANG-01', so_luong: 10 },
        ],
      },
      ktvUser.email,
      now
    );

    const txs = (deductRes.data as any).transactions;
    expect(txs).toHaveLength(2);
    expect(store.getAll().Consumables.find((c) => c.consumable_id === 'VT-GEL-01')!.ton_kho).toBe(gelBefore.ton_kho - 4);
    expect(store.getAll().Consumables.find((c) => c.consumable_id === 'VT-GANG-01')!.ton_kho).toBe(gangBefore.ton_kho - 10);

    const simAllocs = store.getAll().SimClassConsumables.filter((r) => r.sim_id === sim.sim_id);
    expect(simAllocs).toHaveLength(2);

    // 3. Hoàn trả một phần (2 bình Gel)
    const gelTxId = txs.find((t: any) => t.consumable_id === 'VT-GEL-01').tx_id;
    executeAction(
      store,
      'refundConsumableTransaction',
      { tx_id: gelTxId, so_luong: 2, ghi_chu: 'Lớp chỉ dùng 2 bình' },
      ktvUser.email,
      now
    );

    expect(store.getAll().Consumables.find((c) => c.consumable_id === 'VT-GEL-01')!.ton_kho).toBe(gelBefore.ton_kho - 2);
    const updatedGelAlloc = store.getAll().SimClassConsumables.find(
      (r) => r.sim_id === sim.sim_id && r.consumable_id === 'VT-GEL-01'
    );
    expect(updatedGelAlloc?.so_luong).toBe(2);

    // 4. Chặn hoàn trả vượt quá số còn lại (> 2)
    expect(() =>
      executeAction(
        store,
        'refundConsumableTransaction',
        { tx_id: gelTxId, so_luong: 3 },
        ktvUser.email,
        now
      )
    ).toThrow(/phải nằm trong khoảng/);
  });

  it('thẩm định kỹ thuật lớp mô phỏng khấu trừ theo chênh lệch (delta) và tự động hoàn trả khi từ chối', () => {
    const store = createMockStore(seed);
    const sim = store.getAll().SimClasses[0];
    const room = store.getAll().Rooms.find((r) => r.campus_id === sim.campus_id)!;
    const initStock = store.getAll().Consumables.find((c) => c.consumable_id === 'VT-GEL-01')!.ton_kho;

    // Lần 1: Duyệt kỹ thuật với 5 bình Gel -> trừ 5
    executeAction(
      store,
      'reviewSimClassTech',
      {
        sim_id: sim.sim_id,
        decision: 'Đã duyệt',
        room_ids: [room.room_id],
        equipment_ids: [],
        consumables: [{ consumable_id: 'VT-GEL-01', so_luong: 5 }],
      },
      ktvUser.email,
      now
    );
    expect(store.getAll().Consumables.find((c) => c.consumable_id === 'VT-GEL-01')!.ton_kho).toBe(initStock - 5);

    // Lần 2: Sửa lên 8 bình -> chỉ trừ thêm delta = 3
    executeAction(
      store,
      'reviewSimClassTech',
      {
        sim_id: sim.sim_id,
        decision: 'Đã duyệt',
        room_ids: [room.room_id],
        equipment_ids: [],
        consumables: [{ consumable_id: 'VT-GEL-01', so_luong: 8 }],
      },
      ktvUser.email,
      now
    );
    expect(store.getAll().Consumables.find((c) => c.consumable_id === 'VT-GEL-01')!.ton_kho).toBe(initStock - 8);

    // Lần 3: Giảm xuống 3 bình -> hoàn trả 5 bình
    executeAction(
      store,
      'reviewSimClassTech',
      {
        sim_id: sim.sim_id,
        decision: 'Đã duyệt',
        room_ids: [room.room_id],
        equipment_ids: [],
        consumables: [{ consumable_id: 'VT-GEL-01', so_luong: 3 }],
      },
      ktvUser.email,
      now
    );
    expect(store.getAll().Consumables.find((c) => c.consumable_id === 'VT-GEL-01')!.ton_kho).toBe(initStock - 3);

    // Lần 4: Từ chối lớp -> tự động hoàn trả hết 3 bình còn lại về tồn ban đầu
    executeAction(
      store,
      'reviewSimClassTech',
      {
        sim_id: sim.sim_id,
        decision: 'Từ chối',
        ghi_chu_ky_thuat: 'Hủy lớp theo yêu cầu bộ môn',
      },
      ktvUser.email,
      now
    );
    expect(store.getAll().Consumables.find((c) => c.consumable_id === 'VT-GEL-01')!.ton_kho).toBe(initStock);
    expect(store.getAll().SimClassConsumables.filter((r) => r.sim_id === sim.sim_id)).toHaveLength(0);
  });

  it('tính toán chính xác tỷ lệ khấu trừ so với SL nhập đầu vào và dự báo cạn kho', () => {
    const store = createMockStore(seed);
    // Tạo kịch bản VT-GEL-01 có 25 bình ban đầu -> trừ 22 bình qua 2 lớp -> còn 3 bình (12% -> Nguy cấp)
    executeAction(
      store,
      'deductConsumablesForClass',
      {
        target_type: 'manual',
        target_id: 'LOP-A',
        target_label: 'Lớp Siêu âm A',
        ngay_giao_dich: '2026-12-01',
        items: [{ consumable_id: 'VT-GEL-01', so_luong: 12 }],
      },
      ktvUser.email,
      now
    );
    executeAction(
      store,
      'deductConsumablesForClass',
      {
        target_type: 'manual',
        target_id: 'LOP-B',
        target_label: 'Lớp Siêu âm B',
        ngay_giao_dich: '2026-12-08',
        items: [{ consumable_id: 'VT-GEL-01', so_luong: 10 }],
      },
      ktvUser.email,
      now
    );

    const db = store.getAll();
    const forecast = computeConsumablesForecast(
      db.Consumables,
      db.ConsumableTransactions,
      db.SimClassConsumables,
      db.SimClasses,
      now
    );

    const gelItem = forecast.items.find((i) => i.consumable.consumable_id === 'VT-GEL-01')!;
    expect(gelItem.tong_nhap_dau_vao).toBe(25);
    expect(gelItem.khau_tru_rong).toBe(22);
    expect(gelItem.ton_kho).toBe(3);
    expect(gelItem.ty_le_tieu_hao_pct).toBe(88);
    expect(gelItem.ty_le_con_lai_pct).toBe(12);
    expect(gelItem.so_lop_da_ap).toBe(2);
    expect(gelItem.tb_moi_lop).toBe(11);
    expect(gelItem.so_lop_con_dap_ung).toBe(0);
    expect(gelItem.so_ngay_du_kien_het).not.toBeNull();
    expect(gelItem.muc_canh_bao).toBe('Nguy cấp');
    expect(gelItem.de_xuat_nhap_them).toBeGreaterThan(0);

    const sorted = sortForecastByUrgency(forecast.items);
    expect(sorted[0].consumable.consumable_id).toBe('VT-GEL-01');
  });
});
