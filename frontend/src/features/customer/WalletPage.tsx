import {Modal} from "../../components/Modal";
import {Link} from "react-router-dom";
import {orderCode} from "./order-code";
import React, { useEffect, useState } from "react";
import { CustomerSubNav } from "./CustomerSubNav";
import { useWallet, TopupQrResponse } from "./walletService";
import { CopyButton } from "../../components/CopyButton";
import {
  Wallet,
  ArrowDownLeft,
  ArrowUpRight,
  PlusCircle,
  CreditCard,
  Building,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  History,
  Sparkles,
  QrCode,
  Trash2,
  ExternalLink,
  Plus,
} from "lucide-react";

const PRESET_AMOUNTS = [50000, 100000, 200000, 500000, 1000000];

const VIETNAM_BANKS = [
  { code: "VCB", name: "Vietcombank (Ngoại thương)" },
  { code: "MB", name: "MB Bank (Quân đội)" },
  { code: "TCB", name: "Techcombank (Kỹ thương)" },
  { code: "BIDV", name: "BIDV (Đầu tư & Phát triển)" },
  { code: "CTG", name: "VietinBank (Công thương)" },
  { code: "ACB", name: "ACB (Á Châu)" },
  { code: "VPB", name: "VPBank (Việt Nam Thịnh Vượng)" },
  { code: "TPB", name: "TPBank (Tiên Phong)" },
];

