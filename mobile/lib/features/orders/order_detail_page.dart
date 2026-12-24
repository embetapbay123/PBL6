import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/app_theme.dart';
import '../../core/labels.dart';
import '../../main.dart';
import '../cart/cart_page.dart';
import '../catalog/product_detail_page.dart';
import '../catalog/shop_page.dart';
import '../chat/chat_ai_modal.dart';
import '../customer/own_reviews_page.dart';
import '../customer/wallet_provider.dart';
import '../notifications/notifications_page.dart';
import 'order_list_page.dart';
import 'order_payment_sheet.dart';
import 'order_refund_page.dart';
import 'order_widgets.dart';
import 'returns_page.dart';

/// Re-adds [rawItems] to the cart without overwriting distinct variants,
/// surfaces an error dialog if none succeed, and navigates to [CartPage].
Future<void> performOrderReorder({
  required BuildContext context,
  required WidgetRef ref,
  required List<dynamic> rawItems,
}) async {
  final items = rawItems
      .whereType<Map>()
      .map((e) => Map<String, dynamic>.from(e))
      .toList();

  if (items.isEmpty) {
    AppNoticeDialog.show(
      context,
      message: 'Đơn hàng không có sản phẩm để mua lại.',
      buttonText: 'Đóng',
    );
    return;
  }

  showDialog(
    context: context,
    barrierDismissible: false,
    builder: (_) => const Center(
      child: CircularProgressIndicator(color: AppColors.primary),
    ),
  );

  final client = ref.read(apiProvider);
  final reorderedVariantIds = <String>{};
  String? firstError;

  Map<String, dynamic>? currentCart;
  try {
    currentCart = await client.getAllCartItems();
  } catch (_) {
    try {
      currentCart = await client.getCartItems();
    } catch (_) {}
  }
  final existingItems = ((currentCart?['items'] as List?) ?? [])
      .whereType<Map>()
      .map((e) => Map<String, dynamic>.from(e))
      .toList();

  for (final it in items) {
    final variantId =
        (it['variant_id'] ?? it['product_variant_id'])?.toString() ?? '';
    final productId = it['product_id']?.toString() ?? '';
    final qty = (it['quantity'] as num?)?.toInt() ?? 1;
    if (variantId.isEmpty && productId.isEmpty) continue;

    // Only match by product_id when variant_id is missing so distinct variants stay isolated.
    Map<String, dynamic>? matchedCartItem;
    for (final cartItem in existingItems) {
      final cVariantId =
          (cartItem['variant_id'] ?? cartItem['product_variant_id'])
                  ?.toString() ??
              '';
      final cProductId = cartItem['product_id']?.toString() ?? '';

      if (variantId.isNotEmpty && cVariantId.isNotEmpty) {
        if (cVariantId == variantId) {
          matchedCartItem = cartItem;
          break;
        }
        continue;
      }
      if (productId.isNotEmpty &&
          cProductId.isNotEmpty &&
          cProductId == productId) {
        matchedCartItem = cartItem;
        break;
      }
    }

    final targetKey = variantId.isNotEmpty ? variantId : productId;

    if (matchedCartItem != null) {
      final cartItemId = matchedCartItem['id']?.toString() ?? '';
      if (cartItemId.isNotEmpty) {
        try {
          await client.updateCartItem(cartItemId, quantity: qty);
          if (targetKey.isNotEmpty) reorderedVariantIds.add(targetKey);
        } catch (e) {
          firstError ??= errorMessage(e);
          try {
            await client.addToCart(
              variantId: variantId,
              productId: productId,
              quantity: qty,
            );
            if (targetKey.isNotEmpty) reorderedVariantIds.add(targetKey);
          } catch (_) {}
        }
      }
    } else {
      try {
        await client.addToCart(
          variantId: variantId,
          productId: productId,
          quantity: qty,
        );
        if (targetKey.isNotEmpty) reorderedVariantIds.add(targetKey);
      } catch (e) {
        firstError ??= errorMessage(e);
      }
    }
  }

  if (!context.mounted) return;

  if (reorderedVariantIds.isNotEmpty) {
    ref.invalidate(cartItemsProvider);
    ref.invalidate(cartBadgeCountProvider);
  }

  if (Navigator.canPop(context)) {
    Navigator.pop(context);
  }

  if (!context.mounted) return;

  if (reorderedVariantIds.isEmpty) {
    AppNoticeDialog.show(
      context,
      message:
          firstError ?? 'Không thể thêm sản phẩm vào giỏ hàng để mua lại.',
      buttonText: 'Đóng',
    );
    return;
  }

  Navigator.push(
    context,
    MaterialPageRoute(
      builder: (_) => CartPage(
        initialSelectedVariantIds: reorderedVariantIds,
      ),
    ),
  );
}

