import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/app_theme.dart';
import '../../main.dart';
import 'wallet_provider.dart';

String formatWalletVnd(int amount) {
  final s = amount.toString();
  final formatted = s.replaceAllMapped(
    RegExp(r'(\d{1,3})(?=(\d{3})+(?!\d))'),
    (m) => '${m[1]}.',
  );
  return '$formatted đ';
}

/// Full Customer E-Wallet page matching Web `WalletPage.tsx`.
class WalletPage extends ConsumerStatefulWidget {
  const WalletPage({
    super.key,
    this.initialTopupAmount,
    this.openTopupOnStart = false,
  });

  final int? initialTopupAmount;
  final bool openTopupOnStart;

  @override
  ConsumerState<WalletPage> createState() => _WalletPageState();
}

class _WalletPageState extends ConsumerState<WalletPage>
    with SingleTickerProviderStateMixin {
  late final TabController _tabController;
  bool _showBalance = true;
  String _txFilter = 'ALL'; // ALL | TOPUP | REFUND | PAYMENT | WITHDRAW

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 2, vsync: this);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      ref.read(walletProvider.notifier).reload();
      if (widget.openTopupOnStart || widget.initialTopupAmount != null) {
        _openTopupSheet(initialAmount: widget.initialTopupAmount);
      }
    });
  }

  @override
  void dispose() {
    _tabController.dispose();
    super.dispose();
  }

  void _copyText(String value, String label) {
    Clipboard.setData(ClipboardData(text: value));
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text('Đã sao chép $label: $value'),
        duration: const Duration(seconds: 2),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final wallet = ref.watch(walletProvider);

    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        surfaceTintColor: Colors.transparent,
        title: const Text(
          'Ví điện tử & Số dư',
          style: TextStyle(
            fontSize: 17,
            fontWeight: FontWeight.w700,
            color: Color(0xFF0F172A),
          ),
        ),
        actions: [
          IconButton(
            tooltip: 'Làm mới dữ liệu',
            onPressed: wallet.isLoading
                ? null
                : () => ref.read(walletProvider.notifier).reload(),
            icon: wallet.isLoading
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.refresh_rounded, color: Color(0xFF334155)),
          ),
        ],
        bottom: TabBar(
          controller: _tabController,
          labelColor: const Color(0xFF6D28D9),
          unselectedLabelColor: const Color(0xFF64748B),
          indicatorColor: const Color(0xFF6D28D9),
          labelStyle: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
          tabs: [
            const Tab(text: 'Số dư & Giao dịch'),
            Tab(text: 'Ngân hàng (${wallet.bankLinks.length})'),
          ],
        ),
      ),
      body: TabBarView(
        controller: _tabController,
        children: [
          _buildBalanceAndHistoryTab(wallet),
          _buildBankLinksTab(wallet),
        ],
      ),
    );
  }

  Widget _buildBalanceAndHistoryTab(WalletState wallet) {
    final filtered = wallet.transactions.where((tx) {
      if (_txFilter == 'ALL') return true;
      return tx.type == _txFilter;
    }).toList();

    return RefreshIndicator(
      onRefresh: () => ref.read(walletProvider.notifier).reload(),
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (wallet.error != null) ...[
            Container(
              margin: const EdgeInsets.only(bottom: 12),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFFFEF2F2),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0xFFFECACA)),
              ),
              child: Row(
                children: [
                  const Icon(Icons.error_outline,
                      size: 18, color: Color(0xFFB91C1C)),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      wallet.error!,
                      style: const TextStyle(
                        fontSize: 12.5,
                        color: Color(0xFFB91C1C),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],

          // 1. Gradient E-Wallet Card matching Web WalletPage
          _buildWalletHeroCard(wallet),
          const SizedBox(height: 14),

          // 2. COD Auto-refund Info Highlight
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: const Color(0xFFF5F3FF),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: const Color(0xFFDDD6FE)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: const [
                Row(
                  children: [
                    Icon(Icons.auto_awesome, size: 16, color: Color(0xFF6D28D9)),
                    SizedBox(width: 6),
                    Text(
                      'Tự động hóa hoàn tiền COD',
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w700,
                        color: Color(0xFF4C1D95),
                      ),
                    ),
                  ],
                ),
                SizedBox(height: 6),
                Text(
                  'Khi người bán xác nhận nhận lại hàng trả, tiền hoàn được ghi có tự động trực tiếp vào CSDL Ví của bạn để thanh toán đơn mới hoặc rút về ngân hàng.',
                  style: TextStyle(
                    fontSize: 12,
                    color: Color(0xFF475569),
                    height: 1.4,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),

          // 3. Linked banks preview card
          _buildLinkedBankPreviewCard(wallet),
          const SizedBox(height: 16),

          // 4. Transactions section
          _buildTransactionsSection(wallet, filtered),
        ],
      ),
    );
  }

  Widget _buildWalletHeroCard(WalletState wallet) {
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          colors: [Color(0xFF312E81), Color(0xFF581C87), Color(0xFF0F172A)],
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        borderRadius: BorderRadius.circular(20),
        boxShadow: [
          BoxShadow(
            color: const Color(0xFF4C1D95).withValues(alpha: 0.25),
            blurRadius: 16,
            offset: const Offset(0, 8),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 36,
                height: 36,
                decoration: BoxDecoration(
                  color: Colors.white.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(
                  Icons.account_balance_wallet_rounded,
                  color: Color(0xFFE9D5FF),
                  size: 20,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: const [
                    Text(
                      'VÍ SỐ DƯ PBL6',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 0.6,
                        color: Color(0xFFE9D5FF),
                      ),
                    ),
                    SizedBox(height: 2),
                    Text(
                      'Đã kết nối SePay & CSDL',
                      style: TextStyle(
                        fontSize: 11,
                        color: Color(0xFF6EE7B7),
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ],
                ),
              ),
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: Colors.white.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(20),
                ),
                child: const Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.verified_user_outlined,
                        size: 13, color: Color(0xFF6EE7B7)),
                    SizedBox(width: 4),
                    Text(
                      'Bảo mật',
                      style: TextStyle(fontSize: 11, color: Color(0xFFE9D5FF)),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 18),
          Row(
            children: [
              const Text(
                'Số dư khả dụng:',
                style: TextStyle(fontSize: 12.5, color: Color(0xFFE9D5FF)),
              ),
              const SizedBox(width: 6),
              InkWell(
                onTap: () => setState(() => _showBalance = !_showBalance),
                borderRadius: BorderRadius.circular(12),
                child: Padding(
                  padding: const EdgeInsets.all(4),
                  child: Icon(
                    _showBalance
                        ? Icons.visibility_off_outlined
                        : Icons.visibility_outlined,
                    size: 16,
                    color: const Color(0xFFD8B4FE),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            _showBalance ? formatWalletVnd(wallet.balanceVnd) : '•••••••• đ',
            style: const TextStyle(
              fontSize: 30,
              fontWeight: FontWeight.w800,
              color: Colors.white,
              letterSpacing: -0.5,
            ),
          ),
          const SizedBox(height: 18),
          Container(
            padding: const EdgeInsets.only(top: 14),
            decoration: BoxDecoration(
              border: Border(
                top: BorderSide(color: Colors.white.withValues(alpha: 0.14)),
              ),
            ),
            child: Row(
              children: [
                Expanded(
                  child: ElevatedButton.icon(
                    onPressed: () => _openTopupSheet(),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF7C3AED),
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 11),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                    ),
                    icon: const Icon(Icons.qr_code_2_rounded, size: 18),
                    label: const Text(
                      'Nạp tiền SePay',
                      style:
                          TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () => _openWithdrawSheet(wallet),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: Colors.white,
                      backgroundColor: Colors.white.withValues(alpha: 0.12),
                      side: BorderSide(
                          color: Colors.white.withValues(alpha: 0.25)),
                      padding: const EdgeInsets.symmetric(vertical: 11),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                    ),
                    icon: const Icon(Icons.account_balance_outlined, size: 17),
                    label: const Text(
                      'Rút tiền',
                      style:
                          TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildLinkedBankPreviewCard(WalletState wallet) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Expanded(
                child: Text(
                  'Tài khoản ngân hàng liên kết',
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                    color: Color(0xFF0F172A),
                  ),
                ),
              ),
              TextButton(
                onPressed: () => _tabController.animateTo(1),
                style: TextButton.styleFrom(
                  padding: const EdgeInsets.symmetric(horizontal: 6),
                  minimumSize: Size.zero,
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                ),
                child: Text(
                  'Quản lý (${wallet.bankLinks.length}) →',
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    color: Color(0xFF6D28D9),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          if (wallet.bankLinks.isEmpty)
            const Text(
              'Bạn chưa liên kết tài khoản ngân hàng nào. Hãy liên kết để rút tiền nhanh chóng.',
              style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
            )
          else
            Column(
              children: wallet.bankLinks.take(2).map((link) {
                return Container(
                  margin: const EdgeInsets.only(top: 6),
                  padding:
                      const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  decoration: BoxDecoration(
                    color: const Color(0xFFF8FAFC),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: const Color(0xFFE2E8F0)),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.account_balance,
                          size: 16, color: Color(0xFF6D28D9)),
                      const SizedBox(width: 8),
                      Text(
                        link.bankCode,
                        style: const TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w700,
                          color: Color(0xFF0F172A),
                        ),
                      ),
                      const SizedBox(width: 6),
                      Text(
                        '**** ${link.maskedTail}',
                        style: const TextStyle(
                            fontSize: 12, color: Color(0xFF64748B)),
                      ),
                      const Spacer(),
                      if (link.isDefault)
                        Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 8, vertical: 2),
                          decoration: BoxDecoration(
                            color: const Color(0xFFF3E8FF),
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: const Text(
                            'Mặc định',
                            style: TextStyle(
                              fontSize: 10.5,
                              fontWeight: FontWeight.w700,
                              color: Color(0xFF6D28D9),
                            ),
                          ),
                        ),
                    ],
                  ),
                );
              }).toList(),
            ),
        ],
      ),
    );
  }

  Widget _buildTransactionsSection(
    WalletState wallet,
    List<WalletTransaction> filtered,
  ) {
    const filters = [
      ('ALL', 'Tất cả'),
      ('TOPUP', 'Nạp tiền (+)'),
      ('REFUND', 'Hoàn tiền (+)'),
      ('PAYMENT', 'Chi tiêu (-)'),
      ('WITHDRAW', 'Rút tiền (-)'),
    ];

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(Icons.history_rounded,
                  size: 18, color: Color(0xFF475569)),
              const SizedBox(width: 6),
              const Text(
                'Lịch sử giao dịch ví',
                style: TextStyle(
                  fontSize: 14.5,
                  fontWeight: FontWeight.w700,
                  color: Color(0xFF0F172A),
                ),
              ),
              const SizedBox(width: 6),
              Text(
                '(${wallet.transactions.length})',
                style: const TextStyle(fontSize: 12, color: Color(0xFF94A3B8)),
              ),
            ],
          ),
          const SizedBox(height: 10),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: filters.map((f) {
                final active = _txFilter == f.$1;
                return Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: ChoiceChip(
                    label: Text(
                      f.$2,
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight:
                            active ? FontWeight.w700 : FontWeight.w500,
                        color: active
                            ? const Color(0xFF6D28D9)
                            : const Color(0xFF475569),
                      ),
                    ),
                    selected: active,
                    selectedColor: const Color(0xFFF3E8FF),
                    backgroundColor: const Color(0xFFF1F5F9),
                    side: BorderSide(
                      color: active
                          ? const Color(0xFFC4B5FD)
                          : Colors.transparent,
                    ),
                    onSelected: (_) => setState(() => _txFilter = f.$1),
                  ),
                );
              }).toList(),
            ),
          ),
          const Divider(height: 20),
          if (filtered.isEmpty)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 28),
              child: Center(
                child: Text(
                  'Chưa có giao dịch nào trong danh mục này.',
                  style: TextStyle(fontSize: 12.5, color: Color(0xFF94A3B8)),
                ),
              ),
            )
          else
            ListView.separated(
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              itemCount: filtered.length,
              separatorBuilder: (_, __) =>
                  const Divider(height: 16, color: Color(0xFFF1F5F9)),
              itemBuilder: (context, index) => _buildTxTile(filtered[index]),
            ),
        ],
      ),
    );
  }

  Widget _buildTxTile(WalletTransaction tx) {
    final isCredit = tx.isCredit;
    final Color iconBg;
    final Color iconFg;
    switch (tx.type) {
      case 'REFUND':
        iconBg = const Color(0xFFD1FAE5);
        iconFg = const Color(0xFF047857);
        break;
      case 'TOPUP':
        iconBg = const Color(0xFFF3E8FF);
        iconFg = const Color(0xFF6D28D9);
        break;
      case 'PAYMENT':
        iconBg = const Color(0xFFFFE4E6);
        iconFg = const Color(0xFFBE123C);
        break;
      default:
        iconBg = const Color(0xFFFFEDD5);
        iconFg = const Color(0xFFC2410C);
        break;
    }

    final formattedTime = () {
      final dt = DateTime.tryParse(tx.createdAt)?.toLocal();
      if (dt == null) return tx.createdAt;
      return '${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')} '
          '${dt.day.toString().padLeft(2, '0')}/${dt.month.toString().padLeft(2, '0')}/${dt.year}';
    }();

    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: 36,
          height: 36,
          decoration: BoxDecoration(color: iconBg, shape: BoxShape.circle),
          child: Icon(
            isCredit ? Icons.south_west_rounded : Icons.north_east_rounded,
            size: 18,
            color: iconFg,
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                tx.description,
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                  color: Color(0xFF0F172A),
                ),
              ),
              const SizedBox(height: 3),
              Wrap(
                spacing: 6,
                runSpacing: 2,
                children: [
                  if (tx.referenceCode.isNotEmpty)
                    InkWell(
                      onTap: () => _copyText(tx.referenceCode, 'mã tham chiếu'),
                      child: Text(
                        'Mã: ${tx.referenceCode}',
                        style: const TextStyle(
                          fontSize: 11,
                          fontFamily: 'monospace',
                          color: Color(0xFF475569),
                        ),
                      ),
                    ),
                  Text(
                    'Số dư sau: ${formatWalletVnd(tx.balanceAfterVnd)}',
                    style: const TextStyle(
                      fontSize: 11,
                      color: Color(0xFF64748B),
                    ),
                  ),
                ],
              ),
              if (formattedTime.isNotEmpty) ...[
                const SizedBox(height: 2),
                Text(
                  formattedTime,
                  style: const TextStyle(fontSize: 10.5, color: Color(0xFF94A3B8)),
                ),
              ],
            ],
          ),
        ),
        const SizedBox(width: 8),
        Column(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Text(
              '${isCredit ? '+' : '-'}${formatWalletVnd(tx.amountVnd)}',
              style: TextStyle(
                fontSize: 13.5,
                fontWeight: FontWeight.w800,
                color: isCredit
                    ? const Color(0xFF059669)
                    : const Color(0xFFE11D48),
              ),
            ),
            const SizedBox(height: 2),
            Text(
              tx.status == 'COMPLETED'
                  ? 'Thành công'
                  : (tx.status == 'PENDING' ? 'Đang xử lý' : 'Thất bại'),
              style: TextStyle(
                fontSize: 10.5,
                fontWeight: FontWeight.w600,
                color: tx.status == 'COMPLETED'
                    ? const Color(0xFF059669)
                    : (tx.status == 'PENDING'
                        ? const Color(0xFFD97706)
                        : const Color(0xFFDC2626)),
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _buildBankLinksTab(WalletState wallet) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: const Color(0xFFE2E8F0)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Tài khoản ngân hàng đã liên kết',
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w700,
                            color: Color(0xFF0F172A),
                          ),
                        ),
                        SizedBox(height: 3),
                        Text(
                          'Dùng để rút tiền từ Ví Số Dư về tài khoản thực tế.',
                          style: TextStyle(
                            fontSize: 12,
                            color: Color(0xFF64748B),
                          ),
                        ),
                      ],
                    ),
                  ),
                  FilledButton.icon(
                    onPressed: _openAddBankSheet,
                    style: FilledButton.styleFrom(
                      backgroundColor: const Color(0xFF6D28D9),
                    ),
                    icon: const Icon(Icons.add, size: 16),
                    label: const Text('Thêm', style: TextStyle(fontSize: 12.5)),
                  ),
                ],
              ),
              const Divider(height: 24),
              if (wallet.bankLinks.isEmpty)
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(vertical: 28, horizontal: 16),
                  decoration: BoxDecoration(
                    color: const Color(0xFFF8FAFC),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: const Color(0xFFCBD5E1)),
                  ),
                  child: Column(
                    children: [
                      const Icon(Icons.account_balance_outlined,
                          size: 36, color: Color(0xFF94A3B8)),
                      const SizedBox(height: 8),
                      const Text(
                        'Bạn chưa liên kết tài khoản ngân hàng nào.',
                        style: TextStyle(
                            fontSize: 13, color: Color(0xFF475569)),
                      ),
                      TextButton(
                        onPressed: _openAddBankSheet,
                        child: const Text('+ Liên kết tài khoản đầu tiên'),
                      ),
                    ],
                  ),
                )
              else
                Column(
                  children: wallet.bankLinks.map((link) {
                    return Container(
                      margin: const EdgeInsets.only(bottom: 10),
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF8FAFC),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: const Color(0xFFE2E8F0)),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 10, vertical: 6),
                                decoration: BoxDecoration(
                                  color: Colors.white,
                                  borderRadius: BorderRadius.circular(8),
                                  border: Border.all(
                                      color: const Color(0xFFE2E8F0)),
                                ),
                                child: Text(
                                  link.bankCode,
                                  style: const TextStyle(
                                    fontSize: 12.5,
                                    fontWeight: FontWeight.w800,
                                    color: Color(0xFF6D28D9),
                                  ),
                                ),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Text(
                                  'STK: ${link.accountNumber}',
                                  style: const TextStyle(
                                    fontSize: 13.5,
                                    fontWeight: FontWeight.w700,
                                    color: Color(0xFF0F172A),
                                  ),
                                ),
                              ),
                              if (link.isDefault)
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                      horizontal: 8, vertical: 2),
                                  decoration: BoxDecoration(
                                    color: const Color(0xFFF3E8FF),
                                    borderRadius: BorderRadius.circular(6),
                                  ),
                                  child: const Text(
                                    'Mặc định',
                                    style: TextStyle(
                                      fontSize: 10.5,
                                      fontWeight: FontWeight.w700,
                                      color: Color(0xFF6D28D9),
                                    ),
                                  ),
                                ),
                            ],
                          ),
                          const Divider(height: 18),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                link.accountHolder,
                                style: const TextStyle(
                                  fontSize: 12.5,
                                  fontWeight: FontWeight.w600,
                                  color: Color(0xFF475569),
                                ),
                              ),
                              TextButton.icon(
                                onPressed: () => _confirmDeleteBank(link),
                                icon: const Icon(Icons.delete_outline,
                                    size: 16, color: Color(0xFFE11D48)),
                                label: const Text(
                                  'Xóa',
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: Color(0xFFE11D48),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    );
                  }).toList(),
                ),
            ],
          ),
        ),
      ],
    );
  }

  Future<void> _confirmDeleteBank(WalletBankLink link) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Hủy liên kết ngân hàng?'),
        content: Text(
          'Bạn có chắc muốn hủy liên kết ${link.bankCode} (${link.accountNumber})?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Hủy'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: const Color(0xFFDC2626),
            ),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Xóa'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      await ref.read(walletProvider.notifier).deleteBankLink(link.id);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(errorMessage(e))),
      );
    }
  }

  void _openTopupSheet({int? initialAmount}) {
    int selectedPreset = initialAmount ?? 200000;
    final customController = TextEditingController(
      text: initialAmount != null ? initialAmount.toString() : '',
    );
    WalletTopupQr? qrData;
    bool submitting = false;
    String? err;
    Timer? pollTimer;
    final initialBalance = ref.read(walletProvider).balanceVnd;

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) => _SheetLifecycleHost(
        onDispose: () {
          pollTimer?.cancel();
          customController.dispose();
        },
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, setSheetState) {
            bool closeIfTopupSettled() {
              if (!mounted) return false;
              final currentBal = ref.read(walletProvider).balanceVnd;
              if (currentBal > initialBalance && ctx.mounted) {
                pollTimer?.cancel();
                Navigator.pop(ctx);
                if (!mounted) return true;
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(
                    content: Text(
                      'Nạp tiền thành công! Số dư hiện tại: ${formatWalletVnd(currentBal)}',
                    ),
                    backgroundColor: const Color(0xFF059669),
                  ),
                );
                return true;
              }
              return false;
            }

            void startPolling() {
              pollTimer?.cancel();
              pollTimer = Timer.periodic(const Duration(seconds: 4), (_) async {
                if (!mounted) return;
                await ref.read(walletProvider.notifier).reload(silent: true);
                closeIfTopupSettled();
              });
            }

            Future<void> generateQr() async {
              final raw = customController.text.replaceAll(RegExp(r'\D'), '');
              final amount = raw.isNotEmpty
                  ? (int.tryParse(raw) ?? 0)
                  : selectedPreset;
              if (amount < 10000) {
                setSheetState(() {
                  err = 'Vui lòng chọn hoặc nhập số tiền tối thiểu 10.000 đ.';
                });
                return;
              }
              setSheetState(() {
                submitting = true;
                err = null;
              });
              try {
                final res =
                    await ref.read(walletProvider.notifier).createTopupQr(amount);
                if (!ctx.mounted) return;
                setSheetState(() {
                  qrData = res;
                  submitting = false;
                });
                startPolling();
              } catch (e) {
                if (!ctx.mounted) return;
                setSheetState(() {
                  submitting = false;
                  err = errorMessage(e);
                });
              }
            }

            return Padding(
              padding: EdgeInsets.only(
                left: 20,
                right: 20,
                top: 18,
                bottom: MediaQuery.of(ctx).viewInsets.bottom + 24,
              ),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const Icon(Icons.qr_code_2_rounded,
                            color: Color(0xFF6D28D9)),
                        const SizedBox(width: 8),
                        const Expanded(
                          child: Text(
                            'Nạp tiền qua SePay VietQR',
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                        IconButton(
                          icon: const Icon(Icons.close),
                          onPressed: () {
                            pollTimer?.cancel();
                            Navigator.pop(ctx);
                          },
                        ),
                      ],
                    ),
                    const Divider(),
                    if (err != null) ...[
                      Container(
                        width: double.infinity,
                        margin: const EdgeInsets.only(bottom: 10),
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: const Color(0xFFFEF2F2),
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: const Color(0xFFFECACA)),
                        ),
                        child: Text(
                          err!,
                          style: const TextStyle(
                              fontSize: 12, color: Color(0xFFB91C1C)),
                        ),
                      ),
                    ],
                    if (qrData == null) ...[
                      const Text(
                        'Chọn mệnh giá muốn nạp:',
                        style: TextStyle(
                            fontSize: 13, fontWeight: FontWeight.w600),
                      ),
                      const SizedBox(height: 10),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: kWalletTopupPresets.map((amt) {
                          final active =
                              selectedPreset == amt && customController.text.isEmpty;
                          return ChoiceChip(
                            label: Text(
                              formatWalletVnd(amt),
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w700,
                                color: active ? Colors.white : const Color(0xFF334155),
                              ),
                            ),
                            selected: active,
                            selectedColor: const Color(0xFF6D28D9),
                            onSelected: (_) {
                              setSheetState(() {
                                selectedPreset = amt;
                                customController.clear();
                              });
                            },
                          );
                        }).toList(),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: customController,
                        keyboardType: TextInputType.number,
                        decoration: InputDecoration(
                          labelText: 'Hoặc nhập số tiền tùy ý (VNĐ)',
                          hintText: 'Ví dụ: 350000',
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(10),
                          ),
                          isDense: true,
                        ),
                      ),
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: const Color(0xFFF5F3FF),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: const Text(
                          'Sau khi tạo mã, mở app ngân hàng quét mã VietQR. Webhook SePay sẽ tự động cộng tiền vào ví ngay khi nhận được chuyển khoản.',
                          style: TextStyle(
                              fontSize: 11.5, color: Color(0xFF475569)),
                        ),
                      ),
                      const SizedBox(height: 16),
                      SizedBox(
                        width: double.infinity,
                        child: FilledButton(
                          onPressed: submitting ? null : generateQr,
                          style: FilledButton.styleFrom(
                            backgroundColor: const Color(0xFF6D28D9),
                            padding: const EdgeInsets.symmetric(vertical: 13),
                          ),
                          child: Text(
                            submitting
                                ? 'Đang tạo mã VietQR...'
                                : 'Tạo mã VietQR SePay',
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                        ),
                      ),
                    ] else ...[
                      Center(
                        child: Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: const Color(0xFFF8FAFC),
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(color: const Color(0xFFE2E8F0)),
                          ),
                          child: Column(
                            children: [
                              if (qrData!.qrUrl.isNotEmpty)
                                Image.network(
                                  qrData!.qrUrl,
                                  width: 210,
                                  height: 210,
                                  fit: BoxFit.contain,
                                  errorBuilder: (_, __, ___) => const SizedBox(
                                    width: 210,
                                    height: 210,
                                    child: Icon(Icons.qr_code_2_rounded,
                                        size: 110, color: Color(0xFF94A3B8)),
                                  ),
                                ),
                              const SizedBox(height: 6),
                              const Text(
                                'Mã VietQR điền sẵn số tiền & nội dung',
                                style: TextStyle(
                                    fontSize: 11.5, color: Color(0xFF64748B)),
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 12),
                      _qrDetailRow('Ngân hàng:', qrData!.bankName),
                      _qrDetailRow(
                        'Số tài khoản:',
                        qrData!.bankAccount,
                        onCopy: () =>
                            _copyText(qrData!.bankAccount, 'số tài khoản'),
                      ),
                      _qrDetailRow(
                        'Số tiền nạp:',
                        formatWalletVnd(qrData!.amountVnd),
                        onCopy: () => _copyText(
                            qrData!.amountVnd.toString(), 'số tiền nạp'),
                      ),
                      _qrDetailRow(
                        'Nội dung CK:',
                        qrData!.referenceCode,
                        onCopy: () => _copyText(
                            qrData!.referenceCode, 'nội dung chuyển khoản'),
                      ),
                      const SizedBox(height: 14),
                      Row(
                        children: [
                          Expanded(
                            child: OutlinedButton(
                              onPressed: () {
                                pollTimer?.cancel();
                                setSheetState(() => qrData = null);
                              },
                              child: const Text('← Số tiền khác'),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: FilledButton.icon(
                              onPressed: () async {
                                await ref
                                    .read(walletProvider.notifier)
                                    .reload();
                                if (closeIfTopupSettled()) return;
                                if (!ctx.mounted || !mounted) return;
                                ScaffoldMessenger.of(context).showSnackBar(
                                  const SnackBar(
                                    content: Text('Đã làm mới số dư ví từ máy chủ.'),
                                  ),
                                );
                              },
                              style: FilledButton.styleFrom(
                                backgroundColor: const Color(0xFF059669),
                              ),
                              icon: const Icon(Icons.check_circle_outline,
                                  size: 17),
                              label: const Text('Kiểm tra số dư'),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
            );
          },
        ),
      ),
    );
  }

  Widget _qrDetailRow(String label, String value, {VoidCallback? onCopy}) {
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 7, horizontal: 10),
      margin: const EdgeInsets.only(bottom: 6),
      decoration: BoxDecoration(
        color: const Color(0xFFF5F3FF),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Row(
        children: [
          Text(
            label,
            style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              value,
              textAlign: TextAlign.right,
              style: const TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w700,
                color: Color(0xFF0F172A),
              ),
            ),
          ),
          if (onCopy != null) ...[
            const SizedBox(width: 6),
            InkWell(
              onTap: onCopy,
              child: const Icon(Icons.copy_rounded,
                  size: 15, color: Color(0xFF6D28D9)),
            ),
          ],
        ],
      ),
    );
  }

  void _openAddBankSheet() {
    String bankCode = kVietnamBanks.first.code;
    final accNumberCtrl = TextEditingController();
    final accHolderCtrl = TextEditingController();
    bool isDefault = true;
    bool saving = false;
    String? err;

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) => _SheetLifecycleHost(
        onDispose: () {
          accNumberCtrl.dispose();
          accHolderCtrl.dispose();
        },
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, setSheetState) {
          Future<void> submit() async {
            final num = accNumberCtrl.text.trim();
            final holder = accHolderCtrl.text.trim().toUpperCase();
            if (num.isEmpty || holder.isEmpty) {
              setSheetState(() {
                err = 'Vui lòng nhập đầy đủ số tài khoản và họ tên chủ thẻ.';
              });
              return;
            }
            setSheetState(() {
              saving = true;
              err = null;
            });
            try {
              await ref.read(walletProvider.notifier).addBankLink(
                    bankCode: bankCode,
                    accountNumber: num,
                    accountHolder: holder,
                    isDefault: isDefault,
                  );
              if (!ctx.mounted) return;
              Navigator.pop(ctx);
            } catch (e) {
              if (!ctx.mounted) return;
              setSheetState(() {
                saving = false;
                err = errorMessage(e);
              });
            }
          }

          return Padding(
            padding: EdgeInsets.only(
              left: 20,
              right: 20,
              top: 18,
              bottom: MediaQuery.of(ctx).viewInsets.bottom + 24,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Thêm tài khoản ngân hàng liên kết',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 12),
                if (err != null)
                  Container(
                    width: double.infinity,
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFEF2F2),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(err!,
                        style: const TextStyle(
                            fontSize: 12, color: Color(0xFFB91C1C))),
                  ),
                DropdownButtonFormField<String>(
                  initialValue: bankCode,
                  decoration: const InputDecoration(
                    labelText: 'Chọn ngân hàng',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                  items: kVietnamBanks
                      .map((b) => DropdownMenuItem(
                            value: b.code,
                            child: Text('${b.code} - ${b.name}',
                                style: const TextStyle(fontSize: 13)),
                          ))
                      .toList(),
                  onChanged: (val) {
                    if (val != null) setSheetState(() => bankCode = val);
                  },
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: accNumberCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(
                    labelText: 'Số tài khoản ngân hàng',
                    hintText: 'Ví dụ: 0123456789',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: accHolderCtrl,
                  textCapitalization: TextCapitalization.characters,
                  decoration: const InputDecoration(
                    labelText: 'Họ và tên chủ tài khoản (Không dấu)',
                    hintText: 'Ví dụ: NGUYEN VAN A',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  value: isDefault,
                  activeColor: AppColors.primary,
                  onChanged: (v) => setSheetState(() => isDefault = v ?? true),
                  title: const Text(
                    'Đặt làm tài khoản nhận tiền mặc định',
                    style: TextStyle(fontSize: 13),
                  ),
                  controlAffinity: ListTileControlAffinity.leading,
                ),
                const SizedBox(height: 8),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    onPressed: saving ? null : submit,
                    style: FilledButton.styleFrom(
                      backgroundColor: const Color(0xFF6D28D9),
                      padding: const EdgeInsets.symmetric(vertical: 13),
                    ),
                    child: Text(
                      saving ? 'Đang lưu...' : 'Lưu liên kết',
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  ),
                ),
              ],
            ),
          );
        },
      ),
      ),
    );
  }

  void _openWithdrawSheet(WalletState wallet) {
    final links = wallet.bankLinks;
    String? selectedLinkId = links.isEmpty
        ? null
        : links.firstWhere((b) => b.isDefault, orElse: () => links.first).id;
    final amountCtrl = TextEditingController();
    bool submitting = false;
    String? err;

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) => _SheetLifecycleHost(
        onDispose: amountCtrl.dispose,
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, setSheetState) {
          Future<void> submit() async {
            final num =
                int.tryParse(amountCtrl.text.replaceAll(RegExp(r'\D'), '')) ??
                    0;
            if (num < 10000) {
              setSheetState(() => err = 'Số tiền rút tối thiểu là 10.000 đ.');
              return;
            }
            if (num > wallet.balanceVnd) {
              setSheetState(() => err = 'Số dư ví không đủ.');
              return;
            }
            setSheetState(() {
              submitting = true;
              err = null;
            });
            try {
              final res = await ref.read(walletProvider.notifier).withdraw(
                    amountVnd: num,
                    bankLinkId: selectedLinkId,
                  );
              if (!ctx.mounted) return;
              Navigator.pop(ctx);
              if (!mounted) return;
              ScaffoldMessenger.of(context).showSnackBar(
                SnackBar(
                  content: Text(
                    'Đã tạo lệnh rút ${formatWalletVnd(num)} thành công (Mã: ${res['reference_code'] ?? ''})',
                  ),
                  backgroundColor: const Color(0xFF059669),
                ),
              );
            } catch (e) {
              if (!ctx.mounted) return;
              setSheetState(() {
                submitting = false;
                err = errorMessage(e);
              });
            }
          }

          return Padding(
            padding: EdgeInsets.only(
              left: 20,
              right: 20,
              top: 18,
              bottom: MediaQuery.of(ctx).viewInsets.bottom + 24,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Rút tiền về tài khoản ngân hàng',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 10),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: const Color(0xFFF5F3FF),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text('Số dư khả dụng:',
                          style: TextStyle(fontSize: 12.5)),
                      Text(
                        formatWalletVnd(wallet.balanceVnd),
                        style: const TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w800,
                          color: Color(0xFF4C1D95),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                if (err != null)
                  Container(
                    width: double.infinity,
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFEF2F2),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(err!,
                        style: const TextStyle(
                            fontSize: 12, color: Color(0xFFB91C1C))),
                  ),
                if (links.isEmpty)
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFFFBEB),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: const Color(0xFFFDE68A)),
                    ),
                    child: Row(
                      children: [
                        const Expanded(
                          child: Text(
                            'Chưa có tài khoản liên kết. Vui lòng thêm ngân hàng trước khi rút tiền.',
                            style: TextStyle(
                                fontSize: 12, color: Color(0xFF92400E)),
                          ),
                        ),
                        TextButton(
                          onPressed: () {
                            Navigator.pop(ctx);
                            _tabController.animateTo(1);
                            _openAddBankSheet();
                          },
                          child: const Text('Thêm ngay'),
                        ),
                      ],
                    ),
                  )
                else ...[
                  DropdownButtonFormField<String>(
                    initialValue: selectedLinkId,
                    decoration: const InputDecoration(
                      labelText: 'Tài khoản nhận tiền',
                      border: OutlineInputBorder(),
                      isDense: true,
                    ),
                    items: links
                        .map((b) => DropdownMenuItem(
                              value: b.id,
                              child: Text(
                                '${b.bankCode} - ${b.accountNumber} (${b.accountHolder})',
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(fontSize: 12.5),
                              ),
                            ))
                        .toList(),
                    onChanged: (val) =>
                        setSheetState(() => selectedLinkId = val),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: amountCtrl,
                    keyboardType: TextInputType.number,
                    decoration: InputDecoration(
                      labelText: 'Số tiền muốn rút (VNĐ)',
                      hintText: 'Ví dụ: 200000',
                      border: const OutlineInputBorder(),
                      isDense: true,
                      suffixIcon: TextButton(
                        onPressed: () {
                          amountCtrl.text = wallet.balanceVnd.toString();
                        },
                        child: const Text('Tất cả',
                            style: TextStyle(
                                fontSize: 12, fontWeight: FontWeight.w700)),
                      ),
                    ),
                  ),
                ],
                const SizedBox(height: 16),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    onPressed: (submitting ||
                            links.isEmpty ||
                            wallet.balanceVnd < 10000)
                        ? null
                        : submit,
                    style: FilledButton.styleFrom(
                      backgroundColor: const Color(0xFF6D28D9),
                      padding: const EdgeInsets.symmetric(vertical: 13),
                    ),
                    child: Text(
                      submitting ? 'Đang xử lý...' : 'Xác nhận rút tiền',
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  ),
                ),
              ],
            ),
          );
        },
      ),
      ),
    );
  }
}

class _SheetLifecycleHost extends StatefulWidget {
  const _SheetLifecycleHost({
    required this.onDispose,
    required this.builder,
  });

  final VoidCallback onDispose;
  final WidgetBuilder builder;

  @override
  State<_SheetLifecycleHost> createState() => _SheetLifecycleHostState();
}

class _SheetLifecycleHostState extends State<_SheetLifecycleHost> {
  @override
  void dispose() {
    widget.onDispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.builder(context);
}