export function WalletPage() {
  const {
    balance_vnd,
    bank_links,
    transactions,
    loading,
    error,
    hasLoaded,
    reload,
    createTopupQr,
    addBankLink,
    deleteBankLink,
  } = useWallet();

  const [activeMainTab, setActiveMainTab] = useState<"wallet" | "banks">("wallet");
  const [showBalance, setShowBalance] = useState(true);
  const [activeFilter, setActiveFilter] = useState<"ALL" | "REFUND" | "TOPUP" | "PAYMENT" | "WITHDRAW">("ALL");

  // TOPUP VIA SEPAY STATE
  const [showTopupModal, setShowTopupModal] = useState(false);
  const [topupAmount, setTopupAmount] = useState<number>(200000);
  const [customAmountText, setCustomAmountText] = useState("");
  const [topupLoading, setTopupLoading] = useState(false);
  const [topupQrData, setTopupQrData] = useState<TopupQrResponse | null>(null);
  const [topupError, setTopupError] = useState("");
  const [refreshNotice, setRefreshNotice] = useState("");
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!topupQrData?.expires_at) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [topupQrData?.expires_at]);

  // ADD BANK LINK STATE
  const [showAddBankModal, setShowAddBankModal] = useState(false);
  const [newBankCode, setNewBankCode] = useState(VIETNAM_BANKS[0].code);
  const [newAccountNumber, setNewAccountNumber] = useState("");
  const [newAccountHolder, setNewAccountHolder] = useState("");
  const [newIsDefault, setNewIsDefault] = useState(true);
  const [bankLinkError, setBankLinkError] = useState("");
  const [bankLinkLoading, setBankLinkLoading] = useState(false);

  // Filtered transactions
  const filteredTransactions = transactions.filter((tx) => {
    if (activeFilter === "ALL") return true;
    return tx.type === activeFilter;
  });

  // D-194: whole đồng only, digits only. "50000.00", "50.000", "-50000" or "1e5" stop at the field.
  const customAmountTrimmed = customAmountText.trim();
  const customAmount = /^\d{1,12}$/.test(customAmountTrimmed) ? Number(customAmountTrimmed) : null;
  const customAmountInvalid = customAmountTrimmed !== "" && customAmount === null;
  const finalAmount = customAmountTrimmed ? customAmount : topupAmount;

  // Handle SePay QR creation
  const handleGenerateTopupQr = async () => {
    setTopupError("");
    if (customAmountInvalid || finalAmount === null) {
      setTopupError("Nhập số tiền nguyên đồng, chỉ gồm chữ số. Ví dụ: 50000.");
      return;
    }
    if (finalAmount < 10000) {
      setTopupError("Vui lòng chọn hoặc nhập số tiền tối thiểu 10.000 ₫.");
      return;
    }

    setTopupLoading(true);
    try {
      const res = await createTopupQr(finalAmount);
      setTopupQrData(res);
    } catch (err: any) {
      setTopupError(err?.message || "Không thể khởi tạo mã nạp SePay.");
    } finally {
      setTopupLoading(false);
    }
  };

  function closeBank() {
    setNewAccountNumber("");
    setNewAccountHolder("");
    setNewBankCode(VIETNAM_BANKS[0].code);
    setNewIsDefault(true);
    setBankLinkError("");
    setShowAddBankModal(false);
  }

  function closeTopup() {
    setShowTopupModal(false);
    setCustomAmountText("");
  }

  // Handle Add Bank Link
  const handleAddBankSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBankLinkError("");
    if (!newAccountNumber.trim() || !newAccountHolder.trim()) {
      setBankLinkError("Vui lòng nhập đầy đủ số tài khoản và họ tên chủ thẻ.");
      return;
    }

    setBankLinkLoading(true);
    try {
      await addBankLink({
        bank_code: newBankCode,
        account_number: newAccountNumber.trim(),
        account_holder: newAccountHolder.trim().toUpperCase(),
        is_default: newIsDefault,
      });
      closeBank();
    } catch (err: any) {
      setBankLinkError(err?.message || "Lỗi liên kết tài khoản ngân hàng.");
    } finally {
      setBankLinkLoading(false);
    }
  };

  return (
    <div className="container mx-auto px-4 py-6 max-w-5xl space-y-6 text-slate-800">
      <CustomerSubNav />

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2 m-0">
            <Wallet className="text-purple-600" size={26} />
            Ví của tôi
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void reload()}
          disabled={loading}
          className="text-xs text-slate-600 hover:text-slate-900 flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer transition shadow-2xs"
        >
          <RotateCcw size={13} className={loading ? "animate-spin" : ""} /> Làm mới dữ liệu
        </button>
      </div>

      {error && <p role="alert">{error}{hasLoaded ? " Đang hiển thị dữ liệu lần tải thành công gần nhất." : ""}</p>}
      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setActiveMainTab("wallet")}
          className={`pb-3 px-4 text-xs font-bold border-b-2 bg-transparent transition cursor-pointer flex items-center gap-2 ${
            activeMainTab === "wallet"
              ? "border-purple-600 text-purple-700"
              : "border-transparent text-slate-500 hover:text-slate-800"
          }`}
        >
          <CreditCard size={15} /> Giao dịch
        </button>
        <button
          type="button"
          onClick={() => setActiveMainTab("banks")}
          className={`pb-3 px-4 text-xs font-bold border-b-2 bg-transparent transition cursor-pointer flex items-center gap-2 ${
            activeMainTab === "banks"
              ? "border-purple-600 text-purple-700"
              : "border-transparent text-slate-500 hover:text-slate-800"
          }`}
        >
          <Building size={15} /> Ngân hàng liên kết ({bank_links.length})
        </button>
      </div>

      {/* TAB 1: WALLET BALANCE & TRANSACTIONS */}
      {activeMainTab === "wallet" && (
        <div className="space-y-6">
          {/* Main Grid: Card & Highlights */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
            {/* E-Wallet Card (7 cols) */}
            <div className="md:col-span-7 bg-gradient-to-br from-indigo-900 via-purple-900 to-slate-900 rounded-2xl p-6 text-white shadow-xl relative overflow-hidden flex flex-col justify-between min-h-[220px]">
              <div className="absolute top-0 right-0 -mt-10 -mr-10 w-48 h-48 bg-purple-500/20 rounded-full blur-3xl pointer-events-none" />
              <div className="absolute bottom-0 left-0 -mb-10 -ml-10 w-48 h-48 bg-pink-500/15 rounded-full blur-3xl pointer-events-none" />

              {/* Card Header */}
              {/* Balance */}
              <div className="my-4 relative z-10">
                <div className="flex items-center gap-2 text-xs text-purple-200 mb-1">
                  <span>Số dư khả dụng:</span>
                  <button
                    type="button"
                    onClick={() => setShowBalance((v) => !v)}
                    className="text-purple-300 hover:text-white bg-transparent border-0 p-0 cursor-pointer transition"
                    title={showBalance ? "Ẩn số dư" : "Hiện số dư"}
                  >
                    {showBalance ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
                <div className="text-3xl md:text-4xl font-extrabold tracking-tight text-white">
                  {!hasLoaded ? "Chưa tải được số dư" : showBalance ? `${balance_vnd.toLocaleString("vi-VN")} ₫` : "•••••••• ₫"}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-3 pt-3 border-t border-white/10 relative z-10">
                <button
                  type="button"
                  onClick={() => {
                    setTopupQrData(null);
                    setTopupError("");
                    setCustomAmountText("");
                    setShowTopupModal(true);
                  }}
                  className="flex-1 flex items-center justify-center gap-1.5 text-xs font-bold py-2.5 px-3 rounded-xl bg-purple-600 hover:bg-purple-500 text-white cursor-pointer transition shadow-md border-0"
                >
                  <QrCode size={15} /> Nạp tiền qua SePay
                </button>
                <span className="text-xs text-purple-200">Rút tiền chưa khả dụng.</span>
              </div>
            </div>

            {/* Quick Highlights (5 cols) */}
            <div className="md:col-span-5 flex flex-col justify-between gap-3">
              <div className="p-4 bg-purple-50 border border-purple-200 rounded-xl space-y-2">
                <div className="flex items-center gap-2 text-purple-900 font-bold text-xs uppercase tracking-wide">
                  <Sparkles size={15} className="text-purple-600" /> Hoàn tiền đơn hàng
                </div>
                <p className="text-xs text-slate-600 leading-relaxed m-0">
                  Đơn trả bằng ví được hoàn vào ví. Khoản COD đã hoàn bên ngoài được ghi nhận theo biên nhận của cửa hàng.
                </p>
              </div>

              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">Tài khoản ngân hàng liên kết:</span>
                  <button
                    type="button"
                    onClick={() => setActiveMainTab("banks")}
                    className="text-[11px] font-semibold text-purple-600 hover:underline bg-transparent border-0 cursor-pointer"
                  >
                    Quản lý ({bank_links.length}) →
                  </button>
                </div>
                {bank_links.length === 0 ? (
                  <p className="text-xs text-slate-500 m-0">
                    Bạn chưa liên kết tài khoản ngân hàng nào.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {bank_links.slice(0, 2).map((b) => (
                      <div
                        key={b.id}
                        className="text-xs p-2 bg-white border border-slate-200 rounded-lg flex items-center justify-between"
                      >
                        <div className="flex items-center gap-2">
                          <Building size={14} className="text-purple-600" />
                          <span className="font-bold text-slate-900">{b.bank_code}</span>
                          <span className="text-slate-500">**** {b.account_number.slice(-4)}</span>
                        </div>
                        {b.is_default && (
                          <span className="text-[10px] bg-purple-100 text-purple-700 px-1.5 py-0.2 rounded font-semibold">
                            Mặc định
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Transactions History */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <History size={18} className="text-slate-600" />
                <h3 className="text-base font-bold text-slate-900 m-0">Lịch sử giao dịch ví</h3>
                <span className="text-xs text-slate-400">({filteredTransactions.length}/{transactions.length} giao dịch)</span>
              </div>

              {/* Filter Tabs */}
              <div className="flex items-center flex-wrap gap-1 bg-slate-100 p-1 rounded-lg text-xs font-medium self-start sm:self-auto overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setActiveFilter("ALL")}
                  className={`px-2.5 py-1 rounded-md transition cursor-pointer border-0 ${
                    activeFilter === "ALL" ? "bg-white text-slate-900 font-bold shadow-xs" : "bg-transparent text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Tất cả
                </button>
                <button
                  type="button"
                  onClick={() => setActiveFilter("TOPUP")}
                  className={`px-2.5 py-1 rounded-md transition cursor-pointer border-0 ${
                    activeFilter === "TOPUP" ? "bg-white text-purple-700 font-bold shadow-xs" : "bg-transparent text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Nạp tiền (+)
                </button>
                <button
                  type="button"
                  onClick={() => setActiveFilter("REFUND")}
                  className={`px-2.5 py-1 rounded-md transition cursor-pointer border-0 ${
                    activeFilter === "REFUND" ? "bg-white text-emerald-700 font-bold shadow-xs" : "bg-transparent text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Hoàn tiền (+)
                </button>
                <button
                  type="button"
                  onClick={() => setActiveFilter("PAYMENT")}
                  className={`px-2.5 py-1 rounded-md transition cursor-pointer border-0 ${
                    activeFilter === "PAYMENT" ? "bg-white text-rose-700 font-bold shadow-xs" : "bg-transparent text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Chi tiêu (-)
                </button>
                <button
                  type="button"
                  onClick={() => setActiveFilter("WITHDRAW")}
                  className={`px-2.5 py-1 rounded-md transition cursor-pointer border-0 ${
                    activeFilter === "WITHDRAW" ? "bg-white text-orange-700 font-bold shadow-xs" : "bg-transparent text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Rút tiền (-)
                </button>
              </div>
            </div>

            {/* List */}
            {filteredTransactions.length === 0 ? (
              <div className="text-center py-10 text-slate-400 text-xs">
                {hasLoaded ? "Chưa có giao dịch nào trong danh mục này." : "Chưa tải được lịch sử giao dịch."}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredTransactions.map((tx) => {
                  const isPositive = tx.type === "TOPUP" || tx.type === "REFUND";
                  return (
                    <div
                      key={tx.id}
                      className="py-3.5 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/50 rounded-lg px-2 transition"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                            tx.type === "REFUND"
                              ? "bg-emerald-100 text-emerald-700"
                              : tx.type === "TOPUP"
                              ? "bg-purple-100 text-purple-700"
                              : tx.type === "PAYMENT"
                              ? "bg-rose-100 text-rose-700"
                              : "bg-orange-100 text-orange-700"
                          }`}
                        >
                          {tx.type === "REFUND" || tx.type === "TOPUP" ? (
                            <ArrowDownLeft size={18} />
                          ) : (
                            <ArrowUpRight size={18} />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 m-0" style={{overflowWrap:"anywhere"}}>
                            {tx.order_id && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(tx.order_id) ? <>
                              {tx.description.replace(/#(?:[a-f\d-]{8,36})\b/i, "").trim()}{" "}
                              <Link className="underline" target="_blank" rel="noopener" to={"/customer/orders/" + tx.order_id}>
                                Đơn #{orderCode(tx.order_id)}
                              </Link>
                            </> : tx.description}
                          </p>
                          <div className="flex flex-col gap-1 mt-1 text-xs text-slate-600" style={{overflowWrap:"anywhere"}}>
                            <span>Số dư sau {tx.balance_after_vnd.toLocaleString("vi-VN")} ₫</span>
                            <span>{new Date(tx.created_at).toLocaleString("vi-VN")}</span>
                            <span>Mã giao dịch <code style={{whiteSpace:"normal",userSelect:"all"}}>{tx.reference_code}</code></span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2 items-center sm:block sm:text-right shrink-0">
                        <span
                          className={`text-sm font-extrabold ${
                            isPositive ? "text-emerald-600" : "text-rose-600"
                          }`}
                        >
                          {isPositive ? "+" : "-"}{tx.amount_vnd.toLocaleString("vi-VN")} ₫
                        </span>
                        <span
                          className={`block text-[10px] font-semibold ${
                            tx.status === "COMPLETED"
                              ? "text-emerald-600"
                              : tx.status === "PENDING"
                                ? "text-amber-600"
                                : "text-rose-600"
                          }`}
                        >
                          {tx.status === "COMPLETED"
                            ? "Thành công"
                            : tx.status === "PENDING"
                              ? "Đang xử lý"
                              : "Thất bại"}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PANE LIÊN KẾT TÀI KHOẢN NGÂN HÀNG */}
      {activeMainTab === "banks" && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-6">
          <div className="flex items-center justify-between border-b pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2 m-0">
                <Building className="text-purple-600" size={20} />
                Tài Khoản Ngân Hàng Đã Liên Kết
              </h3>
              <p className="text-xs text-slate-500 m-0 mt-0.5">
                Rút tiền về ngân hàng chưa khả dụng.
              </p>
            </div>
            {bank_links.length > 0 && <button
              type="button"
              onClick={() => {
                setBankLinkError("");
                setShowAddBankModal(true);
              }}
              className="flex items-center gap-1.5 px-3 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs font-bold cursor-pointer transition shadow-xs border-0"
            >
              <Plus size={15} /> Thêm tài khoản ngân hàng
            </button>}
          </div>

          {bank_links.length === 0 ? (
            <div className="text-center py-12 border-2 border-dashed border-slate-200 rounded-xl space-y-3">
              <Building size={36} className="mx-auto text-slate-300" />
              <p className="text-xs text-slate-600 font-medium m-0">
                Bạn chưa liên kết tài khoản ngân hàng nào.
              </p>
              <button
                type="button"
                onClick={() => setShowAddBankModal(true)}
                className="text-xs font-bold text-purple-600 hover:underline bg-transparent border-0 cursor-pointer"
              >
                Thêm tài khoản ngân hàng
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {bank_links.map((link) => (
                <div
                  key={link.id}
                  className="p-4 border border-slate-200 rounded-xl bg-slate-50/50 hover:bg-slate-50 transition flex flex-col justify-between space-y-3"
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center font-extrabold text-xs text-purple-700 shadow-2xs">
                        {link.bank_code}
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-slate-900 m-0">
                          {link.bank_code}
                        </h4>
                        <p className="text-xs text-slate-500 m-0">
                          STK: <strong className="text-slate-800">{link.account_number}</strong>
                        </p>
                      </div>
                    </div>
                    {link.is_default && (
                      <span className="text-[10px] bg-purple-100 text-purple-700 border border-purple-200 px-2 py-0.5 rounded font-bold">
                        Mặc định
                      </span>
                    )}
                  </div>

                  <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs">
                    <span className="text-slate-600 uppercase font-semibold">
                      {link.account_holder}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        if (window.confirm(`Bạn có chắc muốn hủy liên kết tài khoản ${link.bank_code} (${link.account_number})?`)) {
                          await deleteBankLink(link.id);
                        }
                      }}
                      className="text-rose-600 hover:text-rose-800 flex items-center gap-1 bg-transparent border-0 cursor-pointer p-0 font-medium"
                    >
                      <Trash2 size={13} /> Xóa
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MODAL 1: NẠP TIỀN QUA SEPAY (VIETQR CHUẨN) */}
      {showTopupModal && (
        <Modal label="Nạp tiền vào ví" busy={topupLoading} onClose={closeTopup}>
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2 m-0">
                <QrCode size={18} className="text-purple-600" /> Nạp tiền vào ví qua SePay VietQR
              </h3>
              <button
                type="button"
                disabled={topupLoading} onClick={closeTopup}
                aria-label="Đóng" className="text-slate-400 hover:text-slate-600 bg-transparent border-0 cursor-pointer text-lg font-bold"
              >
                ✕
              </button>
            </div>

            {topupError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-lg flex items-center gap-2">
                <AlertCircle size={15} className="shrink-0" />
                <span>{topupError}</span>
              </div>
            )}

            {!topupQrData ? (
              /* Step 1: Choose amount */
              <div className="space-y-4">
                <p className="text-xs text-slate-600 m-0">
                  Chọn mệnh giá bạn muốn nạp vào ví (Hệ thống sẽ tạo mã QR chuyển khoản SePay chính xác):
                </p>

                <div className="grid grid-cols-3 gap-2">
                  {PRESET_AMOUNTS.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => {
                        setTopupAmount(amt);
                        setCustomAmountText("");
                      }}
                      className={`py-2 px-3 rounded-lg border text-xs font-bold cursor-pointer transition text-center ${
                        topupAmount === amt && !customAmountText
                          ? "bg-purple-600 text-white border-purple-600"
                          : "bg-slate-50 text-slate-700 border-slate-200 hover:border-purple-300"
                      }`}
                    >
                      {amt.toLocaleString("vi-VN")} ₫
                    </button>
                  ))}
                </div>

                <label className="block text-xs font-semibold text-slate-700">
                  Hoặc nhập số tiền tùy ý (đồng, chỉ gồm chữ số):
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Ví dụ: 350000"
                    value={customAmountText}
                    aria-invalid={customAmountInvalid}
                    aria-describedby="topup-amount-hint"
                    onChange={(e) => setCustomAmountText(e.target.value)}
                    className="mt-1 w-full text-xs py-2 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-600"
                  />
                </label>
                <p id="topup-amount-hint" className={"text-xs m-0 " + (customAmountInvalid ? "text-red-700" : "text-slate-600")}>
                  {customAmountInvalid
                    ? "Chỉ nhập chữ số, không dấu chấm, phẩy hay dấu âm. Ví dụ: 50000."
                    : finalAmount !== null && finalAmount >= 10000
                      ? `Sẽ tạo mã nạp ${finalAmount.toLocaleString("vi-VN")} ₫.`
                      : "Tối thiểu 10.000 ₫."}
                </p>

                <details className="text-[11px] text-slate-600">
                  <summary>Cách nạp qua SePay</summary>
                  <p className="m-0 leading-relaxed">
                    Mở app ngân hàng, quét mã QR và chuyển đúng số tiền, đúng nội dung. Ví được cộng sau khi SePay báo đã nhận tiền.
                  </p>
                </details>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={topupLoading} onClick={closeTopup}
                    className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 bg-white hover:bg-slate-50 cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    disabled={topupLoading || customAmountInvalid || finalAmount === null || finalAmount < 10000}
                    onClick={handleGenerateTopupQr}
                    className="px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold cursor-pointer transition border-0 disabled:opacity-50"
                  >
                    {topupLoading
                      ? "Đang tạo mã VietQR..."
                      : finalAmount !== null && finalAmount >= 10000 && !customAmountInvalid
                        ? `Tạo QR nạp ${finalAmount.toLocaleString("vi-VN")} ₫`
                        : "Tạo mã VietQR SePay"}
                  </button>
                </div>
              </div>
            ) : (
              /* Step 2: Display QR and Transfer Details */
              <div className="space-y-4 text-center">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl inline-block mx-auto">
                  <img
                    src={topupQrData.qr_url}
                    alt="SePay VietQR"
                    className="w-56 h-56 mx-auto object-contain rounded"
                  />
                  <span className="text-[11px] font-semibold text-slate-500 mt-2 block">
                    Mã VietQR tự động điền sẵn số tiền & nội dung
                  </span>
                </div>

                {/* Transfer Info */}
                <div className="text-left bg-purple-50/70 border border-purple-200 rounded-xl p-3.5 space-y-2 text-xs">
                  <div className="flex justify-between items-center py-1 border-b border-purple-100">
                    <span className="text-slate-500">Ngân hàng:</span>
                    <strong className="text-slate-900">{topupQrData.bank_name}</strong>
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-purple-100">
                    <span className="text-slate-500">Số tài khoản:</span>
                    <div className="flex items-center gap-1.5 font-mono font-bold text-slate-900">
                      <span>{topupQrData.bank_account}</span>
                      <CopyButton value={topupQrData.bank_account} label="Sao chép" />
                    </div>
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-purple-100">
                    <span className="text-slate-500">Số tiền nạp:</span>
                    <div className="flex items-center gap-1.5 font-bold text-purple-700 text-sm">
                      <span>{topupQrData.amount_vnd.toLocaleString("vi-VN")} ₫</span>
                      <CopyButton value={topupQrData.amount_vnd.toString()} label="Sao chép" />
                    </div>
                  </div>
                  <div className="flex justify-between items-center py-1">
                    <span className="text-slate-500">Nội dung chuyển khoản:</span>
                    <div className="flex items-center gap-1.5 font-mono font-bold text-slate-900 bg-white px-2 py-0.5 rounded border border-purple-200">
                      <span>{topupQrData.reference_code}</span>
                      <CopyButton value={topupQrData.reference_code} label="Sao chép" />
                    </div>
                  </div>
                </div>

                {topupQrData.expires_at && (() => {
                  const left = Math.max(0, Date.parse(topupQrData.expires_at) - now);
                  const mm = String(Math.floor(left / 60000)).padStart(2, "0");
                  const ss = String(Math.floor((left % 60000) / 1000)).padStart(2, "0");
                  return (
                    <p className={`text-xs m-0 ${left <= 0 ? "text-rose-600 font-semibold" : "text-slate-600"}`}>
                      {left <= 0 ? "Mã QR nạp tiền đã hết hạn. Vui lòng tạo mã mới." : `Mã có hiệu lực còn ${mm}:${ss}`}
                    </p>
                  );
                })()}
                {refreshNotice && <p role="status" className="text-xs text-slate-700 m-0">{refreshNotice}</p>}
                <div className="flex items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRefreshNotice("");
                      setTopupQrData(null);
                    }}
                    className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 bg-white hover:bg-slate-50 cursor-pointer"
                  >
                    ← Chọn số tiền khác
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={async () => {
                      setRefreshNotice("");
                      const ok = await reload();
                      setRefreshNotice(ok ? "Đã làm mới số dư ví từ máy chủ." : "Chưa thể làm mới số dư ví lúc này.");
                    }}
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer transition border-0 flex items-center gap-1.5"
                  >
                    <CheckCircle2 size={15} /> Kiểm tra số dư ngay
                  </button>
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* MODAL 2: THÊM TÀI KHOẢN NGÂN HÀNG LIÊN KẾT */}
      {showAddBankModal && (
        <Modal label="Thêm tài khoản ngân hàng" busy={bankLinkLoading} onClose={closeBank}>
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2 m-0">
                <Building size={18} className="text-purple-600" /> Thêm tài khoản ngân hàng liên kết
              </h3>
              <button
                type="button"
                disabled={bankLinkLoading} onClick={closeBank}
                aria-label="Đóng" className="text-slate-400 hover:text-slate-600 bg-transparent border-0 cursor-pointer text-lg font-bold"
              >
                ✕
              </button>
            </div>

            {bankLinkError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-lg flex items-center gap-2">
                <AlertCircle size={15} className="shrink-0" />
                <span>{bankLinkError}</span>
              </div>
            )}

            <form onSubmit={handleAddBankSubmit} className="space-y-3">
              <label className="block text-xs font-semibold text-slate-700">
                Chọn ngân hàng:
                <select
                  value={newBankCode}
                  onChange={(e) => setNewBankCode(e.target.value)}
                  className="mt-1 w-full text-xs py-2 px-3 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-purple-600"
                >
                  {VIETNAM_BANKS.map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.code} - {b.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                Số tài khoản ngân hàng:
                <input
                  type="text"
                  placeholder="Ví dụ: 0123456789"
                  value={newAccountNumber}
                  onChange={(e) => setNewAccountNumber(e.target.value)}
                  className="mt-1 w-full text-xs py-2 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-600 font-mono"
                  required
                />
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                Họ và tên chủ tài khoản (Viết hoa không dấu):
                <input
                  type="text"
                  placeholder="Ví dụ: NGUYEN VAN A"
                  value={newAccountHolder}
                  onChange={(e) => setNewAccountHolder(e.target.value.toUpperCase())}
                  className="mt-1 w-full text-xs py-2 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-600 uppercase font-semibold"
                  required
                />
              </label>

              <label className="flex items-center gap-2 pt-1 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newIsDefault}
                  onChange={(e) => setNewIsDefault(e.target.checked)}
                />
                <span>Đặt làm tài khoản nhận tiền mặc định</span>
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  disabled={bankLinkLoading} onClick={closeBank}
                  className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 bg-white hover:bg-slate-50 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={bankLinkLoading}
                  className="px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold cursor-pointer transition border-0 disabled:opacity-50"
                >
                  {bankLinkLoading ? "Đang lưu..." : "Lưu liên kết"}
                </button>
              </div>
            </form>
          </div>
        </Modal>
      )}

    </div>
  );
}
export default WalletPage;