class OrderDetailPage extends ConsumerStatefulWidget {
  const OrderDetailPage({
    super.key,
    required this.orderId,
    this.initialOrder,
  });

  final String orderId;
  final Map<String, dynamic>? initialOrder;

  @override
  ConsumerState<OrderDetailPage> createState() => _OrderDetailPageState();
}

class _OrderDetailPageState extends ConsumerState<OrderDetailPage> {
  late Map<String, dynamic>? _order = widget.initialOrder;
  List<Map<String, dynamic>> _shipments = const [];
  List<Map<String, dynamic>> _returns = const [];
  Set<String> _reviewed = const {};
  String? _error, _shippingError;

  @override
  void initState() {
    super.initState();
    _load();
  }

  static List<Map<String, dynamic>> _rows(dynamic page) =>
      ((page as Map?)?['items'] as List? ?? const [])
          .whereType<Map>()
          .map((row) => Map<String, dynamic>.from(row))
          .toList();

  Future<void> _load() async {
    final client = ref.read(apiProvider);
    try {
      final order = await client.getOwnOrder(widget.orderId);
      if (!mounted) return;
      setState(() {
        _order = order;
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = apiFriendlyMessage(e));
      return;
    }
    final order = _order!;
    await Future.wait([
      if (['GHN', 'PLATFORM'].contains(order['shipping_mode']))
        client.getOwnShipping(widget.orderId).then((rows) {
          _shipments = rows;
          _shippingError = null;
        }).catchError((Object e) {
          _shippingError = 'Chưa tải được hành trình. ${apiFriendlyMessage(e)}';
        }),
      if (order['has_return_request'] != false)
        client
            .listOwnReturnRequests(orderId: widget.orderId, page: 1, size: 5)
            .then((page) => _returns = _rows(page))
            .catchError((Object _) => _returns),
      if (order['status'] == 'COMPLETED')
        client.listOwnReviews(page: 1, size: 100).then((page) {
          _reviewed = {
            for (final review in _rows(page))
              review['order_item_id']?.toString() ?? '',
          };
        }).catchError((Object _) {}),
    ]);
    if (mounted) setState(() {});
  }

  void _refreshLists() {
    ref.invalidate(customerOrdersProvider);
    ref.invalidate(walletBalanceProvider);
    ref.invalidate(walletProvider);
    ref.invalidate(serverNotificationsProvider);
  }

  Future<void> _open(Widget page) async {
    await Navigator.push(context, MaterialPageRoute(builder: (_) => page));
    if (mounted) _load();
  }

  Future<void> _cancel() async {
    final order = _order!;
    final direct = canCancelOrder(order);
    final result = await showCancelOrderSheet(context, ref, order);
    if (result == null || !mounted) {
      if (mounted) _load();
      return;
    }
    _refreshLists();
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(
      content: Text(direct
          ? 'Đã hủy đơn hàng.'
          : 'Đã gửi yêu cầu hủy. Chờ Shop trả lời.'),
    ));
    _load();
  }

  Future<void> _pay() async {
    await showOrderPaymentSheet(context, _order!);
    if (mounted) _load();
  }

