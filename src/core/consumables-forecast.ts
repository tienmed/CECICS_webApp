import type {
  ConsumableRecord,
  ConsumableTransactionRecord,
  SimClassConsumableRecord,
  SimClassRecord,
} from './types';
import { addDaysYmd, diffDaysYmd, todayVnYmd } from './time';

export type ConsumableAlertLevel = 'Hết hàng' | 'Nguy cấp' | 'Sắp hết' | 'An toàn';

export interface ConsumableForecastItem {
  consumable: ConsumableRecord;
  tong_nhap_dau_vao: number;
  tong_da_khau_tru: number;
  tong_hoan_tra: number;
  khau_tru_rong: number;
  ton_kho: number;
  ty_le_tieu_hao_pct: number;
  ty_le_con_lai_pct: number;
  so_lop_da_ap: number;
  tb_moi_lop: number;
  so_lop_con_dap_ung: number;
  tieu_hao_30_ngay: number;
  toc_do_tieu_hao_ngay: number;
  toc_do_tieu_hao_tuan: number;
  so_ngay_du_kien_het: number | null;
  ngay_du_kien_het: string;
  nguong_canh_bao: number;
  muc_canh_bao: ConsumableAlertLevel;
  de_xuat_nhap_them: number;
  giao_dich_gan_nhat: string;
}

export interface ConsumablesForecastSummary {
  tong_mat_hang: number;
  tong_nhap_dau_vao: number;
  tong_khau_tru_rong: number;
  tong_ton_kho: number;
  ty_le_tieu_hao_chung_pct: number;
  so_het_hang: number;
  so_nguy_cap: number;
  so_sap_het: number;
  so_an_toan: number;
  so_phieu_khau_tru: number;
  so_mat_hang_can_nhap: number;
}

export interface ConsumablesForecastResult {
  items: ConsumableForecastItem[];
  summary: ConsumablesForecastSummary;
}

const ALERT_PRIORITY: Record<ConsumableAlertLevel, number> = {
  'Hết hàng': 0,
  'Nguy cấp': 1,
  'Sắp hết': 2,
  'An toàn': 3,
};

/**
 * Tính toán toàn diện chỉ số khấu trừ so với số lượng nhập đầu vào và dự báo cạn kho
 * cho danh mục Vật tư Tiêu hao.
 */
