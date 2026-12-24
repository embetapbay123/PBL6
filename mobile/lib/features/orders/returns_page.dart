import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/app_theme.dart';
import '../../core/chat_media_utils.dart';
import '../../core/labels.dart';
import '../../main.dart';
import 'order_detail_page.dart';
import 'order_widgets.dart';

/// Customer Returns & Exchanges lifecycle page matching Web `ReturnsPage.tsx`
/// (`/me/returns`, `ReturnRequestView`, `ReturnActions`).
class ReturnsPage extends ConsumerStatefulWidget {
  const ReturnsPage({super.key, this.initialOrderId});

  final String? initialOrderId;

  @override
  ConsumerState<ReturnsPage> createState() => _ReturnsPageState();
}

class _ReturnsPageState extends ConsumerState<ReturnsPage> {
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _items = [];
  String _selectedFilter = 'ALL';
  String? _busyId;
  int _total = 0, _page = 1;
  // Parcels of the orders that have a return, by order.
  final Map<String, List<Map<String, dynamic>>> _shipments = {};

  static const _filters = [
    ('ALL', 'Tất cả'),
    ('REQUESTED', 'Chờ duyệt'),
    ('ACTIVE', 'Đang xử lý'),
    ('COMPLETED', 'Hoàn tất'),
    ('REJECTED', 'Từ chối'),
  ];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load({bool more = false}) async {
    if (!more) {
      setState(() {
        _loading = _items.isEmpty;
        _error = null;
      });
    }
    try {
      final client = ref.read(apiProvider);
      final page = more ? _page + 1 : 1;
      final res = await client.listOwnReturnRequests(
        page: page,
        size: 20,
        orderId: widget.initialOrderId,
      );
      final rows = (res['items'] as List? ?? const [])
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
      if (!mounted) return;
      setState(() {
        _items = more ? [..._items, ...rows] : rows;
        _page = page;
        _total = (res['total'] as num?)?.toInt() ?? _items.length;
        _loading = false;
      });
      await Future.wait([
        for (final row in rows)
          if (['GHN', 'PLATFORM'].contains(row['shipping_mode']) &&
              ['APPROVED', 'RECEIVED', 'EXCHANGE_SENT'].contains(row['status']))
            client
                .getOwnShipping(row['order_id'].toString())
                .then((items) => _shipments[row['order_id'].toString()] = items)
                .catchError((Object _) => <Map<String, dynamic>>[]),
      ]);
      if (mounted) setState(() {});
    } catch (e) {
      if (!mounted) return;
      if (more) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(apiFriendlyMessage(e))));
        return;
      }
      setState(() {
        _error = apiFriendlyMessage(e);
        _loading = false;
      });
    }
  }

  /// Runs one change on a request, then reads it again whatever the result.
  Future<bool> _run(
    Map<String, dynamic> req,
    String done,
    Future<Object?> Function(String id, int version) call,
  ) async {
    final id = req['id'].toString();
    setState(() => _busyId = id);
    final messenger = ScaffoldMessenger.of(context);
    var ok = false;
    try {
      await call(id, (req['version'] as num?)?.toInt() ?? 1);
      ok = true;
      messenger.showSnackBar(SnackBar(content: Text(done)));
    } catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(apiFriendlyMessage(e))));
    }
    if (mounted) await _load();
    if (mounted) setState(() => _busyId = null);
    return ok;
  }

  List<Map<String, dynamic>> get _filteredItems {
    if (_selectedFilter == 'ALL') return _items;
    return _items.where((r) {
      final st = r['status']?.toString().toUpperCase() ?? '';
      if (_selectedFilter == 'ACTIVE') {
        return st == 'APPROVED' || st == 'RECEIVED' || st == 'EXCHANGE_SENT';
      }
      return st == _selectedFilter;
    }).toList();
  }

  static Color _statusBg(String status) {
    switch (status.toUpperCase()) {
      case 'COMPLETED':
        return const Color(0xFFECFDF5);
      case 'REJECTED':
        return const Color(0xFFFEF2F2);
      case 'APPROVED':
      case 'EXCHANGE_SENT':
        return const Color(0xFFEFF6FF);
      default:
        return const Color(0xFFFFFBEB);
    }
  }

  static Color _statusFg(String status) {
    switch (status.toUpperCase()) {
      case 'COMPLETED':
        return const Color(0xFF047857);
      case 'REJECTED':
        return const Color(0xFFB91C1C);
      case 'APPROVED':
      case 'EXCHANGE_SENT':
        return const Color(0xFF1D4ED8);
      default:
        return const Color(0xFFB45309);
    }
  }

  Future<void> _confirmExchange(Map<String, dynamic> req) => _run(
        req,
        'Đã xác nhận nhận hàng đổi.',
        (id, version) => ref
            .read(apiProvider)
            .confirmExchangeReceived(returnId: id, expectedVersion: version),
      );

  Future<void> _respondConversion(Map<String, dynamic> req, String action) =>
      _run(
        req,
        'Đã gửi phản hồi.',
        (id, version) => ref.read(apiProvider).respondReturnResolution(
              returnId: id,
              action: action,
              note: action == 'ACCEPT_REFUND'
                  ? 'Đồng ý chuyển sang hoàn tiền.'
                  : 'Không đồng ý hoàn tiền, giữ nguyên đổi hàng.',
              expectedVersion: version,
            ),
      );

  Future<void> _bookPickup(Map<String, dynamic> req) => _run(
        req,
        'Đã đặt lấy hàng trả. Đóng gói sẵn hàng tại địa chỉ nhận đơn.',
        (id, version) => ref
            .read(apiProvider)
            .requestReturnPickup(returnId: id, expectedVersion: version),
      );

  Future<void> _openShippingDialog(Map<String, dynamic> req) async {
    final carrierCtrl = TextEditingController();
    final trackingCtrl = TextEditingController();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Cập nhật vận đơn trả hàng'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: carrierCtrl,
              decoration: const InputDecoration(
                labelText: 'Đơn vị vận chuyển',
                hintText: 'VD: GHN, GHTK, Viettel Post',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: trackingCtrl,
              decoration: const InputDecoration(
                labelText: 'Mã vận đơn',
                hintText: 'Nhập mã vận đơn gửi trả',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Hủy'),
          ),
          FilledButton(
            onPressed: () {
              if (carrierCtrl.text.trim().isEmpty ||
                  trackingCtrl.text.trim().isEmpty) {
                return;
              }
              Navigator.pop(ctx, true);
            },
            child: const Text('Lưu vận đơn'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    final operation = generateUuidV4();
    await _run(
      req,
      'Đã lưu vận đơn gửi trả.',
      (id, version) => ref.read(apiProvider).registerReturnShipping(
            returnId: id,
            carrierName: carrierCtrl.text.trim(),
            trackingCode: trackingCtrl.text.trim(),
            expectedVersion: version,
            operationId: operation,
          ),
    );
  }

  /// Withdraws a request, or asks the Admin to look at it. Both need the buyer's words.
  Future<void> _openNoteDialog(Map<String, dynamic> req, String action) async {
    final withdraw = action == 'WITHDRAW';
    final note = TextEditingController();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(withdraw ? 'Rút yêu cầu' : 'Yêu cầu Admin xem xét'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(withdraw
                ? 'Shop sẽ không xử lý yêu cầu này nữa.'
                : 'Yêu cầu tạm dừng trong lúc Admin xem xét.'),
            const SizedBox(height: 10),
            TextField(
              controller: note,
              maxLines: 3,
              maxLength: 2000,
              decoration: InputDecoration(
                labelText: withdraw ? 'Lý do rút yêu cầu' : 'Nội dung khiếu nại',
                border: const OutlineInputBorder(),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Đóng'),
          ),
          FilledButton(
            onPressed: () {
              if (note.text.trim().isNotEmpty) Navigator.pop(ctx, true);
            },
            child: Text(withdraw ? 'Rút yêu cầu' : 'Gửi khiếu nại'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    await _run(
      req,
      withdraw ? 'Đã rút yêu cầu.' : 'Đã gửi khiếu nại tới Admin.',
      (id, version) => ref.read(apiProvider).respondReturnResolution(
            returnId: id,
            action: action,
            note: note.text.trim(),
            expectedVersion: version,
          ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final list = _filteredItems;
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text('Trả hàng/Hoàn tiền'),
        backgroundColor: Colors.white,
        foregroundColor: AppColors.textPrimary,
        elevation: 0,
      ),
      body: Column(
        children: [
          Container(
            color: Colors.white,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: _filters.map((f) {
                  final selected = _selectedFilter == f.$1;
                  return Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(
                      label: Text(f.$2),
                      selected: selected,
                      selectedColor: const Color(0xFFFFF0EE),
                      labelStyle: TextStyle(
                        color: selected ? AppColors.primary : AppColors.textPrimary,
                        fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                        fontSize: 12.5,
                      ),
                      onSelected: (_) => setState(() => _selectedFilter = f.$1),
                    ),
                  );
                }).toList(),
              ),
            ),
          ),
          Expanded(
            child: _loading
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
                    : list.isEmpty
                        ? RefreshIndicator(
                            onRefresh: _load,
                            child: ListView(
                              children: const [
                                SizedBox(height: 120),
                                Icon(
                                  Icons.assignment_return_outlined,
                                  size: 56,
                                  color: Colors.grey,
                                ),
                                SizedBox(height: 12),
                                Center(
                                  child: Text(
                                    'Chưa có yêu cầu đổi trả nào',
                                    style: TextStyle(
                                      fontSize: 15,
                                      fontWeight: FontWeight.w600,
                                      color: Colors.grey,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          )
                        : RefreshIndicator(
                            onRefresh: _load,
                            child: ListView.builder(
                              padding: const EdgeInsets.all(14),
                              itemCount:
                                  list.length + (_items.length < _total ? 1 : 0),
                              itemBuilder: (context, index) => index < list.length
                                  ? _buildCard(list[index])
                                  : TextButton(
                                      onPressed: () => _load(more: true),
                                      child: const Text('Xem yêu cầu cũ hơn'),
                                    ),
                            ),
                          ),
          ),
        ],
      ),
    );
  }

  Widget _buildCard(Map<String, dynamic> req) {
    final id = req['id']?.toString() ?? '';
    final orderId = req['order_id']?.toString() ?? '';
    final shortOrder =
        orderId.length > 8 ? orderId.substring(orderId.length - 8).toUpperCase() : orderId;
    final type = req['type']?.toString().toUpperCase() ?? 'REFUND';
    final isExchange = type == 'EXCHANGE';
    final status = req['status']?.toString().toUpperCase() ?? 'REQUESTED';
    final reason = req['reason']?.toString() ?? '';
    final decisionNote = req['decision_note']?.toString();
    final conversionStatus = req['conversion_status']?.toString().toUpperCase();
    final conversionNote = req['conversion_note']?.toString();
    final amountVnd = ((req['expected_refund_vnd'] ?? req['amount_vnd']) as num?)
            ?.toInt() ??
        0;
    final refunded = (req['refunded_vnd'] as num?)?.toInt() ?? 0;
    final refundStatus = req['refund_status']?.toString();
    final managed = ['GHN', 'PLATFORM'].contains(req['shipping_mode']);
    final parcels = (_shipments[orderId] ?? const [])
        .where((parcel) => parcel['return_request_id']?.toString() == id)
        .toList();
    final sentBack = parcels.any((parcel) =>
        parcel['leg'] == 'CUSTOMER_RETURN' &&
        !['CANCELLED', 'RETURNED'].contains(parcel['status']));
    final exchangeDelivered = !managed ||
        parcels.any((parcel) =>
            parcel['leg'] == 'EXCHANGE_OUTBOUND' &&
            parcel['status'] == 'DELIVERED');
    final evidence = (req['evidence'] as List? ?? const []).whereType<Map>();
    final disputed = req['fault_party'] == 'DISPUTED';
    final withdrawn = decisionNote == 'Khách đã rút yêu cầu.';
    final items = (req['items'] as List?) ?? [];
    final busy = _busyId == id;

    final policy = req['return_policy_snapshot'] as Map?;
    final returnAddress = policy?['return_address'] as Map?;
    final feePayer = req['fee_payer']?.toString().toUpperCase();
    final faultParty = req['fault_party']?.toString().toUpperCase();
    final feeText = faultParty == 'DISPUTED'
        ? 'Đang xem xét bên chịu phí gửi trả.'
        : feePayer == 'STORE'
            ? 'Cửa hàng chịu phí gửi trả.'
            : feePayer == 'CUSTOMER'
                ? 'Bạn chịu phí gửi trả.'
                : null;

    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(14),
      decoration: AppDecorations.card(radius: 4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: isExchange ? const Color(0xFFF3E8FF) : const Color(0xFFFFF0EE),
                  borderRadius: BorderRadius.circular(4),
                ),
                child: Text(
                  isExchange ? 'Đổi hàng' : 'Trả hàng',
                  style: TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w700,
                    color: isExchange ? const Color(0xFF6D28D9) : AppColors.primary,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Text(
                'Đơn #$shortOrder',
                style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13.5),
              ),
              const Spacer(),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: _statusBg(status),
                  borderRadius: BorderRadius.circular(4),
                ),
                child: Text(
                  withdrawn ? 'Đã rút yêu cầu' : returnStatusLabel(status),
                  style: TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w700,
                    color: _statusFg(status),
                  ),
                ),
              ),
            ],
          ),
          if (items.isNotEmpty) ...[
            const Divider(height: 18),
            ...items.take(3).map((it) {
              final m = it is Map ? it : <String, dynamic>{};
              final snap = m['product_snapshot'] is Map
                  ? (m['product_snapshot'] as Map)
                  : null;
              final title = snap?['title']?.toString() ??
                  m['title']?.toString() ??
                  'Sản phẩm';
              final qty = (m['quantity'] as num?)?.toInt() ?? 1;
              return Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(
                      child: Text(
                        title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 13),
                      ),
                    ),
                    Text(
                      'x$qty',
                      style: TextStyle(fontSize: 12.5, color: Colors.grey.shade700),
                    ),
                  ],
                ),
              );
            }),
          ],
          const Divider(height: 16),
          Text(
            'Lý do: ${returnReasons[req['reason_code']] ?? 'Khác'}. $reason',
            style: const TextStyle(fontSize: 12.5, color: AppColors.textPrimary),
          ),
          if (decisionNote != null && decisionNote.trim().isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(
              withdrawn ? decisionNote : 'Shop trả lời: $decisionNote',
              style: TextStyle(fontSize: 12, color: Colors.grey.shade700),
            ),
          ],
          if (feeText != null) ...[
            const SizedBox(height: 4),
            Text(
              feeText,
              style: const TextStyle(fontSize: 12, color: Color(0xFF1D4ED8)),
            ),
          ],
          if (evidence.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Wrap(
                spacing: 8,
                children: [
                  for (final photo in evidence)
                    ReturnEvidenceImage(
                      key: ValueKey(photo['id']),
                      returnId: id,
                      evidenceId: photo['id'].toString(),
                    ),
                ],
              ),
            ),
          if (returnAddress != null && !managed && status == 'APPROVED') ...[
            const SizedBox(height: 6),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: const Color(0xFFF8FAFC),
                borderRadius: BorderRadius.circular(4),
                border: Border.all(color: const Color(0xFFE2E8F0)),
              ),
              child: Text(
                'Gửi trả về: ${returnAddress['recipient_name'] ?? ''}, ${returnAddress['phone'] ?? ''}, ${addressLine(returnAddress)}',
                style: const TextStyle(fontSize: 11.5, color: Color(0xFF334155)),
              ),
            ),
          ],
          if (conversionStatus == 'PROPOSED') ...[
            const SizedBox(height: 8),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFFFFFBEB),
                borderRadius: BorderRadius.circular(4),
                border: Border.all(color: const Color(0xFFFDE68A)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Cửa hàng đề xuất chuyển sang hoàn tiền',
                    style: TextStyle(
                      fontWeight: FontWeight.w700,
                      fontSize: 12.5,
                      color: Color(0xFF92400E),
                    ),
                  ),
                  if (conversionNote != null && conversionNote.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(conversionNote, style: const TextStyle(fontSize: 12)),
                  ],
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: FilledButton(
                          onPressed: busy
                              ? null
                              : () => _respondConversion(req, 'ACCEPT_REFUND'),
                          style: FilledButton.styleFrom(
                            backgroundColor: const Color(0xFF059669),
                            padding: const EdgeInsets.symmetric(vertical: 8),
                          ),
                          child: const Text('Đồng ý hoàn tiền', style: TextStyle(fontSize: 12)),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: OutlinedButton(
                          onPressed: busy
                              ? null
                              : () => _respondConversion(req, 'DECLINE_REFUND'),
                          child: const Text('Giữ đổi hàng', style: TextStyle(fontSize: 12)),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
          const SizedBox(height: 10),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                isExchange
                    ? 'Giá trị: ${formatVnd(amountVnd)}'
                    : refunded > 0
                        ? 'Đã hoàn: ${formatVnd(refunded)}'
                        : withdrawn || status == 'REJECTED'
                            ? ''
                            : 'Hoàn dự kiến: ${formatVnd(amountVnd)}',
                style: const TextStyle(
                  fontWeight: FontWeight.w700,
                  fontSize: 13.5,
                  color: AppColors.primary,
                ),
              ),
              TextButton(
                onPressed: orderId.isEmpty
                    ? null
                    : () => Navigator.push(
                          context,
                          MaterialPageRoute(
                            builder: (_) => OrderDetailPage(orderId: orderId),
                          ),
                        ),
                child: const Text('Xem đơn hàng'),
              ),
            ],
          ),
          if (refundStatus != null)
            Text(
              'Lệnh hoàn tiền: ${refundStatusLabel(refundStatus)}',
              style: const TextStyle(fontSize: 13),
            ),
          for (final parcel in parcels)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: ShipmentJourney(
                key: ValueKey(parcel['id']),
                shipment: parcel,
              ),
            ),
          if (status == 'APPROVED' &&
              req['shipping_mode'] == 'PLATFORM' &&
              !sentBack)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: NoticeBox(disputed
                  ? 'Chờ Admin chốt bên chịu phí, sau đó mới đặt được lịch lấy hàng.'
                  : 'Chưa có lịch lấy hàng trả. Đóng gói hàng rồi đặt lấy tại địa chỉ nhận đơn.'),
            ),
          const SizedBox(height: 6),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              if (status == 'APPROVED' && !sentBack && !disputed)
                if (req['shipping_mode'] == 'PLATFORM')
                  FilledButton(
                    onPressed: busy ? null : () => _bookPickup(req),
                    child: const Text('Đặt lấy hàng trả'),
                  )
                else
                  FilledButton(
                    onPressed: busy ? null : () => _openShippingDialog(req),
                    child: const Text('Nhập vận đơn gửi trả'),
                  ),
              if (isExchange &&
                  status == 'EXCHANGE_SENT' &&
                  exchangeDelivered &&
                  req['exchange_returned'] != true)
                FilledButton(
                  onPressed: busy ? null : () => _confirmExchange(req),
                  child: const Text('Đã nhận hàng đổi'),
                ),
              if (status == 'REQUESTED' && !disputed)
                OutlinedButton(
                  onPressed: busy ? null : () => _openNoteDialog(req, 'WITHDRAW'),
                  child: const Text('Rút yêu cầu'),
                ),
              if (['REJECTED', 'APPROVED', 'RECEIVED'].contains(status) &&
                  !disputed &&
                  !withdrawn &&
                  req['admin_ruled'] != true &&
                  !['PENDING', 'APPLIED'].contains(req['exchange_status']))
                OutlinedButton(
                  onPressed: busy ? null : () => _openNoteDialog(req, 'DISPUTE'),
                  child: const Text('Khiếu nại'),
                ),
            ],
          ),
          AfterSaleHistory(key: ValueKey('history-$id'), orderId: orderId),
        ],
      ),
    );
  }
}
