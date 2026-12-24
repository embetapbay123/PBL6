import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/app_theme.dart';
import '../../core/labels.dart';
import '../../main.dart';
import '../customer/wallet_provider.dart';
import 'order_list_page.dart';
import 'order_widgets.dart';

/// Waiting for payment by wallet or bank transfer. Money already being checked is never asked for twice.
bool canPayOrder(Map order) =>
    order['status'] == 'AWAITING_PAYMENT' &&
    order['payment_method'] != 'COD' &&
    (((order['amounts'] as Map?)?['payable_vnd'] as num?) ?? 0) > 0 &&
    [null, 'PENDING', 'FAILED'].contains(order['payment_status']);

/// Pays one order from the wallet or with the QR code the server issues. True when it is paid.
Future<bool> showOrderPaymentSheet(
  BuildContext context,
  Map<String, dynamic> order,
) async {
  final paid = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.white,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(4)),
    ),
    builder: (_) => _PaymentSheet(order: order),
  );
  return paid == true;
}

class _PaymentSheet extends ConsumerStatefulWidget {
  const _PaymentSheet({required this.order});
  final Map<String, dynamic> order;

  @override
  ConsumerState<_PaymentSheet> createState() => _PaymentSheetState();
}

class _PaymentSheetState extends ConsumerState<_PaymentSheet> {
  int? _balance;
  bool _wallet = true, _paying = false, _uncertain = false;
  String? _error;
  Future<Map<String, dynamic>>? _attempt;

  String get _id => widget.order['id'].toString();
  int get _payable =>
      ((widget.order['amounts'] as Map?)?['payable_vnd'] as num?)?.toInt() ?? 0;

  @override
  void initState() {
    super.initState();
    _loadBalance();
  }

  Future<void> _loadBalance() async {
    try {
      final wallet = await ref.read(apiProvider).getWalletBalance();
      if (!mounted) return;
      setState(() {
        _balance = (wallet['balance_vnd'] as num?)?.toInt() ?? 0;
        if (_balance! < _payable) _openQr();
      });
    } catch (_) {
      if (mounted) setState(_openQr);
    }
  }

  // The code is only asked for when the buyer needs it.
  void _openQr() {
    _wallet = false;
    _attempt ??= ref.read(apiProvider).createPaymentAttempt(
          _id,
          expectedOrderVersion: (widget.order['version'] as num?)?.toInt() ?? 1,
        );
  }

  void _settled() {
    ref.invalidate(walletProvider);
    ref.invalidate(walletBalanceProvider);
    ref.invalidate(customerOrdersProvider);
  }

