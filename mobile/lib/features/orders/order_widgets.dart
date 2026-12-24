import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/app_theme.dart';
import '../../core/labels.dart';
import '../../main.dart';

const _muted = TextStyle(fontSize: 12.5, color: AppColors.textSecondary);

/// The product as it was when the order was placed.
Map<String, dynamic> itemSnapshot(Map item) {
  final raw = item['product_snapshot'];
  if (raw is Map) return Map<String, dynamic>.from(raw);
  if (raw is String) {
    try {
      final decoded = jsonDecode(raw);
      if (decoded is Map) return Map<String, dynamic>.from(decoded);
    } catch (_) {}
  }
  return const {};
}

String itemTitle(Map item) =>
    (itemSnapshot(item)['title'] ?? item['product_title'] ?? item['title'])
        ?.toString() ??
    'Sản phẩm';

String? itemVariant(Map item) {
  final snapshot = itemSnapshot(item);
  final values = snapshot['variant_values'];
  if (values is Map) {
    final name = values['_display_name']?.toString().trim() ?? '';
    if (name.isNotEmpty && name != snapshot['title']) return name;
    final keys = values.keys.map((key) => key.toString()).toList()..sort();
    final parts = [
      for (final key in keys)
        if (key != '_display_name' &&
            (values[key]?.toString().trim() ?? '').isNotEmpty)
          values[key].toString(),
    ];
    if (parts.isNotEmpty) return parts.join(' / ');
  }
  final title =
      (snapshot['variant_title'] ?? item['variant_title'])?.toString();
  return title == null || title.isEmpty ? null : title;
}

int itemQuantity(Map item) => (item['quantity'] as num?)?.toInt() ?? 1;
int? itemPrice(Map item) =>
    ((item['unit_price_vnd'] ?? item['price_vnd']) as num?)?.toInt();

class OrderItemImage extends ConsumerWidget {
  const OrderItemImage({super.key, required this.item, this.size = 72});
  final Map item;
  final double size;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final own = (itemSnapshot(item)['image_url'] ?? item['image_url'])
        ?.toString();
    final productId = item['product_id']?.toString() ?? '';
    final url = own != null && own.isNotEmpty
        ? own
        : ref.watch(productThumbnailProvider(productId)).valueOrNull;
    final empty = Container(
      width: size,
      height: size,
      color: AppColors.background,
      child: const Icon(Icons.image_outlined, color: AppColors.textMuted),
    );
    return ClipRRect(
      borderRadius: BorderRadius.circular(2),
      child: url == null || url.isEmpty
          ? empty
          : Image.network(
              url,
              width: size,
              height: size,
              fit: BoxFit.cover,
              errorBuilder: (_, _, _) => empty,
            ),
    );
  }
}

class OrderItemRow extends StatelessWidget {
  const OrderItemRow({super.key, required this.item, this.onTap});
  final Map item;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final variant = itemVariant(item), price = itemPrice(item);
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 10),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            OrderItemImage(item: item),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    itemTitle(item),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 14, height: 1.35),
                  ),
                  const SizedBox(height: 4),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          variant ?? '',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: _muted,
                        ),
                      ),
                      Text('x${itemQuantity(item)}', style: _muted),
                    ],
                  ),
                  if (price != null)
                    Align(
                      alignment: Alignment.centerRight,
                      child: Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(
                          formatVnd(price),
                          style: const TextStyle(fontSize: 14),
                        ),
                      ),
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

/// White block on the grey page, full width like the rest of the app's lists.
class OrderBlock extends StatelessWidget {
  const OrderBlock({super.key, required this.children, this.title, this.action});
  final String? title;
  final Widget? action;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Container(
        width: double.infinity,
        color: Colors.white,
        margin: const EdgeInsets.only(bottom: 8),
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (title != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        title!,
                        style: const TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                    ?action,
                  ],
                ),
              ),
            ...children,
          ],
        ),
      );
}

class NoticeBox extends StatelessWidget {
  const NoticeBox(this.text, {super.key, this.error = false});
  final String text;
  final bool error;