export function computeConsumablesForecast(
  consumables: ConsumableRecord[],
  transactions: ConsumableTransactionRecord[] = [],
  simClassConsumables: SimClassConsumableRecord[] = [],
  _simClasses: SimClassRecord[] = [],
  now: Date = new Date()
): ConsumablesForecastResult {
  const today = todayVnYmd(now);

  // Nhóm giao dịch theo consumable_id
  const txByItem = new Map<string, ConsumableTransactionRecord[]>();
  for (const tx of transactions) {
    const list = txByItem.get(tx.consumable_id) || [];
    list.push(tx);
    txByItem.set(tx.consumable_id, list);
  }

  // Nhóm phân bổ lớp mô phỏng theo consumable_id
  const simAllocByItem = new Map<string, SimClassConsumableRecord[]>();
  for (const alloc of simClassConsumables) {
    if ((Number(alloc.so_luong) || 0) <= 0) continue;
    const list = simAllocByItem.get(alloc.consumable_id) || [];
    list.push(alloc);
    simAllocByItem.set(alloc.consumable_id, list);
  }

  const items: ConsumableForecastItem[] = consumables.map((c) => {
    const itemTxs = txByItem.get(c.consumable_id) || [];
    const itemAllocs = simAllocByItem.get(c.consumable_id) || [];

    let tongDaKhauTru = 0;
    let tongHoanTra = 0;
    let tieuHao30Ngay = 0;
    let tieuHao90Ngay = 0;
    let latestTxDate = '';

    // Theo dõi ròng theo từng lớp (target_type:target_id) để đếm số lớp đã áp chính xác
    const netByTarget = new Map<string, number>();

    for (const tx of itemTxs) {
      const qty = Number(tx.so_luong) || 0;
      const txDate = tx.ngay_giao_dich || (tx.tao_luc ? tx.tao_luc.slice(0, 10) : today);
      if (txDate && (!latestTxDate || txDate > latestTxDate)) {
        latestTxDate = txDate;
      }

      const ageDays = txDate ? diffDaysYmd(txDate, today) : 0;

      if (tx.loai === 'Khấu trừ lớp') {
        const deducted = Math.abs(qty);
        tongDaKhauTru += deducted;
        if (ageDays >= -7 && ageDays <= 30) {
          tieuHao30Ngay += deducted;
        }
        if (ageDays >= -7 && ageDays <= 90) {
          tieuHao90Ngay += deducted;
        }
        const targetKey = `${tx.target_type || 'manual'}:${tx.target_id || tx.tx_id}`;
        netByTarget.set(targetKey, (netByTarget.get(targetKey) || 0) + deducted);
      } else if (tx.loai === 'Hoàn trả') {
        const refunded = Math.abs(qty);
        tongHoanTra += refunded;
        if (ageDays >= -7 && ageDays <= 30) {
          tieuHao30Ngay -= refunded;
        }
        if (ageDays >= -7 && ageDays <= 90) {
          tieuHao90Ngay -= refunded;
        }
        if (tx.target_id) {
          const targetKey = `${tx.target_type || 'manual'}:${tx.target_id}`;
          netByTarget.set(targetKey, (netByTarget.get(targetKey) || 0) - refunded);
        }
      }
    }

    const khauTruRong = Math.max(0, tongDaKhauTru - tongHoanTra);
    tieuHao30Ngay = Math.max(0, tieuHao30Ngay);
    tieuHao90Ngay = Math.max(0, tieuHao90Ngay);

    const tonKho = Math.max(0, Number(c.ton_kho) || 0);
    const rawTongNhap = Number(c.tong_nhap_dau_vao) || 0;
    const tongNhapDauVao = rawTongNhap > 0 ? Math.max(rawTongNhap, tonKho) : tonKho + khauTruRong;

    const tyLeTieuHaoPct =
      tongNhapDauVao > 0 ? Math.min(100, Math.round((khauTruRong / tongNhapDauVao) * 1000) / 10) : 0;
    const tyLeConLaiPct =
      tongNhapDauVao > 0 ? Math.max(0, Math.min(100, Math.round((tonKho / tongNhapDauVao) * 1000) / 10)) : 0;

    // Đếm số lớp đã áp thực tế
    const appliedTargets = new Set<string>();
    for (const [k, net] of netByTarget.entries()) {
      if (net > 0) appliedTargets.add(k);
    }
    for (const alloc of itemAllocs) {
      appliedTargets.add(`sim_class:${alloc.sim_id}`);
    }
    const soLopDaAp = appliedTargets.size;

    const dinhMuc = Math.max(1, Number(c.dinh_muc_mac_dinh) || 1);
    const tbMoiLop =
      soLopDaAp > 0 && khauTruRong > 0
        ? Math.round((khauTruRong / soLopDaAp) * 10) / 10
        : dinhMuc;

    const soLopConDapUng = tbMoiLop > 0 ? Math.floor(tonKho / tbMoiLop) : 0;

    // Tốc độ tiêu hao (ưu tiên cửa sổ 30 ngày, dự phòng 90 ngày)
    let tocDoNgay = 0;
    if (tieuHao30Ngay > 0) {
      tocDoNgay = tieuHao30Ngay / 30;
    } else if (tieuHao90Ngay > 0) {
      tocDoNgay = tieuHao90Ngay / 90;
    }
    const tocDoTieuHaoNgay = Math.round(tocDoNgay * 100) / 100;
    const tocDoTieuHaoTuan = Math.round(tocDoNgay * 7 * 10) / 10;

    let soNgayDuKienHet: number | null = null;
    let ngayDuKienHet = '';
    if (tonKho <= 0) {
      soNgayDuKienHet = 0;
      ngayDuKienHet = today;
    } else if (tocDoNgay > 0) {
      soNgayDuKienHet = Math.floor(tonKho / tocDoNgay);
      ngayDuKienHet = addDaysYmd(today, soNgayDuKienHet);
    }

    const nguongCanhBao =
      Number(c.nguong_canh_bao) > 0
        ? Number(c.nguong_canh_bao)
        : Math.max(dinhMuc * 3, Math.ceil(tongNhapDauVao * 0.2));

    let mucCanhBao: ConsumableAlertLevel = 'An toàn';
    if (tonKho <= 0) {
      mucCanhBao = 'Hết hàng';
    } else if (
      tonKho <= Math.max(1, Math.ceil(nguongCanhBao * 0.5)) ||
      tyLeConLaiPct <= 15 ||
      (soNgayDuKienHet !== null && soNgayDuKienHet <= 7)
    ) {
      mucCanhBao = 'Nguy cấp';
    } else if (
      tonKho <= nguongCanhBao ||
      tyLeConLaiPct <= 30 ||
      (soNgayDuKienHet !== null && soNgayDuKienHet <= 21)
    ) {
      mucCanhBao = 'Sắp hết';
    }

    const targetStock = Math.max(
      tongNhapDauVao,
      Math.ceil(tocDoNgay * 45),
      nguongCanhBao * 3
    );
    const deXuatNhapThem =
      mucCanhBao === 'An toàn' ? 0 : Math.max(1, Math.ceil(targetStock - tonKho));

    return {
      consumable: c,
      tong_nhap_dau_vao: tongNhapDauVao,
      tong_da_khau_tru: tongDaKhauTru,
      tong_hoan_tra: tongHoanTra,
      khau_tru_rong: khauTruRong,
      ton_kho: tonKho,
      ty_le_tieu_hao_pct: tyLeTieuHaoPct,
      ty_le_con_lai_pct: tyLeConLaiPct,
      so_lop_da_ap: soLopDaAp,
      tb_moi_lop: tbMoiLop,
      so_lop_con_dap_ung: soLopConDapUng,
      tieu_hao_30_ngay: tieuHao30Ngay,
      toc_do_tieu_hao_ngay: tocDoTieuHaoNgay,
      toc_do_tieu_hao_tuan: tocDoTieuHaoTuan,
      so_ngay_du_kien_het: soNgayDuKienHet,
      ngay_du_kien_het: ngayDuKienHet,
      nguong_canh_bao: nguongCanhBao,
      muc_canh_bao: mucCanhBao,
      de_xuat_nhap_them: deXuatNhapThem,
      giao_dich_gan_nhat: latestTxDate,
    };
  });

  const tongNhapAll = items.reduce((acc, it) => acc + it.tong_nhap_dau_vao, 0);
  const tongKhauTruAll = items.reduce((acc, it) => acc + it.khau_tru_rong, 0);
  const tongTonKhoAll = items.reduce((acc, it) => acc + it.ton_kho, 0);

  const summary: ConsumablesForecastSummary = {
    tong_mat_hang: items.length,
    tong_nhap_dau_vao: tongNhapAll,
    tong_khau_tru_rong: tongKhauTruAll,
    tong_ton_kho: tongTonKhoAll,
    ty_le_tieu_hao_chung_pct:
      tongNhapAll > 0 ? Math.min(100, Math.round((tongKhauTruAll / tongNhapAll) * 1000) / 10) : 0,
    so_het_hang: items.filter((it) => it.muc_canh_bao === 'Hết hàng').length,
    so_nguy_cap: items.filter((it) => it.muc_canh_bao === 'Nguy cấp').length,
    so_sap_het: items.filter((it) => it.muc_canh_bao === 'Sắp hết').length,
    so_an_toan: items.filter((it) => it.muc_canh_bao === 'An toàn').length,
    so_phieu_khau_tru: transactions.filter((tx) => tx.loai === 'Khấu trừ lớp').length,
    so_mat_hang_can_nhap: items.filter((it) => it.de_xuat_nhap_them > 0).length,
  };

  return { items, summary };
}

/**
 * Sắp xếp danh sách dự báo theo mức độ ưu tiên cần nhập kho trước.
 */
export function sortForecastByUrgency(items: ConsumableForecastItem[]): ConsumableForecastItem[] {
  return [...items].sort((a, b) => {
    const pDiff = ALERT_PRIORITY[a.muc_canh_bao] - ALERT_PRIORITY[b.muc_canh_bao];
    if (pDiff !== 0) return pDiff;
    if (a.so_ngay_du_kien_het !== null && b.so_ngay_du_kien_het !== null) {
      if (a.so_ngay_du_kien_het !== b.so_ngay_du_kien_het) {
        return a.so_ngay_du_kien_het - b.so_ngay_du_kien_het;
      }
    } else if (a.so_ngay_du_kien_het !== null) {
      return -1;
    } else if (b.so_ngay_du_kien_het !== null) {
      return 1;
    }
    return a.ty_le_con_lai_pct - b.ty_le_con_lai_pct;
  });
}
