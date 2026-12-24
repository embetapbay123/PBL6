import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../../core/app_theme.dart';
import '../../main.dart';
import '../orders/order_detail_page.dart';
import '../orders/order_list_page.dart';
import '../orders/returns_page.dart';
import '../shared/chat_badge_button.dart';

/// Server-backed `/me/notifications` provider aligned with Web `NotificationsPage.tsx`.
/// Falls back cleanly to `{items: [], unread: 0, total: 0}` if unauthenticated or unmocked.
final serverNotificationsProvider = FutureProvider<Map<String, dynamic>>((ref) async {
  final client = ref.read(apiProvider);
  if (!client.isAuthenticated) {
    return {'items': <dynamic>[], 'unread': 0, 'total': 0};
  }
  try {
    return await client.listNotifications(page: 1, size: 50);
  } catch (_) {
    return {'items': <dynamic>[], 'unread': 0, 'total': 0};
  }
});

class NotificationItem {
  final String id;
  final String categoryKey;
  final String title;
  final String body;
  final String time;
  final IconData? icon;
  final Color? iconColor;
  final Color? iconBgColor;
  final String? badge;
  final VoidCallback? onTap;

  const NotificationItem({
    required this.id,
    required this.categoryKey,
    required this.title,
    required this.body,
    required this.time,
    this.icon,
    this.iconColor,
    this.iconBgColor,
    this.badge,
    this.onTap,
  });
}

class NotificationReadState {
  final Set<String> readOrderIds;
  final Set<String> readNotificationIds;
  final Map<int, int> categoryBadges;

  const NotificationReadState({
    required this.readOrderIds,
    required this.readNotificationIds,
    required this.categoryBadges,
  });

  NotificationReadState copyWith({
    Set<String> Function()? readOrderIds,
    Set<String> Function()? readNotificationIds,
    Map<int, int> Function()? categoryBadges,
  }) {
    return NotificationReadState(
      readOrderIds: readOrderIds != null ? readOrderIds() : this.readOrderIds,
      readNotificationIds: readNotificationIds != null ? readNotificationIds() : this.readNotificationIds,
      categoryBadges: categoryBadges != null ? categoryBadges() : this.categoryBadges,
    );
  }
}

class NotificationStateNotifier extends StateNotifier<NotificationReadState> {
  final FlutterSecureStorage _storage;
  final Set<int> _clearedCategories = {};

  NotificationStateNotifier([FlutterSecureStorage? storage])
      : _storage = storage ?? const FlutterSecureStorage(),
        super(const NotificationReadState(
          readOrderIds: {},
          readNotificationIds: {},
          categoryBadges: {0: 0, 1: 0, 2: 0, 3: 0},
        )) {
    _loadFromStorage();
  }

  Future<void> _loadFromStorage() async {
    try {
      final orderIdsStr = await _storage.read(key: 'notif_read_order_ids');
      final notifIdsStr = await _storage.read(key: 'notif_read_notif_ids');
      final badgesStr = await _storage.read(key: 'notif_category_badges');
      if (!mounted) return;

      final orderIds = Set<String>.from(state.readOrderIds);
      final notifIds = Set<String>.from(state.readNotificationIds);
      final badges = Map<int, int>.from(state.categoryBadges);

      if (orderIdsStr != null && orderIdsStr.isNotEmpty) {
        final decoded = jsonDecode(orderIdsStr);
        if (decoded is List) {
          orderIds.addAll(decoded.map((e) => e.toString()));
        }
      }
      if (notifIdsStr != null && notifIdsStr.isNotEmpty) {
        final decoded = jsonDecode(notifIdsStr);
        if (decoded is List) {
          notifIds.addAll(decoded.map((e) => e.toString()));
        }
      }
      if (badgesStr != null && badgesStr.isNotEmpty) {
        final decoded = jsonDecode(badgesStr);
        if (decoded is Map) {
          decoded.forEach((k, v) {
            final idx = int.tryParse(k.toString());
            final count = int.tryParse(v.toString());
            if (idx != null && count != null && !_clearedCategories.contains(idx)) {
              badges[idx] = count;
            }
          });
        }
      }

      state = NotificationReadState(
        readOrderIds: orderIds,
        readNotificationIds: notifIds,
        categoryBadges: badges,
      );
    } catch (_) {}
  }

  Future<void> _saveToStorage() async {
    try {
      await _storage.write(key: 'notif_read_order_ids', value: jsonEncode(state.readOrderIds.toList()));
      await _storage.write(key: 'notif_read_notif_ids', value: jsonEncode(state.readNotificationIds.toList()));
      await _storage.write(
        key: 'notif_category_badges',
        value: jsonEncode(state.categoryBadges.map((k, v) => MapEntry(k.toString(), v))),
      );
    } catch (_) {}
  }

  void markOrderAsRead(String orderId) {
    if (orderId.isEmpty || state.readOrderIds.contains(orderId)) return;
    final newOrderIds = Set<String>.from(state.readOrderIds)..add(orderId);
    state = state.copyWith(readOrderIds: () => newOrderIds);
    _saveToStorage();
  }

  void markNotificationAsRead(String id, String categoryKey) {
    if (id.isEmpty || state.readNotificationIds.contains(id)) return;
    final newNotifIds = Set<String>.from(state.readNotificationIds)..add(id);
    state = state.copyWith(readNotificationIds: () => newNotifIds);
    _saveToStorage();
  }

