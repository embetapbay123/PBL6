import 'dart:convert';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import '../../core/app_theme.dart';
import '../../core/labels.dart';
import '../../main.dart';
import '../notifications/notifications_page.dart';
import 'order_list_page.dart';
import 'order_widgets.dart';
import 'returns_page.dart';

/// Asks for a return or an exchange of all or part of a delivered order.
class OrderRefundPage extends ConsumerStatefulWidget {
  const OrderRefundPage({super.key, required this.order});
  final Map<String, dynamic> order;

  @override
  ConsumerState<OrderRefundPage> createState() => _OrderRefundPageState();
}

class _OrderRefundPageState extends ConsumerState<OrderRefundPage> {
  static const _maxPhotos = 3;
  static const _maxPhotoBytes = 1000000;

  final _reason = TextEditingController();
  final _photos = <({String type, Uint8List bytes})>[];
  late final List<Map<String, dynamic>> _items = [
    for (final item in (widget.order['items'] as List? ?? const []))
      if (item is Map && item['id'] != null) Map<String, dynamic>.from(item),
  ];
  // Everything is returned unless the buyer says otherwise.
  late final Map<String, int> _quantities = {
    for (final item in _items) item['id'].toString(): itemQuantity(item),
  };
  String _type = 'REFUND';
  String? _code, _error;
  bool _busy = false;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  bool get _whole => _items.every(
        (item) => _quantities[item['id'].toString()] == itemQuantity(item),
      );

  Future<void> _addPhotos() async {
    setState(() => _error = null);
    try {
      final picked = await ImagePicker().pickMultiImage(
        maxWidth: 1600,
        maxHeight: 1600,
        imageQuality: 75,
      );
      var tooMany = false, tooBig = false, wrongType = false;
      for (final file in picked) {
        final bytes = await file.readAsBytes();
        final type = _imageType(bytes);
        if (type == null) {
          wrongType = true;
        } else if (bytes.length > _maxPhotoBytes) {
          tooBig = true;
        } else if (_photos.length >= _maxPhotos) {
          tooMany = true;
        } else {
          _photos.add((type: type, bytes: bytes));
        }
      }
      if (!mounted) return;
      setState(() => _error = tooMany
          ? 'Gửi tối đa $_maxPhotos ảnh.'
          : tooBig
              ? 'Có ảnh lớn hơn 1 MB chưa được thêm. Chọn ảnh khác.'
              : wrongType
                  ? 'Chỉ nhận ảnh JPG, PNG hoặc WebP.'
                  : null);
    } catch (_) {
      if (mounted) {
        setState(() =>
            _error = 'Không mở được thư viện ảnh. Kiểm tra quyền của ứng dụng.');
      }
    }
  }

  static String? _imageType(Uint8List bytes) {
    if (bytes.length < 12) return null;
    if (bytes[0] == 0xFF && bytes[1] == 0xD8) return 'image/jpeg';
    if (bytes[0] == 0x89 && bytes[1] == 0x50) return 'image/png';
    if (bytes[0] == 0x52 && bytes[8] == 0x57) return 'image/webp';
    return null;
  }

