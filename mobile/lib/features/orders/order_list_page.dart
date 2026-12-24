import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/app_theme.dart';
import '../../core/labels.dart';
import '../../main.dart';
import '../catalog/shop_page.dart';
import '../customer/wallet_provider.dart';
import '../notifications/notifications_page.dart';
import '../shared/chat_badge_button.dart';
import 'order_detail_page.dart';
import 'order_payment_sheet.dart';
import 'order_refund_page.dart';
import 'order_widgets.dart';
import 'returns_page.dart';

const _pageSize = 50;

final customerOrdersProvider = FutureProvider<Map<String, dynamic>>((ref) async {
  return await ref.read(apiProvider).listOwnOrders(page: 1, size: _pageSize);
});

class OrderListPage extends ConsumerStatefulWidget {
  const OrderListPage({super.key, this.initialIndex = 0});

  final int initialIndex;

  @override
  ConsumerState<OrderListPage> createState() => _OrderListPageState();
}

class _OrderListPageState extends ConsumerState<OrderListPage>
    with SingleTickerProviderStateMixin {
  late TabController _tabController;
  final TextEditingController _searchController = TextEditingController();
  String _searchQuery = '';
  bool _isSearching = false;

  // Older orders loaded after the first page.
  final List<Map<String, dynamic>> _older = [];
  int _page = 1;
  bool _loadingMore = false;
  String? _moreError;

  final List<Map<String, String>> _tabs = const [
    {'label': 'Tất cả', 'key': 'ALL'},
    {'label': 'Chờ xác nhận', 'key': 'PENDING'},
    {'label': 'Chờ lấy hàng', 'key': 'PROCESSING'},
    {'label': 'Chờ giao hàng', 'key': 'SHIPPED'},
    {'label': 'Hoàn thành', 'key': 'COMPLETED'},
    {'label': 'Đã hủy', 'key': 'CANCELLED'},
    {'label': 'Trả hàng/Hoàn tiền', 'key': 'RETURN_REFUND'},
  ];

  @override
  void initState() {
    super.initState();
    _tabController = TabController(
      length: _tabs.length,
      vsync: this,
      initialIndex: widget.initialIndex.clamp(0, _tabs.length - 1),
    );
    _searchController.addListener(() {
      setState(() => _searchQuery = _searchController.text.trim());
    });
  }

  @override
  void dispose() {
    _tabController.dispose();
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _loadMore() async {
    if (_loadingMore) return;
    setState(() {
      _loadingMore = true;
      _moreError = null;
    });
    try {
      final res = await ref
          .read(apiProvider)
          .listOwnOrders(page: _page + 1, size: _pageSize);
      _older.addAll((res['items'] as List? ?? const [])
          .whereType<Map>()
          .map((order) => Map<String, dynamic>.from(order)));
      _page++;
    } catch (e) {
      _moreError = apiFriendlyMessage(e);
    }
    if (mounted) setState(() => _loadingMore = false);
  }

  void _refresh() {
    _older.clear();
    _page = 1;
    ref.invalidate(customerOrdersProvider);
  }

  static bool _hasReturn(Map<String, dynamic> order) =>
      order['has_return_request'] == true || order['refund_status'] != null;

  bool _matches(Map<String, dynamic> order, String key) => switch (key) {
        'PENDING' => ['AWAITING_PAYMENT', 'PENDING'].contains(order['status']),
        'PROCESSING' => ['PREPARING', 'RECOVERING', 'CONFIRMED', 'PROCESSING']
            .contains(order['status']),
        'SHIPPED' || 'COMPLETED' => order['status'] == key,
        'CANCELLED' => ['CANCELLED', 'EXPIRED'].contains(order['status']),
        'RETURN_REFUND' => _hasReturn(order),
        _ => true,
      };

  @override
  Widget build(BuildContext context) {
    final ordersAsync = ref.watch(customerOrdersProvider);

    return Scaffold(
      backgroundColor: const Color(0xFFF6F6F6),
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        centerTitle: false,
        titleSpacing: 0,
        leading: IconButton(
          icon: const Icon(
            Icons.arrow_back_ios_new,
            size: 18,
            color: AppColors.textPrimary,
          ),
          onPressed: () {
            if (_isSearching) {
              setState(() {
                _isSearching = false;
                _searchController.clear();
              });
            } else {
              Navigator.pop(context);
            }
          },
        ),
        title: _isSearching
            ? Padding(
                padding: const EdgeInsets.symmetric(horizontal: 8),
                child: TextField(
                  controller: _searchController,
                  autofocus: true,
                  style: const TextStyle(
                    fontSize: 15,
                    color: AppColors.textPrimary,
                  ),
                  decoration: InputDecoration(
                    hintText: 'Tìm theo tên Shop, mã đơn, sản phẩm',
                    hintStyle: TextStyle(
                      fontSize: 14,
                      color: Colors.grey.shade400,
                    ),
                    border: InputBorder.none,
                    isDense: true,
                    contentPadding: const EdgeInsets.symmetric(vertical: 8),
                  ),
                ),
              )
            : const Center(
                child: Text(
                  'Đơn mua',
                  style: TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.bold,
                    color: AppColors.textPrimary,
                  ),
                ),
              ),
        actions: [
          if (_isSearching)
            IconButton(
              icon: const Icon(Icons.close, color: AppColors.textPrimary),
              tooltip: 'Đóng tìm kiếm',
              onPressed: () {
                setState(() {
                  _isSearching = false;
                  _searchController.clear();
                });
              },
            )
          else
            IconButton(
              icon: const Icon(Icons.search, color: AppColors.textPrimary),
              tooltip: 'Tìm kiếm',
              onPressed: () {
                setState(() => _isSearching = true);
              },
            ),
          const ChatBadgeButton(
            tooltip: 'Trung tâm chat',
          ),
        ],
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(48),
          child: Container(
            decoration: const BoxDecoration(
              color: Colors.white,
              border: Border(
                bottom: BorderSide(color: Color(0xFFEFEFEF), width: 1),
              ),
            ),
            child: TabBar(
              controller: _tabController,
              isScrollable: true,
              tabAlignment: TabAlignment.start,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              overlayColor: WidgetStateProperty.all(Colors.transparent),
              splashFactory: NoSplash.splashFactory,
              dividerColor: Colors.transparent,
              labelColor: AppColors.primary,
              unselectedLabelColor: AppColors.textSecondary,
              labelStyle: const TextStyle(
                fontWeight: FontWeight.bold,
                fontSize: 13.5,
              ),
              unselectedLabelStyle: const TextStyle(
                fontWeight: FontWeight.w500,
                fontSize: 13.5,
              ),
              indicatorColor: AppColors.primary,
              indicatorWeight: 2.5,
              indicatorSize: TabBarIndicatorSize.label,
              tabs: _tabs.map((t) => Tab(text: t['label'])).toList(),
            ),
          ),
        ),
      ),
      body: ordersAsync.when(
        loading: () => const Center(
          child: CircularProgressIndicator(color: AppColors.primary),
        ),
        error: (err, _) => Center(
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
                  errorMessage(err),
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: AppColors.primary),
                ),
                const SizedBox(height: 16),
                FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: AppColors.primary,
                  ),
                  onPressed: _refresh,
                  child: const Text('Thử lại'),
                ),
              ],
            ),
          ),
        ),
        data: (data) {
          final seen = <String>{};
          final orders = [
            ...(data['items'] as List? ?? const [])
                .whereType<Map>()
                .map((order) => Map<String, dynamic>.from(order)),
            ..._older,
          ].where((order) => seen.add(order['id'].toString())).toList();
          final total = (data['total'] as num?)?.toInt() ?? orders.length;
          final query = _searchQuery.toLowerCase();
          return TabBarView(
            controller: _tabController,
            children: _tabs.map((tab) {
              final rows = orders.where((order) {
                if (!_matches(order, tab['key']!)) return false;
                if (query.isEmpty) return true;
                return [
                  order['id'],
                  order['store_name'],
                  for (final item
                      in (order['items'] as List? ?? const []).whereType<Map>())
                    itemTitle(item),
                ].any((text) =>
                    (text ?? '').toString().toLowerCase().contains(query));
              }).toList();
              final more = orders.length < total;
              if (rows.isEmpty && !more) return _buildEmptyState(tab['label']!);
              return RefreshIndicator(
                color: AppColors.primary,
                onRefresh: () async {
                  _refresh();
                  await ref.read(customerOrdersProvider.future);
                },
                child: ListView.builder(
                  physics: const AlwaysScrollableScrollPhysics(),
                  itemCount: rows.length + (more ? 1 : 0),
                  itemBuilder: (_, index) => index < rows.length
                      ? _buildOrderCard(rows[index])
                      : Padding(
                          padding: const EdgeInsets.all(12),
                          child: Column(
                            children: [
                              if (_moreError != null)
                                NoticeBox(_moreError!, error: true),
                              Text(
                                'Đã xem ${orders.length}/$total đơn',
                                style: const TextStyle(
                                  fontSize: 13,
                                  color: AppColors.textSecondary,
                                ),
                              ),
                              TextButton(
                                onPressed: _loadingMore ? null : _loadMore,
                                child: Text(
                                  _loadingMore ? 'Đang tải…' : 'Tải đơn cũ hơn',
                                ),
                              ),
                            ],
                          ),
                        ),
                ),
              );
            }).toList(),
          );
        },
      ),
    );
  }

  Widget _buildEmptyState(String tabLabel) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32.0),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 90,
              height: 90,
              decoration: const BoxDecoration(
                color: AppColors.primarySoft,
                shape: BoxShape.circle,
              ),
              child: const Icon(
                Icons.receipt_long_outlined,
                size: 44,
                color: AppColors.primary,
              ),
            ),
            const SizedBox(height: 20),
            Text(
              'Chưa có đơn hàng nào',
              style: const TextStyle(
                fontSize: 17,
                fontWeight: FontWeight.bold,
                color: AppColors.textPrimary,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              'Bạn chưa có đơn hàng nào ở mục "$tabLabel". Hãy khám phá ngay sản phẩm yêu thích!',
              textAlign: TextAlign.center,
              style: const TextStyle(
                fontSize: 13,
                color: AppColors.textSecondary,
                height: 1.35,
              ),
            ),
            const SizedBox(height: 24),
            FilledButton.icon(
              style: FilledButton.styleFrom(
                backgroundColor: AppColors.primary,
                padding: const EdgeInsets.symmetric(
                  horizontal: 24,
                  vertical: 12,
                ),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(4),
                ),
              ),
              onPressed: () {
                Navigator.pushNamedAndRemoveUntil(
                  context,
                  '/',
                  (route) => false,
                );
              },
              icon: const Icon(Icons.shopping_bag_outlined, size: 18),
              label: const Text(
                'Tiếp tục mua sắm',
                style: TextStyle(fontWeight: FontWeight.bold),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _openPage(Widget page) async {
    await Navigator.push(context, MaterialPageRoute(builder: (_) => page));
    if (mounted) _refresh();
  }

  Future<void> _cancel(Map<String, dynamic> order) async {
    final direct = canCancelOrder(order);
    final result = await showCancelOrderSheet(context, ref, order);
    if (!mounted) return;
    _refresh();
    if (result == null) return;
    ref.invalidate(walletBalanceProvider);
    ref.invalidate(walletProvider);
    ref.invalidate(serverNotificationsProvider);
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(
      content: Text(direct
          ? 'Đã hủy đơn hàng.'
          : 'Đã gửi yêu cầu hủy. Chờ Shop trả lời.'),
    ));
  }

  Widget _buildOrderCard(Map<String, dynamic> order) {
    final id = order['id']?.toString() ?? '';
    final storeId = order['store_id']?.toString() ?? '';
    final storeName = order['store_name']?.toString() ?? 'Shop';
    final items =
        (order['items'] as List? ?? const []).whereType<Map>().toList();
    final payable =
        ((order['amounts'] as Map?)?['payable_vnd'] as num?)?.toInt() ?? 0;
    final count = items.fold<int>(0, (sum, item) => sum + itemQuantity(item));
    final request = (order['cancel_request'] as Map?)?['status'];
    final before = ['CONFIRMED', 'PROCESSING'].contains(order['status']);
    final note = before && request == 'REQUESTED'
        ? 'Đang chờ Shop trả lời yêu cầu hủy'
        : before && request == 'CANCELLING'
            ? 'Chờ hãng xác nhận hủy'
            : order['refund_status'] != null
                ? 'Hoàn tiền: ${refundStatusLabel(order['refund_status'].toString())}'
                : null;
    final reorder = ['COMPLETED', 'CANCELLED', 'EXPIRED'].contains(order['status']);

    return InkWell(
      onTap: () => _openPage(OrderDetailPage(orderId: id, initialOrder: order)),
      child: OrderBlock(
        children: [
          Row(
            children: [
              const Icon(Icons.storefront_outlined, size: 18),
              const SizedBox(width: 6),
              Expanded(
                child: InkWell(
                  onTap: storeId.isEmpty
                      ? null
                      : () => _openPage(
                            ShopPage(shopId: storeId, shopName: storeName),
                          ),
                  child: Text(
                    storeName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Text(
                order['status'] == 'SHIPPED' &&
                        order['shipping_delivered_at'] != null
                    ? 'Đã giao'
                    : orderStatusLabel(order['status']?.toString()),
                style: const TextStyle(fontSize: 14, color: AppColors.primary),
              ),
            ],
          ),
          for (final item in items.take(2)) OrderItemRow(item: item),
          if (items.length > 2)
            Text(
              'Còn ${items.length - 2} sản phẩm khác',
              style: const TextStyle(
                fontSize: 13,
                color: AppColors.textSecondary,
              ),
            ),
          Align(
            alignment: Alignment.centerRight,
            child: Text.rich(
              TextSpan(
                text: 'Thành tiền ($count sản phẩm): ',
                style: const TextStyle(fontSize: 13),
                children: [
                  TextSpan(
                    text: formatVnd(payable),
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w600,
                      color: AppColors.primary,
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (note != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(
                note,
                style: const TextStyle(
                  fontSize: 13,
                  color: AppColors.textSecondary,
                ),
              ),
            ),
          const SizedBox(height: 10),
          Align(
            alignment: Alignment.centerRight,
            child: Wrap(
              spacing: 8,
              runSpacing: 8,
              alignment: WrapAlignment.end,
              children: [
                if (canCancelOrder(order) || canRequestOrderCancel(order))
                  OutlinedButton(
                    onPressed: () => _cancel(order),
                    child: Text(
                      canCancelOrder(order) ? 'Hủy đơn' : 'Yêu cầu hủy',
                    ),
                  ),
                if (order['has_return_request'] == true)
                  OutlinedButton(
                    onPressed: () => _openPage(ReturnsPage(initialOrderId: id)),
                    child: const Text('Xem hồ sơ trả hàng'),
                  )
                else if (canRequestReturn(order))
                  OutlinedButton(
                    key: const ValueKey('refund_button'),
                    onPressed: () => _openPage(OrderRefundPage(order: order)),
                    child: const Text('Trả hàng/Hoàn tiền'),
                  ),
                if (reorder)
                  FilledButton(
                    key: const ValueKey('reorder_button'),
                    onPressed: () => performOrderReorder(
                      context: context,
                      ref: ref,
                      rawItems: order['items'] as List? ?? const [],
                    ),
                    child: const Text('Mua lại'),
                  ),
                if (canPayOrder(order))
                  FilledButton(
                    onPressed: () async {
                      await showOrderPaymentSheet(context, order);
                      if (mounted) _refresh();
                    },
                    child: const Text('Thanh toán ngay'),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