  void markCategoryRead(int categoryIndex) {
    _clearedCategories.add(categoryIndex);
    if ((state.categoryBadges[categoryIndex] ?? 0) == 0) return;
    final newBadges = Map<int, int>.from(state.categoryBadges);
    newBadges[categoryIndex] = 0;
    state = state.copyWith(categoryBadges: () => newBadges);
    _saveToStorage();
  }

  void markAllAsRead(List<dynamic> orders) {
    _clearedCategories.addAll(const [0, 1, 2, 3]);
    final newOrderIds = Set<String>.from(state.readOrderIds);
    final newNotifIds = Set<String>.from(state.readNotificationIds);

    for (final o in orders) {
      if (o is Map) {
        final id = o['id']?.toString();
        if (id != null && id.isNotEmpty) {
          newOrderIds.add(id);
          newNotifIds.add('order-$id');
          newNotifIds.add('payment-$id');
          newNotifIds.add('refund-$id');
        }
      }
    }
    final newBadges = {0: 0, 1: 0, 2: 0, 3: 0};

    state = NotificationReadState(
      readOrderIds: newOrderIds,
      readNotificationIds: newNotifIds,
      categoryBadges: newBadges,
    );
    _saveToStorage();
  }
}

final notificationStateProvider =
    StateNotifierProvider<NotificationStateNotifier, NotificationReadState>((ref) {
  return NotificationStateNotifier();
});

class NotificationsPage extends ConsumerStatefulWidget {
  const NotificationsPage({super.key});

  @override
  ConsumerState<NotificationsPage> createState() => _NotificationsPageState();
}

class _NotificationsPageState extends ConsumerState<NotificationsPage> {
  bool _showBanner = true;
  int _selectedCategoryIndex = 0;

  bool _isOrderUnread(Map<String, dynamic> order, NotificationReadState notifState) {
    final id = order['id']?.toString() ?? '';
    if (id.isEmpty) return false;
    if (notifState.readOrderIds.contains(id)) return false;
    if (order['is_read'] == true || order['read'] == true) return false;
    return true;
  }

  bool _isNotificationUnread(NotificationItem item, NotificationReadState notifState) {
    if (notifState.readNotificationIds.contains(item.id)) return false;
    return true;
  }

  final List<Map<String, dynamic>> _categories = const [
    {
      'key': 'all',
      'title': 'Tất cả',
      'icon': Icons.notifications_none_rounded,
    },
    {
      'key': 'orders',
      'title': 'Cập nhật đơn hàng',
      'icon': Icons.local_shipping_outlined,
    },
    {
      'key': 'payments',
      'title': 'Cập nhật ví & Thanh toán',
      'icon': Icons.account_balance_wallet_outlined,
    },
    {
      'key': 'refunds',
      'title': 'Đổi trả & Hoàn tiền',
      'icon': Icons.assignment_return_outlined,
    },
  ];

  String _formatTime(dynamic val) {
    if (val == null) return '';
    try {
      final dt = val is DateTime ? val : DateTime.parse(val.toString()).toLocal();
      final h = dt.hour.toString().padLeft(2, '0');
      final m = dt.minute.toString().padLeft(2, '0');
      final now = DateTime.now();
      if (dt.year == now.year && dt.month == now.month && dt.day == now.day) {
        return '$h:$m';
      }
      final d = dt.day.toString().padLeft(2, '0');
      final mo = dt.month.toString().padLeft(2, '0');
      return '$d/$mo $h:$m';
    } catch (_) {
      return val.toString();
    }
  }

  String _formatPrice(int price) {
    final s = price.toString();
    final buffer = StringBuffer();
    for (int i = 0; i < s.length; i++) {
      if (i > 0 && (s.length - i) % 3 == 0) {
        buffer.write('.');
      }
      buffer.write(s[i]);
    }
    return '${buffer.toString()} ₫';
  }

  String _getOrderStatusTitle(String status) {
    switch (status.toUpperCase()) {
      case 'AWAITING_PAYMENT':
        return 'Chờ thanh toán';
      case 'SHIPPED':
        return 'Đang vận chuyển';
      case 'DELIVERED':
      case 'COMPLETED':
        return 'Đã giao thành công';
      case 'CANCELLED':
        return 'Đã hủy đơn hàng';
      case 'EXPIRED':
        return 'Đơn hàng hết hạn';
      case 'PROCESSING':
      case 'CONFIRMED':
      case 'PREPARING':
        return 'Đang chuẩn bị hàng';
      case 'RECOVERING':
        return 'Đang đối soát đơn hàng';
      case 'RETURN_REFUND':
      case 'REFUNDED':
        return 'Cập nhật hoàn tiền';
      case 'PENDING':
      case 'CREATED':
      default:
        return 'Đơn hàng mới';
    }
  }

