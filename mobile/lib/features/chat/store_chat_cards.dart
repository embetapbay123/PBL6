import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/app_theme.dart';
import '../../core/labels.dart';
import '../../main.dart';
import '../catalog/product_detail_page.dart';
import '../orders/order_detail_page.dart';
import '../orders/order_widgets.dart';

final chatOrderProvider = FutureProvider.autoDispose
    .family<Map<String, dynamic>, String>(
        (ref, id) => ref.read(apiProvider).getOwnOrder(id));
final chatProductProvider = FutureProvider.autoDispose
    .family<Map<String, dynamic>, String>(
        (ref, id) => ref.read(apiProvider).getProduct(id));

typedef ChatTopic = ({String? orderId, String? productId, String title});

const _small = TextStyle(fontSize: 12, color: AppColors.textSecondary);
const _money = TextStyle(fontSize: 13, color: AppColors.primary);

class ChatAvatar extends StatelessWidget {
  const ChatAvatar({super.key, required this.name, this.size = 40});
  final String name;
  final double size;

  @override
  Widget build(BuildContext context) {
    final words =
        name.trim().split(RegExp(r'\s+')).where((word) => word.isNotEmpty);
    return CircleAvatar(
      radius: size / 2,
      backgroundColor: const Color(0xFFD9D9D9),
      child: Text(
        words.take(2).map((word) => word.characters.first).join().toUpperCase(),
        style: TextStyle(fontSize: size * 0.36, color: Colors.white),
      ),
    );
  }
}

String productPriceText(Map product) {
  final prices = (product['variants'] as List? ?? const [])
      .whereType<Map>()
      .where((variant) => variant['status'] == 'ACTIVE')
      .map((variant) => variant['price_vnd'])
      .whereType<num>()
      .toList()
    ..sort();
  if (prices.isEmpty) return 'Tạm ngừng bán';
  return prices.first == prices.last
      ? formatVnd(prices.first)
      : '${formatVnd(prices.first)} - ${formatVnd(prices.last)}';
}

String? productImage(Map product) {
  final first = (product['images'] as List? ?? const []).firstOrNull;
  return first is Map ? first['image_url']?.toString() : first?.toString();
}

Map _firstItem(Map order) =>
    (order['items'] as List? ?? const []).whereType<Map>().firstOrNull ??
    const {};
int _itemCount(Map order) => (order['items'] as List? ?? const [])
    .whereType<Map>()
    .fold(0, (sum, item) => sum + itemQuantity(item));
num _payable(Map order) =>
    (order['amounts'] as Map?)?['payable_vnd'] as num? ?? 0;

Widget _thumb(String? url, double size) {
  final empty = Container(
    width: size,
    height: size,
    color: AppColors.background,
    child: const Icon(Icons.image_outlined, color: AppColors.textMuted),
  );
  return url == null || url.isEmpty
      ? empty
      : Image.network(
          url,
          width: size,
          height: size,
          fit: BoxFit.cover,
          errorBuilder: (_, _, _) => empty,
        );
}

void _openOrder(BuildContext context, String id) => Navigator.push(
      context,
      MaterialPageRoute(builder: (_) => OrderDetailPage(orderId: id)),
    );
void _openProduct(BuildContext context, String id) => Navigator.push(
      context,
      MaterialPageRoute(builder: (_) => ProductDetailPage(productId: id)),
    );

class _Card extends StatelessWidget {
  const _Card({required this.child, required this.onTap});
  final Widget child;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Material(
        color: Colors.white,
        borderRadius: BorderRadius.circular(4),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Container(
            width: 280,
            padding: const EdgeInsets.all(10),
            child: child,
          ),
        ),
      );
}

class ChatOrderCard extends ConsumerWidget {
  const ChatOrderCard({super.key, required this.orderId});
  final String orderId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final order = ref.watch(chatOrderProvider(orderId)).valueOrNull;
    return _Card(
      onTap: () => _openOrder(context, orderId),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Đơn hàng', style: _small),
          const SizedBox(height: 8),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (order != null) ...[
                OrderItemImage(item: _firstItem(order), size: 56),
                const SizedBox(width: 8),
              ],
              Expanded(
                child: order == null
                    ? const Text('Xem đơn hàng')
                    : Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            itemTitle(_firstItem(order)),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 14),
                          ),
                          Text(
                            orderStatusLabel(order['status']?.toString()),
                            style: _money,
                          ),
                          Text(
                            '${_itemCount(order)} sản phẩm, Tổng cộng: ${formatVnd(_payable(order))}',
                            style: _small,
                          ),
                        ],
                      ),
              ),
            ],
          ),
          const Divider(height: 16),
          Row(
            children: [
              const Text('Mã đơn hàng:', style: _small),
              const Spacer(),
              Text(orderCode(orderId), style: _small),
            ],
          ),
        ],
      ),
    );
  }
}