  @override
  Widget build(BuildContext context) => Container(
        width: double.infinity,
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          color: error ? const Color(0xFFFEF2F2) : const Color(0xFFFFFBEB),
          borderRadius: BorderRadius.circular(2),
        ),
        child: Text(
          text,
          style: TextStyle(
            fontSize: 13,
            height: 1.4,
            color: error ? const Color(0xFFB91C1C) : const Color(0xFF92400E),
          ),
        ),
      );
}

class _Step extends StatelessWidget {
  const _Step({required this.title, required this.time, required this.first, this.children = const []});
  final String title;
  final String time;
  final bool first;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.only(top: 5, right: 10),
              child: Container(
                width: 8,
                height: 8,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: first ? AppColors.green : AppColors.borderDark,
                ),
              ),
            ),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: TextStyle(
                      fontSize: 13.5,
                      fontWeight: first ? FontWeight.w600 : FontWeight.w400,
                      color:
                          first ? AppColors.textPrimary : AppColors.textSecondary,
                    ),
                  ),
                  Text(time, style: _muted),
                  ...children,
                ],
              ),
            ),
          ],
        ),
      );
}

/// One parcel with the steps the carrier reported.
class ShipmentJourney extends StatefulWidget {
  const ShipmentJourney({super.key, required this.shipment});
  final Map<String, dynamic> shipment;

  @override
  State<ShipmentJourney> createState() => _ShipmentJourneyState();
}

class _ShipmentJourneyState extends State<ShipmentJourney> {
  bool _open = false;

  @override
  Widget build(BuildContext context) {
    final shipment = widget.shipment;
    final leg = shipment['leg']?.toString();
    final code = shipment['tracking_code']?.toString();
    // Carriers repeat a status; the buyer needs each step once, newest first.
    final steps = <Map>[];
    for (final event in (shipment['events'] as List? ?? const []).whereType<Map>()) {
      if (steps.isEmpty || steps.last['status'] != event['status']) {
        steps.add(event);
      }
    }
    final newest = steps.reversed.toList();
    final shown = _open ? newest : newest.take(1).toList();
    final expected = formatDateTime(shipment['expected_delivery_at']);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          '${shipmentLegLabel(leg)} · ${shipmentCarrier(shipment['provider']?.toString())}',
          style: _muted,
        ),
        if (code != null && code.isNotEmpty)
          InkWell(
            onTap: () {
              Clipboard.setData(ClipboardData(text: code));
              ScaffoldMessenger.of(context).showSnackBar(
                const SnackBar(content: Text('Đã sao chép mã vận đơn.')),
              );
            },
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(
                children: [
                  Flexible(
                    child: Text(code, overflow: TextOverflow.ellipsis, style: _muted),
                  ),
                  const SizedBox(width: 8),
                  const Text(
                    'Sao chép',
                    style: TextStyle(fontSize: 12.5, color: AppColors.blue),
                  ),
                ],
              ),
            ),
          ),
        const SizedBox(height: 8),
        if (newest.isEmpty)
          Text(
            shipmentStatusLabel(leg, shipment['status']?.toString()),
            style: const TextStyle(fontSize: 13.5),
          ),
        for (var i = 0; i < shown.length; i++)
          _Step(
            title: shipmentStatusLabel(leg, shown[i]['status']?.toString()),
            time: formatDateTime(shown[i]['occurred_at']),
            first: i == 0,
          ),
        if (expected.isNotEmpty &&
            !['DELIVERED', 'RETURNED', 'CANCELLED'].contains(shipment['status']))
          Text('Dự kiến giao: $expected', style: _muted),
        if (newest.length > 1)
          TextButton(
            onPressed: () => setState(() => _open = !_open),
            style: TextButton.styleFrom(padding: EdgeInsets.zero),
            child: Text(_open ? 'Thu gọn' : 'Xem hành trình'),
          ),
      ],
    );
  }
}

/// What happened to a return or refund, newest first.
class AfterSaleHistory extends ConsumerStatefulWidget {
  const AfterSaleHistory({super.key, required this.orderId});
  final String orderId;

  @override
  ConsumerState<AfterSaleHistory> createState() => _AfterSaleHistoryState();
}