  Future<void> _payWithWallet() async {
    setState(() {
      _paying = true;
      _error = null;
    });
    final messenger = ScaffoldMessenger.of(context);
    try {
      await ref.read(apiProvider).payOrderWithWallet(_id);
      _settled();
      if (!mounted) return;
      Navigator.pop(context, true);
      messenger.showSnackBar(
        const SnackBar(content: Text('Đã thanh toán bằng ví PBL6.')),
      );
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _paying = false;
        // No answer from the server: the money may already have been taken.
        _uncertain = apiErrorCode(e) == null;
        _error = _uncertain
            ? 'Chưa rõ kết quả trừ tiền. Tải lại đơn trước khi thanh toán lại.'
            : apiFriendlyMessage(e);
      });
    }
  }

  Widget _tab(String title, String note, bool wallet) {
    final on = _wallet == wallet;
    return Expanded(
      child: InkWell(
        onTap: _paying
            ? null
            : () => setState(() => wallet ? _wallet = true : _openQr()),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 10),
          decoration: BoxDecoration(
            border: Border(
              bottom: BorderSide(
                width: 2,
                color: on ? AppColors.primary : AppColors.border,
              ),
            ),
          ),
          child: Column(
            children: [
              Text(
                title,
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w600,
                  color: on ? AppColors.primary : AppColors.textPrimary,
                ),
              ),
              Text(
                note,
                style: const TextStyle(
                  fontSize: 12,
                  color: AppColors.textSecondary,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final balance = _balance;
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 12, 12, 20),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Expanded(
                  child: Text(
                    'Thanh toán đơn hàng',
                    style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600),
                  ),
                ),
                IconButton(
                  tooltip: 'Đóng',
                  icon: const Icon(Icons.close),
                  onPressed: () => Navigator.pop(context),
                ),
              ],
            ),
            Row(
              children: [
                _tab(
                  'Ví số dư',
                  balance == null ? 'Đang đọc số dư…' : formatVnd(balance),
                  true,
                ),
                _tab('Mã QR', 'Chuyển khoản', false),
              ],
            ),
            const SizedBox(height: 14),
            if (_error != null) NoticeBox(_error!, error: true),
            if (_wallet) ...[
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text('Số tiền cần thanh toán'),
                  Text(
                    formatVnd(_payable),
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w600,
                      color: AppColors.primary,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              if (balance != null && balance < _payable) ...[
                NoticeBox('Số dư ví còn thiếu ${formatVnd(_payable - balance)}.'),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    onPressed: () {
                      final navigator = Navigator.of(context);
                      navigator.pop();
                      navigator.pushNamed(
                        '/customer/wallet',
                        arguments: {
                          'openTopupOnStart': true,
                          'initialTopupAmount': _payable - balance >= 10000
                              ? _payable - balance
                              : 50000,
                        },
                      );
                    },
                    child: const Text('Nạp tiền vào ví'),
                  ),
                ),
              ] else
                SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    onPressed: balance == null || _paying || _uncertain
                        ? null
                        : _payWithWallet,
                    child: Text(
                      _paying
                          ? 'Đang trừ tiền ví…'
                          : 'Thanh toán ${formatVnd(_payable)} bằng ví',
                    ),
                  ),
                ),
            ] else
              _SepayQrPaymentSection(
                attemptFuture: _attempt!,
                orderId: _id,
                payableVnd: _payable,
                client: ref.read(apiProvider),
                onCopyCode: (code) {
                  Clipboard.setData(ClipboardData(text: code));
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: Text('Đã sao chép $code')),
                  );
                },
                onPaymentSettled: () async {
                  _settled();
                  final messenger = ScaffoldMessenger.of(context);
                  Navigator.pop(context, true);
                  messenger.showSnackBar(
                    const SnackBar(content: Text('Đã nhận được thanh toán.')),
                  );
                },
                onManualCheck: () async => Navigator.pop(context),
              ),
          ],
        ),
      ),
    );
  }
}

class _SepayQrPaymentSection extends StatefulWidget {
  const _SepayQrPaymentSection({
    required this.attemptFuture,
    required this.orderId,
    required this.payableVnd,
    required this.client,
    required this.onCopyCode,
    required this.onPaymentSettled,
    required this.onManualCheck,
  });

  final Future<Map<String, dynamic>> attemptFuture;
  final String orderId;
  final int payableVnd;
  final ApiClient client;
  final void Function(String code) onCopyCode;
  final Future<void> Function() onPaymentSettled;
  final Future<void> Function() onManualCheck;

  @override
  State<_SepayQrPaymentSection> createState() => _SepayQrPaymentSectionState();
}

class _SepayQrPaymentSectionState extends State<_SepayQrPaymentSection> {
  static const int _maxConsecutiveFailures = 5;
  Timer? _pollTimer;
  Timer? _clockTimer;
  String _phase = 'idle'; // idle|waiting|succeeded|refunded|failed|unknown|expired|error
  String? _paymentId;
  DateTime? _expiresAt;
  int _consecutiveFailures = 0;
  bool _settledNotified = false;
  DateTime _now = DateTime.now();

  @override
  void initState() {
    super.initState();
    widget.attemptFuture.then((attempt) {
      if (!mounted) return;
      final pid = (attempt['payment_id'] ?? attempt['id'])?.toString() ?? '';
      final expRaw = attempt['expires_at']?.toString();
      final exp = expRaw != null ? DateTime.tryParse(expRaw) : null;
      _startPolling(pid, exp);
    }).catchError((_) {});
  }

