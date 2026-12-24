import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/app_theme.dart';
import '../../core/labels.dart';
import '../../main.dart';
import '../chat/chat_mention.dart';
import '../chat/store_chat_cards.dart';
import '../orders/order_detail_page.dart';
import '../orders/order_widgets.dart';
import '../orders/returns_page.dart';
import '../shared/chat_badge_button.dart';

/// First page of `/me/notifications`, shared with the badges that count unread updates.
final serverNotificationsProvider =
    FutureProvider<Map<String, dynamic>>((ref) async {
  final client = ref.read(apiProvider);
  if (!client.isAuthenticated) {
    return {'items': <dynamic>[], 'unread': 0, 'total': 0};
  }
  return client.listNotifications(page: 1, size: 20);
});

const _kinds = [
  (null, 'Tất cả'),
  ('ORDER_STATUS', 'Đơn hàng'),
  ('PAYMENT_EVENT', 'Thanh toán'),
  ('RETURN_STATUS', 'Trả hàng'),
];

const _orderTitles = {
  'COMPLETED': 'Giao kiện hàng thành công',
  'SHIPPED': 'Đang vận chuyển',
  'CONFIRMED': 'Đơn hàng đã được xác nhận',
  'PROCESSING': 'Người bán đang chuẩn bị hàng',
  'CANCELLED': 'Đơn hàng đã hủy',
  'EXPIRED': 'Đơn hàng đã hết hạn',
};
const _returnTitles = {
  'REQUESTED': 'Đã gửi yêu cầu trả hàng',
  'APPROVED': 'Yêu cầu trả hàng được chấp thuận',
  'REJECTED': 'Yêu cầu trả hàng bị từ chối',
  'RECEIVED': 'Shop đã nhận hàng trả',
  'EXCHANGE_SENT': 'Shop đã gửi hàng đổi',
  'COMPLETED': 'Yêu cầu trả hàng đã hoàn tất',
};
const _paymentTitles = {
  'SUCCEEDED': 'Thanh toán thành công',
  'COD_COLLECTED': 'Đã thu tiền khi giao hàng',
  'REFUNDED': 'Hoàn tiền thành công',
  'FAILED': 'Thanh toán thất bại',
  'CANCELLED': 'Thanh toán đã hủy',
  'EXPIRED': 'Thanh toán đã hết hạn',
  'PENDING': 'Đang chờ thanh toán',
};

String notificationTitle(String? kind, String? status) => switch (kind) {
      'RETURN_STATUS' => _returnTitles[status] ?? 'Cập nhật yêu cầu trả hàng',
      'PAYMENT_EVENT' => _paymentTitles[status] ?? 'Cập nhật thanh toán',
      _ => _orderTitles[status] ?? orderStatusLabel(status),
    };

class NotificationsPage extends ConsumerStatefulWidget {
  const NotificationsPage({super.key});

  @override
  ConsumerState<NotificationsPage> createState() => _NotificationsPageState();
}

