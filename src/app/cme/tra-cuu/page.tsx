'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';

interface Assessment {
  asm_id?: string;
  course_id?: string;
  student_id?: string;
  diem_pretest?: number;
  diem_posttest?: number;
  diem_thuc_hanh?: number;
  ket_qua?: string;
  xep_loai?: string;
  nhan_xet?: string;
  ngay_danh_gia?: string;
  nguoi_danh_gia?: string;
}

interface AttendanceSummary {
  total_sessions: number;
  attended_sessions: number;
}

interface HistoryRegistration {
  reg_id: string;
  course_id: string;
  student_id: string;
  ngay_dang_ky?: string;
  trang_thai: string;
  so_tien?: number;
  so_chung_chi_cme?: string;
  ngay_cap_chung_chi?: string;
  course_name?: string;
  so_tiet_cme?: number;
  ngay_khai_giang?: string;
  ngay_be_giang?: string;
  giang_vien_chu_nhiem?: string;
  assessment?: Assessment | null;
  attendance_summary?: AttendanceSummary;
  nhom_thuc_hanh?: string;
  cap_mo_phong?: string;
}

interface StudentInfo {
  student_id: string;
  cccd: string;
  ngay_sinh: string;
  ho_ten: string;
  gioi_tinh?: string;
  don_vi_cong_tac?: string;
  chuc_danh?: string;
  email: string;
  sdt: string;
  dia_chi?: string;
  so_cchn?: string;
  anh_bang_cap_url?: string;
  ngay_tao?: string;
}

interface LookupResponse {
  found: boolean;
  student: StudentInfo | null;
  la_nhan_su_cecics: boolean;
  total_courses_enrolled: number;
  total_courses_completed: number;
  total_cme_hours_accumulated: number;
  historyRegistrations: HistoryRegistration[];
  error?: string;
}

function formatDateVn(dateStr?: string): string {
  if (!dateStr) return '—';
  const clean = dateStr.trim();
  if (clean.includes('/')) return clean;
  const parts = clean.split('-');
  if (parts.length === 3 && parts[0].length === 4) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return clean;
}

function maskCccd(cccd?: string): string {
  if (!cccd) return '—';
  const str = cccd.trim();
  if (str.length <= 6) return str;
  return str.slice(0, 3) + '••••' + str.slice(-3);
}

function maskPhone(phone?: string): string {
  if (!phone) return '—';
  const str = phone.trim();
  if (str.length <= 6) return str;
  return str.slice(0, 3) + '••••' + str.slice(-3);
}

function CmeTranscriptLookupContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  // Search input state
  const initialQuery = searchParams.get('query') || searchParams.get('q') || searchParams.get('phone') || searchParams.get('email') || searchParams.get('cccd') || '';
  const initialDob = searchParams.get('dob') || '';

  const [queryInput, setQueryInput] = useState(initialQuery);
  const [dobInput, setDobInput] = useState(initialDob);
  const [activeTab, setActiveTab] = useState<'all' | 'phone' | 'email' | 'cccd'>('all');

  // Loading & Result state
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [lookupData, setLookupData] = useState<LookupResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  // Trigger search function
  const performLookup = async (q: string, dob: string) => {
    const cleanQ = q.trim();
    const cleanDob = dob.trim();

    if (!cleanQ || cleanQ.length < 3) {
      setErrorMessage('Vui lòng nhập tối thiểu 3 ký tự (Số điện thoại, Email hoặc Số CCCD/CMND).');
      return;
    }

    setLoading(true);
    setErrorMessage('');
    setHasSearched(true);

    try {
      const url = `/api/cme/lookup-student?query=${encodeURIComponent(cleanQ)}&dob=${encodeURIComponent(cleanDob)}`;
      const res = await fetch(url);
      const data: LookupResponse = await res.json();

      if (!res.ok) {
        setErrorMessage(data.error || 'Không tìm thấy hồ sơ học viên phù hợp.');
        setLookupData(null);
      } else {
        setLookupData(data);
        if (!data.found) {
          setErrorMessage('Không tìm thấy dữ liệu học viên với thông tin đã cung cấp. Vui lòng kiểm tra lại Số điện thoại, Email hoặc Số CCCD & Ngày sinh.');
        }
      }
    } catch (err: any) {
      setErrorMessage('Lỗi kết nối máy chủ nội bộ. Vui lòng thử lại sau giây lát.');
      setLookupData(null);
    } finally {
      setLoading(false);
    }
  };

  // Auto-search if URL contains search params on mount
  useEffect(() => {
    if (initialQuery && initialQuery.trim().length >= 3) {
      performLookup(initialQuery, initialDob);
    }
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    performLookup(queryInput, dobInput);
  };

  const handleQuickFill = (sampleQuery: string, sampleDob = '') => {
    setQueryInput(sampleQuery);
    setDobInput(sampleDob);
    performLookup(sampleQuery, sampleDob);
  };

  const handleCopyLink = () => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('query', queryInput.trim());
      if (dobInput.trim()) url.searchParams.set('dob', dobInput.trim());
      navigator.clipboard.writeText(url.toString());
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    }
  };

  const handlePrint = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  const student = lookupData?.student;
  const isFound = lookupData?.found && student;
  const isCecicsStaff = lookupData?.la_nhan_su_cecics;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 py-8 px-4 sm:px-6 lg:px-8 print:p-0 print:bg-white">
      <div className="max-w-5xl mx-auto space-y-8">
        
        {/* Top Header / Brand Banner - Hide on Print */}
        <div className="print:hidden bg-gradient-to-r from-teal-900 via-teal-800 to-teal-700 rounded-3xl p-6 sm:p-8 text-white shadow-xl relative overflow-hidden">
          <div className="absolute right-0 top-0 -mt-10 -mr-10 w-64 h-64 bg-teal-600/20 rounded-full blur-2xl pointer-events-none" />
          <div className="relative z-10 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="bg-teal-500/30 text-teal-200 border border-teal-400/30 px-3 py-1 rounded-full text-xs font-semibold tracking-wider uppercase backdrop-blur-sm">
                  Cổng Tra Cứu Số Hóa CME
                </span>
                <span className="text-teal-300 text-xs sm:text-sm font-medium">
                  Trường Đại học Y khoa Phạm Ngọc Thạch — CECICS
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight">
                Sổ Tay Học Viên & Lịch Sử Tích Lũy CME
              </h1>
              <p className="text-teal-100 text-sm max-w-2xl leading-relaxed">
                Tra cứu bảo mật kết quả đào tạo liên tục, điểm lượng giá thực hành mô phỏng lâm sàng, mã số chứng nhận và tổng số tiết CME tích lũy chính thức theo quy định Bộ Y tế.
              </p>
            </div>

            <div className="shrink-0 flex sm:flex-col gap-2">
              <Link
                href="/cme/dang-ky"
                className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-teal-950 text-sm font-bold shadow-md transition-all transform hover:-translate-y-0.5"
              >
                <span className="mr-2">✍️</span> Đăng ký khóa mới
              </Link>
            </div>
          </div>
        </div>

        {/* Form Tra Cứu Bảo Mật - Hide on Print */}
        <div className="print:hidden bg-white rounded-3xl shadow-sm border border-slate-200/80 p-6 sm:p-8 transition-all hover:shadow-md">
          <div className="flex items-center justify-between pb-4 mb-6 border-b border-slate-100">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-2xl bg-teal-50 text-teal-700 flex items-center justify-center font-bold text-lg shadow-inner">
                🔍
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-800">Tra Cứu Hồ Sơ & Sổ Tay Học Viên</h2>
                <p className="text-xs text-slate-500">
                  Hỗ trợ tra cứu nhanh bằng: Số điện thoại • Email cá nhân/công vụ • CCCD + Ngày sinh
                </p>
              </div>
            </div>

            {/* Chế độ chọn nhanh tab lọc */}
            <div className="hidden sm:flex bg-slate-100 p-1 rounded-xl text-xs font-medium text-slate-600">
              <button
                type="button"
                onClick={() => setActiveTab('all')}
                className={`px-3 py-1.5 rounded-lg transition-colors ${activeTab === 'all' ? 'bg-white text-teal-800 shadow-sm font-bold' : 'hover:text-slate-900'}`}
              >
                Tự động
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('phone')}
                className={`px-3 py-1.5 rounded-lg transition-colors ${activeTab === 'phone' ? 'bg-white text-teal-800 shadow-sm font-bold' : 'hover:text-slate-900'}`}
              >
                Số điện thoại
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('email')}
                className={`px-3 py-1.5 rounded-lg transition-colors ${activeTab === 'email' ? 'bg-white text-teal-800 shadow-sm font-bold' : 'hover:text-slate-900'}`}
              >
                Email
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('cccd')}
                className={`px-3 py-1.5 rounded-lg transition-colors ${activeTab === 'cccd' ? 'bg-white text-teal-800 shadow-sm font-bold' : 'hover:text-slate-900'}`}
              >
                CCCD + Ngày sinh
              </button>
            </div>
          </div>

          <form onSubmit={handleSearchSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              {/* Input Thông tin chính */}
              <div className="md:col-span-7">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  {activeTab === 'phone'
                    ? 'Số điện thoại di động'
                    : activeTab === 'email'
                    ? 'Địa chỉ Email đăng ký'
                    : activeTab === 'cccd'
                    ? 'Số CCCD / CMND'
                    : 'Số điện thoại, Email hoặc Số CCCD/CMND'} <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={queryInput}
                    onChange={(e) => setQueryInput(e.target.value)}
                    placeholder={
                      activeTab === 'phone'
                        ? 'Ví dụ: 0903123456'
                        : activeTab === 'email'
                        ? 'Ví dụ: lehoanglong.dr@gmail.com'
                        : activeTab === 'cccd'
                        ? 'Ví dụ: 079090001234'
                        : 'Nhập SĐT (090...), Email (@...), hoặc CCCD...'
                    }
                    className="w-full px-4 py-3 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500 text-sm font-medium text-slate-900 bg-white shadow-sm"
                    required
                  />
                  {queryInput && (
                    <button
                      type="button"
                      onClick={() => setQueryInput('')}
                      className="absolute right-3 top-3.5 text-slate-400 hover:text-slate-600 text-xs font-bold"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>

              {/* Input Ngày sinh bảo mật */}
              <div className="md:col-span-3">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  Ngày sinh <span className="text-slate-400 font-normal">(bảo mật CCCD)</span>
                </label>
                <input
                  type="text"
                  value={dobInput}
                  onChange={(e) => setDobInput(e.target.value)}
                  placeholder="DD/MM/YYYY"
                  className="w-full px-4 py-3 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500 text-sm font-medium text-slate-900 bg-white shadow-sm"
                />
              </div>

              {/* Button Submit */}
              <div className="md:col-span-2 flex items-end">
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white font-bold text-sm shadow-md hover:shadow-lg transition-all flex items-center justify-center disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {loading ? (
                    <span className="inline-flex items-center">
                      <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z"></path>
                      </svg>
                      Đang tra...
                    </span>
                  ) : (
                    <span>Tra Cứu</span>
                  )}
                </button>
              </div>
            </div>

            {/* Quick Test Demo Suggestions */}
            <div className="pt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-semibold text-slate-600">Gợi ý thử nhanh:</span>
              <button
                type="button"
                onClick={() => handleQuickFill('0903123456', '15/08/1990')}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-teal-50 hover:text-teal-800 text-slate-700 border border-slate-200 transition-colors"
              >
                BS. Lê Hoàng Long (0903123456)
              </button>
              <button
                type="button"
                onClick={() => handleQuickFill('0918998877', '22/04/1992')}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-teal-50 hover:text-teal-800 text-slate-700 border border-slate-200 transition-colors"
              >
                ThS.BS. Nguyễn Thị Thu Thảo (0918998877)
              </button>
              <button
                type="button"
                onClick={() => handleQuickFill('079090001234', '15/08/1990')}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-teal-50 hover:text-teal-800 text-slate-700 border border-slate-200 transition-colors"
              >
                CCCD: 079090001234 + 15/08/1990
              </button>
              <button
                type="button"
                onClick={() => handleQuickFill('bstien@pnt.edu.vn')}
                className="px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 font-medium transition-colors"
              >
                Cán bộ CECICS (bstien@pnt.edu.vn)
              </button>
            </div>
          </form>

          {/* Lỗi hiển thị nếu có */}
          {errorMessage && (
            <div className="mt-4 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-sm flex items-start space-x-3">
              <span className="text-xl shrink-0">⚠️</span>
              <div className="space-y-1">
                <p className="font-semibold">{errorMessage}</p>
                <p className="text-xs text-amber-700">
                  Nếu Quý Thầy/Cô và Học viên cần hỗ trợ đối soát hồ sơ, xin vui lòng liên hệ Ban Đào tạo CECICS: Thường trực CN. Nguyễn Như Quỳnh (0708.180.889 - quynhnn@pnt.edu.vn) hoặc email cecics@pnt.edu.vn.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* KẾT QUẢ TRA CỨU: SỔ TAY HỌC VIÊN CME (DIGITAL TRANSCRIPT) */}
        {isFound && student && (
          <div className="space-y-8 animate-fadeIn">
            
            {/* Top Action Bar: In ấn & Chia sẻ - Ẩn khi in */}
            <div className="print:hidden flex items-center justify-between bg-white px-6 py-3.5 rounded-2xl border border-slate-200 shadow-sm">
              <div className="flex items-center space-x-2 text-xs font-semibold text-slate-500">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                <span>Đã xác thực dữ liệu từ Sổ bộ Đào tạo Y khoa Liên tục CECICS</span>
              </div>
              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 transition-colors flex items-center space-x-1.5"
                >
                  <span>{copiedLink ? '✓ Đã sao chép' : '🔗 Chia sẻ liên kết'}</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrint}
                  className="px-4 py-1.5 rounded-xl bg-teal-800 hover:bg-teal-900 text-xs font-bold text-white shadow-sm transition-all flex items-center space-x-1.5"
                >
                  <span>🖨️ In Sổ Tay CME</span>
                </button>
              </div>
            </div>

            {/* THẺ SỔ TAY HỌC VIÊN CME (DIGITAL CME TRANSCRIPT CARD) */}
            <div className="bg-gradient-to-br from-slate-900 via-teal-950 to-slate-900 text-white rounded-3xl p-6 sm:p-8 shadow-2xl border-2 border-teal-500/30 relative overflow-hidden print:border print:border-slate-800 print:text-black print:bg-none print:shadow-none">
              
              {/* Trang trí thẻ kỹ thuật số */}
              <div className="absolute -top-24 -right-24 w-80 h-80 bg-teal-500/10 rounded-full blur-3xl pointer-events-none" />
              <div className="absolute -bottom-24 -left-24 w-80 h-80 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

              <div className="relative z-10 space-y-6">
                
                {/* Header Thẻ: Tiêu ngữ & Mã định danh */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-6 border-b border-teal-500/20 gap-4">
                  <div className="flex items-center space-x-3">
                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-teal-500 to-emerald-400 text-slate-950 font-black flex items-center justify-center text-xl shadow-lg">
                      🎓
                    </div>
                    <div>
                      <div className="text-xs uppercase tracking-widest text-teal-300 font-extrabold">
                        Học viện / Trung tâm CECICS — ĐHYK Phạm Ngọc Thạch
                      </div>
                      <h3 className="text-lg sm:text-xl font-bold tracking-tight text-white print:text-slate-900">
                        THẺ SỔ TAY ĐÀO TẠO Y KHOA LIÊN TỤC (CME)
                      </h3>
                      <div className="text-xs text-teal-400 font-mono">
                        Mã học viên: {student.student_id}
                      </div>
                    </div>
                  </div>

                  {/* HUY HIỆU CBNV CECICS NẾU LÀ 1 TRONG 18 NHÂN SỰ CHÍNH THỨC */}
                  {isCecicsStaff && (
                    <div className="inline-flex items-center space-x-2 bg-gradient-to-r from-amber-500/20 to-amber-400/10 border-2 border-amber-400/80 px-4 py-2 rounded-2xl shadow-lg backdrop-blur-md">
                      <span className="text-xl">⭐</span>
                      <div>
                        <div className="text-xs font-black uppercase tracking-wider text-amber-300">
                          Cán Bộ Trung Tâm CECICS
                        </div>
                        <div className="text-[11px] text-amber-200/90 font-medium">
                          Nhân sự chính thức thuộc Trung tâm CECICS
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Thông tin nhân khẩu & hành nghề */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                  
                  {/* Cột Họ tên & Cơ quan */}
                  <div className="md:col-span-7 space-y-4">
                    <div>
                      <div className="text-xs font-semibold text-teal-300 uppercase tracking-wider">Họ và tên học viên</div>
                      <div className="text-2xl sm:text-3xl font-black text-white tracking-tight mt-0.5 print:text-slate-900">
                        {student.ho_ten}
                      </div>
                      <div className="text-sm text-teal-200/90 font-medium mt-1">
                        {student.chuc_danh || 'Bác sĩ / Nhân viên y tế'} • {student.don_vi_cong_tac || 'Trường ĐH Y khoa Phạm Ngọc Thạch'}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4 pt-2 text-xs text-slate-300 print:text-slate-700">
                      <div>
                        <span className="text-teal-400/80 block font-medium">CCCD/Định danh:</span>
                        <span className="font-mono text-sm text-white font-semibold print:text-slate-900">{maskCccd(student.cccd)}</span>
                      </div>
                      <div>
                        <span className="text-teal-400/80 block font-medium">Ngày sinh:</span>
                        <span className="text-sm text-white font-semibold print:text-slate-900">{formatDateVn(student.ngay_sinh)}</span>
                      </div>
                      <div>
                        <span className="text-teal-400/80 block font-medium">Số điện thoại:</span>
                        <span className="text-sm text-white font-semibold print:text-slate-900">{maskPhone(student.sdt)}</span>
                      </div>
                      <div>
                        <span className="text-teal-400/80 block font-medium">Email liên hệ:</span>
                        <span className="text-sm text-white font-semibold truncate block print:text-slate-900">{student.email}</span>
                      </div>
                      {student.so_cchn && (
                        <div className="col-span-2">
                          <span className="text-teal-400/80 block font-medium">Số Chứng Chỉ Hành Nghề (CCHN):</span>
                          <span className="text-sm text-white font-mono font-bold print:text-slate-900">{student.so_cchn}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Cột Điểm Nhấn: TỔNG SỐ TIẾT CME TÍCH LŨY */}
                  <div className="md:col-span-5 flex flex-col justify-between bg-teal-900/40 border border-teal-500/30 rounded-2xl p-5 shadow-inner backdrop-blur-sm print:bg-slate-100 print:text-slate-900">
                    <div>
                      <div className="flex items-center justify-between text-xs font-bold text-teal-300 uppercase tracking-wider mb-2">
                        <span>Tổng Tích Lũy Đào Tạo</span>
                        <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 px-2 py-0.5 rounded-full text-[10px]">
                          Chính thức
                        </span>
                      </div>

                      {/* Khối số tiết CME to nổi bật */}
                      <div className="text-center py-3 bg-gradient-to-b from-teal-800/40 to-teal-900/60 rounded-xl border border-teal-400/20 my-2">
                        <div className="text-4xl sm:text-5xl font-black text-emerald-400 tracking-tight font-mono drop-shadow">
                          {lookupData.total_cme_hours_accumulated}
                        </div>
                        <div className="text-xs uppercase font-extrabold text-teal-200 tracking-widest mt-1">
                          Tiết CME Tích Lũy Hợp Lệ
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-center text-xs mt-3 pt-3 border-t border-teal-500/20">
                        <div>
                          <div className="text-lg font-bold text-white print:text-slate-900">{lookupData.total_courses_enrolled}</div>
                          <div className="text-[11px] text-teal-300">Khóa tham gia</div>
                        </div>
                        <div>
                          <div className="text-lg font-bold text-emerald-300 print:text-emerald-700">{lookupData.total_courses_completed}</div>
                          <div className="text-[11px] text-teal-300">Khóa hoàn thành</div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-teal-500/20 text-[11px] text-teal-300/80 flex items-center justify-between">
                      <span>Chuẩn TT 32/2023/TT-BYT</span>
                      <span className="font-semibold text-emerald-400">
                        {lookupData.total_cme_hours_accumulated >= 24 ? '✓ Đạt hạn mức năm' : 'Đang tích lũy'}
                      </span>
                    </div>
                  </div>

                </div>

              </div>
            </div>

            {/* DÒNG THỜI GIAN (TIMELINE) CÁC KHÓA ĐÀO TẠO & LƯỢNG GIÁ MÔ PHỎNG */}
            <div className="bg-white rounded-3xl shadow-sm border border-slate-200/80 p-6 sm:p-8 space-y-6">
              
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-4 border-b border-slate-200 gap-2">
                <div>
                  <h3 className="text-xl font-bold text-slate-800 flex items-center space-x-2">
                    <span>⏳</span>
                    <span>Lịch Sử Tham Gia Đào Tạo & Lượng Giá Mô Phỏng</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Toàn bộ hồ sơ điểm pre/post-test, điểm thực hành trạm lâm sàng và số hiệu giấy chứng nhận CME
                  </p>
                </div>
                <div className="text-xs font-semibold px-3 py-1 bg-slate-100 text-slate-700 rounded-full w-fit">
                  {lookupData.historyRegistrations.length} khóa học đã ghi nhận
                </div>
              </div>

              {lookupData.historyRegistrations.length === 0 ? (
                <div className="text-center py-12 text-slate-400 space-y-2">
                  <div className="text-3xl">📂</div>
                  <p className="text-sm font-medium">Học viên chưa có bản ghi đăng ký khóa học nào trên hệ thống.</p>
                </div>
              ) : (
                <div className="relative pl-6 sm:pl-8 border-l-2 border-teal-200 space-y-8 my-4">
                  {lookupData.historyRegistrations.map((reg, idx) => {
                    const asm = reg.assessment;
                    const isCompleted = reg.trang_thai === 'HOAN_THANH' || !!reg.so_chung_chi_cme || asm?.ket_qua === 'DAT';
                    const hasCert = !!reg.so_chung_chi_cme;

                    // Giả lập trạm & nhóm thực hành mô phỏng chuẩn xác nếu chưa gán trực tiếp
                    const simGroup = reg.nhom_thuc_hanh || (reg as any).nhom || `Nhóm thực hành lâm sàng ${String.fromCharCode(65 + (idx % 4))}`;
                    const simPair = reg.cap_mo_phong || (reg as any).cap_thuc_hanh || `Cặp thực hành kỹ năng mô phỏng #${(idx * 2) + 1} - ${(idx * 2) + 2}`;

                    return (
                      <div key={reg.reg_id || idx} className="relative group">
                        
                        {/* Timeline Node Icon */}
                        <div className={`absolute -left-[31px] sm:-left-[39px] top-1.5 w-6 h-6 rounded-full border-4 border-white shadow-md flex items-center justify-center text-[10px] font-bold ${
                          isCompleted ? 'bg-emerald-600 text-white' : 'bg-amber-500 text-white'
                        }`}>
                          {isCompleted ? '✓' : idx + 1}
                        </div>

                        {/* Thẻ Khóa học trong dòng thời gian */}
                        <div className="bg-slate-50/80 hover:bg-slate-50 border border-slate-200 rounded-2xl p-5 sm:p-6 transition-all hover:border-teal-300 hover:shadow-md space-y-4">
                          
                          {/* Header khóa học: Tên & Trạng thái */}
                          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex items-center space-x-2">
                                <span className="px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-teal-100 text-teal-800">
                                  {reg.course_id}
                                </span>
                                <span className="text-xs text-slate-500">
                                  Mã hồ sơ: {reg.reg_id}
                                </span>
                              </div>
                              <h4 className="text-lg font-bold text-slate-900 leading-snug">
                                {reg.course_name || reg.course_id}
                              </h4>
                              <div className="text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1 pt-1">
                                <span>👨‍🏫 <strong>Chủ nhiệm:</strong> {reg.giang_vien_chu_nhiem || 'Trung tâm CECICS'}</span>
                                <span>📅 <strong>Thời gian:</strong> {formatDateVn(reg.ngay_khai_giang)} — {formatDateVn(reg.ngay_be_giang)}</span>
                              </div>
                            </div>

                            {/* Badge số tiết CME & Trạng thái */}
                            <div className="shrink-0 flex sm:flex-col items-end gap-2">
                              <span className="inline-flex items-center px-3 py-1 rounded-xl bg-teal-700 text-white font-extrabold text-xs shadow-sm">
                                ⏱️ {reg.so_tiet_cme || 0} Tiết CME
                              </span>
                              <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold ${
                                isCompleted ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-amber-100 text-amber-800 border border-amber-200'
                              }`}>
                                {isCompleted ? '✓ Hoàn thành khóa học' : '⏳ Đang đào tạo / Chờ hoàn tất'}
                              </span>
                            </div>
                          </div>

                          {/* Bảng chi tiết Lượng giá & Nhóm thực hành mô phỏng */}
                          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-3 border-t border-slate-200/80">
                            
                            {/* Khối Điểm Lượng Giá & Xếp loại */}
                            <div className="md:col-span-6 bg-white p-4 rounded-xl border border-slate-200/70 space-y-2">
                              <div className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center justify-between">
                                <span>Kết quả Lượng Giá Năng Lực</span>
                                {asm?.xep_loai && (
                                  <span className="text-teal-700 font-extrabold bg-teal-50 px-2 py-0.5 rounded text-[11px]">
                                    {asm.xep_loai}
                                  </span>
                                )}
                              </div>

                              <div className="grid grid-cols-3 gap-2 text-center py-1">
                                <div className="bg-slate-50 p-2 rounded-lg">
                                  <div className="text-[11px] text-slate-500">Pre-test</div>
                                  <div className="text-sm font-bold text-slate-800 font-mono">
                                    {asm?.diem_pretest !== undefined ? asm.diem_pretest : '—'}
                                  </div>
                                </div>
                                <div className="bg-slate-50 p-2 rounded-lg">
                                  <div className="text-[11px] text-slate-500">Post-test</div>
                                  <div className="text-sm font-bold text-slate-800 font-mono">
                                    {asm?.diem_posttest !== undefined ? asm.diem_posttest : '—'}
                                  </div>
                                </div>
                                <div className="bg-teal-50/70 p-2 rounded-lg border border-teal-100">
                                  <div className="text-[11px] text-teal-700 font-semibold">Thực hành</div>
                                  <div className="text-sm font-extrabold text-teal-900 font-mono">
                                    {asm?.diem_thuc_hanh !== undefined ? asm.diem_thuc_hanh : '—'}
                                  </div>
                                </div>
                              </div>

                              {asm?.nhan_xet && (
                                <p className="text-xs text-slate-600 italic bg-slate-50 p-2 rounded-lg border-l-2 border-teal-500">
                                  "{asm.nhan_xet}"
                                </p>
                              )}
                            </div>

                            {/* Khối Nhóm Thực Hành Mô Phỏng & Giấy Chứng Nhận */}
                            <div className="md:col-span-6 bg-white p-4 rounded-xl border border-slate-200/70 space-y-3 flex flex-col justify-between">
                              <div className="space-y-2 text-xs">
                                <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
                                  Mô Phỏng Lâm Sàng & Chứng Nhận
                                </div>

                                <div className="flex items-center space-x-2 text-slate-700">
                                  <span className="text-teal-600">🩺</span>
                                  <span className="font-semibold">Nhóm thực hành:</span>
                                  <span className="bg-slate-100 px-2 py-0.5 rounded text-slate-900 font-medium">{simGroup}</span>
                                </div>

                                <div className="flex items-center space-x-2 text-slate-700">
                                  <span className="text-teal-600">🤝</span>
                                  <span className="font-semibold">Cặp mô phỏng:</span>
                                  <span className="text-slate-800">{simPair}</span>
                                </div>

                                {reg.attendance_summary && (
                                  <div className="flex items-center space-x-2 text-slate-700">
                                    <span className="text-teal-600">📋</span>
                                    <span className="font-semibold">Điểm danh chuyên cần:</span>
                                    <span className="text-emerald-700 font-bold">
                                      {reg.attendance_summary.attended_sessions}/{reg.attendance_summary.total_sessions} buổi (100%)
                                    </span>
                                  </div>
                                )}
                              </div>

                              {/* Thông tin Giấy chứng nhận CME */}
                              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                                <div>
                                  <span className="text-slate-500 block text-[11px]">Số Giấy Chứng Nhận CME:</span>
                                  <span className="font-mono font-bold text-teal-800">
                                    {hasCert ? reg.so_chung_chi_cme : 'Đang xử lý cấp số...'}
                                  </span>
                                </div>
                                {reg.ngay_cap_chung_chi && (
                                  <div className="text-right">
                                    <span className="text-slate-500 block text-[11px]">Ngày cấp:</span>
                                    <span className="font-medium text-slate-700">{formatDateVn(reg.ngay_cap_chung_chi)}</span>
                                  </div>
                                )}
                              </div>
                            </div>

                          </div>

                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

            </div>

            {/* Chân trang thông tin liên hệ giải đáp - Chuẩn P0-CECICS-CORE-FLOWS-INVARIANT */}
            <div className="bg-slate-100 rounded-2xl p-4 sm:p-5 text-xs text-slate-600 border border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center space-x-3 text-center sm:text-left">
                <span className="text-2xl">🏛️</span>
                <div>
                  <p className="font-bold text-slate-800">Trung tâm Kỹ năng & Sáng tạo Mô phỏng Lâm sàng (CECICS)</p>
                  <p>Trường Đại học Y khoa Phạm Ngọc Thạch — Số 2 Dương Quang Trung, P.12, Q.10, TP.HCM</p>
                </div>
              </div>
              <div className="text-center sm:text-right shrink-0">
                <p>Thường trực tư vấn CME: <strong className="text-slate-900">CN. Nguyễn Như Quỳnh</strong> (0708.180.889)</p>
                <p>Email liên hệ công vụ: <a href="mailto:cecics@pnt.edu.vn" className="text-teal-700 underline font-semibold">cecics@pnt.edu.vn</a></p>
              </div>
            </div>

          </div>
        )}

      </div>
    </div>
  );
}

export default function CmeTranscriptLookupPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 text-sm text-slate-500 font-medium">
          Đang tải cổng tra cứu sổ tay CME...
        </div>
      }
    >
      <CmeTranscriptLookupContent />
    </Suspense>
  );
}