  Future<void> _submit() async {
    final lines = [
      for (final entry in _quantities.entries)
        if (entry.value > 0)
          {'order_item_id': entry.key, 'quantity': entry.value},
    ];
    final problem = lines.isEmpty
        ? 'Chọn ít nhất một sản phẩm.'
        : _code == null
            ? 'Chọn lý do.'
            : _reason.text.trim().isEmpty
                ? 'Mô tả vấn đề của sản phẩm.'
                : null;
    if (problem != null) {
      setState(() => _error = problem);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final orderId = widget.order['id'].toString();
    try {
      await ref.read(apiProvider).createReturnRequest(
            orderId: orderId,
            type: _type,
            reason: _reason.text.trim(),
            expectedOrderVersion:
                (widget.order['version'] as num?)?.toInt() ?? 1,
            reasonCode: _code,
            lines: _whole ? null : lines,
            evidence: [
              for (final photo in _photos)
                {
                  'content_type': photo.type,
                  'data_base64': base64Encode(photo.bytes),
                },
            ],
          );
      if (!mounted) return;
      ref.invalidate(customerOrdersProvider);
      ref.invalidate(serverNotificationsProvider);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Đã gửi yêu cầu. Chờ Shop trả lời.')),
      );
      Navigator.pushReplacement(
        context,
        MaterialPageRoute(builder: (_) => ReturnsPage(initialOrderId: orderId)),
      );
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = apiErrorCode(e) == 'VERSION_CONFLICT'
            ? 'Đơn vừa thay đổi. Quay lại, tải lại đơn rồi gửi yêu cầu.'
            : apiFriendlyMessage(e);
      });
    }
  }

  Widget _item(Map<String, dynamic> item) {
    final id = item['id'].toString(), max = itemQuantity(item);
    final value = _quantities[id] ?? 0;
    void set(int next) => setState(() => _quantities[id] = next.clamp(0, max));
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 22),
          child: Checkbox(
            value: value > 0,
            semanticLabel: 'Chọn ${itemTitle(item)}',
            onChanged: _busy ? null : (on) => set(on == true ? max : 0),
          ),
        ),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              OrderItemRow(item: item),
              if (max > 1 && value > 0)
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    IconButton(
                      tooltip: 'Bớt ${itemTitle(item)}',
                      onPressed: _busy ? null : () => set(value - 1),
                      icon: const Icon(Icons.remove, size: 18),
                    ),
                    Text('$value/$max'),
                    IconButton(
                      tooltip: 'Thêm ${itemTitle(item)}',
                      onPressed: _busy || value == max ? null : () => set(value + 1),
                      icon: const Icon(Icons.add, size: 18),
                    ),
                  ],
                ),
            ],
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final refund = expectedRefund(widget.order, _quantities, _code);
    final deadline = returnDeadline(widget.order);
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(title: const Text('Trả hàng/Hoàn tiền')),
      bottomNavigationBar: SafeArea(
        child: Container(
          color: Colors.white,
          padding: const EdgeInsets.all(10),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (_error != null) NoticeBox(_error!, error: true),
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  onPressed: _busy ? null : _submit,
                  child: Text(_busy ? 'Đang gửi…' : 'Gửi yêu cầu'),
                ),
              ),
            ],
          ),
        ),
      ),
      body: ListView(
        children: [
          OrderBlock(
            title: 'Bạn muốn',
            children: [
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: 'REFUND', label: Text('Trả hàng, hoàn tiền')),
                  ButtonSegment(value: 'EXCHANGE', label: Text('Đổi hàng')),
                ],
                selected: {_type},
                showSelectedIcon: false,
                onSelectionChanged: _busy
                    ? null
                    : (value) => setState(() => _type = value.first),
              ),
              if (deadline != null)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text(
                    'Gửi yêu cầu trước ${formatDateTime(deadline.toIso8601String())}.',
                    style: const TextStyle(
                      fontSize: 13,
                      color: AppColors.textSecondary,
                    ),
                  ),
                ),
            ],
          ),
          OrderBlock(
            title: _type == 'EXCHANGE' ? 'Sản phẩm cần đổi' : 'Sản phẩm cần trả',
            children: [for (final item in _items) _item(item)],
          ),
          OrderBlock(
            title: 'Lý do',
            children: [
              RadioGroup<String>(
                groupValue: _code,
                onChanged: (value) {
                  if (!_busy) setState(() => _code = value);
                },
                child: Column(
                  children: [
                    for (final entry in returnReasons.entries)
                      RadioListTile<String>(
                        value: entry.key,
                        dense: true,
                        contentPadding: EdgeInsets.zero,
                        title: Text(
                          entry.value,
                          style: const TextStyle(fontSize: 14),
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _reason,
                enabled: !_busy,
                maxLength: 2000,
                minLines: 3,
                maxLines: 6,
                decoration: const InputDecoration(
                  hintText: 'Mô tả vấn đề của sản phẩm',
                  border: OutlineInputBorder(),
                ),
              ),
              const Text(
                'Ảnh minh chứng (tối đa $_maxPhotos, không bắt buộc)',
                style: TextStyle(fontSize: 13),
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (var i = 0; i < _photos.length; i++)
                    Stack(
                      children: [
                        Image.memory(
                          _photos[i].bytes,
                          width: 76,
                          height: 76,
                          fit: BoxFit.cover,
                        ),
                        Positioned(
                          right: 0,
                          top: 0,
                          child: InkWell(
                            onTap: _busy
                                ? null
                                : () => setState(() => _photos.removeAt(i)),
                            child: Semantics(
                              label: 'Bỏ ảnh ${i + 1}',
                              button: true,
                              child: Container(
                                color: Colors.black54,
                                padding: const EdgeInsets.all(3),
                                child: const Icon(
                                  Icons.close,
                                  size: 16,
                                  color: Colors.white,
                                ),
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  if (_photos.length < _maxPhotos)
                    InkWell(
                      onTap: _busy ? null : _addPhotos,
                      child: Container(
                        width: 76,
                        height: 76,
                        decoration: BoxDecoration(
                          border: Border.all(color: AppColors.borderDark),
                        ),
                        child: const Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Icon(Icons.photo_camera_outlined, size: 22),
                            Text('Thêm ảnh', style: TextStyle(fontSize: 12)),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
            ],
          ),
          if (_type == 'REFUND')
            OrderBlock(
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text('Số tiền hoàn dự kiến'),
                    Text(
                      refund == null ? 'Chờ Shop xác nhận' : formatVnd(refund),
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w600,
                        color: AppColors.primary,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 4),
                const Text(
                  'Hoàn vào ví PBL6 sau khi Shop nhận và kiểm hàng.',
                  style: TextStyle(fontSize: 13, color: AppColors.textSecondary),
                ),
              ],
            ),
        ],
      ),
    );
  }
}
