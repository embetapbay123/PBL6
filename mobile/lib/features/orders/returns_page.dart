import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/app_theme.dart';
import '../../main.dart';
import 'order_detail_page.dart';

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

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final client = ref.read(apiProvider);
      final res = await client.listOwnReturnRequests(
        page: 1,
        size: 50,
        orderId: widget.initialOrderId,
      );
      final raw = (res['items'] as List?) ?? [];
      if (!mounted) return;
      setState(() {
        _items = raw.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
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

  static String _statusLabel(String status) {
    switch (status.toUpperCase()) {
      case 'REQUESTED':
        return 'Chờ xét duyệt';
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

  static String _formatPrice(int vnd) {
    final s = vnd.toString();
    final buf = StringBuffer();
    for (int i = 0; i < s.length; i++) {
      if (i > 0 && (s.length - i) % 3 == 0) buf.write('.');
      buf.write(s[i]);
    }
    return '${buf.toString()} đ';
  }

  Future<void> _confirmExchange(Map<String, dynamic> req) async {
    final id = req['id']?.toString() ?? '';
    final version = (req['version'] as num?)?.toInt() ?? 1;
    setState(() => _busyId = id);
    try {
      await ref.read(apiProvider).confirmExchangeReceived(
            returnId: id,
            expectedVersion: version,
          );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Đã xác nhận nhận được hàng đổi!'),
          backgroundColor: Color(0xFF059669),
        ),
      );
      await _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(errorMessage(e))),
      );
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  Future<void> _respondConversion(
    Map<String, dynamic> req,
    String action,
  ) async {
    final id = req['id']?.toString() ?? '';
    final version = (req['version'] as num?)?.toInt() ?? 1;
    final defaultNote = action == 'ACCEPT_REFUND'
        ? 'Đồng ý chuyển sang hoàn tiền.'
        : 'Không đồng ý hoàn tiền, giữ nguyên đổi hàng.';
    setState(() => _busyId = id);
    try {
      await ref.read(apiProvider).respondReturnResolution(
            returnId: id,
            action: action,
            note: defaultNote,
            expectedVersion: version,
          );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Đã gửi phản hồi thành công.')),
      );
      await _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(errorMessage(e))),
      );
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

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

    final id = req['id']?.toString() ?? '';
    final version = (req['version'] as num?)?.toInt() ?? 1;
    setState(() => _busyId = id);
    try {
      await ref.read(apiProvider).registerReturnShipping(
            returnId: id,
            carrierName: carrierCtrl.text.trim(),
            trackingCode: trackingCtrl.text.trim(),
            expectedVersion: version,
          );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Đã ghi nhận vận đơn gửi trả hàng.')),
      );
      await _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(errorMessage(e))),
      );
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  Future<void> _openDisputeDialog(Map<String, dynamic> req) async {
    final noteCtrl = TextEditingController();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Khiếu nại với Admin'),
        content: TextField(
          controller: noteCtrl,
          maxLines: 3,
          decoration: const InputDecoration(
            labelText: 'Lý do khiếu nại',
            hintText: 'Mô tả vấn đề để quản trị viên xem xét...',
            border: OutlineInputBorder(),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Đóng'),
          ),
          FilledButton(
            onPressed: () {
              if (noteCtrl.text.trim().isEmpty) return;
              Navigator.pop(ctx, true);
            },
            child: const Text('Gửi khiếu nại'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    final id = req['id']?.toString() ?? '';
    final version = (req['version'] as num?)?.toInt() ?? 1;
    setState(() => _busyId = id);
    try {
      await ref.read(apiProvider).respondReturnResolution(
            returnId: id,
            action: 'DISPUTE',
            note: noteCtrl.text.trim(),
            expectedVersion: version,
          );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Đã gửi yêu cầu xem xét đến Admin.')),
      );
      await _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(errorMessage(e))),
      );
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final list = _filteredItems;
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text('Đổi trả & Hoàn tiền'),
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
                              itemCount: list.length,
                              itemBuilder: (context, index) => _buildCard(list[index]),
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
    final amountVnd = (req['amount_vnd'] as num?)?.toInt() ?? 0;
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
      decoration: AppDecorations.card(radius: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: isExchange ? const Color(0xFFF3E8FF) : const Color(0xFFFFF0EE),
                  borderRadius: BorderRadius.circular(6),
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
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Text(
                  _statusLabel(status),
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
            'Lý do: $reason',
            style: const TextStyle(fontSize: 12.5, color: AppColors.textPrimary),
          ),
          if (decisionNote != null && decisionNote.trim().isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(
              'Phản hồi shop: $decisionNote',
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
          if (returnAddress != null && status == 'APPROVED') ...[
            const SizedBox(height: 6),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: const Color(0xFFF8FAFC),
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: const Color(0xFFE2E8F0)),
              ),
              child: Text(
                'Địa chỉ gửi trả: ${returnAddress['recipient_name'] ?? ''} (${returnAddress['phone'] ?? ''}) - ${returnAddress['line1'] ?? ''}, ${returnAddress['ward'] ?? ''}, ${returnAddress['district'] ?? ''}, ${returnAddress['city'] ?? ''}',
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
                borderRadius: BorderRadius.circular(8),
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
                isExchange ? 'Giá trị: ${_formatPrice(amountVnd)}' : 'Hoàn dự kiến: ${_formatPrice(amountVnd)}',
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
          if (status == 'APPROVED' ||
              (isExchange && status == 'EXCHANGE_SENT') ||
              status == 'RECEIVED') ...[
            const SizedBox(height: 6),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                if (status == 'APPROVED')
                  OutlinedButton.icon(
                    onPressed: busy ? null : () => _openShippingDialog(req),
                    icon: const Icon(Icons.local_shipping_outlined, size: 16),
                    label: const Text('Gửi vận đơn trả', style: TextStyle(fontSize: 12)),
                  ),
                if (isExchange && status == 'EXCHANGE_SENT')
                  FilledButton.icon(
                    onPressed: busy ? null : () => _confirmExchange(req),
                    icon: const Icon(Icons.check_circle_outline, size: 16),
                    label: const Text('Đã nhận hàng đổi', style: TextStyle(fontSize: 12)),
                  ),
                if (status == 'APPROVED' || status == 'RECEIVED')
                  TextButton(
                    onPressed: busy ? null : () => _openDisputeDialog(req),
                    child: const Text(
                      'Khiếu nại',
                      style: TextStyle(fontSize: 12, color: Color(0xFFB91C1C)),
                    ),
                  ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}
