import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/app_theme.dart';
import '../../main.dart';
import '../orders/order_list_page.dart';

/// Customer Own Reviews management page matching Web `OwnReviewsPage.tsx`
/// (`/me/reviews` list + edit, plus completed orders awaiting review).
class OwnReviewsPage extends ConsumerStatefulWidget {
  const OwnReviewsPage({super.key, this.productId});

  final String? productId;

  @override
  ConsumerState<OwnReviewsPage> createState() => _OwnReviewsPageState();
}

class _OwnReviewsPageState extends ConsumerState<OwnReviewsPage>
    with SingleTickerProviderStateMixin {
  late final TabController _tabController;
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _reviews = [];
  List<Map<String, dynamic>> _pendingItems = [];

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 2, vsync: this);
    _load();
  }

  @override
  void dispose() {
    _tabController.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final client = ref.read(apiProvider);
      final results = await Future.wait([
        client.listOwnReviews(
          page: 1,
          size: 50,
          productId: widget.productId,
        ),
        client.listOwnOrders(page: 1, size: 50).catchError((_) => {'items': []}),
      ]);

      final reviewsRaw = (results[0]['items'] as List?) ?? [];
      final reviews = reviewsRaw
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
      final reviewedItemIds = reviews
          .map((r) => r['order_item_id']?.toString() ?? '')
          .where((id) => id.isNotEmpty)
          .toSet();

      final ordersRaw = (results[1]['items'] as List?) ?? [];
      final pending = <Map<String, dynamic>>[];
      for (final o in ordersRaw) {
        if (o is! Map) continue;
        final status = o['status']?.toString().toUpperCase() ?? '';
        if (status != 'COMPLETED') continue;
        final items = (o['items'] as List?) ?? [];
        for (final it in items) {
          if (it is! Map) continue;
          final oiId = it['id']?.toString() ?? '';
          if (oiId.isEmpty || reviewedItemIds.contains(oiId)) continue;
          final snap = it['product_snapshot'] is Map
              ? it['product_snapshot'] as Map
              : null;
          pending.add({
            'order_id': o['id']?.toString() ?? '',
            'order_item_id': oiId,
            'product_id': it['product_id']?.toString() ?? '',
            'title': snap?['title']?.toString() ??
                it['title']?.toString() ??
                it['product_title']?.toString() ??
                'Sản phẩm',
            'sku': it['sku_snapshot']?.toString() ?? it['sku']?.toString() ?? '',
            'image_url': snap?['image_url']?.toString() ??
                it['image_url']?.toString(),
          });
        }
      }

      if (!mounted) return;
      setState(() {
        _reviews = reviews;
        _pendingItems = pending;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = errorMessage(e);
        _loading = false;
      });
    }
  }

  Future<void> _openReviewDialog({
    required bool isEdit,
    String? reviewId,
    int? expectedVersion,
    required String productId,
    required String orderItemId,
    required String title,
    int initialRating = 5,
    String initialBody = '',
  }) async {
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(4)),
      ),
      builder: (_) => _OwnReviewFormSheet(
        isEdit: isEdit,
        reviewId: reviewId,
        expectedVersion: expectedVersion,
        productId: productId,
        orderItemId: orderItemId,
        title: title,
        initialRating: initialRating,
        initialBody: initialBody,
      ),
    );

    if (saved == true && mounted) {
      ref.invalidate(customerOrdersProvider);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isEdit ? 'Đã cập nhật đánh giá!' : 'Cảm ơn bạn đã đánh giá sản phẩm!',
          ),
          backgroundColor: const Color(0xFF059669),
        ),
      );
      await _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text('Đánh giá của tôi'),
        backgroundColor: Colors.white,
        foregroundColor: AppColors.textPrimary,
        elevation: 0,
        bottom: TabBar(
          controller: _tabController,
          labelColor: AppColors.primary,
          unselectedLabelColor: Colors.grey.shade600,
          indicatorColor: AppColors.primary,
          tabs: [
            Tab(text: 'Đã đánh giá (${_reviews.length})'),
            Tab(text: 'Chờ đánh giá (${_pendingItems.length})'),
          ],
        ),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(_error!, textAlign: TextAlign.center),
                        const SizedBox(height: 12),
                        FilledButton(
                          onPressed: _load,
                          child: const Text('Thử lại'),
                        ),
                      ],
                    ),
                  ),
                )
              : TabBarView(
                  controller: _tabController,
                  children: [
                    _buildReviewedTab(),
                    _buildPendingTab(),
                  ],
                ),
    );
  }

  Widget _buildReviewedTab() {
    if (_reviews.isEmpty) {
      return RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          children: const [
            SizedBox(height: 120),
            Icon(Icons.rate_review_outlined, size: 56, color: Colors.grey),
            SizedBox(height: 12),
            Center(
              child: Text(
                'Bạn chưa có đánh giá nào',
                style: TextStyle(fontSize: 15, color: Colors.grey),
              ),
            ),
          ],
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.builder(
        padding: const EdgeInsets.all(14),
        itemCount: _reviews.length,
        itemBuilder: (context, index) {
          final r = _reviews[index];
          final title = r['product_title']?.toString() ?? 'Sản phẩm';
          final rating = (r['rating'] as num?)?.toInt() ?? 5;
          final body = r['body']?.toString() ?? '';
          final status = r['status']?.toString().toUpperCase() ?? 'VISIBLE';
          final isHidden = status == 'HIDDEN';

          return Container(
            margin: const EdgeInsets.only(bottom: 12),
            padding: const EdgeInsets.all(14),
            decoration: AppDecorations.card(radius: 4),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        title,
                        style: const TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 14,
                        ),
                      ),
                    ),
                    if (isHidden)
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                        decoration: BoxDecoration(
                          color: const Color(0xFFFEF2F2),
                          borderRadius: BorderRadius.circular(4),
                        ),
                        child: const Text(
                          'Đã ẩn',
                          style: TextStyle(fontSize: 11, color: Color(0xFFB91C1C)),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 6),
                Row(
                  children: List.generate(
                    5,
                    (i) => Icon(
                      i < rating ? Icons.star_rounded : Icons.star_border_rounded,
                      size: 18,
                      color: const Color(0xFFF59E0B),
                    ),
                  ),
                ),
                if (body.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Text(body, style: const TextStyle(fontSize: 13.5)),
                ],
                const SizedBox(height: 8),
                Align(
                  alignment: Alignment.centerRight,
                  child: TextButton.icon(
                    onPressed: () => _openReviewDialog(
                      isEdit: true,
                      reviewId: r['id']?.toString(),
                      expectedVersion: (r['version'] as num?)?.toInt() ?? 1,
                      productId: r['product_id']?.toString() ?? '',
                      orderItemId: r['order_item_id']?.toString() ?? '',
                      title: title,
                      initialRating: rating,
                      initialBody: body,
                    ),
                    icon: const Icon(Icons.edit_outlined, size: 16),
                    label: const Text('Chỉnh sửa'),
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  Widget _buildPendingTab() {
    if (_pendingItems.isEmpty) {
      return RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          children: const [
            SizedBox(height: 120),
            Icon(Icons.check_circle_outline, size: 56, color: Colors.grey),
            SizedBox(height: 12),
            Center(
              child: Text(
                'Không còn sản phẩm chờ đánh giá',
                style: TextStyle(fontSize: 15, color: Colors.grey),
              ),
            ),
          ],
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.builder(
        padding: const EdgeInsets.all(14),
        itemCount: _pendingItems.length,
        itemBuilder: (context, index) {
          final item = _pendingItems[index];
          final title = item['title']?.toString() ?? 'Sản phẩm';
          final sku = item['sku']?.toString() ?? '';
          return Container(
            margin: const EdgeInsets.only(bottom: 12),
            padding: const EdgeInsets.all(14),
            decoration: AppDecorations.card(radius: 4),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        style: const TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 14,
                        ),
                      ),
                      if (sku.isNotEmpty) ...[
                        const SizedBox(height: 4),
                        Text(
                          'SKU: $sku',
                          style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(width: 10),
                FilledButton(
                  onPressed: () => _openReviewDialog(
                    isEdit: false,
                    productId: item['product_id']?.toString() ?? '',
                    orderItemId: item['order_item_id']?.toString() ?? '',
                    title: title,
                  ),
                  style: FilledButton.styleFrom(
                    backgroundColor: AppColors.primary,
                  ),
                  child: const Text('Đánh giá'),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

/// Reviews one item of a completed order. True when it was sent.
Future<bool> showCreateReviewSheet(
  BuildContext context, {
  required String productId,
  required String orderItemId,
  required String title,
}) async =>
    await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      builder: (_) => _OwnReviewFormSheet(
        isEdit: false,
        productId: productId,
        orderItemId: orderItemId,
        title: title,
        initialRating: 5,
        initialBody: '',
      ),
    ) ==
    true;

class _OwnReviewFormSheet extends ConsumerStatefulWidget {
  const _OwnReviewFormSheet({
    required this.isEdit,
    this.reviewId,
    this.expectedVersion,
    required this.productId,
    required this.orderItemId,
    required this.title,
    required this.initialRating,
    required this.initialBody,
  });

  final bool isEdit;
  final String? reviewId;
  final int? expectedVersion;
  final String productId;
  final String orderItemId;
  final String title;
  final int initialRating;
  final String initialBody;

  @override
  ConsumerState<_OwnReviewFormSheet> createState() =>
      _OwnReviewFormSheetState();
}

class _OwnReviewFormSheetState extends ConsumerState<_OwnReviewFormSheet> {
  late int _rating;
  late final TextEditingController _bodyCtrl;
  String? _submitError;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _rating = widget.initialRating.clamp(1, 5);
    _bodyCtrl = TextEditingController(text: widget.initialBody);
  }

  @override
  void dispose() {
    _bodyCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(
        left: 20,
        right: 20,
        top: 18,
        bottom: MediaQuery.of(context).viewInsets.bottom + 24,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            widget.isEdit ? 'Chỉnh sửa đánh giá' : 'Đánh giá sản phẩm',
            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
          ),
          const SizedBox(height: 6),
          Text(
            widget.title,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(fontSize: 13, color: Colors.grey.shade700),
          ),
          const SizedBox(height: 14),
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: List.generate(5, (i) {
              final star = i + 1;
              return IconButton(
                onPressed: _saving ? null : () => setState(() => _rating = star),
                icon: Icon(
                  star <= _rating
                      ? Icons.star_rounded
                      : Icons.star_border_rounded,
                  size: 34,
                  color: const Color(0xFFF59E0B),
                ),
              );
            }),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _bodyCtrl,
            enabled: !_saving,
            maxLines: 3,
            decoration: const InputDecoration(
              labelText: 'Nhận xét của bạn',
              hintText: 'Chia sẻ trải nghiệm thực tế về sản phẩm...',
              border: OutlineInputBorder(),
            ),
          ),
          if (_submitError != null) ...[
            const SizedBox(height: 8),
            Text(
              _submitError!,
              style: const TextStyle(color: Colors.red, fontSize: 12),
            ),
          ],
          const SizedBox(height: 14),
          SizedBox(
            width: double.infinity,
            child: FilledButton(
              onPressed: _saving
                  ? null
                  : () async {
                      setState(() {
                        _saving = true;
                        _submitError = null;
                      });
                      try {
                        final client = ref.read(apiProvider);
                        if (widget.isEdit && widget.reviewId != null) {
                          await client.updateReview(
                            reviewId: widget.reviewId!,
                            expectedVersion: widget.expectedVersion ?? 1,
                            rating: _rating,
                            body: _bodyCtrl.text,
                          );
                        } else {
                          await client.createReview(
                            orderItemId: widget.orderItemId,
                            rating: _rating,
                            comment: _bodyCtrl.text,
                          );
                        }
                        if (context.mounted) Navigator.pop(context, true);
                      } catch (e) {
                        if (!mounted) return;
                        setState(() {
                          _saving = false;
                          _submitError = errorMessage(e);
                        });
                      }
                    },
              child: Text(_saving ? 'Đang lưu...' : 'Lưu đánh giá'),
            ),
          ),
        ],
      ),
    );
  }
}