  void _startPolling(String paymentId, DateTime? expiresAt) {
    _pollTimer?.cancel();
    _clockTimer?.cancel();
    if (paymentId.isEmpty) return;

    setState(() {
      _paymentId = paymentId;
      _expiresAt = expiresAt;
      _phase = 'waiting';
      _consecutiveFailures = 0;
    });

    if (expiresAt != null) {
      _clockTimer = Timer.periodic(const Duration(seconds: 1), (_) {
        if (!mounted) return;
        setState(() => _now = DateTime.now());
      });
    }

    _tick();
  }

  Future<void> _tick() async {
    if (!mounted || _paymentId == null || _paymentId!.isEmpty) return;
    final pastExpiry =
        _expiresAt != null && !DateTime.now().isBefore(_expiresAt!);
    try {
      final res = await widget.client.getPaymentStatus(_paymentId!);
      if (!mounted) return;
      _consecutiveFailures = 0;
      final status = res['status']?.toString().toUpperCase() ?? 'PENDING';
      final nextPhase = _classify(status);

      if (nextPhase == 'waiting' && pastExpiry) {
        setState(() => _phase = 'expired');
        _stopTimers();
        return;
      }
      setState(() => _phase = nextPhase);
      if (nextPhase == 'succeeded' || nextPhase == 'refunded') {
        _stopTimers();
        if (!_settledNotified) {
          _settledNotified = true;
          await widget.onPaymentSettled();
        }
        return;
      }
      if (nextPhase != 'waiting') {
        _stopTimers();
        return;
      }
    } catch (_) {
      if (!mounted) return;
      _consecutiveFailures += 1;
      if (_consecutiveFailures >= _maxConsecutiveFailures) {
        setState(() => _phase = 'error');
        _stopTimers();
        return;
      }
    }
    _pollTimer = Timer(const Duration(seconds: 4), _tick);
  }

  String _classify(String status) {
    switch (status) {
      case 'SUCCEEDED':
        return 'succeeded';
      case 'FAILED':
      case 'CANCELLED':
        return 'failed';
      case 'REFUNDED':
        return 'refunded';
      case 'PENDING':
        return 'waiting';
      default:
        return 'unknown';
    }
  }

  void _stopTimers() {
    _pollTimer?.cancel();
    _clockTimer?.cancel();
  }

  @override
  void dispose() {
    _stopTimers();
    super.dispose();
  }

  String _formatClock(Duration d) {
    final s = d.inSeconds.clamp(0, 86400);
    final mm = (s ~/ 60).toString().padLeft(2, '0');
    final ss = (s % 60).toString().padLeft(2, '0');
    return '$mm:$ss';
  }