  String _getOrderStatusDetail(Map<String, dynamic> order) {
    final status = (order['status']?.toString() ?? 'PENDING').toUpperCase();
    switch (status) {
      case 'AWAITING_PAYMENT':
        return 'Đơn hàng đang chờ thanh toán trực tuyến qua Sepay hoặc Ví số dư.';
      case 'SHIPPED':
        return 'Đơn hàng đang vận chuyển và dự kiến giao đến bạn trong 1-2 ngày tới.';
      case 'CANCELLED':
        final reason = order['cancellation_reason'] ?? order['cancel_reason'];
        if (reason != null && reason.toString().trim().isNotEmpty) {
          return reason.toString();
        }
        return 'Hủy tự động bởi hệ thống.';
      case 'EXPIRED':
        return 'Đơn hàng đã hết hạn thanh toán giữ hàng.';
      case 'DELIVERED':
      case 'COMPLETED':
        return 'Đơn hàng đã được giao thành công. Đánh giá ngay để nhận ưu đãi nhé!';
      case 'PROCESSING':
      case 'CONFIRMED':
      case 'PREPARING':
        return 'Người bán đang đóng gói sản phẩm để giao cho đơn vị vận chuyển.';
      case 'RECOVERING':
        return 'Hệ thống đang đối soát trạng thái tồn kho và thanh toán cho đơn hàng.';
      case 'RETURN_REFUND':
      case 'REFUNDED':
        return 'Yêu cầu trả hàng / hoàn tiền của bạn đang được hệ thống xử lý.';
      case 'PENDING':
      case 'CREATED':
      default:
        return 'Đơn hàng đã được tiếp nhận và đang chờ xác nhận thanh toán/đơn hàng.';
    }
  }

  bool _hasRefund(Map<String, dynamic> order) {
    if (order['refund'] != null) return true;
    final rStatus = order['refund_status']?.toString().toUpperCase();
    if (rStatus != null && rStatus.isNotEmpty && rStatus != 'NONE' && rStatus != 'NULL') {
      return true;
    }
    final oStatus = (order['status']?.toString() ?? '').toUpperCase();
    if (['RETURN_REFUND', 'REFUNDED', 'RETURN_REQUESTED', 'DISPUTING', 'RETURNED'].contains(oStatus)) {
      return true;
    }
    return false;
  }

  List<NotificationItem> _getOrderNotifications(List<dynamic> orders) {
    final List<NotificationItem> list = [];

    for (final orderRaw in orders) {
      if (orderRaw is! Map) continue;
      final order = Map<String, dynamic>.from(orderRaw);
      final orderId = order['id']?.toString() ?? '';
      final shortId = orderId.length > 8 ? orderId.substring(0, 8) : orderId;
      final status = (order['status']?.toString() ?? 'PENDING').toUpperCase();
      final timeStr = _formatTime(order['updated_at'] ?? order['created_at']);

      IconData icon = Icons.local_shipping_outlined;
      Color iconColor = const Color(0xFF2563EB);
      Color iconBgColor = const Color(0xFFEFF6FF);

      if (['DELIVERED', 'COMPLETED'].contains(status)) {
        icon = Icons.check_circle_outline_rounded;
        iconColor = const Color(0xFF16A34A);
        iconBgColor = const Color(0xFFF0FDF4);
      } else if (status == 'CANCELLED' || status == 'EXPIRED') {
        icon = Icons.cancel_outlined;
        iconColor = const Color(0xFFDC2626);
        iconBgColor = const Color(0xFFFEF2F2);
      } else if (['PROCESSING', 'CONFIRMED', 'PREPARING', 'RECOVERING']
          .contains(status)) {
        icon = Icons.inventory_2_outlined;
        iconColor = const Color(0xFFEA580C);
        iconBgColor = const Color(0xFFFFF7ED);
      }

      list.add(
        NotificationItem(
          id: 'order-$orderId',
          categoryKey: 'orders',
          title: 'Đơn hàng #$shortId - ${_getOrderStatusTitle(status)}',
          body: _getOrderStatusDetail(order),
          time: timeStr.isNotEmpty ? timeStr : 'Hôm nay',
          icon: icon,
          iconColor: iconColor,
          iconBgColor: iconBgColor,
          badge: _getOrderStatusTitle(status),
          onTap: () {
            Navigator.push(
              context,
              MaterialPageRoute(
                builder: (_) => OrderDetailPage(
                  orderId: orderId,
                  initialOrder: order,
                ),
              ),
            );
          },
        ),
      );
    }

    return list;
  }

  List<NotificationItem> _getPaymentNotifications(List<dynamic> orders) {
    final List<NotificationItem> list = [];

    final paidOrders = orders.where((o) {
      if (o is! Map) return false;
      final status = (o['status']?.toString() ?? '').toUpperCase();
      final payStatus = (o['payment_status']?.toString() ?? '').toUpperCase();
      return payStatus == 'SUCCEEDED' ||
          ['CONFIRMED', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'COMPLETED'].contains(status);
    }).toList();

    for (final orderRaw in paidOrders) {
      final order = Map<String, dynamic>.from(orderRaw as Map);
      final orderId = order['id']?.toString() ?? '';
      final shortId = orderId.length > 8 ? orderId.substring(0, 8) : orderId;
      final amounts = order['amounts'] is Map ? order['amounts'] as Map : order;
      final payable = amounts['payable_vnd'] ?? amounts['payable_total_vnd'] ?? 0;
      int payableInt = 0;
      if (payable is num) payableInt = payable.toInt();
      if (payable is String) payableInt = int.tryParse(payable) ?? 0;

      final method = (order['payment_method']?.toString() ?? 'COD').toUpperCase();
      final methodStr = method == 'WALLET'
          ? 'Ví số dư PBL6'
          : (method == 'SANDBOX' ? 'Cổng trực tuyến (Sepay)' : 'COD');
      final timeStr = _formatTime(order['updated_at'] ?? order['created_at']);

      list.add(
        NotificationItem(
          id: 'payment-$orderId',
          categoryKey: 'payments',
          title: 'Đơn hàng #$shortId đã thanh toán thành công',
          body: 'Đơn hàng trị giá ${_formatPrice(payableInt)} qua $methodStr đã được xác nhận thanh toán thành công.',
          time: timeStr.isNotEmpty ? timeStr : 'Hôm nay',
          icon: Icons.check_circle_rounded,
          iconColor: const Color(0xFF16A34A),
          iconBgColor: const Color(0xFFF0FDF4),
          badge: 'Thành công',
          onTap: () {
            Navigator.push(
              context,
              MaterialPageRoute(
                builder: (_) => OrderDetailPage(
                  orderId: orderId,
                  initialOrder: order,
                ),
              ),
            );
          },
        ),
      );
    }

    return list;
  }