  Future<void> _changeAddress() async {
    final order = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(4)),
      ),
      builder: (_) => _AddressSheet(order: _order!),
    );
    if (order == null || !mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Đã đổi địa chỉ giao hàng.')),
    );
    _refreshLists();
    _load();
  }

  Future<void> _review(Map<String, dynamic> item) async {
    final sent = await showCreateReviewSheet(
      context,
      productId: item['product_id'].toString(),
      orderItemId: item['id'].toString(),
      title: itemTitle(item),
    );
    if (!sent || !mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Cảm ơn bạn đã gửi đánh giá!')),
    );
    setState(() => _reviewed = {..._reviewed, item['id'].toString()});
  }

  @override
  Widget build(BuildContext context) {
    final order = _order;
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(title: const Text('Thông tin đơn hàng')),
      bottomNavigationBar: order == null ? null : _actions(order),
      body: order == null
          ? Center(
              child: _error == null
                  ? const CircularProgressIndicator()
                  : Padding(
                      padding: const EdgeInsets.all(24),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(_error!, textAlign: TextAlign.center),
                          const SizedBox(height: 12),
                          OutlinedButton(
                            onPressed: () {
                              setState(() => _error = null);
                              _load();
                            },
                            child: const Text('Thử lại'),
                          ),
                        ],
                      ),
                    ),
            )
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                children: [
                  _status(order),
                  if (_error != null)
                    Padding(
                      padding: const EdgeInsets.all(12),
                      child: NoticeBox(_error!, error: true),
                    ),
                  if (_shipments.isNotEmpty || _shippingError != null)
                    OrderBlock(
                      title: 'Thông tin vận chuyển',
                      children: [
                        if (_shippingError != null)
                          NoticeBox(_shippingError!, error: true),
                        for (final shipment in _shipments)
                          ShipmentJourney(
                            key: ValueKey(shipment['id']),
                            shipment: shipment,
                          ),
                      ],
                    ),
                  _address(order),
                  if (_returns.isNotEmpty || order['refund_status'] != null)
                    _afterSale(order),
                  _items(order),
                  _bill(order),
                  _info(order),
                ],
              ),
            ),
    );
  }

  String _next(Map<String, dynamic> order) {
    final deadline = returnDeadline(order);
    switch (order['status']) {
      case 'AWAITING_PAYMENT':
        final until = formatDateTime(order['payment_expires_at']);
        return canPayOrder(order)
            ? 'Thanh toán${until.isEmpty ? '' : ' trước $until'} để Shop nhận đơn.'
            : 'Đang kiểm tra thanh toán. Không trả thêm tiền.';
      case 'PENDING':
        return 'Chờ Shop xác nhận đơn.';
      case 'CONFIRMED':
        return 'Shop đang chuẩn bị hàng.';
      case 'PROCESSING':
        return 'Shop đang đóng gói đơn.';
      case 'SHIPPED':
        if (order['shipping_delivered_at'] != null) {
          return deadline != null && deadline.isAfter(DateTime.now())
              ? 'Đã giao. Đổi trả trước ${formatDateTime(deadline.toIso8601String())}.'
              : 'Đã giao.';
        }
        return order['payment_status'] == 'SUCCEEDED'
            ? 'Đã thanh toán đủ, không trả thêm.'
            : order['payment_method'] == 'COD'
                ? 'Trả đúng tổng tiền khi nhận hàng.'
                : 'Chờ xác nhận thanh toán, không trả thêm.';
      case 'COMPLETED':
        return canRequestReturn(order) && deadline != null
            ? 'Đổi trả trước ${formatDateTime(deadline.toIso8601String())}.'
            : 'Cảm ơn bạn đã mua hàng.';
      case 'CANCELLED' || 'EXPIRED':
        final event = _closure(order);
        return [
          if (event?['actor_kind'] != null)
            'Yêu cầu bởi: ${const {
                  'CUSTOMER': 'Người mua',
                  'STORE': 'Shop',
                }[event!['actor_kind']] ?? 'Hệ thống'}.',
          'Lý do: ${closureReason(event?['reason']?.toString())}',
        ].join(' ');
    }
    return 'Đang cập nhật trạng thái đơn.';
  }

  static Map? _closure(Map<String, dynamic> order) =>
      (order['timeline'] as List? ?? const [])
          .whereType<Map>()
          .where((event) => event['status'] == order['status'])
          .lastOrNull;

  Widget _status(Map<String, dynamic> order) {
    final closed = ['CANCELLED', 'EXPIRED'].contains(order['status']);
    final delivered =
        order['status'] == 'SHIPPED' && order['shipping_delivered_at'] != null;
    final request = order['cancel_request'] as Map?;
    final open =
        ['CONFIRMED', 'PROCESSING'].contains(order['status']);
    final note = switch (request?['status']) {
      'REQUESTED' when open =>
        'Đã gửi yêu cầu hủy. Shop trả lời trước ${formatDateTime(request!['respond_by'])}.',
      'CANCELLING' when open =>
        'Đang chờ hãng xác nhận hủy lịch lấy hàng. Khoản đã thanh toán sẽ được hoàn sau khi hủy thành công.',
      'REJECTED' =>
        'Không hủy được: ${request!['decision_note'] ?? 'Shop không nêu lý do'}.',
      _ => null,
    };
    return Container(
      color: closed ? const Color(0xFF6B7280) : AppColors.primary,
      padding: const EdgeInsets.all(12),
      margin: const EdgeInsets.only(bottom: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            delivered ? 'Đã giao' : orderStatusLabel(order['status']?.toString()),
            style: const TextStyle(
              fontSize: 16,
              fontWeight: FontWeight.w600,
              color: Colors.white,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            _next(order),
            style: const TextStyle(
              fontSize: 13,
              height: 1.4,
              color: Colors.white,
            ),
          ),
          if (note != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(
                note,
                style: const TextStyle(
                  fontSize: 13,
                  height: 1.4,
                  color: Colors.white,
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _address(Map<String, dynamic> order) {
    final address = order['address_snapshot'];
    if (address is! Map) return const SizedBox.shrink();
    return OrderBlock(
      title: 'Địa chỉ nhận hàng',
      action: ['AWAITING_PAYMENT', 'PENDING'].contains(order['status'])
          ? TextButton(
              onPressed: _changeAddress,
              child: const Text('Đổi địa chỉ'),
            )
          : null,
      children: [
        Text(
          '${address['recipient_name'] ?? ''}  ${address['phone'] ?? ''}',
          style: const TextStyle(fontSize: 14),
        ),
        const SizedBox(height: 4),
        Text(
          addressLine(address),
          style: const TextStyle(
            fontSize: 13,
            height: 1.4,
            color: AppColors.textSecondary,
          ),
        ),
      ],
    );
  }

  Widget _afterSale(Map<String, dynamic> order) {
    final refund = order['refund_status']?.toString();
    final refunded = (order['refunded_vnd'] as num?)?.toInt() ?? 0;
    return OrderBlock(
      title: 'Trả hàng / Hoàn tiền',
      children: [
        for (final request in _returns)
          InkWell(
            onTap: () => _open(ReturnsPage(initialOrderId: widget.orderId)),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      '${request['type'] == 'EXCHANGE' ? 'Đổi hàng' : 'Trả hàng'}: '
                      '${returnStatusLabel(request['status']?.toString())}',
                      style: const TextStyle(fontSize: 14),
                    ),
                  ),
                  const Text(
                    'Xem hồ sơ',
                    style: TextStyle(fontSize: 13, color: AppColors.blue),
                  ),
                ],
              ),
            ),
          ),
        if (refund != null)
          Text(
            'Lệnh hoàn tiền: ${refundStatusLabel(refund)}'
            '${refunded > 0 ? ' · ${formatVnd(refunded)}' : ''}'
            '${order['refund_to_wallet'] == true ? ' · vào ví PBL6' : ''}',
            style: const TextStyle(fontSize: 13.5, height: 1.4),
          ),
        AfterSaleHistory(orderId: widget.orderId),
      ],
    );
  }

  Widget _items(Map<String, dynamic> order) {
    final storeId = order['store_id']?.toString() ?? '';
    final name = order['store_name']?.toString() ?? 'Shop';
    final items = (order['items'] as List? ?? const [])
        .whereType<Map>()
        .map((item) => Map<String, dynamic>.from(item));
    return OrderBlock(
      children: [
        InkWell(
          onTap: storeId.isEmpty
              ? null
              : () => _open(ShopPage(shopId: storeId, shopName: name)),
          child: Row(
            children: [
              const Icon(Icons.storefront_outlined, size: 18),
              const SizedBox(width: 6),
              Flexible(
                child: Text(
                  name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              const Icon(
                Icons.chevron_right,
                size: 18,
                color: AppColors.textMuted,
              ),
            ],
          ),
        ),
        for (final item in items) ...[
          OrderItemRow(
            item: item,
            onTap: item['product_id'] == null
                ? null
                : () => _open(
                      ProductDetailPage(productId: item['product_id'].toString()),
                    ),
          ),
          if (order['status'] == 'COMPLETED' &&
              item['id'] != null &&
              item['product_id'] != null)
            Align(
              alignment: Alignment.centerRight,
              child: _reviewed.contains(item['id'].toString())
                  ? const Text(
                      'Đã gửi đánh giá',
                      style: TextStyle(
                        fontSize: 13,
                        color: AppColors.textSecondary,
                      ),
                    )
                  : OutlinedButton(
                      onPressed: () => _review(item),
                      child: const Text('Đánh giá'),
                    ),
            ),
        ],
      ],
    );
  }

  Widget _line(String label, String value, {bool total = false}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              label,
              style: TextStyle(
                fontSize: total ? 14 : 13,
                color: total ? AppColors.textPrimary : AppColors.textSecondary,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                value,
                textAlign: TextAlign.right,
                style: TextStyle(
                  fontSize: total ? 17 : 13,
                  fontWeight: total ? FontWeight.w600 : FontWeight.w400,
                  color: total ? AppColors.primary : AppColors.textPrimary,
                ),
              ),
            ),
          ],
        ),
      );

  Widget _bill(Map<String, dynamic> order) {
    final amounts = order['amounts'] as Map? ?? const {};
    int? value(String key) => (amounts[key] as num?)?.toInt();
    final store = value('store_discount_vnd') ?? 0;
    final platform = value('platform_discount_vnd') ?? 0;
    final paid = order['payment_status'] == 'SUCCEEDED';
    final method = order['payment_method'] == 'COD'
        ? 'Thanh toán khi nhận hàng'
        : order['paid_via'] == 'WALLET' || order['payment_method'] == 'WALLET'
            ? 'Ví số dư'
            : 'Chuyển khoản QR';
    return OrderBlock(
      children: [
        if (value('goods_vnd') case final int goods)
          _line('Tổng tiền hàng', formatVnd(goods)),
        if (value('shipping_vnd') case final int shipping)
          _line('Phí vận chuyển', formatVnd(shipping)),
        if (store > 0) _line('Giảm giá từ Shop', '-${formatVnd(store)}'),
        if (platform > 0) _line('Giảm giá từ PBL6', '-${formatVnd(platform)}'),
        if (value('payable_vnd') case final int payable)
          _line('Thành tiền', formatVnd(payable), total: true),
        const Divider(height: 16),
        _line(
          'Phương thức thanh toán',
          '$method${paid ? ' (đã thanh toán)' : order['payment_status'] == 'UNKNOWN' ? ' (đang đối soát)' : ''}',
        ),
      ],
    );
  }

  Widget _info(Map<String, dynamic> order) {
    final id = order['id']?.toString() ?? widget.orderId;
    final seen = <String>{};
    return OrderBlock(
      children: [
        Row(
          children: [
            const Expanded(
              child: Text('Mã đơn hàng', style: TextStyle(fontSize: 14)),
            ),
            Text('#${orderCode(id)}', style: const TextStyle(fontSize: 14)),
            TextButton(
              onPressed: () {
                Clipboard.setData(ClipboardData(text: orderCode(id)));
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(content: Text('Đã sao chép mã đơn hàng')),
                );
              },
              child: const Text('Sao chép'),
            ),
          ],
        ),
        _line('Thời gian đặt hàng', formatDateTime(order['created_at'])),
        for (final event
            in (order['timeline'] as List? ?? const []).whereType<Map>())
          if (event['status'] != 'PENDING' &&
              event['status'] != 'PREPARING' &&
              seen.add(event['status'].toString()))
            _line(
              orderStatusLabel(event['status']?.toString()),
              formatDateTime(event['occurred_at']),
            ),
        const SizedBox(height: 8),
        SizedBox(
          width: double.infinity,
          child: OutlinedButton.icon(
            icon: const Icon(Icons.chat_bubble_outline, size: 18),
            label: const Text('Liên hệ Shop'),
            onPressed: () => ChatAiModal.show(
              context,
              initialTab: 1,
              initialStoreId: order['store_id']?.toString(),
              initialStoreName: order['store_name']?.toString(),
              initialOrderId: id,
              ref: ref,
            ),
          ),
        ),
      ],
    );
  }

  Widget? _actions(Map<String, dynamic> order) {
    final buttons = <Widget>[
      if (canCancelOrder(order) || canRequestOrderCancel(order))
        OutlinedButton(
          onPressed: _cancel,
          child: Text(
            canCancelOrder(order) ? 'Hủy đơn hàng' : 'Yêu cầu hủy đơn',
          ),
        ),
      if (_returns.isEmpty && canRequestReturn(order))
        OutlinedButton(
          onPressed: () => _open(OrderRefundPage(order: order)),
          child: const Text('Trả hàng/Hoàn tiền'),
        ),
      if (['COMPLETED', 'CANCELLED', 'EXPIRED'].contains(order['status']))
        FilledButton(
          onPressed: () => performOrderReorder(
            context: context,
            ref: ref,
            rawItems: order['items'] as List? ?? const [],
          ),
          child: const Text('Mua lại'),
        ),
      if (canPayOrder(order))
        FilledButton(
          onPressed: _pay,
          child: const Text('Thanh toán ngay'),
        ),
    ];
    if (buttons.isEmpty) return null;
    return SafeArea(
      child: Container(
        color: Colors.white,
        padding: const EdgeInsets.all(10),
        child: Row(
          children: [
            for (var i = 0; i < buttons.length; i++) ...[
              if (i > 0) const SizedBox(width: 10),
              Expanded(child: buttons[i]),
            ],
          ],
        ),
      ),
    );
  }
}