class _AfterSaleHistoryState extends ConsumerState<AfterSaleHistory> {
  final _events = <Map<String, dynamic>>[];
  String? _cursor, _error;
  bool _open = false, _busy = false, _loaded = false;

  Future<void> _load() async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final page = await ref
          .read(apiProvider)
          .listAfterSaleHistory(widget.orderId, cursor: _cursor);
      if (!mounted) return;
      _events.addAll((page['items'] as List? ?? const [])
          .whereType<Map>()
          .map((event) => Map<String, dynamic>.from(event)));
      _cursor = page['next_cursor']?.toString();
      _loaded = true;
    } catch (e) {
      _error = apiFriendlyMessage(e);
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final rows = [
      for (final event in _events)
        if (afterSaleEventLabel(event) case final String label) (label, event),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        InkWell(
          onTap: () {
            setState(() => _open = !_open);
            if (_open && !_loaded) _load();
          },
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 10),
            child: Row(
              children: [
                const Expanded(
                  child: Text(
                    'Lịch sử xử lý',
                    style: TextStyle(fontSize: 14),
                  ),
                ),
                Icon(
                  _open ? Icons.expand_less : Icons.expand_more,
                  size: 20,
                  color: AppColors.textMuted,
                ),
              ],
            ),
          ),
        ),
        if (_open) ...[
          for (var i = 0; i < rows.length; i++)
            _Step(
              title: rows[i].$1,
              time: formatDateTime(rows[i].$2['occurred_at']),
              first: i == 0,
              children: [
                if (afterSaleEventNote(rows[i].$2) case final String note)
                  Text(note, style: const TextStyle(fontSize: 13)),
                if (rows[i].$2['fault_party'] case final String fault)
                  Text(
                    fault == 'DISPUTED'
                        ? 'Đang chờ Admin kết luận'
                        : fault == 'STORE'
                            ? 'Kết luận lỗi Shop'
                            : 'Kết luận khách đổi ý hoặc chọn sai',
                    style: _muted,
                  ),
                if (rows[i].$2['amount_vnd'] case final num amount)
                  Text(
                    'Khoản hoàn: ${formatVnd(amount)}',
                    style: const TextStyle(fontSize: 13),
                  ),
              ],
            ),
          if (_loaded && rows.isEmpty && _cursor == null)
            const Text('Chưa có cập nhật.', style: _muted),
          if (_error != null) NoticeBox(_error!, error: true),
          if (_busy)
            const Padding(
              padding: EdgeInsets.all(8),
              child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
            )
          else if (_error != null || _cursor != null)
            TextButton(
              onPressed: _load,
              child: Text(_error != null ? 'Thử lại' : 'Xem thêm'),
            ),
        ],
      ],
    );
  }
}

/// A photo the buyer sent with a return. It is private, so it is read with the session.
class ReturnEvidenceImage extends ConsumerStatefulWidget {
  const ReturnEvidenceImage({super.key, required this.returnId, required this.evidenceId});
  final String returnId;
  final String evidenceId;

  @override
  ConsumerState<ReturnEvidenceImage> createState() =>
      _ReturnEvidenceImageState();
}

class _ReturnEvidenceImageState extends ConsumerState<ReturnEvidenceImage> {
  late final Future<Uint8List> _bytes = ref
      .read(apiProvider)
      .getReturnEvidence(widget.returnId, widget.evidenceId);

  @override
  Widget build(BuildContext context) => FutureBuilder<Uint8List>(
        future: _bytes,
        builder: (context, snapshot) => ClipRRect(
          borderRadius: BorderRadius.circular(2),
          child: snapshot.hasData
              ? InkWell(
                  onTap: () => showDialog<void>(
                    context: context,
                    builder: (_) => Dialog(
                      child: InteractiveViewer(
                        child: Image.memory(snapshot.data!),
                      ),
                    ),
                  ),
                  child: Image.memory(
                    snapshot.data!,
                    width: 64,
                    height: 64,
                    fit: BoxFit.cover,
                  ),
                )
              : Container(
                  width: 64,
                  height: 64,
                  color: AppColors.background,
                  child: Icon(
                    snapshot.hasError
                        ? Icons.broken_image_outlined
                        : Icons.image_outlined,
                    color: AppColors.textMuted,
                  ),
                ),
        ),
      );
}