  List<NotificationItem> _getRefundNotifications(List<dynamic> orders) {
    final List<NotificationItem> list = [];

    final refundOrders = orders.where((o) {
      if (o is! Map) return false;
      return _hasRefund(Map<String, dynamic>.from(o));
    }).toList();

    for (final orderRaw in refundOrders) {
      final order = Map<String, dynamic>.from(orderRaw as Map);
      final orderId = order['id']?.toString() ?? '';
      final shortId = orderId.length > 8 ? orderId.substring(0, 8) : orderId;
      final amounts = order['amounts'] is Map ? order['amounts'] as Map : order;
      final payable = order['refunded_vnd'] ?? amounts['payable_vnd'] ?? amounts['payable_total_vnd'] ?? 0;
      int payableInt = 0;
      if (payable is num) payableInt = payable.toInt();
      if (payable is String) payableInt = int.tryParse(payable) ?? 0;

      final refundObj = order['refund'] is Map ? Map<String, dynamic>.from(order['refund'] as Map) : null;
      final refundStatus = (refundObj?['status'] ?? order['refund_status'] ?? 'PENDING').toString().toUpperCase();
      final timeStr = _formatTime(refundObj?['created_at'] ?? order['updated_at'] ?? order['created_at']);

      String statusLabel = 'Đang xử lý';
      if (refundStatus == 'COMPLETED' || refundStatus == 'REFUNDED') {
        statusLabel = 'Đã hoàn tiền';
      } else if (refundStatus == 'REJECTED' || refundStatus == 'FAILED') {
        statusLabel = 'Từ chối';
      } else if (refundStatus == 'DISPUTING') {
        statusLabel = 'Đang khiếu nại';
      }

      list.add(
        NotificationItem(
          id: 'refund-$orderId',
          categoryKey: 'refunds',
          title: 'Yêu cầu Trả hàng / Hoàn tiền #$shortId',
          body: 'Yêu cầu hoàn tiền trị giá ${_formatPrice(payableInt)} của bạn ($statusLabel). Vui lòng kiểm tra chi tiết trong đơn hàng.',
          time: timeStr.isNotEmpty ? timeStr : 'Hôm nay',
          icon: Icons.assignment_return_rounded,
          iconColor: const Color(0xFF0D9488),
          iconBgColor: const Color(0xFFF0FDFA),
          badge: statusLabel,
          onTap: () {
            Navigator.push(
              context,
              MaterialPageRoute(
                builder: (_) => OrderDetailPage(
                  orderId: orderId,
                  initialOrder: order,
                ),
              ),
            );
          },
        ),
      );
    }

    return list;
  }