class _NotificationsPageState extends ConsumerState<NotificationsPage> {
  String? _kind;
  List<Map<String, dynamic>>? _items;
  int _page = 0, _total = 0, _unread = 0, _request = 0;
  bool _busy = false;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load({bool more = false}) async {
    if (!ref.read(apiProvider).isAuthenticated) {
      setState(() => _items = []);
      return;
    }
    final request = ++_request, page = more ? _page + 1 : 1;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final result = await ref
          .read(apiProvider)
          .listNotifications(page: page, size: 20, kind: _kind);
      if (!mounted || request != _request) return;
      final seen = {if (more) for (final item in _items!) item['id']};
      setState(() {
        _page = page;
        _total = (result['total'] as num?)?.toInt() ?? 0;
        _unread = (result['unread'] as num?)?.toInt() ?? 0;
        _items = [
          if (more) ..._items!,
          for (final item in (result['items'] as List? ?? const []))
            if (item is Map && !seen.contains(item['id']))
              Map<String, dynamic>.from(item),
        ];
      });
    } catch (error) {
      if (mounted && request == _request) setState(() => _error = error);
    } finally {
      if (mounted && request == _request) setState(() => _busy = false);
    }
  }

  Future<void> _markAll() async {
    setState(() => _busy = true);
    try {
      await ref.read(apiProvider).markAllNotificationsRead();
      ref.invalidate(serverNotificationsProvider);
      await _load();
    } catch (error) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = error;
        });
      }
    }
  }

  Future<void> _open(Map<String, dynamic> item) async {
    final kind = item['kind'].toString(), orderId = item['order_id'].toString();
    if (item['read'] != true) {
      unawaited(_markGroup(item, kind, orderId));
    }
    await Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => kind == 'RETURN_STATUS'
            ? ReturnsPage(initialOrderId: orderId)
            : OrderDetailPage(orderId: orderId),
      ),
    );
  }

  Future<void> _markGroup(Map item, String kind, String orderId) async {
    try {
      await ref
          .read(apiProvider)
          .markNotificationGroupRead(kind: kind, orderId: orderId);
      if (!mounted) return;
      setState(() {
        _unread = (_unread - ((item['unread_count'] as num?)?.toInt() ?? 1))
            .clamp(0, 1 << 30);
        item['read'] = true;
        item['unread_count'] = 0;
      });
      ref.invalidate(serverNotificationsProvider);
    } catch (_) {
      // The update stays unread and is marked again next time it is opened.
    }
  }

  void _choose(String? kind) {
    if (kind == _kind) return;
    setState(() {
      _kind = kind;
      _items = null;
    });
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final items = _items, cartCount = ref.watch(cartBadgeCountProvider);
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text('Thông báo'),
        actions: [
          IconButton(
            tooltip: 'Giỏ hàng',
            onPressed: () => Navigator.pushNamed(context, '/cart'),
            icon: Badge(
              isLabelVisible: cartCount > 0,
              label: Text(cartCount > 99 ? '99+' : '$cartCount'),
              child: const Icon(Icons.shopping_cart_outlined, size: 22),
            ),
          ),
          const ChatBadgeButton(color: Color(0xFF374151), size: 22),
          const SizedBox(width: 4),
        ],
      ),
      body: Column(
        children: [
          Container(
            color: Colors.white,
            child: Row(
              children: [
                for (final (kind, label) in _kinds)
                  Expanded(
                    child: Semantics(
                      button: true,
                      selected: _kind == kind,
                      child: InkWell(
                        onTap: () => _choose(kind),
                        child: Container(
                          height: 44,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            border: Border(
                              bottom: BorderSide(
                                width: 2,
                                color: _kind == kind
                                    ? AppColors.primary
                                    : Colors.transparent,
                              ),
                            ),
                          ),
                          child: Text(
                            label,
                            style: TextStyle(
                              fontSize: 13,
                              color: _kind == kind
                                  ? AppColors.primary
                                  : AppColors.textPrimary,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          if (_unread > 0)
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                onPressed: _busy ? null : _markAll,
                child: const Text('Đánh dấu Đã đọc tất cả'),
              ),
            ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                children: [
                  Text(errorMessage(_error!), textAlign: TextAlign.center),
                  const SizedBox(height: 8),
                  OutlinedButton(
                    onPressed: _load,
                    child: const Text('Thử lại'),
                  ),
                ],
              ),
            ),
          Expanded(
            child: items == null
                ? Center(
                    child: _error == null
                        ? const CircularProgressIndicator()
                        : null,
                  )
                : items.isEmpty
                    ? const Center(child: Text('Chưa có thông báo'))
                    : RefreshIndicator(
                        onRefresh: _load,
                        child: ListView.separated(
                          itemCount:
                              items.length + (_page * 20 < _total ? 1 : 0),
                          separatorBuilder: (_, _) => const Divider(height: 1),
                          itemBuilder: (context, index) => index == items.length
                              ? TextButton(
                                  onPressed:
                                      _busy ? null : () => _load(more: true),
                                  child:
                                      Text(_busy ? 'Đang tải…' : 'Xem thêm'),
                                )
                              : _row(items[index]),
                        ),
                      ),
          ),
        ],
      ),
    );
  }

  Widget _row(Map<String, dynamic> item) {
    final orderId = item['order_id'].toString();
    final order = ref.watch(chatOrderProvider(orderId)).valueOrNull;
    final first =
        (order?['items'] as List? ?? const []).whereType<Map>().firstOrNull;
    final earlier = ((item['update_count'] as num?)?.toInt() ?? 1) - 1;
    return Material(
      color: item['read'] == true ? Colors.white : const Color(0xFFFFF5F1),
      child: InkWell(
        onTap: () => _open(item),
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              OrderItemImage(item: first ?? const {}, size: 56),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      notificationTitle(
                        item['kind']?.toString(),
                        item['event_status']?.toString(),
                      ),
                      style: const TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      'Đơn hàng ${orderCode(orderId)}'
                      '${first == null ? '' : ' · ${itemTitle(first)}'}',
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 13,
                        color: AppColors.textSecondary,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      formatDateTime(item['created_at']),
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.textMuted,
                      ),
                    ),
                    if (earlier > 0)
                      _EarlierUpdates(
                        key: ValueKey('${item['id']}$earlier'),
                        kind: item['kind'].toString(),
                        orderId: orderId,
                        latestId: item['id'].toString(),
                        count: earlier,
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The updates of the same order that came before the one shown on the row.
class _EarlierUpdates extends ConsumerStatefulWidget {
  const _EarlierUpdates({
    super.key,
    required this.kind,
    required this.orderId,
    required this.latestId,
    required this.count,
  });
  final String kind;
  final String orderId;
  final String latestId;
  final int count;

  @override
  ConsumerState<_EarlierUpdates> createState() => _EarlierUpdatesState();
}

class _EarlierUpdatesState extends ConsumerState<_EarlierUpdates> {
  Future<Map<String, dynamic>>? _history;

  void _toggle() => setState(() {
        _history = _history != null
            ? null
            : ref.read(apiProvider).listNotificationGroup(
                  kind: widget.kind,
                  orderId: widget.orderId,
                  size: 50,
                );
      });

  @override
  Widget build(BuildContext context) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          InkWell(
            onTap: _toggle,
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Text(
                _history == null
                    ? 'Xem ${widget.count} cập nhật trước'
                    : 'Thu gọn',
                style: const TextStyle(fontSize: 13, color: Color(0xFF2673DD)),
              ),
            ),
          ),
          if (_history != null)
            FutureBuilder(
              future: _history,
              builder: (context, snapshot) {
                if (snapshot.hasError) {
                  return Text(
                    errorMessage(snapshot.error!),
                    style: const TextStyle(fontSize: 12),
                  );
                }
                if (!snapshot.hasData) {
                  return const Text(
                    'Đang tải…',
                    style: TextStyle(fontSize: 12),
                  );
                }
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    for (final item
                        in (snapshot.data!['items'] as List? ?? const []))
                      if (item is Map && item['id'] != widget.latestId)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 4),
                          child: Text(
                            '${notificationTitle(item['kind']?.toString(), item['event_status']?.toString())}, '
                            '${clock(item['created_at'])} ${dayLabel(item['created_at'])}',
                            style: const TextStyle(
                              fontSize: 12,
                              color: AppColors.textSecondary,
                            ),
                          ),
                        ),
                  ],
                );
              },
            ),
        ],
      );
}