/// Asks why, then cancels at once or sends the Shop a request, depending on how far the order is.
/// Returns the new order, or null when nothing changed.
Future<Map<String, dynamic>?> showCancelOrderSheet(
  BuildContext context,
  WidgetRef ref,
  Map<String, dynamic> order,
) {
  return showModalBottomSheet<Map<String, dynamic>>(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.white,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(4)),
    ),
    builder: (_) => _CancelSheet(order: order),
  );
}

class _CancelSheet extends ConsumerStatefulWidget {
  const _CancelSheet({required this.order});
  final Map<String, dynamic> order;

  @override
  ConsumerState<_CancelSheet> createState() => _CancelSheetState();
}

class _CancelSheetState extends ConsumerState<_CancelSheet> {
  static const _other = 'Lý do khác';
  final _text = TextEditingController();
  String? _choice, _error;
  bool _busy = false;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final reason = _choice == _other ? _text.text.trim() : _choice ?? '';
    if (reason.isEmpty) {
      setState(() => _error =
          _choice == null ? 'Chọn lý do hủy.' : 'Nhập lý do hủy.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final order = widget.order;
    final id = order['id'].toString();
    final version = (order['version'] as num?)?.toInt() ?? 1;
    final client = ref.read(apiProvider);
    try {
      final result = canCancelOrder(order)
          ? await client.cancelOwnOrder(
              id,
              expectedVersion: version,
              reason: reason,
            )
          : await client.requestOrderCancellation(
              id,
              expectedVersion: version,
              reason: reason,
            );
      if (mounted) Navigator.pop(context, result);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = apiErrorCode(e) == 'VERSION_CONFLICT'
              ? 'Đơn vừa thay đổi. Đóng và tải lại đơn trước khi hủy.'
              : apiFriendlyMessage(e);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final order = widget.order;
    final direct = canCancelOrder(order);
    final payable =
        ((order['amounts'] as Map?)?['payable_vnd'] as num?)?.toInt() ?? 0;
    final money = payable > 0 && order['payment_status'] == 'SUCCEEDED'
        ? 'Hoàn ${formatVnd(payable)} vào ví PBL6. '
        : order['payment_status'] == 'UNKNOWN'
            ? 'Đang đối soát khoản thu. '
            : 'Chưa thu tiền, không phát sinh hoàn tiền. ';
    return Padding(
      padding: EdgeInsets.fromLTRB(
        12,
        16,
        12,
        12 + MediaQuery.viewInsetsOf(context).bottom,
      ),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              direct ? 'Lý do hủy đơn' : 'Yêu cầu hủy đơn',
              style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 10),
            NoticeBox(
              '${direct ? '' : 'Shop có 24 giờ để phản hồi. Nếu hãng đã lấy hàng, đơn sẽ tiếp tục được giao. '}'
              '$money'
              'Voucher được trả lại khi mọi đơn dùng chung voucher đều hủy.',
            ),
            RadioGroup<String>(
              groupValue: _choice,
              onChanged: (value) {
                if (!_busy) setState(() => _choice = value);
              },
              child: Column(
                children: [
                  for (final reason in [...cancelReasons, _other])
                    RadioListTile<String>(
                      value: reason,
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      activeColor: AppColors.primary,
                      title: Text(reason, style: const TextStyle(fontSize: 14)),
                    ),
                ],
              ),
            ),
            if (_choice == _other)
              TextField(
                controller: _text,
                maxLength: 200,
                enabled: !_busy,
                decoration: const InputDecoration(hintText: 'Nhập lý do hủy'),
              ),
            if (_error != null) NoticeBox(_error!, error: true),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: _busy ? null : () => Navigator.pop(context),
                    child: const Text('Không hủy'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: FilledButton(
                    onPressed: _busy ? null : _submit,
                    child: Text(
                      _busy
                          ? 'Đang gửi…'
                          : direct
                              ? 'Hủy đơn hàng'
                              : 'Gửi yêu cầu hủy',
                    ),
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