  Widget _buildPhaseBanner() {
    String text;
    Color bg;
    Color fg;
    IconData icon;
    switch (_phase) {
      case 'succeeded':
        text = 'Đã ghi nhận thanh toán thành công!';
        bg = const Color(0xFFECFDF5);
        fg = const Color(0xFF047857);
        icon = Icons.check_circle_outline;
        break;
      case 'failed':
        text = 'Giao dịch thất bại hoặc đã hủy.';
        bg = const Color(0xFFFEF2F2);
        fg = const Color(0xFFB91C1C);
        icon = Icons.error_outline;
        break;
      case 'expired':
        text = 'Mã thanh toán đã hết hạn. Vui lòng tạo lại hoặc làm mới đơn.';
        bg = const Color(0xFFFFFBEB);
        fg = const Color(0xFFB45309);
        icon = Icons.timer_off_outlined;
        break;
      case 'error':
        text = 'Tạm gián đoạn kiểm tra tự động. Nhấn kiểm tra thủ công.';
        bg = const Color(0xFFFFFBEB);
        fg = const Color(0xFFB45309);
        icon = Icons.wifi_off;
        break;
      case 'unknown':
        text = 'Giao dịch đang chờ đối soát trạng thái.';
        bg = const Color(0xFFFFFBEB);
        fg = const Color(0xFFB45309);
        icon = Icons.help_outline;
        break;
      default:
        final rem = _expiresAt != null
            ? ' • Còn ${_formatClock(_expiresAt!.difference(_now))}'
            : '';
        text = 'Đang chờ chuyển khoản (tự động cập nhật)$rem';
        bg = const Color(0xFFEFF6FF);
        fg = const Color(0xFF1D4ED8);
        icon = Icons.sync;
        break;
    }
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(4),
      ),
      child: Row(
        children: [
          Icon(icon, size: 16, color: fg),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              text,
              style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: fg),
            ),
          ),
          if (_phase == 'error' || _phase == 'unknown')
            TextButton(
              onPressed: () {
                if (_paymentId != null) _startPolling(_paymentId!, _expiresAt);
              },
              style: TextButton.styleFrom(
                padding: const EdgeInsets.symmetric(horizontal: 8),
                minimumSize: Size.zero,
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              ),
              child: const Text('Thử lại', style: TextStyle(fontSize: 12)),
            ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<Map<String, dynamic>>(
      future: widget.attemptFuture,
      builder: (context, snapshot) {
        if (snapshot.connectionState == ConnectionState.waiting) {
          return Container(
            height: 220,
            alignment: Alignment.center,
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: const [
                CircularProgressIndicator(),
                SizedBox(height: 12),
                Text('Đang tạo mã thanh toán...'),
              ],
            ),
          );
        }

        if (snapshot.hasError) {
          return Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.error_outline, size: 44, color: Colors.red),
              const SizedBox(height: 10),
              const Text(
                'Không thể tạo mã thanh toán',
                style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
              ),
              const SizedBox(height: 6),
              Text(
                errorMessage(snapshot.error ?? ''),
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 13, color: Colors.grey),
              ),
            ],
          );
        }

        final attempt = snapshot.data ?? {};
        final qrUrl = attempt['qr_url']?.toString();
        final paymentCode = attempt['payment_code']?.toString() ?? '';
        if (paymentCode.isEmpty || qrUrl == null || qrUrl.isEmpty) {
          return const NoticeBox(
            'Cổng thanh toán chưa trả mã QR. Đừng chuyển khoản, hãy thử lại sau.',
            error: true,
          );
        }

        return Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            _buildPhaseBanner(),
            ...[
              ClipRRect(
                borderRadius: BorderRadius.circular(4),
                child: Image.network(
                  qrUrl,
                  width: 190,
                  height: 190,
                  fit: BoxFit.contain,
                  errorBuilder: (_, _, _) => Container(
                    width: 190,
                    height: 190,
                    color: Colors.grey.shade200,
                    child: const Icon(Icons.qr_code, size: 80, color: Colors.grey),
                  ),
                ),
              ),
              const SizedBox(height: 12),
            ],
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              decoration: BoxDecoration(
                color: Colors.grey.shade100,
                borderRadius: BorderRadius.circular(4),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text('Nội dung chuyển khoản:', style: TextStyle(fontSize: 12.5)),
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        paymentCode,
                        style: const TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 13.5,
                          color: AppColors.primary,
                        ),
                      ),
                      const SizedBox(width: 6),
                      InkWell(
                        onTap: () => widget.onCopyCode(paymentCode),
                        child: const Icon(Icons.copy, size: 16, color: AppColors.primary),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              decoration: BoxDecoration(
                color: Colors.green.shade50,
                borderRadius: BorderRadius.circular(4),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text('Số tiền thanh toán:', style: TextStyle(fontSize: 12.5)),
                  Text(
                    formatVnd(widget.payableVnd),
                    style: TextStyle(
                      fontWeight: FontWeight.bold,
                      fontSize: 14,
                      color: Colors.green.shade800,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),
            FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: AppColors.primary,
                minimumSize: const Size(double.infinity, 44),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
              ),
              onPressed: widget.onManualCheck,
              child: const Text(
                'Kiểm tra trạng thái thanh toán',
                style: TextStyle(fontWeight: FontWeight.bold),
              ),
            ),
          ],
        );
      },
    );
  }
}