/// Moves an order the Shop has not confirmed to another saved address.
class _AddressSheet extends ConsumerStatefulWidget {
  const _AddressSheet({required this.order});
  final Map<String, dynamic> order;

  @override
  ConsumerState<_AddressSheet> createState() => _AddressSheetState();
}

class _AddressSheetState extends ConsumerState<_AddressSheet> {
  String? _choice, _error;
  bool _busy = false;

  Future<void> _save() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final order = await ref.read(apiProvider).changeOrderAddress(
            widget.order['id'].toString(),
            expectedVersion: (widget.order['version'] as num?)?.toInt() ?? 1,
            addressId: _choice!,
          );
      if (mounted) Navigator.pop(context, order);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = apiFriendlyMessage(e);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final current = widget.order['address_snapshot'] as Map? ?? const {};
    String key(Map a) => '${a['recipient_name']}|${a['phone']}|${addressLine(a)}'
        .toLowerCase();
    final addresses = ref.watch(addressListProvider);
    final others = [
      for (final address in addresses.valueOrNull ?? const [])
        if (key(address as Map) != key(current)) address,
    ];
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Đổi địa chỉ nhận hàng',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 4),
            const Text(
              'Chỉ đổi được khi phí giao không đổi.',
              style: TextStyle(fontSize: 13, color: AppColors.textSecondary),
            ),
            if (addresses.isLoading)
              const Padding(
                padding: EdgeInsets.all(20),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (addresses.hasError)
              Padding(
                padding: const EdgeInsets.only(top: 10),
                child: NoticeBox(
                  apiFriendlyMessage(addresses.error!),
                  error: true,
                ),
              )
            else if (others.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 16),
                child: Text('Bạn chưa lưu địa chỉ nào khác.'),
              ),
            Flexible(
              child: SingleChildScrollView(
                child: RadioGroup<String>(
                  groupValue: _choice,
                  onChanged: (value) => setState(() => _choice = value),
                  child: Column(
                    children: [
                      for (final address in others)
                        RadioListTile<String>(
                          value: address['id'].toString(),
                          contentPadding: EdgeInsets.zero,
                          title: Text(
                            '${address['recipient_name']}  ${address['phone']}',
                            style: const TextStyle(fontSize: 14),
                          ),
                          subtitle: Text(
                            addressLine(address),
                            style: const TextStyle(fontSize: 13),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ),
            if (_error != null) NoticeBox(_error!, error: true),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => Navigator.pushNamed(context, '/addresses')
                        .then((_) => ref.invalidate(addressListProvider)),
                    child: const Text('Thêm địa chỉ'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: FilledButton(
                    onPressed: _choice == null || _busy ? null : _save,
                    child: Text(_busy ? 'Đang lưu…' : 'Lưu địa chỉ'),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
