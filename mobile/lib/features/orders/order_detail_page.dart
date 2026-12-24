import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/app_theme.dart';
import '../../main.dart';
import '../cart/cart_page.dart';
import '../catalog/shop_page.dart';
import '../customer/wallet_provider.dart';
import '../notifications/notifications_page.dart';
import 'order_list_page.dart';
import 'order_refund_page.dart';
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
  Map<String, dynamic>? _order;
  bool _loading = false;
  String? _error;
  bool _isShipmentJourneyExpanded = false;
  bool _isReturnShipmentExpanded = true;
  bool _isDisputeExpanded = true;
  bool _isRequestDetailExpanded = true;
  bool _isRefundHistoryExpanded = true;
  final TextEditingController _disputeController = TextEditingController();
  bool _isSubmittingDispute = false;
  bool _cancellingOrder = false;

  @override
  void dispose() {
    _disputeController.dispose();
    super.dispose();
  }

  @override
  void initState() {
    super.initState();
    _order = widget.initialOrder;
    _fetchOrder();
  }

  Future<void> _fetchOrder() async {
    if (!mounted) return;
    if (_order == null) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final client = ref.read(apiProvider);
      final res = await client.getOwnOrder(widget.orderId);
      if (res['status'] == 'CANCELLED' || res['refund_status'] != null) {
        final refund = await client.getOrderRefund(widget.orderId);
        if (refund != null) {
          if (refund['status'] != null) {
            res['refund_status'] = refund['status'];
          }
          if (refund['amount_vnd'] != null) {
            res['refunded_vnd'] = refund['amount_vnd'];
          }
        }
      }
      if (mounted) {
        setState(() {
          final isSplit = widget.initialOrder?['is_split'] == true;
          _order = {
            if (widget.initialOrder != null) ...widget.initialOrder!,
            ...res,
            if (isSplit && widget.initialOrder != null) ...{
              'items': widget.initialOrder!['items'],
              'amounts': widget.initialOrder!['amounts'],
              if (widget.initialOrder!['payable_vnd'] != null)
                'payable_vnd': widget.initialOrder!['payable_vnd'],
              'status': widget.initialOrder!['status'],
              'is_refund': widget.initialOrder!['is_refund'],
              'refund_status': widget.initialOrder!['refund_status'],
            },
          };
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _loading = false;
          if (_order == null) {
            _error = errorMessage(e);
          }
        });
      }
    }
  }

  String _formatPrice(int price) {
    final s = price.toString();
    final buffer = StringBuffer();
    int count = 0;
    for (int i = s.length - 1; i >= 0; i--) {
      buffer.write(s[i]);
      count++;
      if (count % 3 == 0 && i > 0) buffer.write('.');
    }
    return '${buffer.toString().split('').reversed.join('')} đ';
  }

  int _getTimelineStep(String status) {
    switch (status.toUpperCase()) {
      case 'AWAITING_PAYMENT':
      case 'CREATED':
      case 'PENDING':
        return 1;
      case 'CONFIRMED':
      case 'PROCESSING':
        return 2;
      case 'SHIPPED':
        return 3;
      case 'COMPLETED':
        return 4;
      case 'CANCELLED':
      case 'EXPIRED':
        return -1;
      default:
        return 1;
    }
  }

  String _statusDescription(String status) {
    switch (status.toUpperCase()) {
      case 'AWAITING_PAYMENT':
        return 'Đơn hàng đang chờ thanh toán trực tuyến qua Sepay.';
      case 'CREATED':
      case 'PENDING':
        return 'Đơn hàng đã được đặt, đang chờ người bán xác nhận.';
      case 'CONFIRMED':
      case 'PROCESSING':
        return 'Người bán đang chuẩn bị đóng gói hàng để giao.';
      case 'SHIPPED':
        return 'Đơn hàng đang trên đường vận chuyển đến bạn.';
      case 'COMPLETED':
        return 'Đơn hàng đã được giao thành công.';
      case 'EXPIRED':
        return 'Đơn hàng đã hết hạn thanh toán giữ hàng.';
      case 'CANCELLED':
        return 'Đơn hàng đã bị hủy.';
      default:
        return 'Đang cập nhật trạng thái đơn hàng.';
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        centerTitle: true,
        leading: IconButton(
          icon: const Icon(
            Icons.arrow_back_ios_new,
            size: 18,
            color: AppColors.textPrimary,
          ),
          onPressed: () => Navigator.pop(context),
        ),
        title: const Text(
          'Chi tiết đơn hàng',
          style: TextStyle(
            fontSize: 18,
            fontWeight: FontWeight.bold,
            color: AppColors.textPrimary,
          ),
        ),
      ),
      bottomNavigationBar: _buildBottomActionBar(),
      body: _loading
          ? const Center(
              child: CircularProgressIndicator(color: AppColors.primary),
            )
          : _error != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24.0),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(
                          Icons.error_outline,
                          size: 48,
                          color: AppColors.primary,
                        ),
                        const SizedBox(height: 12),
                        Text(
                          _error!,
                          textAlign: TextAlign.center,
                          style: const TextStyle(color: AppColors.primary),
                        ),
                        const SizedBox(height: 16),
                        FilledButton(
                          style: FilledButton.styleFrom(
                            backgroundColor: AppColors.primary,
                          ),
                          onPressed: _fetchOrder,
                          child: const Text('Thử lại'),
                        ),
                      ],
                    ),
                  ),
                )
              : _order == null
                  ? const Center(child: Text('Không tìm thấy thông tin đơn hàng.'))
                  : RefreshIndicator(
                      onRefresh: _fetchOrder,
                      child: SingleChildScrollView(
                        physics: const AlwaysScrollableScrollPhysics(),
                        padding: const EdgeInsets.all(16.0),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            // 1. Status & Timeline Header
                            _buildStatusHeaderCard(),

                            // Sandbox Payment Banner (if waiting for payment)
                            _buildSandboxPaymentBanner(),

                            // Shipment Details Card (if shipped / tracked)
                            _buildShipmentCard(),

                            const SizedBox(height: 14),

                            // 2. Shipping Address Card
                            _buildAddressCard(),

                            const SizedBox(height: 14),

                            // 3. Store & Products Card
                            _buildStoreProductsCard(),

                            const SizedBox(height: 14),

                            // 4. Payment Information Card
                            _buildPaymentInfoCard(),

                            const SizedBox(height: 14),

                            // Refund Information Card (if cancelled with refund or has refund_status and not return section)
                            if ((_order!['refund_status'] != null ||
                                    (_order!['status'] == 'CANCELLED' && _order!['payment_method'] == 'SANDBOX') ||
                                    (_order!['refunded_vnd'] != null && (_order!['refunded_vnd'] as num) > 0)) &&
                                !_shouldShowReturnRefundSection()) ...[
                              _buildRefundInfoCard(),
                              const SizedBox(height: 14),
                            ],

                            // 5. Billing Summary Card
                            _buildBillingSummaryCard(),

                            const SizedBox(height: 14),

                            // Return & Refund Section (under Billing Summary Card)
                            if (_shouldShowReturnRefundSection()) ...[
                              _buildReturnAndRefundSection(),
                              const SizedBox(height: 14),
                            ],

                            // 6. Order Metadata Card
                            _buildOrderMetadataCard(),

                            const SizedBox(height: 32),
                          ],
                        ),
                      ),
                    ),
    );
  }

  Widget _buildStatusHeaderCard() {
    final status = _order!['status']?.toString() ?? 'PENDING';
    final step = _getTimelineStep(status);
    final isCancelled = step == -1;

    return Container(
      width: double.infinity,
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: Colors.grey.shade200, width: 0.8),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withAlpha(5),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: Padding(
        padding: const EdgeInsets.all(16.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  isCancelled
                      ? Icons.cancel
                      : (step == 4 ? Icons.check_circle : Icons.local_shipping),
                  color: isCancelled
                      ? Colors.red
                      : (step == 4 ? Colors.green : AppColors.primary),
                  size: 24,
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        isCancelled
                            ? 'Đã hủy đơn hàng'
                            : (step == 4
                                ? 'Giao hàng thành công'
                                : (step == 3
                                    ? 'Đang vận chuyển'
                                    : (step == 2
                                        ? 'Đang chuẩn bị hàng'
                                        : 'Đang chờ xác nhận'))),
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.bold,
                          color: isCancelled ? Colors.red : AppColors.textPrimary,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        _statusDescription(status),
                        style: TextStyle(
                          fontSize: 12.5,
                          color: Colors.grey.shade600,
                          height: 1.3,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            if (!isCancelled) ...[
              const Divider(height: 24, color: Color(0xFFF1F3F5)),
              _buildTimelineStepper(step),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildTimelineStepper(int currentStep) {
    final steps = ['Đặt đơn', 'Xác nhận', 'Đang giao', 'Hoàn thành'];

    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: List.generate(steps.length, (index) {
        final stepNum = index + 1;
        final isPassed = currentStep >= stepNum;
        final isCurrent = currentStep == stepNum;

        return Expanded(
          child: Column(
            children: [
              Row(
                children: [
                  Expanded(
                    child: Container(
                      height: 2.5,
                      color: index == 0
                          ? Colors.transparent
                          : (currentStep >= stepNum
                              ? AppColors.primary
                              : Colors.grey.shade200),
                    ),
                  ),
                  Container(
                    width: 22,
                    height: 22,
                    decoration: BoxDecoration(
                      color: isPassed ? AppColors.primary : Colors.grey.shade200,
                      shape: BoxShape.circle,
                    ),
                    child: Center(
                      child: isPassed
                          ? const Icon(
                              Icons.check,
                              color: Colors.white,
                              size: 13,
                            )
                          : Text(
                              '$stepNum',
                              style: TextStyle(
                                fontSize: 11,
                                color: Colors.grey.shade600,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                    ),
                  ),
                  Expanded(
                    child: Container(
                      height: 2.5,
                      color: index == steps.length - 1
                          ? Colors.transparent
                          : (currentStep > stepNum
                              ? AppColors.primary
                              : Colors.grey.shade200),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Text(
                steps[index],
                style: TextStyle(
                  fontSize: 11,
                  fontWeight:
                      isCurrent ? FontWeight.bold : FontWeight.normal,
                  color: isPassed ? AppColors.textPrimary : Colors.grey.shade500,
                ),
                textAlign: TextAlign.center,
              ),
            ],
          ),
        );
      }),
    );
  }

  Widget _buildAddressCard() {
    final address = (_order!['address'] as Map?) ??
        (_order!['shipping_address'] as Map?) ??
        (_order!['address_snapshot'] as Map?);
    final recipient = address?['recipient_name']?.toString() ??
        address?['name']?.toString() ??
        address?['full_name']?.toString() ??
        _order!['customer_name']?.toString() ??
        'Khách hàng';
    final phone = address?['phone']?.toString() ??
        address?['phone_number']?.toString() ??
        _order!['customer_phone']?.toString() ??
        '0900000000';
    final line1 = address?['line1'] ?? address?['street'] ?? address?['address'] ?? '';
    final ward = address?['ward'] ?? '';
    final district = address?['district'] ?? '';
    final city = address?['city'] ?? address?['province'] ?? '';
    final parts = [line1, ward, district, city]
        .where((s) => s != null && s.toString().trim().isNotEmpty)
        .join(', ');
    final fullAddress = parts.isNotEmpty
        ? parts
        : '123 Đường Minh Họa, cổng B (dữ liệu kiểm thử), Phường A, Quận B, Huế';

    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: Colors.grey.shade200, width: 0.8),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withAlpha(5),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: Padding(
        padding: const EdgeInsets.all(14.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  width: 28,
                  height: 28,
                  decoration: BoxDecoration(
                    color: const Color(0xFFFFF0F0),
                    borderRadius: BorderRadius.circular(6),
                  ),
                  child: const Center(
                    child: Icon(
                      Icons.location_on,
                      color: AppColors.primary,
                      size: 16,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                const Text(
                  'Địa chỉ nhận hàng',
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 14.5,
                    color: AppColors.textPrimary,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Text(
              '$recipient • $phone',
              style: const TextStyle(
                fontWeight: FontWeight.bold,
                fontSize: 13.5,
                color: AppColors.textPrimary,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              fullAddress.isNotEmpty ? fullAddress : 'Địa chỉ giao hàng đã lưu',
              style: TextStyle(
                fontSize: 12.5,
                color: Colors.grey.shade700,
                height: 1.3,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildStoreProductsCard() {
    final storeId = _order!['store_id']?.toString() ?? '';
    final shortStoreId = storeId.length > 8 ? storeId.substring(0, 8) : storeId;
    final cachedStoreName = ApiClient.getStoreNameStatic(storeId);
    final rawStoreName = _order!['store_name']?.toString();
    final storeName = (rawStoreName != null &&
            rawStoreName.isNotEmpty &&
            !ApiClient.isHexUuidPlaceholder(rawStoreName))
        ? rawStoreName
        : (cachedStoreName ?? 'Cửa hàng $shortStoreId');
    final items = ((_order!['items'] as List?) ?? [])
        .map((e) => Map<String, dynamic>.from(e as Map))
        .toList();

    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: Colors.grey.shade200, width: 0.8),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withAlpha(5),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: Padding(
        padding: const EdgeInsets.all(14.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Store header
            Row(
              children: [
                Container(
                  width: 26,
                  height: 26,
                  decoration: const BoxDecoration(
                    color: AppColors.primary,
                    shape: BoxShape.circle,
                  ),
                  child: const Center(
                    child: Icon(
                      Icons.storefront,
                      size: 15,
                      color: Colors.white,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    storeName,
                    style: const TextStyle(
                      fontWeight: FontWeight.bold,
                      fontSize: 14.5,
                      color: AppColors.textPrimary,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                if (storeId.isNotEmpty)
                  TextButton(
                    onPressed: () {
                      Navigator.push(
                        context,
                        MaterialPageRoute(
                          builder: (_) => ShopPage(
                            shopId: storeId,
                            shopName: storeName,
                          ),
                        ),
                      );
                    },
                    style: TextButton.styleFrom(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 4,
                      ),
                      minimumSize: Size.zero,
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: const [
                        Text(
                          'Xem Shop',
                          style: TextStyle(
                            color: AppColors.primary,
                            fontSize: 12.5,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        Icon(
                          Icons.chevron_right,
                          size: 16,
                          color: AppColors.primary,
                        ),
                      ],
                    ),
                  ),
              ],
            ),
            const Divider(height: 18, color: Color(0xFFF1F3F5)),

            // Items
            ...items.map((it) {
              final title = _extractItemTitle(it);
              final sku = _extractItemSku(it);
              final qty = (it['quantity'] as num?)?.toInt() ?? 1;
              final price = (it['price_vnd'] as num?)?.toInt() ??
                  (it['unit_price_vnd'] as num?)?.toInt() ??
                  0;
              final productId = it['product_id']?.toString() ?? '';
              final variantId = it['variant_id']?.toString() ?? '';
              final directImg = it['image_url']?.toString() ??
                  (it['product_snapshot'] is Map
                      ? (it['product_snapshot'] as Map)['image_url']?.toString()
                      : null) ??
                  ApiClient.findCachedProductImage(
                    productId: productId,
                    variantId: variantId,
                    sku: sku,
                    title: title,
                  );

              return Padding(
                padding: const EdgeInsets.symmetric(vertical: 6.0),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Consumer(
                      builder: (context, ref, _) {
                        final liveImg = ref
                            .watch(productThumbnailProvider(productId))
                            .valueOrNull;
                        final imgUrl = directImg ?? liveImg;
                        return ClipRRect(
                          borderRadius: BorderRadius.circular(8),
                          child: Container(
                            width: 60,
                            height: 60,
                            color: Colors.grey.shade100,
                            child: imgUrl != null && imgUrl.isNotEmpty
                                ? Image.network(
                                    imgUrl,
                                    fit: BoxFit.cover,
                                    errorBuilder: (ctx, _, _) => const Center(
                                      child: Icon(
                                        Icons.shopping_bag_outlined,
                                        color: Colors.grey,
                                      ),
                                    ),
                                  )
                                : const Center(
                                    child: Icon(
                                      Icons.shopping_bag_outlined,
                                      color: Colors.grey,
                                    ),
                                  ),
                          ),
                        );
                      },
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            title,
                            style: const TextStyle(
                              fontWeight: FontWeight.w600,
                              fontSize: 13,
                              color: AppColors.textPrimary,
                              height: 1.25,
                            ),
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Phân loại: $sku',
                            style: TextStyle(
                              fontSize: 11.5,
                              color: Colors.grey.shade500,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                'x$qty',
                                style: TextStyle(
                                  fontSize: 12.5,
                                  color: Colors.grey.shade700,
                                ),
                              ),
                              Text(
                                _formatPrice(price),
                                style: const TextStyle(
                                  fontSize: 13.5,
                                  fontWeight: FontWeight.bold,
                                  color: AppColors.primary,
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              );
            }),
            if ((_order!['buyer_note'] != null &&
                    _order!['buyer_note'].toString().trim().isNotEmpty) ||
                (_order!['note'] != null &&
                    _order!['note'].toString().trim().isNotEmpty) ||
                (ref.read(apiProvider).getOrderNote(_order!['id']?.toString() ?? widget.orderId) !=
                    null &&
                    ref
                        .read(apiProvider)
                        .getOrderNote(_order!['id']?.toString() ?? widget.orderId)!
                        .trim()
                        .isNotEmpty) ||
                (ref.read(apiProvider).getOrderNote(_order!['store_id']?.toString() ?? '') !=
                    null &&
                    ref
                        .read(apiProvider)
                        .getOrderNote(_order!['store_id']?.toString() ?? '')!
                        .trim()
                        .isNotEmpty)) ...[
              const Divider(height: 20, color: Color(0xFFF1F3F5)),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Icon(
                    Icons.chat_bubble_outline,
                    size: 15,
                    color: Colors.grey,
                  ),
                  const SizedBox(width: 6),
                  const Text(
                    'Lời nhắn cho shop: ',
                    style: TextStyle(
                      fontSize: 12.5,
                      color: Color(0xFF666666),
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                  Expanded(
                    child: Text(
                      _order!['buyer_note']?.toString().trim() ??
                          _order!['note']?.toString().trim() ??
                          ref.read(apiProvider).getOrderNote(
                              _order!['id']?.toString() ?? widget.orderId) ??
                          ref.read(apiProvider).getOrderNote(
                              _order!['store_id']?.toString() ?? '') ??
                          '',
                      style: const TextStyle(
                        fontSize: 12.5,
                        color: AppColors.textPrimary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildPaymentInfoCard() {
    final method = _order!['payment_method']?.toString() ?? 'COD';
    final paymentStatus = _order!['payment_status']?.toString();
    final refundStatus = _order!['refund_status']?.toString();

    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: Colors.grey.shade200, width: 0.8),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withAlpha(5),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: Padding(
        padding: const EdgeInsets.all(14.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Phương thức thanh toán',
              style: TextStyle(
                fontWeight: FontWeight.bold,
                fontSize: 14.5,
                color: AppColors.textPrimary,
              ),
            ),
            const Divider(height: 18, color: Color(0xFFF1F3F5)),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  method == 'WALLET'
                      ? 'Ví số dư PBL6'
                      : (method == 'SANDBOX'
                          ? 'Thanh toán trực tuyến (Sepay)'
                          : 'Thanh toán khi nhận hàng (COD)'),
                  style: const TextStyle(
                    fontSize: 13,
                    color: AppColors.textPrimary,
                    fontWeight: FontWeight.w500,
                  ),
                ),
                if (paymentStatus != null)
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 2,
                    ),
                    decoration: BoxDecoration(
                      color: paymentStatus == 'SUCCEEDED'
                          ? Colors.green.shade50
                          : Colors.orange.shade50,
                      borderRadius: BorderRadius.circular(4),
                    ),
                    child: Text(
                      paymentStatus == 'SUCCEEDED'
                          ? 'Đã thanh toán'
                          : 'Chưa thanh toán',
                      style: TextStyle(
                        fontSize: 11,
                        color: paymentStatus == 'SUCCEEDED'
                            ? Colors.green.shade700
                            : Colors.orange.shade800,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ),
              ],
            ),
            if (refundStatus != null && refundStatus.isNotEmpty) ...[
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                decoration: BoxDecoration(
                  color: refundStatus == 'SUCCEEDED'
                      ? Colors.green.shade50
                      : Colors.purple.shade50,
                  borderRadius: BorderRadius.circular(6),
                  border: Border.all(
                    color: refundStatus == 'SUCCEEDED'
                        ? Colors.green.shade200
                        : Colors.purple.shade200,
                  ),
                ),
                child: Row(
                  children: [
                    Icon(
                      refundStatus == 'SUCCEEDED'
                          ? Icons.check_circle_outline
                          : Icons.restore,
                      size: 16,
                      color: refundStatus == 'SUCCEEDED'
                          ? Colors.green.shade700
                          : Colors.purple.shade700,
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        refundStatus == 'SUCCEEDED'
                            ? 'Đã hoàn tiền thành công.'
                            : 'Trạng thái hoàn tiền: $refundStatus (Đang đối soát)',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: refundStatus == 'SUCCEEDED'
                              ? Colors.green.shade800
                              : Colors.purple.shade800,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildRefundInfoCard() {
    final refundStatus = _order!['refund_status']?.toString() ?? 'REQUESTED';
    final refundedVnd = (_order!['refunded_vnd'] as num?)?.toInt() ??
        ((_order!['amounts'] as Map?)?['payable_vnd'] as num?)?.toInt() ??
        0;
    final isSuccess = refundStatus == 'SUCCEEDED';
    final isProcessing = refundStatus == 'PROCESSING' || refundStatus == 'REQUESTED';

    return Container(
      decoration: BoxDecoration(
        color: isSuccess ? const Color(0xFFF0FDF4) : const Color(0xFFFAF5FF),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: isSuccess ? const Color(0xFFBBF7D0) : const Color(0xFFE9D5FF),
          width: 1,
        ),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withAlpha(5),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: Padding(
        padding: const EdgeInsets.all(14.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  isSuccess ? Icons.check_circle_outline : Icons.restore,
                  color: isSuccess ? const Color(0xFF16A34A) : const Color(0xFF9333EA),
                  size: 20,
                ),
                const SizedBox(width: 8),
                Text(
                  'Thông tin hoàn tiền',
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 14.5,
                    color: isSuccess ? const Color(0xFF15803D) : const Color(0xFF7E22CE),
                  ),
                ),
                const Spacer(),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: isSuccess ? const Color(0xFFDCFCE7) : const Color(0xFFF3E8FF),
                    borderRadius: BorderRadius.circular(6),
                    border: Border.all(
                      color: isSuccess ? const Color(0xFF86EFAC) : const Color(0xFFD8B4FE),
                    ),
                  ),
                  child: Text(
                    isSuccess ? 'ĐÃ HOÀN TIỀN' : (isProcessing ? 'ĐANG XỬ LÝ' : refundStatus),
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.bold,
                      color: isSuccess ? const Color(0xFF16A34A) : const Color(0xFF9333EA),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text(
                  'Số tiền hoàn:',
                  style: TextStyle(fontSize: 13, color: Color(0xFF4B5563)),
                ),
                Text(
                  _formatPrice(refundedVnd),
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.bold,
                    color: isSuccess ? const Color(0xFF16A34A) : const Color(0xFF7E22CE),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              isSuccess
                  ? 'Tiền hoàn đã được chuyển về tài khoản thanh toán của bạn.'
                  : (refundStatus == 'REQUESTED'
                      ? 'Chưa xác nhận hoàn tiền. Trạng thái yêu cầu: REQUESTED. Hệ thống đang tiến hành xử lý hoàn tiền tự động.'
                      : 'Yêu cầu hoàn tiền đang được cổng thanh toán đối soát.'),
              style: const TextStyle(
                fontSize: 12,
                color: Color(0xFF6B7280),
                height: 1.35,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildBillingSummaryCard() {
    final amounts = _order!['amounts'] as Map?;
    final goods = (amounts?['goods_vnd'] as num?)?.toInt() ?? 0;
    final shipping = (amounts?['shipping_vnd'] as num?)?.toInt() ?? 0;
    final storeVoucher =
        (amounts?['store_discount_vnd'] as num?)?.toInt() ?? 0;
    final platformVoucher =
        (amounts?['platform_discount_vnd'] as num?)?.toInt() ?? 0;
    final totalPayable = (amounts?['payable_vnd'] as num?)?.toInt() ?? goods;

    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: Colors.grey.shade200, width: 0.8),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withAlpha(5),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: Padding(
        padding: const EdgeInsets.all(14.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Chi tiết thanh toán',
              style: TextStyle(
                fontWeight: FontWeight.bold,
                fontSize: 14.5,
                color: AppColors.textPrimary,
              ),
            ),
            const Divider(height: 18, color: Color(0xFFF1F3F5)),
            _buildPriceRow('Tổng tiền hàng', _formatPrice(goods)),
            _buildPriceRow('Phí vận chuyển', '+${_formatPrice(shipping)}'),
            if (storeVoucher > 0)
              _buildPriceRow(
                'Voucher giảm giá shop',
                '-${_formatPrice(storeVoucher)}',
                isDiscount: true,
              ),
            if (platformVoucher > 0)
              _buildPriceRow(
                'Voucher toàn sàn',
                '-${_formatPrice(platformVoucher)}',
                isDiscount: true,
              ),
            const Divider(height: 18, color: Color(0xFFF1F3F5)),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text(
                  'Tổng số tiền',
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.bold,
                    color: AppColors.textPrimary,
                  ),
                ),
                Text(
                  _formatPrice(totalPayable),
                  style: const TextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.bold,
                    color: AppColors.primary,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildPriceRow(String label, String value, {bool isDiscount = false}) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3.0),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(
            label,
            style: const TextStyle(
              fontSize: 12.5,
              color: AppColors.textSecondary,
            ),
          ),
          Text(
            value,
            style: TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w500,
              color: isDiscount ? Colors.green : AppColors.textPrimary,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildOrderMetadataCard() {
    final orderId = _order!['id']?.toString() ?? widget.orderId;
    final purchaseGroupId = _order!['purchase_group_id']?.toString() ?? 'N/A';
    final createdAt = _order!['created_at']?.toString() ?? '';

    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: Colors.grey.shade200, width: 0.8),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withAlpha(5),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: Padding(
        padding: const EdgeInsets.all(14.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text(
                  'Mã đơn hàng',
                  style: TextStyle(
                    fontSize: 12.5,
                    color: AppColors.textSecondary,
                  ),
                ),
                InkWell(
                  onTap: () {
                    Clipboard.setData(ClipboardData(text: orderId));
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        content: Text('Đã sao chép mã đơn hàng.'),
                        duration: Duration(seconds: 1),
                      ),
                    );
                  },
                  child: Row(
                    children: [
                      Text(
                        orderId.length > 16
                            ? '${orderId.substring(0, 16)}...'
                            : orderId,
                        style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.bold,
                          color: AppColors.textPrimary,
                        ),
                      ),
                      const SizedBox(width: 4),
                      const Icon(Icons.copy, size: 14, color: AppColors.primary),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text(
                  'Mã nhóm mua sắm',
                  style: TextStyle(
                    fontSize: 12.5,
                    color: AppColors.textSecondary,
                  ),
                ),
                Text(
                  purchaseGroupId.length > 16
                      ? '${purchaseGroupId.substring(0, 16)}...'
                      : purchaseGroupId,
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.bold,
                    color: AppColors.textPrimary,
                  ),
                ),
              ],
            ),
            if (createdAt.isNotEmpty) ...[
              const SizedBox(height: 8),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text(
                    'Thời gian đặt hàng',
                    style: TextStyle(
                      fontSize: 12.5,
                      color: AppColors.textSecondary,
                    ),
                  ),
                  Text(
                    createdAt,
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.textPrimary,
                    ),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget? _buildBottomActionBar() {
    if (_order == null) return null;
    final status = _order!['status']?.toString() ?? '';
    final isCancellable = ['CREATED', 'AWAITING_PAYMENT', 'PENDING', 'CONFIRMED']
        .contains(status.toUpperCase());
    final isCompleted = status.toUpperCase() == 'COMPLETED' || status.toUpperCase() == 'DELIVERED';
    final refundStatus = _order!['refund_status']?.toString().toUpperCase() ?? '';
    final hasRefund = (refundStatus.isNotEmpty && refundStatus != 'NONE') ||
        (_order!['refunded_vnd'] != null && (_order!['refunded_vnd'] as num) > 0) ||
        _order!['refund'] != null ||
        _order!['is_refund'] == true;
    final method =
        _order!['payment_method']?.toString().toUpperCase() ?? 'COD';
    final isAwaitingSandbox =
        status.toUpperCase() == 'AWAITING_PAYMENT' && method == 'SANDBOX';

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      decoration: BoxDecoration(
        color: Colors.white,
        border: Border(top: BorderSide(color: Colors.grey.shade200, width: 0.8)),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withAlpha(8),
            blurRadius: 8,
            offset: const Offset(0, -2),
          ),
        ],
      ),
      child: SafeArea(
        top: false,
        child: Row(
          mainAxisAlignment: MainAxisAlignment.end,
          children: [
            if (isAwaitingSandbox) ...[
              FilledButton.icon(
                style: FilledButton.styleFrom(
                  backgroundColor: const Color(0xFF16A34A),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 12,
                  ),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(10),
                  ),
                ),
                icon: const Icon(Icons.qr_code_2, size: 16),
                label: const Text(
                  'Thanh toán Sepay',
                  style: TextStyle(fontWeight: FontWeight.bold),
                ),
                onPressed: _openSandboxPaymentDialog,
              ),
              const SizedBox(width: 10),
            ],
            if (isCancellable) ...[
              OutlinedButton(
                style: OutlinedButton.styleFrom(
                  foregroundColor: Colors.red,
                  side: const BorderSide(color: Colors.red, width: 0.8),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 18,
                    vertical: 12,
                  ),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(10),
                  ),
                ),
                onPressed: _showCancelOrderDialog,
                child: const Text(
                  'Hủy đơn hàng',
                  style: TextStyle(fontWeight: FontWeight.bold),
                ),
              ),
              const SizedBox(width: 10),
            ],
            if (isCompleted && !hasRefund) ...[
              OutlinedButton(
                key: const ValueKey('detail_refund_button'),
                style: OutlinedButton.styleFrom(
                  foregroundColor: const Color(0xFF1F2937),
                  side: const BorderSide(color: Color(0xFFD1D5DB), width: 1.0),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 10,
                  ),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(8),
                  ),
                ),
                onPressed: () async {
                  final orderData = _order ?? widget.initialOrder ?? {'id': widget.orderId};
                  final res = await Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (_) => OrderRefundPage(order: orderData),
                    ),
                  );
                  if (res == true && mounted) {
                    ref.invalidate(customerOrdersProvider);
                    Navigator.pop(context, true);
                  }
                },
                child: const Text(
                  'Trả hàng/Hoàn tiền',
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w600,
                    color: Color(0xFF1F2937),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              OutlinedButton(
                style: OutlinedButton.styleFrom(
                  foregroundColor: AppColors.primary,
                  side: const BorderSide(color: AppColors.primary, width: 0.8),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 10,
                  ),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(8),
                  ),
                ),
                onPressed: _showRatingDialog,
                child: const Text(
                  'Đánh giá',
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
              const SizedBox(width: 8),
            ],
            if (hasRefund) ...[
              OutlinedButton(
                style: OutlinedButton.styleFrom(
                  foregroundColor: AppColors.primary,
                  side: const BorderSide(color: AppColors.primary, width: 0.8),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 10,
                  ),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(8),
                  ),
                ),
                onPressed: () {
                  Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (_) => ReturnsPage(
                        initialOrderId: _order?['id']?.toString() ?? widget.orderId,
                      ),
                    ),
                  ).then((_) => _fetchOrder());
                },
                child: const Text(
                  'Quản lý Đổi trả',
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
              const SizedBox(width: 8),
            ],
            FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: AppColors.primary,
                padding: const EdgeInsets.symmetric(
                  horizontal: 22,
                  vertical: 12,
                ),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(10),
                ),
              ),
              onPressed: _handleReorder,
              child: const Text(
                'Mua lại',
                style: TextStyle(fontWeight: FontWeight.bold),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _handleReorder() async {
    final rawItems = (_order?['items'] as List?) ??
        (widget.initialOrder?['items'] as List?) ??
        [];
    await performOrderReorder(context: context, ref: ref, rawItems: rawItems);
  }

  Future<void> _showCancelOrderDialog() async {
    final orderId = _order!['id']?.toString() ?? widget.orderId;
    final version = (_order!['version'] as num?)?.toInt() ?? 0;
    String selectedReason = 'Đổi ý, không muốn mua nữa';

    final reasons = [
      'Đổi ý, không muốn mua nữa',
      'Tôi muốn cập nhật địa chỉ / số điện thoại nhận hàng',
      'Tôi muốn thay đổi sản phẩm (màu sắc, kích cỡ, số lượng)',
      'Tôi muốn đổi phương thức thanh toán',
      'Tìm thấy giá tốt hơn ở nơi khác',
    ];

    final confirmed = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
      ),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (context, setModalState) {
            return SafeArea(
              child: Padding(
                padding: const EdgeInsets.all(20.0),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const Text(
                          'Lý do hủy đơn hàng',
                          style: TextStyle(
                            fontSize: 17,
                            fontWeight: FontWeight.bold,
                            color: AppColors.textPrimary,
                          ),
                        ),
                        const Spacer(),
                        IconButton(
                          icon: const Icon(Icons.close),
                          onPressed: () => Navigator.pop(ctx, false),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Bạn có chắc chắn muốn hủy đơn hàng này? Thao tác này không thể hoàn tác.',
                      style: TextStyle(
                        fontSize: 13,
                        color: Colors.grey.shade700,
                      ),
                    ),
                    const SizedBox(height: 14),
                    ...reasons.map((r) {
                      final isSelected = r == selectedReason;
                      return InkWell(
                        onTap: () => setModalState(() => selectedReason = r),
                        borderRadius: BorderRadius.circular(8),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(
                            vertical: 8.0,
                            horizontal: 4.0,
                          ),
                          child: Row(
                            children: [
                              Icon(
                                isSelected
                                    ? Icons.radio_button_checked
                                    : Icons.radio_button_off,
                                color: isSelected
                                    ? AppColors.primary
                                    : Colors.grey,
                                size: 20,
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Text(
                                  r,
                                  style: TextStyle(
                                    fontSize: 13.5,
                                    fontWeight: isSelected
                                        ? FontWeight.w600
                                        : FontWeight.normal,
                                    color: isSelected
                                        ? AppColors.textPrimary
                                        : Colors.grey.shade800,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      );
                    }),
                    const SizedBox(height: 16),
                    Row(
                      children: [
                        Expanded(
                          child: OutlinedButton(
                            style: OutlinedButton.styleFrom(
                              foregroundColor: AppColors.primary,
                              side: const BorderSide(color: AppColors.primary),
                              padding: const EdgeInsets.symmetric(vertical: 12),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(10),
                              ),
                            ),
                            onPressed: () => Navigator.pop(ctx, false),
                            child: const Text('Giữ lại đơn'),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: FilledButton(
                            style: FilledButton.styleFrom(
                              backgroundColor: AppColors.primary,
                              padding: const EdgeInsets.symmetric(vertical: 12),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(10),
                              ),
                            ),
                            onPressed: () => Navigator.pop(ctx, true),
                            child: const Text(
                              'Xác nhận hủy',
                              style: TextStyle(fontWeight: FontWeight.bold),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );

    if (confirmed != true || _cancellingOrder) return;

    setState(() => _cancellingOrder = true);
    try {
      final client = ref.read(apiProvider);
      await client.cancelOwnOrder(
        orderId,
        expectedVersion: version,
        reason: selectedReason,
      );
      if (!mounted) return;
      ref.invalidate(customerOrdersProvider);
      ref.invalidate(walletBalanceProvider);
      ref.invalidate(walletProvider);
      ref.invalidate(serverNotificationsProvider);
      await _fetchOrder();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Đã hủy đơn hàng thành công.'),
            backgroundColor: Color(0xFF4B5563),
          ),
        );
      }
    } catch (e) {
      final errText = errorMessage(e);
      if (errText.contains('VERSION_CONFLICT') || errText.contains('409')) {
        await _fetchOrder();
      }
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(errText),
            backgroundColor: const Color(0xFF4B5563),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _cancellingOrder = false);
    }
  }

  void _showRatingDialog() {
    final rawItems = (_order?['items'] as List?) ??
        (widget.initialOrder?['items'] as List?) ??
        const [];
    final reviewableItems = rawItems
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .where((it) =>
            (it['id']?.toString().isNotEmpty ?? false) &&
            (it['product_id']?.toString().isNotEmpty ?? false))
        .toList();

    int rating = 5;
    final commentCtrl = TextEditingController();
    int selectedIndex = 0;
    bool isSubmitting = false;
    String? submitError;

    showDialog(
      context: context,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (context, setDialogState) {
            return AlertDialog(
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(16),
              ),
              title: const Text(
                'Đánh giá sản phẩm',
                style: TextStyle(fontWeight: FontWeight.bold, fontSize: 17),
              ),
              content: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (reviewableItems.length > 1) ...[
                    DropdownButtonFormField<int>(
                      initialValue: selectedIndex,
                      isExpanded: true,
                      decoration: const InputDecoration(
                        labelText: 'Chọn sản phẩm',
                        border: OutlineInputBorder(),
                        contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                      ),
                      items: [
                        for (int i = 0; i < reviewableItems.length; i++)
                          DropdownMenuItem<int>(
                            value: i,
                            child: Text(
                              _extractItemTitle(reviewableItems[i]),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(fontSize: 13),
                            ),
                          ),
                      ],
                      onChanged: isSubmitting
                          ? null
                          : (val) {
                              if (val != null) {
                                setDialogState(() => selectedIndex = val);
                              }
                            },
                    ),
                    const SizedBox(height: 12),
                  ] else if (reviewableItems.length == 1) ...[
                    Text(
                      _extractItemTitle(reviewableItems.first),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 6),
                  ],
                  const Text(
                    'Bạn cảm thấy chất lượng sản phẩm và dịch vụ thế nào?',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 13, color: Colors.grey),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: List.generate(5, (idx) {
                      final star = idx + 1;
                      return IconButton(
                        icon: Icon(
                          star <= rating ? Icons.star : Icons.star_border,
                          color: Colors.amber,
                          size: 32,
                        ),
                        onPressed: isSubmitting
                            ? null
                            : () {
                                setDialogState(() => rating = star);
                              },
                      );
                    }),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: commentCtrl,
                    enabled: !isSubmitting,
                    maxLines: 3,
                    decoration: const InputDecoration(
                      hintText: 'Hãy chia sẻ cảm nhận của bạn về sản phẩm...',
                      hintStyle: TextStyle(fontSize: 12.5),
                      border: OutlineInputBorder(),
                    ),
                  ),
                  if (submitError != null) ...[
                    const SizedBox(height: 8),
                    Text(
                      submitError!,
                      style: const TextStyle(fontSize: 12, color: Colors.red),
                    ),
                  ],
                ],
              ),
              actions: [
                TextButton(
                  onPressed: isSubmitting ? null : () => Navigator.pop(ctx),
                  child: const Text('Hủy'),
                ),
                FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: AppColors.primary,
                  ),
                  onPressed: isSubmitting
                      ? null
                      : () async {
                          if (reviewableItems.isEmpty) {
                            setDialogState(() {
                              submitError = 'Không tìm thấy sản phẩm hợp lệ trong đơn hàng để đánh giá.';
                            });
                            return;
                          }
                          final item = reviewableItems[selectedIndex];
                          final productId = item['product_id'].toString();
                          final orderItemId = item['id'].toString();
                          setDialogState(() {
                            isSubmitting = true;
                            submitError = null;
                          });
                          try {
                            await ref.read(apiProvider).createReview(
                                  productId: productId,
                                  orderItemId: orderItemId,
                                  rating: rating,
                                  comment: commentCtrl.text,
                                );
                            if (mounted) {
                              ref.invalidate(customerOrdersProvider);
                            }
                            if (!ctx.mounted) return;
                            Navigator.pop(ctx);
                            if (mounted) {
                              ScaffoldMessenger.of(this.context).showSnackBar(
                                const SnackBar(
                                  content: Text('Cảm ơn bạn đã gửi đánh giá!'),
                                  backgroundColor: Color(0xFF059669),
                                ),
                              );
                            }
                            await _fetchOrder();
                          } catch (e) {
                            if (!ctx.mounted) return;
                            setDialogState(() {
                              isSubmitting = false;
                              submitError = errorMessage(e);
                            });
                          }
                        },
                  child: Text(isSubmitting ? 'Đang gửi...' : 'Gửi đánh giá'),
                ),
              ],
            );
          },
        );
      },
    );
  }

  String _extractItemTitle(Map<String, dynamic> it) {
    final snapshot = it['product_snapshot'];
    if (snapshot is Map && snapshot['title'] != null) {
      return snapshot['title'].toString();
    }
    if (snapshot is String && snapshot.isNotEmpty) {
      try {
        final decoded = jsonDecode(snapshot);
        if (decoded is Map && decoded['title'] != null) {
          return decoded['title'].toString();
        }
      } catch (_) {}
    }
    final direct = it['product_title'] ?? it['title'] ?? it['name'];
    if (direct != null && direct.toString().trim().isNotEmpty) {
      return direct.toString().trim();
    }
    return 'Sản phẩm';
  }

  String _extractItemSku(Map<String, dynamic> it) {
    final sku = it['sku_snapshot'] ?? it['sku'] ?? it['variant_sku'] ?? it['variant_title'];
    if (sku != null && sku.toString().trim().isNotEmpty) {
      return sku.toString().trim();
    }
    return 'Mặc định';
  }

  Widget _buildSandboxPaymentBanner() {
    if (_order == null) return const SizedBox.shrink();
    final status = _order!['status']?.toString().toUpperCase() ?? '';
    final method = _order!['payment_method']?.toString().toUpperCase() ?? 'COD';

    if (status != 'AWAITING_PAYMENT' || method != 'SANDBOX') {
      return const SizedBox.shrink();
    }

    final amounts = _order!['amounts'] as Map?;
    final payableVnd = (amounts?['payable_vnd'] as num?)?.toInt() ?? 0;

    return Container(
      margin: const EdgeInsets.only(top: 14),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: const Color(0xFFF0FDF4),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFF86EFAC), width: 1),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: Colors.green.shade100,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: const Icon(Icons.credit_card, color: Color(0xFF166534), size: 20),
              ),
              const SizedBox(width: 10),
              const Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Chờ thanh toán Sepay',
                      style: TextStyle(
                        fontWeight: FontWeight.bold,
                        fontSize: 14.5,
                        color: Color(0xFF166534),
                      ),
                    ),
                    SizedBox(height: 2),
                    Text(
                      'Vui lòng thanh toán trực tuyến để gian hàng tiến hành chuẩn bị đơn.',
                      style: TextStyle(fontSize: 12, color: Color(0xFF15803D)),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                'Cần trả: ${_formatPrice(payableVnd)}',
                style: const TextStyle(
                  fontWeight: FontWeight.bold,
                  fontSize: 13.5,
                  color: Color(0xFF166534),
                ),
              ),
              FilledButton.icon(
                style: FilledButton.styleFrom(
                  backgroundColor: const Color(0xFF16A34A),
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                ),
                icon: const Icon(Icons.payment, size: 16),
                label: const Text('Thanh toán ngay', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                onPressed: _openSandboxPaymentDialog,
              ),
            ],
          ),
        ],
      ),
    );
  }

  Future<void> _openSandboxPaymentDialog() async {
    if (_order == null) return;
    final orderId = _order!['id']?.toString() ?? widget.orderId;
    final version = (_order!['version'] as num?)?.toInt() ?? 1;
    final amounts = _order!['amounts'] as Map?;
    final payableVnd = (amounts?['payable_vnd'] as num?)?.toInt() ?? 0;

    final client = ref.read(apiProvider);
    final attemptFuture = client.createPaymentAttempt(
      orderId,
      expectedOrderVersion: version,
    );
    var walletBalance = ref.read(walletProvider).balanceVnd;
    var selectedTab = walletBalance >= payableVnd ? 'WALLET' : 'SEPAY';
    var loadedWallet = false;
    var payingWallet = false;
    String? walletError;

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (context, setSheetState) {
            if (!loadedWallet) {
              loadedWallet = true;
              client.getWalletBalance().then((res) {
                final bal = (res['balance_vnd'] as num?)?.toInt() ??
                    (res['balance'] as num?)?.toInt() ??
                    0;
                if (context.mounted && ctx.mounted) {
                  setSheetState(() {
                    walletBalance = bal;
                    if (bal >= payableVnd) selectedTab = 'WALLET';
                  });
                }
              }).catchError((_) {});
            }

            Future<void> handlePayWithWallet() async {
              setSheetState(() {
                payingWallet = true;
                walletError = null;
              });
              try {
                await client.payOrderWithWallet(orderId);
                if (!mounted) return;
                ref.invalidate(walletProvider);
                ref.invalidate(walletBalanceProvider);
                ref.invalidate(customerOrdersProvider);
                if (!ctx.mounted) return;
                Navigator.pop(ctx);
                if (mounted) {
                  ScaffoldMessenger.of(this.context).showSnackBar(
                    const SnackBar(
                      content: Text('Thanh toán bằng Ví số dư thành công!'),
                      backgroundColor: Color(0xFF059669),
                    ),
                  );
                }
                await _fetchOrder();
              } catch (e) {
                if (!ctx.mounted) return;
                setSheetState(() {
                  payingWallet = false;
                  walletError = errorMessage(e);
                });
              }
            }

            return Padding(
              padding: EdgeInsets.only(
                bottom: MediaQuery.of(context).viewInsets.bottom + 24,
                left: 20,
                right: 20,
                top: 18,
              ),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text(
                          'Thanh toán đơn hàng',
                          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16),
                        ),
                        IconButton(
                          icon: const Icon(Icons.close),
                          onPressed: () => Navigator.pop(ctx),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: InkWell(
                            onTap: () => setSheetState(() => selectedTab = 'WALLET'),
                            borderRadius: BorderRadius.circular(10),
                            child: Container(
                              padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 10),
                              decoration: BoxDecoration(
                                color: selectedTab == 'WALLET'
                                    ? const Color(0xFFF3E8FF)
                                    : const Color(0xFFF8FAFC),
                                borderRadius: BorderRadius.circular(10),
                                border: Border.all(
                                  color: selectedTab == 'WALLET'
                                      ? const Color(0xFF7C3AED)
                                      : const Color(0xFFE2E8F0),
                                ),
                              ),
                              child: Column(
                                children: [
                                  Text(
                                    'Ví Số Dư',
                                    style: TextStyle(
                                      fontSize: 12.5,
                                      fontWeight: FontWeight.w700,
                                      color: selectedTab == 'WALLET'
                                          ? const Color(0xFF6D28D9)
                                          : const Color(0xFF475569),
                                    ),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    _formatPrice(walletBalance),
                                    style: const TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w600,
                                      color: Color(0xFF6D28D9),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: InkWell(
                            onTap: () => setSheetState(() => selectedTab = 'SEPAY'),
                            borderRadius: BorderRadius.circular(10),
                            child: Container(
                              padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 10),
                              decoration: BoxDecoration(
                                color: selectedTab == 'SEPAY'
                                    ? const Color(0xFFEFF6FF)
                                    : const Color(0xFFF8FAFC),
                                borderRadius: BorderRadius.circular(10),
                                border: Border.all(
                                  color: selectedTab == 'SEPAY'
                                      ? AppColors.primary
                                      : const Color(0xFFE2E8F0),
                                ),
                              ),
                              child: Column(
                                children: [
                                  Text(
                                    'QR SePay',
                                    style: TextStyle(
                                      fontSize: 12.5,
                                      fontWeight: FontWeight.w700,
                                      color: selectedTab == 'SEPAY'
                                          ? AppColors.primary
                                          : const Color(0xFF475569),
                                    ),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    'Chuyển khoản',
                                    style: TextStyle(
                                      fontSize: 11,
                                      color: Colors.grey.shade600,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                    const Divider(height: 22),

                    if (selectedTab == 'WALLET') ...[
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: const Color(0xFFF5F3FF),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: const Color(0xFFDDD6FE)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                const Text('Số dư ví hiện có:', style: TextStyle(fontSize: 12.5)),
                                Text(
                                  _formatPrice(walletBalance),
                                  style: const TextStyle(
                                    fontSize: 14,
                                    fontWeight: FontWeight.w800,
                                    color: Color(0xFF5B21B6),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 6),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                const Text('Số tiền cần thanh toán:', style: TextStyle(fontSize: 12.5)),
                                Text(
                                  _formatPrice(payableVnd),
                                  style: const TextStyle(
                                    fontSize: 14,
                                    fontWeight: FontWeight.w800,
                                    color: Color(0xFF0F172A),
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                      if (walletError != null) ...[
                        const SizedBox(height: 10),
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: const Color(0xFFFEF2F2),
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(color: const Color(0xFFFECACA)),
                          ),
                          child: Text(
                            walletError!,
                            style: const TextStyle(fontSize: 12, color: Color(0xFFB91C1C)),
                          ),
                        ),
                      ],
                      const SizedBox(height: 14),
                      if (walletBalance >= payableVnd)
                        SizedBox(
                          width: double.infinity,
                          child: FilledButton(
                            onPressed: payingWallet ? null : handlePayWithWallet,
                            style: FilledButton.styleFrom(
                              backgroundColor: const Color(0xFF6D28D9),
                              padding: const EdgeInsets.symmetric(vertical: 13),
                            ),
                            child: Text(
                              payingWallet
                                  ? 'Đang trừ tiền ví...'
                                  : 'Xác nhận thanh toán ${_formatPrice(payableVnd)} bằng Ví',
                              style: const TextStyle(fontWeight: FontWeight.w700),
                            ),
                          ),
                        )
                      else ...[
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: const Color(0xFFFFFBEB),
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(color: const Color(0xFFFDE68A)),
                          ),
                          child: Text(
                            'Số dư ví còn thiếu ${_formatPrice(payableVnd - walletBalance)}. Hãy nạp thêm tiền qua SePay hoặc chuyển sang tab QR SePay.',
                            style: const TextStyle(fontSize: 12, color: Color(0xFF92400E)),
                          ),
                        ),
                        const SizedBox(height: 10),
                        SizedBox(
                          width: double.infinity,
                          child: FilledButton(
                            onPressed: () {
                              Navigator.pop(ctx);
                              Navigator.pushNamed(
                                this.context,
                                '/customer/wallet',
                                arguments: {
                                  'openTopupOnStart': true,
                                  'initialTopupAmount':
                                      (payableVnd - walletBalance) >= 10000
                                          ? (payableVnd - walletBalance)
                                          : 50000,
                                },
                              ).then((_) => _fetchOrder());
                            },
                            style: FilledButton.styleFrom(
                              backgroundColor: const Color(0xFF6D28D9),
                              padding: const EdgeInsets.symmetric(vertical: 13),
                            ),
                            child: const Text(
                              'Nạp tiền vào ví qua SePay →',
                              style: TextStyle(fontWeight: FontWeight.w700),
                            ),
                          ),
                        ),
                      ],
                    ] else
                      _SepayQrPaymentSection(
                        attemptFuture: attemptFuture,
                        orderId: orderId,
                        payableVnd: payableVnd,
                        client: client,
                        formatPrice: _formatPrice,
                        onCopyCode: (paymentCode) {
                          Clipboard.setData(ClipboardData(text: paymentCode));
                          ScaffoldMessenger.of(this.context).showSnackBar(
                            SnackBar(content: Text('Đã sao chép $paymentCode')),
                          );
                        },
                        onPaymentSettled: () async {
                          if (ctx.mounted) {
                            Navigator.pop(ctx);
                          }
                          if (!mounted) return;
                          ScaffoldMessenger.of(this.context).showSnackBar(
                            const SnackBar(
                              content: Text('Thanh toán SePay thành công!'),
                              backgroundColor: Color(0xFF059669),
                            ),
                          );
                          await _fetchOrder();
                          if (mounted) {
                            ref.invalidate(customerOrdersProvider);
                          }
                        },
                        onManualCheck: () async {
                          if (ctx.mounted) {
                            Navigator.pop(ctx);
                          }
                          if (!mounted) return;
                          ScaffoldMessenger.of(this.context).showSnackBar(
                            const SnackBar(content: Text('Đang làm mới trạng thái đơn hàng...')),
                          );
                          await _fetchOrder();
                          if (mounted) {
                            ref.invalidate(customerOrdersProvider);
                          }
                        },
                      ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  String _shipmentBadgeText(String status) {
    final upper = status.toUpperCase();
    if (upper == 'COMPLETED' || upper == 'DELIVERED') return 'Đã giao';
    if (upper == 'SHIPPED') return 'Đang giao';
    if (upper == 'PROCESSING' || upper == 'CONFIRMED') return 'Đang chuẩn bị';
    if (upper == 'CANCELLED') return 'Đã hủy';
    return 'Đã giao';
  }

  Color _shipmentBadgeBg(String status) {
    final upper = status.toUpperCase();
    if (upper == 'COMPLETED' || upper == 'DELIVERED') return const Color(0xFFE6F4EA);
    if (upper == 'SHIPPED') return const Color(0xFFE8F0FE);
    if (upper == 'CANCELLED') return const Color(0xFFFCE8E6);
    return const Color(0xFFE6F4EA);
  }

  Color _shipmentBadgeTextColor(String status) {
    final upper = status.toUpperCase();
    if (upper == 'COMPLETED' || upper == 'DELIVERED') return const Color(0xFF137333);
    if (upper == 'SHIPPED') return const Color(0xFF1A73E8);
    if (upper == 'CANCELLED') return const Color(0xFFD93025);
    return const Color(0xFF137333);
  }

  Widget _buildShipmentCard() {
    if (_order == null) return const SizedBox.shrink();
    final shipmentJourneyEvents = _getShipmentJourneyEvents();
    final shipment = _order!['shipment'] as Map?;
    final id = (_order!['id'] ?? '').toString();
    final trackingCode = shipment?['tracking_code']?.toString() ??
        _order!['tracking_code']?.toString() ??
        'DLV-${id.replaceAll('-', '').substring(0, id.replaceAll('-', '').length.clamp(0, 24)).toUpperCase()}';
    final carrierName = shipment?['carrier_name']?.toString() ??
        _order!['carrier_name']?.toString() ??
        'PBL6 Delivery';
    final shippedAt = shipment?['shipped_at'] ?? _order!['shipped_at'];
    final status = _order!['status']?.toString().toUpperCase() ?? '';

    final hasShipmentInfo = trackingCode.isNotEmpty ||
        shippedAt != null ||
        status == 'SHIPPED' ||
        status == 'COMPLETED';
    if (!hasShipmentInfo) return const SizedBox.shrink();

    return Container(
      margin: const EdgeInsets.only(top: 14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFE2E8F0), width: 0.8),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withAlpha(5),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16.0, vertical: 12.0),
            child: Row(
              children: const [
                Icon(
                  Icons.local_shipping_outlined,
                  size: 20,
                  color: Color(0xFF0284C7),
                ),
                SizedBox(width: 8),
                Text(
                  'Thông Tin Vận Chuyển',
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 14.5,
                    color: Color(0xFF0F172A),
                  ),
                ),
              ],
            ),
          ),
          const Divider(height: 1, color: Color(0xFFE2E8F0)),
          Padding(
            padding: const EdgeInsets.all(14.0),
            child: Container(
              width: double.infinity,
              padding: const EdgeInsets.all(16.0),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0xFFE2E8F0), width: 1.0),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Hành trình giao hàng',
                    style: TextStyle(
                      fontSize: 15.5,
                      fontWeight: FontWeight.bold,
                      color: Color(0xFF0F172A),
                    ),
                  ),
                  const SizedBox(height: 14),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text(
                        'Giao hàng',
                        style: TextStyle(
                          fontSize: 13.5,
                          fontWeight: FontWeight.bold,
                          color: Color(0xFF0F172A),
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          color: _shipmentBadgeBg(status),
                          borderRadius: BorderRadius.circular(4),
                        ),
                        child: Text(
                          _shipmentBadgeText(status),
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: _shipmentBadgeTextColor(status),
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  InkWell(
                    onTap: () {
                      Clipboard.setData(ClipboardData(text: trackingCode));
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(
                          content: Text('Đã sao chép mã vận đơn.'),
                          duration: Duration(seconds: 1),
                        ),
                      );
                    },
                    child: Text(
                      '$carrierName · $trackingCode',
                      style: TextStyle(
                        fontSize: 12.5,
                        color: Colors.grey.shade700,
                      ),
                    ),
                  ),
                  const SizedBox(height: 10),
                  InkWell(
                    onTap: () {
                      setState(() {
                        _isShipmentJourneyExpanded = !_isShipmentJourneyExpanded;
                      });
                    },
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Row(
                        children: [
                          Icon(
                            _isShipmentJourneyExpanded
                                ? Icons.arrow_drop_down
                                : Icons.arrow_right,
                            size: 20,
                            color: const Color(0xFF0F172A),
                          ),
                          Text(
                            'Xem hành trình (${shipmentJourneyEvents.length})',
                            style: const TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.bold,
                              color: Color(0xFF0F172A),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  if (_isShipmentJourneyExpanded) ...[
                    const SizedBox(height: 6),
                    ...shipmentJourneyEvents.map((evt) => Padding(
                          padding: const EdgeInsets.only(left: 14, bottom: 10),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                evt['title'] ?? '',
                                style: const TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w600,
                                  color: AppColors.textPrimary,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                evt['time'] ?? '',
                                style: TextStyle(
                                  fontSize: 12,
                                  color: Colors.grey.shade600,
                                ),
                              ),
                            ],
                          ),
                        )),
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  bool _shouldShowReturnRefundSection() {
    if (_order == null) return false;
    final id = (_order!['id'] ?? '').toString();
    final localRefund = ref.read(apiProvider).getLocalRefund(id);
    return localRefund != null ||
        _order!['refund'] != null ||
        _order!['refund_status'] != null ||
        _order!['is_refund'] == true ||
        ['REFUNDED', 'RETURNED', 'REFUND_REQUESTED', 'RETURN_REQUESTED'].contains((_order!['status'] ?? '').toString().toUpperCase()) ||
        (_order!['refunded_vnd'] != null && (_order!['refunded_vnd'] as num) > 0);
  }

  String _formatTimestamp(DateTime dt) {
    String two(int n) => n.toString().padLeft(2, '0');
    return '${two(dt.hour)}:${two(dt.minute)}:${two(dt.second)} ${two(dt.day)}/${two(dt.month)}/${dt.year}';
  }

  List<Map<String, String>> _getShipmentJourneyEvents() {
    if (_order == null) return [];
    final shipment = _order!['shipment'] as Map?;
    if (shipment?['events'] is List && (shipment!['events'] as List).isNotEmpty) {
      return (shipment['events'] as List)
          .whereType<Map>()
          .map((e) => {
                'title': (e['title'] ?? e['status'] ?? '').toString(),
                'time': (e['time'] ?? e['created_at'] ?? '').toString(),
              })
          .toList();
    }

    final events = <Map<String, String>>[];
    final createdAtStr = _order!['created_at']?.toString();
    final shippedAtStr = shipment?['shipped_at']?.toString() ?? _order!['shipped_at']?.toString();
    final deliveredAtStr = shipment?['delivered_at']?.toString() ?? _order!['delivered_at']?.toString();
    final status = _order!['status']?.toString().toUpperCase() ?? '';

    DateTime? createdAt = createdAtStr != null ? DateTime.tryParse(createdAtStr) : null;
    DateTime? shippedAt = shippedAtStr != null ? DateTime.tryParse(shippedAtStr) : null;
    DateTime? deliveredAt = deliveredAtStr != null ? DateTime.tryParse(deliveredAtStr) : null;

    if (createdAt != null) {
      events.add({
        'title': 'Chờ lấy hàng',
        'time': _formatTimestamp(createdAt),
      });
      events.add({
        'title': 'Chờ lấy hàng',
        'time': _formatTimestamp(createdAt.add(const Duration(seconds: 7))),
      });
    }

    if (shippedAt != null) {
      events.add({
        'title': 'Đã lấy hàng',
        'time': _formatTimestamp(shippedAt),
      });
      events.add({
        'title': 'Đang giao',
        'time': _formatTimestamp(shippedAt.add(const Duration(seconds: 2))),
      });
    } else if (status == 'SHIPPED' || status == 'COMPLETED') {
      final baseTime = createdAt != null ? createdAt.add(const Duration(minutes: 5)) : DateTime.now();
      events.add({
        'title': 'Đã lấy hàng',
        'time': _formatTimestamp(baseTime),
      });
      events.add({
        'title': 'Đang giao',
        'time': _formatTimestamp(baseTime.add(const Duration(seconds: 2))),
      });
    }

    if (deliveredAt != null) {
      events.add({
        'title': 'Đã giao',
        'time': _formatTimestamp(deliveredAt),
      });
    } else if (status == 'COMPLETED') {
      final baseTime = shippedAt ?? (createdAt != null ? createdAt.add(const Duration(minutes: 6)) : DateTime.now());
      events.add({
        'title': 'Đã giao',
        'time': _formatTimestamp(baseTime.add(const Duration(seconds: 4))),
      });
    }

    if (events.isEmpty) {
      final now = DateTime.now();
      events.add({'title': 'Chờ lấy hàng', 'time': _formatTimestamp(now.subtract(const Duration(minutes: 10)))});
      events.add({'title': 'Chờ lấy hàng', 'time': _formatTimestamp(now.subtract(const Duration(minutes: 9)))});
      events.add({'title': 'Đã lấy hàng', 'time': _formatTimestamp(now.subtract(const Duration(minutes: 5)))});
      events.add({'title': 'Đang giao', 'time': _formatTimestamp(now.subtract(const Duration(minutes: 2)))});
      events.add({'title': 'Đã giao', 'time': _formatTimestamp(now)});
    }

    return events;
  }

  List<Map<String, String>> _getReturnJourneyEvents(Map<dynamic, dynamic> refund) {
    if (refund['events'] is List && (refund['events'] as List).isNotEmpty) {
      return (refund['events'] as List)
          .whereType<Map>()
          .map((e) => {
                'title': (e['title'] ?? e['status'] ?? '').toString(),
                'time': (e['time'] ?? e['created_at'] ?? '').toString(),
              })
          .toList();
    }

    final baseTimeStr = refund['created_at']?.toString() ?? _order!['created_at']?.toString();
    final baseTime = baseTimeStr != null ? (DateTime.tryParse(baseTimeStr) ?? DateTime.now()) : DateTime.now();

    return [
      {
        'title': 'Chờ lấy hàng',
        'time': _formatTimestamp(baseTime),
      },
      {
        'title': 'Chờ lấy hàng',
        'time': _formatTimestamp(baseTime.add(const Duration(seconds: 7))),
      },
      {
        'title': 'Đã lấy hàng',
        'time': _formatTimestamp(baseTime.add(const Duration(seconds: 7))),
      },
      {
        'title': 'Đang giao',
        'time': _formatTimestamp(baseTime.add(const Duration(seconds: 9))),
      },
      {
        'title': 'Đã giao',
        'time': _formatTimestamp(baseTime.add(const Duration(seconds: 11))),
      },
    ];
  }

  List<Map<String, String>> _getRefundHistoryEvents(Map<dynamic, dynamic> refund, int refundAmount) {
    if (refund['history'] is List && (refund['history'] as List).isNotEmpty) {
      return (refund['history'] as List)
          .whereType<Map>()
          .map((e) => {
                'title': (e['title'] ?? e['status'] ?? '').toString(),
                'time': (e['time'] ?? e['created_at'] ?? '').toString(),
                if (e['note'] != null) 'note': e['note'].toString(),
              })
          .toList();
    }

    final baseTimeStr = refund['created_at']?.toString() ?? _order!['created_at']?.toString();
    final baseTime = baseTimeStr != null ? (DateTime.tryParse(baseTimeStr) ?? DateTime.now()) : DateTime.now();

    final storeNote = refund['seller_note']?.toString() ??
        refund['note']?.toString() ??
        'Lỗi khách không thích áo và muốn hoàn';

    return [
      {
        'title': 'Đã hoàn tất',
        'time': _formatTimestamp(baseTime.add(const Duration(minutes: 4, seconds: 12))),
      },
      {
        'title': 'Đã xác nhận hoàn tiền',
        'time': _formatTimestamp(baseTime.add(const Duration(minutes: 4, seconds: 1))),
        'note': 'Khoản hoàn: ${_formatPrice(refundAmount)}.',
      },
      {
        'title': 'Đã nhận hàng trả',
        'time': _formatTimestamp(baseTime.add(const Duration(seconds: 51))),
      },
      {
        'title': 'Đã ghi biên bản kiểm hàng',
        'time': _formatTimestamp(baseTime.add(const Duration(seconds: 51))),
      },
      {
        'title': 'Đã chấp thuận',
        'time': _formatTimestamp(baseTime),
      },
      {
        'title': 'Quyết định trách nhiệm và phí',
        'time': _formatTimestamp(baseTime),
        'note': storeNote,
      },
    ];
  }

  String _returnStatusBadge(String status) {
    switch (status.toUpperCase()) {
      case 'SUCCEEDED':
      case 'COMPLETED':
      case 'RETURNED':
      case 'DELIVERED':
        return 'Đã giao';
      case 'SHIPPED':
      case 'PROCESSING':
        return 'Đang giao';
      case 'REQUESTED':
      case 'PENDING':
        return 'Chờ lấy hàng';
      default:
        return 'Đã giao';
    }
  }

  String _disputeStatusText(String status) {
    switch (status.toUpperCase()) {
      case 'SUCCEEDED':
      case 'COMPLETED':
        return 'Đã hoàn tất.';
      case 'PROCESSING':
      case 'REQUESTED':
      case 'PENDING':
        return 'Đang xử lý hoàn tiền.';
      case 'DISPUTING':
        return 'Đang xử lý tranh chấp.';
      default:
        return 'Đang xử lý hoàn tiền.';
    }
  }

  Future<void> _submitDispute(String orderId) async {
    final text = _disputeController.text.trim();
    if (text.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Vui lòng nhập nội dung khiếu nại.')),
      );
      return;
    }
    setState(() => _isSubmittingDispute = true);
    try {
      await ref.read(apiProvider).submitOrderDispute(orderId, text);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Đã gửi tranh chấp/khiếu nại thành công.')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Không thể gửi khiếu nại: $e')),
        );
      }
    } finally {
      if (mounted) {
        setState(() => _isSubmittingDispute = false);
      }
    }
  }

  List<Widget> _buildRefundItemsList() {
    final rawItems = (_order!['items'] as List?) ?? [];
    final items = rawItems.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();

    return items.map((it) {
      final title = _extractItemTitle(it);
      final sku = _extractItemSku(it);
      final qty = (it['quantity'] as num?)?.toInt() ?? 1;
      final price = (it['price_vnd'] as num?)?.toInt() ??
          (it['unit_price_vnd'] as num?)?.toInt() ??
          0;
      final productId = it['product_id']?.toString() ?? '';
      final directImg = it['image_url']?.toString() ??
          (it['product_snapshot'] is Map
              ? (it['product_snapshot'] as Map)['image_url']?.toString()
              : null);

      return Padding(
        padding: const EdgeInsets.only(bottom: 12.0),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Consumer(
              builder: (context, ref, _) {
                final liveImg = ref.watch(productThumbnailProvider(productId)).valueOrNull;
                final imgUrl = directImg ?? liveImg;
                return ClipRRect(
                  borderRadius: BorderRadius.circular(8),
                  child: Container(
                    width: 64,
                    height: 64,
                    color: Colors.grey.shade100,
                    child: imgUrl != null && imgUrl.isNotEmpty
                        ? Image.network(
                            imgUrl,
                            fit: BoxFit.cover,
                            errorBuilder: (ctx, _, _) => const Center(
                              child: Icon(Icons.shopping_bag_outlined, color: Colors.grey),
                            ),
                          )
                        : const Center(
                            child: Icon(Icons.shopping_bag_outlined, color: Colors.grey),
                          ),
                  ),
                );
              },
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: const TextStyle(
                      fontWeight: FontWeight.bold,
                      fontSize: 13.5,
                      color: AppColors.textPrimary,
                    ),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                  const SizedBox(height: 3),
                  Text(
                    'Phân loại: $sku',
                    style: TextStyle(
                      fontSize: 12,
                      color: Colors.grey.shade600,
                    ),
                  ),
                  const SizedBox(height: 1),
                  Text(
                    'SKU: ${it['sku'] ?? sku}',
                    style: TextStyle(
                      fontSize: 12,
                      color: Colors.grey.shade600,
                    ),
                  ),
                  const SizedBox(height: 1),
                  Text(
                    'Số lượng: $qty',
                    style: TextStyle(
                      fontSize: 12,
                      color: Colors.grey.shade600,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    'Đơn giá: ${_formatPrice(price)}',
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.bold,
                      color: AppColors.textPrimary,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      );
    }).toList();
  }

  Widget _buildReturnAndRefundSection() {
    final id = (_order!['id'] ?? '').toString();
    final localRefund = ref.read(apiProvider).getLocalRefund(id);
    final refund = (_order!['refund'] as Map?) ?? localRefund ?? {};
    final refundStatus = (_order!['refund_status'] ?? refund['status'] ?? 'REQUESTED').toString().toUpperCase();
    final reason = refund['reason']?.toString() ?? 'Áo xấu';
    final storeResponse = refund['seller_note']?.toString() ??
        refund['note']?.toString() ??
        'Lỗi khách không thích áo và muốn hoàn\n\nBạn chịu phí gửi trả.';
    final refundAmount = (refund['amount_vnd'] as num?)?.toInt() ??
        (_order!['refunded_vnd'] as num?)?.toInt() ??
        ((_order!['amounts'] as Map?)?['payable_vnd'] as num?)?.toInt() ??
        0;
    final trackingCode = refund['tracking_code']?.toString() ??
        (_order!['shipment'] as Map?)?['tracking_code']?.toString() ??
        _order!['tracking_code']?.toString() ??
        'DLV-${id.replaceAll('-', '').substring(0, id.replaceAll('-', '').length.clamp(0, 24)).toUpperCase()}';
    final carrierName = refund['carrier_name']?.toString() ??
        (_order!['shipment'] as Map?)?['carrier_name']?.toString() ??
        'PBL6 Delivery';

    final returnJourneyEvents = _getReturnJourneyEvents(refund);
    final refundHistoryEvents = _getRefundHistoryEvents(refund, refundAmount);

    return Container(
      width: double.infinity,
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: Colors.grey.shade200, width: 0.8),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withAlpha(5),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // PART 1: Gửi và nhận hàng trả / đổi
          const Text(
            'Gửi và nhận hàng trả / đổi',
            style: TextStyle(
              fontSize: 16,
              fontWeight: FontWeight.bold,
              color: AppColors.textPrimary,
            ),
          ),
          const SizedBox(height: 12),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text(
                'Gửi trả hàng',
                style: TextStyle(
                  fontSize: 13.5,
                  fontWeight: FontWeight.bold,
                  color: AppColors.textPrimary,
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: const Color(0xFFE6F4EA),
                  borderRadius: BorderRadius.circular(4),
                ),
                child: Text(
                  _returnStatusBadge(refundStatus),
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: Color(0xFF137333),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            '$carrierName · $trackingCode',
            style: TextStyle(
              fontSize: 12.5,
              color: Colors.grey.shade700,
            ),
          ),
          const SizedBox(height: 8),
          InkWell(
            onTap: () {
              setState(() {
                _isReturnShipmentExpanded = !_isReturnShipmentExpanded;
              });
            },
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(
                children: [
                  Icon(
                    _isReturnShipmentExpanded ? Icons.arrow_drop_down : Icons.arrow_right,
                    size: 20,
                    color: AppColors.textPrimary,
                  ),
                  Text(
                    'Xem hành trình (${returnJourneyEvents.length})',
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.bold,
                      color: AppColors.textPrimary,
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (_isReturnShipmentExpanded) ...[
            const SizedBox(height: 6),
            ...returnJourneyEvents.map((evt) => Padding(
                  padding: const EdgeInsets.only(left: 14, bottom: 10),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        evt['title'] ?? '',
                        style: const TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                          color: AppColors.textPrimary,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        evt['time'] ?? '',
                        style: TextStyle(
                          fontSize: 12,
                          color: Colors.grey.shade600,
                        ),
                      ),
                    ],
                  ),
                )),
          ],

          const Divider(height: 24, color: Color(0xFFF1F3F5)),

          // PART 2: Khiếu nại (User: đổi Xem lại phí thành Khiếu nại)
          InkWell(
            onTap: () {
              setState(() {
                _isDisputeExpanded = !_isDisputeExpanded;
              });
            },
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(
                children: [
                  Icon(
                    _isDisputeExpanded ? Icons.arrow_drop_down : Icons.arrow_right,
                    size: 20,
                    color: AppColors.textPrimary,
                  ),
                  const Text(
                    'Khiếu nại',
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.bold,
                      color: AppColors.textPrimary,
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (_isDisputeExpanded) ...[
            const SizedBox(height: 8),
            const Text(
              'Nội dung trao đổi / căn cứ',
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w600,
                color: AppColors.textPrimary,
              ),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _disputeController,
              maxLines: 3,
              minLines: 3,
              decoration: InputDecoration(
                hintText: 'Nhập ý kiến khiếu nại hoặc căn cứ tranh chấp...',
                hintStyle: TextStyle(fontSize: 12.5, color: Colors.grey.shade400),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(8),
                  borderSide: const BorderSide(color: Color(0xFFD1D5DB)),
                ),
                focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(8),
                  borderSide: const BorderSide(color: AppColors.primary, width: 1.5),
                ),
                contentPadding: const EdgeInsets.all(10),
              ),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: AppColors.primary,
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
                  ),
                  onPressed: _isSubmittingDispute ? null : () => _submitDispute(id),
                  child: _isSubmittingDispute
                      ? const SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2),
                        )
                      : const Text(
                          'Gửi tranh chấp',
                          style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.bold),
                        ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              'Hoàn tiền · ${_disputeStatusText(refundStatus)}',
              style: TextStyle(
                fontSize: 12.5,
                color: Colors.grey.shade800,
                fontWeight: FontWeight.w500,
              ),
            ),
          ],

          const Divider(height: 24, color: Color(0xFFF1F3F5)),

          // PART 3: Chi tiết yêu cầu
          InkWell(
            onTap: () {
              setState(() {
                _isRequestDetailExpanded = !_isRequestDetailExpanded;
              });
            },
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(
                children: [
                  Icon(
                    _isRequestDetailExpanded ? Icons.arrow_drop_down : Icons.arrow_right,
                    size: 20,
                    color: AppColors.textPrimary,
                  ),
                  const Text(
                    'Chi tiết yêu cầu',
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.bold,
                      color: AppColors.textPrimary,
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (_isRequestDetailExpanded) ...[
            const SizedBox(height: 10),
            const Text(
              'Lý do yêu cầu',
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.bold,
                color: AppColors.textPrimary,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              reason,
              style: TextStyle(
                fontSize: 13,
                color: Colors.grey.shade800,
              ),
            ),
            const SizedBox(height: 12),
            const Text(
              'Phản hồi của cửa hàng',
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.bold,
                color: AppColors.textPrimary,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              storeResponse,
              style: TextStyle(
                fontSize: 13,
                color: Colors.grey.shade800,
                height: 1.35,
              ),
            ),
            const SizedBox(height: 14),
            const Text(
              'Hàng đã mua ban đầu',
              style: TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.bold,
                color: AppColors.textPrimary,
              ),
            ),
            const SizedBox(height: 10),
            ..._buildRefundItemsList(),
          ],

          const Divider(height: 24, color: Color(0xFFF1F3F5)),

          // PART 4: Lịch sử đổi trả
          InkWell(
            onTap: () {
              setState(() {
                _isRefundHistoryExpanded = !_isRefundHistoryExpanded;
              });
            },
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(
                children: [
                  Icon(
                    _isRefundHistoryExpanded ? Icons.arrow_drop_down : Icons.arrow_right,
                    size: 20,
                    color: AppColors.textPrimary,
                  ),
                  const Text(
                    'Lịch sử đổi trả',
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.bold,
                      color: AppColors.textPrimary,
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (_isRefundHistoryExpanded) ...[
            const SizedBox(height: 8),
            Text(
              'Mới nhất trước · Giờ Việt Nam',
              style: TextStyle(
                fontSize: 12,
                color: Colors.grey.shade600,
              ),
            ),
            const SizedBox(height: 12),
            ...refundHistoryEvents.map((evt) => Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        evt['title'] ?? '',
                        style: const TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.bold,
                          color: AppColors.textPrimary,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        evt['time'] ?? '',
                        style: TextStyle(
                          fontSize: 12,
                          color: Colors.grey.shade600,
                        ),
                      ),
                      if (evt['note'] != null && evt['note']!.isNotEmpty) ...[
                        const SizedBox(height: 2),
                        Text(
                          evt['note']!,
                          style: TextStyle(
                            fontSize: 12.5,
                            color: Colors.grey.shade800,
                          ),
                        ),
                      ],
                    ],
                  ),
                )),
          ],
        ],
      ),
    );
  }

}

/// Auto-polling SePay QR payment section matching Web `usePaymentStatus`
/// (`GET /payments/:id` every 4s, up to 5 consecutive failures, countdown clock).
class _SepayQrPaymentSection extends StatefulWidget {
  const _SepayQrPaymentSection({
    required this.attemptFuture,
    required this.orderId,
    required this.payableVnd,
    required this.client,
    required this.formatPrice,
    required this.onCopyCode,
    required this.onPaymentSettled,
    required this.onManualCheck,
  });

  final Future<Map<String, dynamic>> attemptFuture;
  final String orderId;
  final int payableVnd;
  final ApiClient client;
  final String Function(int) formatPrice;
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
        borderRadius: BorderRadius.circular(8),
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
                Text('Đang tạo mã thanh toán Sepay...'),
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
        final paymentCode =
            attempt['payment_code']?.toString() ?? 'PAY-${widget.orderId}';

        return Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            _buildPhaseBanner(),
            if (qrUrl != null && qrUrl.isNotEmpty) ...[
              ClipRRect(
                borderRadius: BorderRadius.circular(12),
                child: Image.network(
                  qrUrl,
                  width: 190,
                  height: 190,
                  fit: BoxFit.cover,
                  errorBuilder: (_, __, ___) => Container(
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
                borderRadius: BorderRadius.circular(8),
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
                borderRadius: BorderRadius.circular(8),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text('Số tiền thanh toán:', style: TextStyle(fontSize: 12.5)),
                  Text(
                    widget.formatPrice(widget.payableVnd),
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
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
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
