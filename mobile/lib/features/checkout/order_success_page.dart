import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/app_theme.dart';
import '../../main.dart';
import '../orders/order_detail_page.dart';
import '../orders/order_payment_sheet.dart';

class OrderSuccessPage extends StatefulWidget {
  const OrderSuccessPage({super.key, required this.orderBatch});
  final Map<String, dynamic> orderBatch;

  static String _formatPrice(dynamic price) {
    if (price == null || price == '---') return '---';
    final numVal = (price is num) ? price.toInt() : int.tryParse(price.toString());
    if (numVal == null) return '$price đ';
    final s = numVal.toString();
    final buffer = StringBuffer();
    int count = 0;
    for (int i = s.length - 1; i >= 0; i--) {
      buffer.write(s[i]);
      count++;
      if (count % 3 == 0 && i > 0) buffer.write('.');
    }
    return '${buffer.toString().split('').reversed.join('')} đ';
  }

  @override
  State<OrderSuccessPage> createState() => _OrderSuccessPageState();
}

class _OrderSuccessPageState extends State<OrderSuccessPage> {
  static String _formatPrice(dynamic price) => OrderSuccessPage._formatPrice(price);

  Timer? _pollTimer;
  final Map<String, Map<String, dynamic>> _polledOrders = {};
  bool _pollingPaid = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _maybeStartPolling());
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    super.dispose();
  }

  List<Map<String, dynamic>> _effectiveOrders() {
    final base = (widget.orderBatch['orders'] as List?)
            ?.map((e) => Map<String, dynamic>.from(e as Map))
            .toList() ??
        [];
    return base.map((o) {
      final id = o['id']?.toString();
      if (id != null && _polledOrders.containsKey(id)) {
        return {...o, ..._polledOrders[id]!};
      }
      return o;
    }).toList();
  }

  void _maybeStartPolling() {
    if (!mounted) return;
    ProviderContainer? container;
    try {
      container = ProviderScope.containerOf(context, listen: false);
    } catch (_) {
      return; // Rendered standalone in unit test without ProviderScope
    }
    final client = container.read(apiProvider);
    if (!client.isAuthenticated) return;

    final orders = _effectiveOrders();
    final pendingIds = orders
        .where((o) {
          final raw = o['payment_method']?.toString().toUpperCase() ?? '';
          final isPaid = o['wallet_paid'] == true ||
              o['status']?.toString().toUpperCase() == 'PREPARING' ||
              o['payment_status']?.toString().toUpperCase() == 'SUCCEEDED';
          return !isPaid && (raw == 'SANDBOX' || raw == 'SEPAY');
        })
        .map((o) => o['id']?.toString() ?? '')
        .where((id) => id.isNotEmpty)
        .toList();

    if (pendingIds.isEmpty) return;
    var polls = 0;
    _pollTimer = Timer.periodic(const Duration(seconds: 4), (timer) async {
      polls++;
      if (!mounted || polls > 30) {
        timer.cancel();
        return;
      }
      var allPaid = true;
      for (final oid in pendingIds) {
        try {
          final fresh = await client.getOwnOrder(oid);
          if (!mounted) return;
          _polledOrders[oid] = fresh;
          final st = fresh['status']?.toString().toUpperCase() ?? '';
          final pSt = fresh['payment_status']?.toString().toUpperCase() ?? '';
          if (st == 'AWAITING_PAYMENT' && pSt != 'SUCCEEDED') {
            allPaid = false;
          }
        } catch (_) {
          allPaid = false;
        }
      }
      if (!mounted) return;
      setState(() {
        _pollingPaid = allPaid;
      });
      if (allPaid) {
        timer.cancel();
      }
    });
  }

  Future<void> _pay(Map<String, dynamic> order) async {
    await showOrderPaymentSheet(context, order);
    if (!mounted) return;
    final id = order['id'].toString();
    try {
      final fresh = await ProviderScope.containerOf(context, listen: false)
          .read(apiProvider)
          .getOwnOrder(id);
      if (mounted) setState(() => _polledOrders[id] = fresh);
    } catch (_) {
      // The order page still shows the real state.
    }
  }

  @override
  Widget build(BuildContext context) {
    final orderBatch = widget.orderBatch;
    final orders = _effectiveOrders();
    final orderIds =
        (orderBatch['order_ids'] as List?)?.map((e) => e.toString()).toList() ??
        [];
    final totalVnd = (orderBatch['payable_total_vnd'] as num?)?.toInt() ?? 0;

    final allWalletPaid = orders.isNotEmpty &&
        orders.every((o) =>
            o['wallet_paid'] == true ||
            (o['wallet_paid'] != false &&
                o['payment_method']?.toString().toUpperCase() == 'WALLET'));
    final walletFailureOrders =
        orders.where((o) => o['wallet_paid'] == false).toList();
    final hasUnpaidSepayOrder = !_pollingPaid &&
        (orders.isNotEmpty
            ? orders.any((o) {
                final raw = o['payment_method']?.toString().toUpperCase() ?? '';
                final isPaid = o['wallet_paid'] == true ||
                    o['status']?.toString().toUpperCase() == 'PREPARING' ||
                    o['payment_status']?.toString().toUpperCase() == 'SUCCEEDED';
                return !isPaid && (raw == 'SANDBOX' || raw == 'SEPAY');
              })
            : (orderBatch['payment_method']?.toString().toUpperCase() == 'SANDBOX' ||
                orderBatch['payment_method']?.toString().toUpperCase() == 'SEPAY' ||
                (orderBatch['payment_methods'] is Map &&
                    (orderBatch['payment_methods'] as Map).values.any((m) {
                      final s = m.toString().toUpperCase();
                      return s == 'SANDBOX' || s == 'SEPAY';
                    }))));
    final hasSepay = hasUnpaidSepayOrder;

    return Scaffold(
      appBar: AppBar(
        leading: IconButton(
          key: const Key('order_success_cart_button'),
          icon: const Icon(Icons.arrow_back_ios_new, size: 20),
          tooltip: 'Quay lại',
          onPressed: () {
            Navigator.pushNamedAndRemoveUntil(
              context,
              '/cart',
              (route) => false,
            );
          },
        ),
        title: const Text('Đặt hàng thành công'),
        centerTitle: true,
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(20.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: Colors.green.shade50,
                shape: BoxShape.circle,
              ),
              child: const Icon(
                Icons.check_circle,
                size: 72,
                color: Colors.green,
              ),
            ),
            const SizedBox(height: 16),
            const Text(
              'Cảm ơn bạn đã đặt hàng!',
              style: TextStyle(fontSize: 22, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 8),
            Text(
              'Đơn hàng của bạn đã được ghi nhận thành công',
              textAlign: TextAlign.center,
              style: TextStyle(color: Colors.grey.shade700, fontSize: 14),
            ),
            const SizedBox(height: 20),

            // Purchase Group Card
            Card(
              elevation: 0,
              color: AppColors.primaryLight.withAlpha(70),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(4),
                side: BorderSide(color: AppColors.primary.withAlpha(40)),
              ),
              child: Padding(
                padding: const EdgeInsets.all(16.0),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text(
                      'Tổng tiền thanh toán:',
                      style: TextStyle(fontWeight: FontWeight.w600),
                    ),
                    Text(
                      _formatPrice(totalVnd),
                      style: const TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.bold,
                        color: AppColors.primary,
                      ),
                    ),
                  ],
                ),
              ),
            ),

            if (walletFailureOrders.isNotEmpty) ...[
              const SizedBox(height: 16),
              Container(
                key: const Key('wallet_pay_error_section'),
                width: double.infinity,
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: const Color(0xFFFFFBEB),
                  borderRadius: BorderRadius.circular(4),
                  border: Border.all(color: const Color(0xFFFDE68A)),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Icon(
                      Icons.warning_amber_rounded,
                      color: Color(0xFFB45309),
                      size: 22,
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text(
                            'Chưa hoàn tất trừ tiền từ Ví số dư',
                            style: TextStyle(
                              fontSize: 13.5,
                              fontWeight: FontWeight.bold,
                              color: Color(0xFF92400E),
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            walletFailureOrders.first['wallet_pay_error']?.toString() ??
                                'Vui lòng mở Chi tiết đơn hàng để thanh toán lại bằng ví hoặc mã QR.',
                            style: const TextStyle(
                              fontSize: 12,
                              color: Color(0xFF92400E),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ],

            if (allWalletPaid) ...[
              const SizedBox(height: 16),
              Container(
                key: const Key('wallet_paid_section'),
                width: double.infinity,
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: const Color(0xFFECFDF5),
                  borderRadius: BorderRadius.circular(4),
                  border: Border.all(color: const Color(0xFFA7F3D0)),
                ),
                child: Row(
                  children: const [
                    Icon(
                      Icons.account_balance_wallet_rounded,
                      color: Color(0xFF047857),
                      size: 22,
                    ),
                    SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Đã thanh toán thành công bằng Ví số dư',
                            style: TextStyle(
                              fontSize: 13.5,
                              fontWeight: FontWeight.bold,
                              color: Color(0xFF065F46),
                            ),
                          ),
                          SizedBox(height: 2),
                          Text(
                            'Đang chờ Shop xác nhận đơn.',
                            style: TextStyle(
                              fontSize: 12,
                              color: Color(0xFF047857),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ],

            if (hasSepay) ...[
              const SizedBox(height: 16),
              Container(
                key: const Key('sepay_qr_section'),
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                color: const Color(0xFFFFFBEB),
                child: const Text(
                  'Đơn trả trước cần thanh toán để Shop nhận đơn. Mỗi đơn có mã QR riêng.',
                  style: TextStyle(fontSize: 13, color: Color(0xFF92400E)),
                ),
              ),
            ],

            const SizedBox(height: 24),

            // Orders list per Store
            Align(
              alignment: Alignment.centerLeft,
              child: Text(
                'Đơn hàng (${orders.isNotEmpty ? orders.length : orderIds.length})',
                style: const TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.bold,
                ),
              ),
            ),
            const SizedBox(height: 12),

            if (orders.isNotEmpty)
              ...orders.map((o) {
                final sid = o['store_id']?.toString() ?? '';
                final rawStoreName = o['store_name']?.toString() ??
                    (o['store'] is Map ? o['store']['name']?.toString() : null) ??
                    (orderBatch['store_names'] is Map
                        ? orderBatch['store_names'][sid]?.toString()
                        : null) ??
                    ApiClient.getStoreNameStatic(sid);

                final String storeName;
                if (rawStoreName != null &&
                    rawStoreName.isNotEmpty &&
                    !ApiClient.isHexUuidPlaceholder(rawStoreName)) {
                  storeName = rawStoreName;
                } else {
                  storeName = 'Cửa hàng';
                }
                final rawMethod = o['payment_method']?.toString().toUpperCase() ?? 'COD';
                final pMethod = (rawMethod == 'SANDBOX' || rawMethod == 'SEPAY')
                    ? 'Chuyển khoản QR'
                    : (rawMethod == 'WALLET' ? 'Ví số dư' : 'Thanh toán khi nhận hàng');
                final amounts = (o['amounts'] as Map?) ?? {};
                final storePayable =
                    amounts['payable_vnd'] ?? amounts['total_vnd'] ?? '---';

                return Card(
                  margin: const EdgeInsets.only(bottom: 12),
                  elevation: 0,
                  clipBehavior: Clip.antiAlias,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(4),
                    side: BorderSide(color: Colors.grey.shade200),
                  ),
                  child: InkWell(
                    onTap: () {
                      final orderId = o['id']?.toString() ?? '';
                      if (orderId.isNotEmpty) {
                        Navigator.push(
                          context,
                          MaterialPageRoute(
                            builder: (_) => OrderDetailPage(
                              orderId: orderId,
                              initialOrder: o,
                            ),
                          ),
                        );
                      }
                    },
                    child: Padding(
                      padding: const EdgeInsets.all(16.0),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                        Row(
                          children: [
                            const Icon(
                              Icons.storefront,
                              color: AppColors.primary,
                              size: 18,
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                storeName,
                                style: const TextStyle(
                                  fontWeight: FontWeight.bold,
                                  fontSize: 14,
                                  color: AppColors.textPrimary,
                                ),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                            const Icon(
                              Icons.arrow_forward_ios,
                              size: 14,
                              color: Colors.grey,
                            ),
                          ],
                        ),
                        const SizedBox(height: 10),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              pMethod,
                              style: const TextStyle(fontSize: 13),
                            ),
                            Text(
                              _formatPrice(storePayable),
                              style: const TextStyle(
                                fontWeight: FontWeight.bold,
                                fontSize: 14,
                              ),
                            ),
                          ],
                        ),
                        if (canPayOrder(o))
                          Padding(
                            padding: const EdgeInsets.only(top: 10),
                            child: SizedBox(
                              width: double.infinity,
                              child: FilledButton(
                                onPressed: () => _pay(o),
                                child: const Text('Thanh toán ngay'),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
              );
              })
            else
              ...orderIds.map((oId) {
                return Card(
                  margin: const EdgeInsets.only(bottom: 12),
                  elevation: 0,
                  clipBehavior: Clip.antiAlias,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(4),
                    side: BorderSide(color: Colors.grey.shade200),
                  ),
                  child: InkWell(
                    onTap: () {
                      if (oId.isNotEmpty) {
                        Navigator.push(
                          context,
                          MaterialPageRoute(
                            builder: (_) => OrderDetailPage(orderId: oId),
                          ),
                        );
                      }
                    },
                    child: Padding(
                      padding: const EdgeInsets.all(16.0),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          const Row(
                            children: [
                              Icon(
                                Icons.storefront,
                                color: AppColors.primary,
                                size: 18,
                              ),
                              SizedBox(width: 8),
                              Text(
                                'Cửa hàng',
                                style: TextStyle(
                                  fontWeight: FontWeight.bold,
                                  fontSize: 14,
                                ),
                              ),
                            ],
                          ),
                          Row(
                            children: [
                              Text(
                                _formatPrice(totalVnd),
                                style: const TextStyle(
                                  fontWeight: FontWeight.bold,
                                  fontSize: 14,
                                ),
                              ),
                              const SizedBox(width: 6),
                              const Icon(
                                Icons.arrow_forward_ios,
                                size: 14,
                                color: Colors.grey,
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                );
              }),
            const SizedBox(height: 24),

            // Action Buttons
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                onPressed: () {
                  Navigator.pushNamedAndRemoveUntil(
                    context,
                    '/orders',
                    (route) => route.isFirst,
                  );
                },
                icon: const Icon(Icons.receipt_long_outlined),
                label: const Text('Xem đơn hàng của tôi'),
                style: FilledButton.styleFrom(
                  padding: const EdgeInsets.symmetric(vertical: 14),
                ),
              ),
            ),
            const SizedBox(height: 12),
            SizedBox(
              width: double.infinity,
              child: OutlinedButton.icon(
                onPressed: () {
                  Navigator.pushNamedAndRemoveUntil(
                    context,
                    '/',
                    (route) => false,
                  );
                },
                icon: const Icon(Icons.home_outlined),
                label: const Text('Tiếp tục mua sắm'),
                style: OutlinedButton.styleFrom(
                  padding: const EdgeInsets.symmetric(vertical: 14),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