class ChatProductCard extends ConsumerWidget {
  const ChatProductCard({
    super.key,
    required this.productId,
    required this.title,
  });
  final String productId;
  final String title;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final product = ref.watch(chatProductProvider(productId)).valueOrNull;
    return _Card(
      onTap: () => _openProduct(context, productId),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _thumb(product == null ? null : productImage(product), 56),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  product?['title']?.toString() ?? title,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 14),
                ),
                if (product != null)
                  Text(productPriceText(product), style: _money),
                const Text('Xem sản phẩm', style: _small),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// The order or product talked about most recently, under the Shop name.
class ChatTopicBar extends ConsumerStatefulWidget {
  const ChatTopicBar({super.key, required this.topic});
  final ChatTopic topic;

  @override
  ConsumerState<ChatTopicBar> createState() => _ChatTopicBarState();
}

class _ChatTopicBarState extends ConsumerState<ChatTopicBar> {
  bool _folded = false;

  @override
  Widget build(BuildContext context) {
    final orderId = widget.topic.orderId, productId = widget.topic.productId;
    final order = orderId == null
        ? null
        : ref.watch(chatOrderProvider(orderId)).valueOrNull;
    final product = productId == null
        ? null
        : ref.watch(chatProductProvider(productId)).valueOrNull;
    if (order == null && product == null) return const SizedBox.shrink();
    return Container(
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border(bottom: BorderSide(color: AppColors.border)),
      ),
      padding: const EdgeInsets.fromLTRB(12, 6, 4, 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  'Bạn đang trao đổi với Shop về '
                  '${order != null ? 'đơn hàng này' : 'sản phẩm này'}',
                  style: _small,
                ),
              ),
              InkWell(
                onTap: () => setState(() => _folded = !_folded),
                child: Padding(
                  padding: const EdgeInsets.all(8),
                  child: Text(_folded ? 'Mở rộng' : 'Thu nhỏ', style: _small),
                ),
              ),
            ],
          ),
          if (!_folded)
            InkWell(
              onTap: () => order != null
                  ? _openOrder(context, orderId!)
                  : _openProduct(context, productId!),
              child: Row(
                children: [
                  if (order != null)
                    OrderItemImage(item: _firstItem(order), size: 40)
                  else
                    _thumb(productImage(product!), 40),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          order != null
                              ? itemTitle(_firstItem(order))
                              : product!['title']?.toString() ?? '',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 13),
                        ),
                        Text(
                          order != null
                              ? '${orderStatusLabel(order['status']?.toString())}, ${formatVnd(_payable(order))}'
                              : productPriceText(product!),
                          style: _money,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

Widget _pickerFrame(String title, Widget child) =>
    SafeArea(
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 10),
            child: Text(
              title,
              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w500),
            ),
          ),
          const Divider(height: 1),
          Expanded(child: child),
        ],
      ),
    );

/// The buyer's own orders at this Shop. Returns the order chosen.
Future<Map<String, dynamic>?> pickChatOrder(
  BuildContext context,
  String storeId,
) =>
    showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      builder: (_) => FractionallySizedBox(
        heightFactor: 0.75,
        child: _pickerFrame('Chọn đơn hàng', _OrderPicker(storeId)),
      ),
    );

class _OrderPicker extends ConsumerStatefulWidget {
  const _OrderPicker(this.storeId);
  final String storeId;

  @override
  ConsumerState<_OrderPicker> createState() => _OrderPickerState();
}