  List<NotificationItem> _getServerNotifications(
    List<dynamic> serverRaw,
    List<dynamic> orders,
    String categoryFilter,
  ) {
    final ordersById = <String, Map<String, dynamic>>{};
    for (final o in orders) {
      if (o is Map && o['id'] != null) {
        ordersById[o['id'].toString()] = Map<String, dynamic>.from(o);
      }
    }

    final list = <NotificationItem>[];
    for (final raw in serverRaw) {
      if (raw is! Map) continue;
      final kind = raw['kind']?.toString().toUpperCase() ?? 'ORDER_STATUS';
      final categoryKey = kind == 'RETURN_STATUS'
          ? 'refunds'
          : (kind == 'PAYMENT_EVENT' ? 'payments' : 'orders');
      if (categoryFilter != 'all' && categoryFilter != categoryKey) continue;

      final id = raw['id']?.toString() ?? '';
      final orderId = raw['order_id']?.toString() ?? '';
      final shortId = orderId.length > 8
          ? orderId.substring(orderId.length - 8).toUpperCase()
          : orderId;
      final eventStatus =
          raw['event_status']?.toString().toUpperCase() ?? 'PENDING';
      final isRead = raw['read'] == true;
      final timeStr = _formatTime(raw['created_at']);

      String title;
      String body;
      IconData icon;
      Color iconColor;
      Color iconBg;
      String badge;

      if (kind == 'RETURN_STATUS') {
        title = _serverReturnTitle(eventStatus);
        body =
            'Yêu cầu đổi trả đơn #$shortId đã được cập nhật: ${_serverReturnStatusLabel(eventStatus)}.';
        icon = Icons.assignment_return_rounded;
        iconColor = const Color(0xFF0D9488);
        iconBg = const Color(0xFFF0FDFA);
        badge = _serverReturnStatusLabel(eventStatus);
      } else if (kind == 'PAYMENT_EVENT') {
        title = eventStatus == 'SUCCEEDED' || eventStatus == 'COD_COLLECTED'
            ? 'Thanh toán thành công'
            : (eventStatus == 'REFUNDED'
                ? 'Hoàn tiền thành công'
                : 'Cập nhật thanh toán');
        body = 'Giao dịch thanh toán cho đơn #$shortId: $eventStatus.';
        icon = Icons.account_balance_wallet_rounded;
        iconColor = const Color(0xFF16A34A);
        iconBg = const Color(0xFFF0FDF4);
        badge = title;
      } else {
        title = _getOrderStatusTitle(eventStatus);
        body = 'Đơn hàng #$shortId đã chuyển sang trạng thái: $title.';
        icon = Icons.local_shipping_outlined;
        iconColor = const Color(0xFF2563EB);
        iconBg = const Color(0xFFEFF6FF);
        badge = title;
      }

      if (isRead) {
        // Defer marking in readNotificationIds by preserving server read flag via badge/opacity or synced set
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) {
            ref
                .read(notificationStateProvider.notifier)
                .markNotificationAsRead(id, categoryKey);
          }
        });
      }

      list.add(
        NotificationItem(
          id: id,
          categoryKey: categoryKey,
          title: '$title (#$shortId)',
          body: body,
          time: timeStr.isNotEmpty ? timeStr : 'Hôm nay',
          icon: icon,
          iconColor: iconColor,
          iconBgColor: iconBg,
          badge: badge,
          onTap: () async {
            if (id.isNotEmpty) {
              try {
                await ref.read(apiProvider).markNotificationRead(id);
                ref.invalidate(serverNotificationsProvider);
              } catch (_) {}
            }
            if (!mounted) return;
            if (kind == 'RETURN_STATUS') {
              await Navigator.push(
                context,
                MaterialPageRoute(
                  builder: (_) => ReturnsPage(
                    initialOrderId: orderId.isNotEmpty ? orderId : null,
                  ),
                ),
              );
            } else if (orderId.isNotEmpty) {
              await Navigator.push(
                context,
                MaterialPageRoute(
                  builder: (_) => OrderDetailPage(
                    orderId: orderId,
                    initialOrder: ordersById[orderId],
                  ),
                ),
              );
            }
          },
        ),
      );
    }
    return list;
  }

  String _serverReturnTitle(String status) {
    switch (status) {
      case 'APPROVED':
        return 'Yêu cầu đổi trả đã được chấp thuận';
      case 'COMPLETED':
        return 'Đổi trả hoàn tất';
      case 'REJECTED':
        return 'Yêu cầu đổi trả bị từ chối';
      default:
        return 'Cập nhật đổi trả';
    }
  }

  String _serverReturnStatusLabel(String status) {
    switch (status) {
      case 'REQUESTED':
        return 'Đã gửi yêu cầu';
      case 'APPROVED':
        return 'Đã chấp thuận';
      case 'REJECTED':
        return 'Đã từ chối';
      case 'RECEIVED':
        return 'Đã nhận hàng trả';
      case 'EXCHANGE_SENT':
        return 'Đã gửi hàng đổi';
      case 'COMPLETED':
        return 'Đã hoàn tất';
      default:
        return status;
    }
  }

  List<NotificationItem> _getAllNotifications(List<dynamic> orders) {
    final List<NotificationItem> all = [];
    all.addAll(_getOrderNotifications(orders));
    all.addAll(_getPaymentNotifications(orders));
    all.addAll(_getRefundNotifications(orders));
    return all;
  }

  Widget _buildNotificationItem(NotificationItem item, NotificationReadState notifState) {
    final isUnread = _isNotificationUnread(item, notifState);
    return Container(
      color: isUnread ? const Color(0xFFE9ECEF) : Colors.white,
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          onTap: () {
            ref.read(notificationStateProvider.notifier).markNotificationAsRead(item.id, item.categoryKey);
            item.onTap?.call();
          },
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
            Container(
              width: 42,
              height: 42,
              decoration: BoxDecoration(
                color: item.iconBgColor ?? const Color(0xFFFFF7ED),
                shape: BoxShape.circle,
              ),
              child: Center(
                child: Icon(
                  item.icon ?? Icons.notifications_rounded,
                  size: 21,
                  color: item.iconColor ?? AppColors.primary,
                ),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          item.title,
                          style: const TextStyle(
                            fontSize: 13.5,
                            fontWeight: FontWeight.bold,
                            color: Color(0xFF1F2937),
                            height: 1.25,
                          ),
                        ),
                      ),
                      if (item.badge != null) ...[
                        const SizedBox(width: 6),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(
                            color: AppColors.primary.withAlpha(20),
                            borderRadius: BorderRadius.circular(4),
                          ),
                          child: Text(
                            item.badge!,
                            style: const TextStyle(
                              color: AppColors.primary,
                              fontSize: 9.5,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    item.body,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 12,
                      color: Color(0xFF4B5563),
                      height: 1.35,
                    ),
                  ),
                  const SizedBox(height: 5),
                  Text(
                    item.time,
                    style: const TextStyle(
                      fontSize: 11,
                      color: Color(0xFF9CA3AF),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    ),
  ),
);
  }

  @override
  Widget build(BuildContext context) {
    final cartCount = ref.watch(cartBadgeCountProvider);
    final ordersAsync = ref.watch(customerOrdersProvider);
    final serverNotifAsync = ref.watch(serverNotificationsProvider);
    final notifState = ref.watch(notificationStateProvider);

    return Scaffold(
      backgroundColor: const Color(0xFFF5F5F5),
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        surfaceTintColor: Colors.transparent,
        leading: Navigator.canPop(context)
            ? IconButton(
                icon: const Icon(
                  Icons.arrow_back_ios_new_rounded,
                  size: 20,
                  color: Color(0xFF1F2937),
                ),
                onPressed: () => Navigator.pop(context),
              )
            : null,
        title: const Text(
          'Thông báo',
          style: TextStyle(
            fontSize: 18,
            fontWeight: FontWeight.bold,
            color: Color(0xFF1F2937),
          ),
        ),
        centerTitle: true,
        actions: [
          // Cart Button with badge
          Stack(
            alignment: Alignment.center,
            children: [
              IconButton(
                icon: const Icon(
                  Icons.shopping_cart_outlined,
                  size: 22,
                  color: Color(0xFF374151),
                ),
                tooltip: 'Giỏ hàng',
                onPressed: () => Navigator.pushNamed(context, '/cart'),
              ),
              if (cartCount > 0)
                Positioned(
                  top: 6,
                  right: 6,
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1.5),
                    decoration: BoxDecoration(
                      color: AppColors.primary,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    constraints: const BoxConstraints(minWidth: 16, minHeight: 14),
                    child: Text(
                      cartCount > 99 ? '99+' : '$cartCount',
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 9,
                        fontWeight: FontWeight.bold,
                        height: 1,
                      ),
                    ),
                  ),
                ),
            ],
          ),
          // Chat Badge Button
          const ChatBadgeButton(
            color: Color(0xFF374151),
            size: 22,
          ),
          const SizedBox(width: 4),
        ],
      ),
      body: RefreshIndicator(
        color: AppColors.primary,
        onRefresh: () async {
          ref.invalidate(customerOrdersProvider);
        },
        child: ListView(
          padding: EdgeInsets.zero,
          children: [
            // 1. Notification Permission Notice Banner
            if (_showBanner)
              Container(
                color: const Color(0xFFFEF9F5),
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    Container(
                      width: 26,
                      height: 26,
                      decoration: const BoxDecoration(
                        color: Color(0xFFF97316),
                        shape: BoxShape.circle,
                      ),
                      child: const Center(
                        child: Icon(
                          Icons.notifications_active_rounded,
                          size: 15,
                          color: Colors.white,
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text.rich(
                        TextSpan(
                          style: const TextStyle(
                            fontSize: 12.5,
                            color: Color(0xFF374151),
                            height: 1.35,
                          ),
                          children: [
                            const TextSpan(
                              text:
                                  'Bật thông báo để nhận cập nhật thông báo đơn hàng và các ưu đãi độc quyền. ',
                            ),
                            WidgetSpan(
                              alignment: PlaceholderAlignment.middle,
                              child: GestureDetector(
                                onTap: () {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    const SnackBar(
                                      content: Text('Đã bật thông báo thành công!'),
                                    ),
                                  );
                                  setState(() => _showBanner = false);
                                },
                                child: const Text(
                                  'Bật',
                                  style: TextStyle(
                                    fontSize: 13,
                                    fontWeight: FontWeight.bold,
                                    color: Color(0xFF2563EB),
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    GestureDetector(
                      onTap: () => setState(() => _showBanner = false),
                      child: const Icon(
                        Icons.close,
                        size: 18,
                        color: Color(0xFF9CA3AF),
                      ),
                    ),
                  ],
                ),
              ),

            // 2. Section: Cập nhật đơn hàng
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 8),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Row(
                    children: [
                      const Text(
                        'Cập nhật đơn hàng',
                        style: TextStyle(
                          fontSize: 15.5,
                          fontWeight: FontWeight.bold,
                          color: Color(0xFF1F2937),
                        ),
                      ),
                      const SizedBox(width: 6),
                      ordersAsync.when(
                        data: (data) {
                          final items = (data['items'] as List?) ?? [];
                          final unreadCount = items.where((o) {
                            if (o is! Map) return false;
                            return _isOrderUnread(Map<String, dynamic>.from(o), notifState);
                          }).length;
                          if (unreadCount == 0) return const SizedBox.shrink();
                          return Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 6,
                              vertical: 1.5,
                            ),
                            decoration: BoxDecoration(
                              color: AppColors.primary,
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: Text(
                              unreadCount > 99 ? '99+' : '$unreadCount',
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 10.5,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          );
                        },
                        loading: () => const SizedBox.shrink(),
                        error: (_, _) => const SizedBox.shrink(),
                      ),
                    ],
                  ),
                  InkWell(
                    onTap: () => Navigator.pushNamed(context, '/orders'),
                    borderRadius: BorderRadius.circular(4),
                    child: const Padding(
                      padding: EdgeInsets.symmetric(horizontal: 4, vertical: 2),
                      child: Row(
                        children: [
                          Text(
                            'Xem thêm',
                            style: TextStyle(
                              fontSize: 13,
                              color: Color(0xFF6B7280),
                            ),
                          ),
                          SizedBox(width: 2),
                          Icon(
                            Icons.chevron_right,
                            size: 18,
                            color: Color(0xFF6B7280),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),

            // Order Notifications List (Fetched from Server)
            ordersAsync.when(
              loading: () => const Padding(
                padding: EdgeInsets.symmetric(vertical: 24),
                child: Center(
                  child: CircularProgressIndicator(color: AppColors.primary),
                ),
              ),
              error: (err, _) => Padding(
                padding: const EdgeInsets.all(16),
                child: Center(
                  child: Text(
                    'Không thể tải thông báo đơn hàng: $err',
                    style: const TextStyle(color: Color(0xFF9CA3AF), fontSize: 13),
                  ),
                ),
              ),
              data: (data) {
                final items = (data['items'] as List?) ?? [];
                if (items.isEmpty) {
                  return const Padding(
                    padding: EdgeInsets.symmetric(vertical: 24),
                    child: Center(
                      child: Text(
                        'Chưa có cập nhật đơn hàng nào.',
                        style: TextStyle(color: Color(0xFF9CA3AF), fontSize: 13),
                      ),
                    ),
                  );
                }

                // Show up to 5 most recent orders
                final displayOrders = items.take(5).toList();

                return Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  child: Column(
                    children: displayOrders.map((raw) {
                      final order = Map<String, dynamic>.from(raw as Map);
                      final orderId = order['id']?.toString() ?? '';
                      final status = order['status']?.toString() ?? 'PENDING';
                      final isCancelled = status.toUpperCase() == 'CANCELLED';
                      final orderItems = ((order['items'] as List?) ?? [])
                          .map((e) => Map<String, dynamic>.from(e as Map))
                          .toList();
                      final firstItem = orderItems.isNotEmpty ? orderItems[0] : null;
                      final productId = firstItem?['product_id']?.toString() ?? '';
                      final directImg = firstItem?['image_url']?.toString() ??
                          firstItem?['product_image']?.toString();

                      final isUnread = _isOrderUnread(order, notifState);

                      return Container(
                        margin: const EdgeInsets.only(bottom: 12),
                        decoration: BoxDecoration(
                          color: isUnread ? const Color(0xFFE9ECEF) : Colors.white,
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(
                            color: isUnread
                                ? const Color(0xFFD1D5DB)
                                : const Color(0xFFE5E7EB),
                            width: 0.9,
                          ),
                        ),
                        child: Material(
                          color: Colors.transparent,
                          borderRadius: BorderRadius.circular(10),
                          clipBehavior: Clip.antiAlias,
                          child: InkWell(
                            onTap: () {
                              if (orderId.isNotEmpty) {
                                ref.read(notificationStateProvider.notifier).markOrderAsRead(orderId);
                              }
                              Navigator.push(
                                context,
                                MaterialPageRoute(
                                  builder: (_) => OrderDetailPage(
                                    orderId: orderId,
                                    initialOrder: order,
                                  ),
                                ),
                              );
                            },
                            child: Padding(
                              padding: const EdgeInsets.all(12),
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  // Details column
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          _getOrderStatusTitle(status),
                                          style: const TextStyle(
                                            fontSize: 14.5,
                                            fontWeight: FontWeight.bold,
                                            color: Color(0xFF1F2937),
                                          ),
                                        ),
                                        const SizedBox(height: 6),
                                        Text.rich(
                                          TextSpan(
                                            children: [
                                              TextSpan(
                                                text: isCancelled
                                                    ? 'Lý do  '
                                                    : 'Chi tiết  ',
                                                style: const TextStyle(
                                                  color: Color(0xFF888888),
                                                  fontSize: 12.5,
                                                ),
                                              ),
                                              TextSpan(
                                                text: _getOrderStatusDetail(order),
                                                style: const TextStyle(
                                                  color: Color(0xFF374151),
                                                  fontSize: 13,
                                                  height: 1.3,
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                        const SizedBox(height: 8),
                                        Text(
                                          _formatTime(
                                            order['updated_at'] ??
                                                order['created_at'],
                                          ),
                                          style: const TextStyle(
                                            color: Color(0xFF9CA3AF),
                                            fontSize: 11.5,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  const SizedBox(width: 12),
                                  // Product thumbnail
                                  Consumer(
                                    builder: (context, ref, _) {
                                      final liveImg = productId.isNotEmpty
                                          ? ref
                                              .watch(
                                                productThumbnailProvider(productId),
                                              )
                                              .valueOrNull
                                          : null;
                                      final imgUrl = directImg ?? liveImg;

                                      return ClipRRect(
                                        borderRadius: BorderRadius.circular(8),
                                        child: Container(
                                          width: 60,
                                          height: 60,
                                          color: Colors.grey.shade100,
                                          child: imgUrl != null &&
                                                  imgUrl.isNotEmpty
                                              ? Image.network(
                                                  imgUrl,
                                                  fit: BoxFit.cover,
                                                  errorBuilder:
                                                      (ctx, _, _) => const Center(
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
                                ],
                              ),
                            ),
                          ),
                        ),
                      );
                    }).toList(),
                  ),
                );
              },
            ),

            // 3. Section Divider
            const SizedBox(height: 4),
            Container(height: 8, color: const Color(0xFFF3F4F6)),
            const SizedBox(height: 6),

            // 4. Section: Cập nhật mới nhất
            Container(
              color: Colors.white,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 12, 16, 6),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text(
                          'Cập nhật mới nhất',
                          style: TextStyle(
                            fontSize: 15.5,
                            fontWeight: FontWeight.bold,
                            color: Color(0xFF1F2937),
                          ),
                        ),
                  InkWell(
                    onTap: () async {
                      final items = (ordersAsync.valueOrNull?['items'] as List?) ?? [];
                      ref.read(notificationStateProvider.notifier).markAllAsRead(items);
                      try {
                        await ref.read(apiProvider).markAllNotificationsRead();
                        if (!mounted) return;
                        ref.invalidate(serverNotificationsProvider);
                      } catch (_) {}
                      if (!context.mounted) return;
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(
                          content: Text('Đã đánh dấu tất cả là đã đọc.'),
                        ),
                      );
                    },
                    borderRadius: BorderRadius.circular(4),
                    child: const Padding(
                      padding: EdgeInsets.symmetric(horizontal: 4, vertical: 2),
                      child: Text(
                        'Đọc Tất Cả',
                        style: TextStyle(
                          fontSize: 13,
                          color: Color(0xFF6B7280),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),

            // Category Icons Row matching Image (4 tabs)
            Container(
              height: 98,
              padding: const EdgeInsets.symmetric(horizontal: 8),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceAround,
                children: _categories.asMap().entries.map((entry) {
                  final idx = entry.key;
                  final cat = entry.value;
                  final isSelected = _selectedCategoryIndex == idx;
                  final badge = notifState.categoryBadges[idx] ?? 0;

                  return Expanded(
                    child: InkWell(
                      onTap: () {
                        setState(() => _selectedCategoryIndex = idx);
                        ref.read(notificationStateProvider.notifier).markCategoryRead(idx);
                      },
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Stack(
                            clipBehavior: Clip.none,
                            alignment: Alignment.center,
                            children: [
                              Container(
                                width: 38,
                                height: 38,
                                decoration: BoxDecoration(
                                  color: isSelected
                                      ? AppColors.primary.withAlpha(20)
                                      : const Color(0xFFF9FAFB),
                                  shape: BoxShape.circle,
                                  border: Border.all(
                                    color: isSelected
                                        ? AppColors.primary
                                        : const Color(0xFFE5E7EB),
                                    width: 1,
                                  ),
                                ),
                                child: Icon(
                                  cat['icon'] as IconData,
                                  size: 19,
                                  color: isSelected
                                      ? AppColors.primary
                                      : const Color(0xFF6B7280),
                                ),
                              ),
                              if (badge > 0)
                                Positioned(
                                  top: -2,
                                  right: -4,
                                  child: Container(
                                    padding: const EdgeInsets.all(3),
                                    decoration: BoxDecoration(
                                      color: AppColors.primary,
                                      shape: BoxShape.circle,
                                      border: Border.all(
                                        color: Colors.white,
                                        width: 1.5,
                                      ),
                                    ),
                                    constraints: const BoxConstraints(
                                      minWidth: 16,
                                      minHeight: 16,
                                    ),
                                    child: Text(
                                      '$badge',
                                      textAlign: TextAlign.center,
                                      style: const TextStyle(
                                        color: Colors.white,
                                        fontSize: 9,
                                        fontWeight: FontWeight.bold,
                                        height: 1,
                                      ),
                                    ),
                                  ),
                                ),
                            ],
                          ),
                          const SizedBox(height: 6),
                          Text(
                            cat['title'] as String,
                            textAlign: TextAlign.center,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 10.5,
                              fontWeight: isSelected
                                  ? FontWeight.bold
                                  : FontWeight.normal,
                              color: isSelected
                                  ? AppColors.primary
                                  : const Color(0xFF4B5563),
                            ),
                          ),
                          const Spacer(),
                          if (isSelected)
                            Container(
                              height: 2.5,
                              width: 32,
                              decoration: BoxDecoration(
                                color: AppColors.primary,
                                borderRadius: BorderRadius.circular(2),
                              ),
                            ),
                        ],
                      ),
                    ),
                  );
                }).toList(),
              ),
            ),

            const SizedBox(height: 8),

            // 5. Notifications List for Selected Category
            Builder(
              builder: (context) {
                final orders = (ordersAsync.valueOrNull?['items'] as List?) ?? [];
                final serverItems =
                    (serverNotifAsync.valueOrNull?['items'] as List?) ?? [];
                List<NotificationItem> currentList = [];

                if (serverItems.isNotEmpty) {
                  final catKey = switch (_selectedCategoryIndex) {
                    1 => 'orders',
                    2 => 'payments',
                    3 => 'refunds',
                    _ => 'all',
                  };
                  currentList = _getServerNotifications(serverItems, orders, catKey);
                } else {
                  switch (_selectedCategoryIndex) {
                    case 0:
                      currentList = _getAllNotifications(orders);
                      break;
                    case 1:
                      currentList = _getOrderNotifications(orders);
                      break;
                    case 2:
                      currentList = _getPaymentNotifications(orders);
                      break;
                    case 3:
                      currentList = _getRefundNotifications(orders);
                      break;
                  }
                }

                return Column(
                  children: [
                    ...currentList.asMap().entries.map((entry) {
                      final idx = entry.key;
                      final item = entry.value;
                      return Column(
                        children: [
                          _buildNotificationItem(item, notifState),
                          if (idx < currentList.length - 1)
                            const Divider(
                              height: 1,
                              indent: 70,
                              endIndent: 16,
                              color: Color(0xFFF3F4F6),
                            ),
                        ],
                      );
                    }),
                    Container(
                      color: const Color(0xFFF5F5F5),
                      padding: const EdgeInsets.symmetric(vertical: 24),
                      child: const Center(
                        child: Text(
                          'Không có cập nhật mới',
                          style: TextStyle(
                            color: Color(0xFF9CA3AF),
                            fontSize: 13,
                          ),
                        ),
                      ),
                    ),
                  ],
                );
              },
            ),
          ],
        ),
      ),
          ],
        ),
      ),
    );
  }
}