class _OrderPickerState extends ConsumerState<_OrderPicker> {
  final List<Map<String, dynamic>> _orders = [];
  int _page = 0;
  bool _busy = false, _more = true;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      // The list covers every Shop: keep reading until this one shows up.
      final before = _orders.length;
      while (_more && _orders.length == before) {
        final result = await ref
            .read(apiProvider)
            .listOwnOrders(page: _page + 1, size: 50);
        final items =
            (result['items'] as List? ?? const []).whereType<Map>().toList();
        _page++;
        _more = items.isNotEmpty &&
            _page * 50 < ((result['total'] as num?)?.toInt() ?? 0);
        _orders.addAll([
          for (final order in items)
            if (order['store_id']?.toString() == widget.storeId)
              Map<String, dynamic>.from(order),
        ]);
        if (!mounted) return;
      }
    } catch (error) {
      _error = error;
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    if (_orders.isEmpty) {
      return Center(
        child: _busy
            ? const CircularProgressIndicator()
            : _error != null
                ? _Retry(error: _error!, onRetry: _load)
                : const Text('Bạn chưa có đơn hàng ở Shop này.'),
      );
    }
    return ListView.separated(
      itemCount: _orders.length + (_more || _error != null ? 1 : 0),
      separatorBuilder: (_, _) => const Divider(height: 1),
      itemBuilder: (context, index) {
        if (index == _orders.length) {
          return _error != null
              ? _Retry(error: _error!, onRetry: _load)
              : TextButton(
                  onPressed: _busy ? null : _load,
                  child: Text(_busy ? 'Đang tải…' : 'Xem thêm'),
                );
        }
        final order = _orders[index], item = _firstItem(order);
        final code = orderCode(order['id'].toString());
        return Padding(
          padding: const EdgeInsets.all(12),
          child: Row(
            children: [
              OrderItemImage(item: item, size: 64),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '$code · ${orderStatusLabel(order['status']?.toString())}',
                      style: _small,
                    ),
                    Text(
                      itemTitle(item),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    Text(
                      '${_itemCount(order)} sản phẩm, ${formatVnd(_payable(order))}',
                      style: _small,
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Semantics(
                label: 'Chọn đơn $code',
                button: true,
                excludeSemantics: true,
                child: OutlinedButton(
                  onPressed: () => Navigator.pop(context, order),
                  child: const Text('Chọn'),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

/// The Shop's products. Returns the product chosen.
Future<Map<String, dynamic>?> pickChatProduct(
  BuildContext context,
  String storeId,
) =>
    showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      builder: (_) => FractionallySizedBox(
        heightFactor: 0.75,
        child: _pickerFrame('Gửi sản phẩm', _ProductPicker(storeId)),
      ),
    );

class _ProductPicker extends ConsumerStatefulWidget {
  const _ProductPicker(this.storeId);
  final String storeId;

  @override
  ConsumerState<_ProductPicker> createState() => _ProductPickerState();
}

class _ProductPickerState extends ConsumerState<_ProductPicker> {
  late Future<Map<String, dynamic>> _result = _read('');
  String _query = '';

  Future<Map<String, dynamic>> _read(String q) => ref
      .read(apiProvider)
      .getStoreProducts(widget.storeId, q: q, page: 1, size: 50);

  void _search(String value) => setState(() {
        _query = value.trim();
        _result = _read(_query);
      });

  @override
  Widget build(BuildContext context) => Column(
        children: [
          Padding(
            padding: const EdgeInsets.all(12),
            child: TextField(
              textInputAction: TextInputAction.search,
              onSubmitted: _search,
              decoration: const InputDecoration(
                hintText: 'Tìm sản phẩm của Shop',
                prefixIcon: Icon(Icons.search, size: 20),
                isDense: true,
              ),
            ),
          ),
          Expanded(
            child: FutureBuilder(
              future: _result,
              builder: (context, snapshot) {
                if (snapshot.connectionState != ConnectionState.done) {
                  return const Center(child: CircularProgressIndicator());
                }
                if (snapshot.hasError) {
                  return _Retry(
                    error: snapshot.error!,
                    onRetry: () => _search(_query),
                  );
                }
                final items = (snapshot.data?['items'] as List? ?? const [])
                    .whereType<Map>()
                    .toList();
                if (items.isEmpty) {
                  return const Center(child: Text('Không có sản phẩm phù hợp.'));
                }
                return ListView.separated(
                  itemCount: items.length,
                  separatorBuilder: (_, _) => const Divider(height: 1),
                  itemBuilder: (context, index) {
                    final product = Map<String, dynamic>.from(items[index]);
                    final title = product['title']?.toString() ?? 'Sản phẩm';
                    return Padding(
                      padding: const EdgeInsets.all(12),
                      child: Row(
                        children: [
                          _thumb(productImage(product), 56),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  title,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                ),
                                Text(productPriceText(product), style: _money),
                              ],
                            ),
                          ),
                          const SizedBox(width: 8),
                          Semantics(
                            label: 'Gửi $title',
                            button: true,
                            excludeSemantics: true,
                            child: OutlinedButton(
                              onPressed: () => Navigator.pop(context, product),
                              child: const Text('Gửi'),
                            ),
                          ),
                        ],
                      ),
                    );
                  },
                );
              },
            ),
          ),
        ],
      );
}

class _Retry extends StatelessWidget {
  const _Retry({required this.error, required this.onRetry});
  final Object error;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(errorMessage(error), textAlign: TextAlign.center),
            const SizedBox(height: 8),
            OutlinedButton(onPressed: onRetry, child: const Text('Thử lại')),
          ],
        ),
      );
}
