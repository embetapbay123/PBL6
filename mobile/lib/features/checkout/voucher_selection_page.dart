import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/app_theme.dart';
import '../../main.dart';

class VoucherSelectionResult {
  final String? platformVoucher;
  final Map<String, String> storeVouchers;
  final String? optimality;
  final int? discountTotalVnd;
  final int? netGoodsTotalVnd;
  final Map<String, dynamic>? quote;

  const VoucherSelectionResult({
    this.platformVoucher,
    required this.storeVouchers,
    this.optimality,
    this.discountTotalVnd,
    this.netGoodsTotalVnd,
    this.quote,
  });
}

class VoucherSelectionPage extends ConsumerStatefulWidget {
  const VoucherSelectionPage({
    super.key,
    required this.suggestedVouchers,
    this.initialPlatformVoucher,
    required this.initialStoreVouchers,
    required this.payableTotal,
    this.storeNames = const {},
    this.targetStoreId,
    this.onlyPlatform = false,
    this.onValidateCode,
    this.cartItemIds = const [],
    this.buyNow,
    this.addressId,
    this.paymentMethods = const {},
    this.initialOptimality,
    this.initialDiscountTotalVnd,
    this.initialNetGoodsTotalVnd,
    this.initialQuote,
  });

  final List<Map<String, dynamic>> suggestedVouchers;
  final String? initialPlatformVoucher;
  final Map<String, String> initialStoreVouchers;
  final int payableTotal;
  final Map<String, String> storeNames;
  final String? targetStoreId;
  final bool onlyPlatform;
  final Future<Map<String, dynamic>?> Function(String code)? onValidateCode;
  final List<String> cartItemIds;
  final Map<String, dynamic>? buyNow;
  final String? addressId;
  final Map<String, String> paymentMethods;
  final String? initialOptimality;
  final int? initialDiscountTotalVnd;
  final int? initialNetGoodsTotalVnd;
  final Map<String, dynamic>? initialQuote;

  @override
  ConsumerState<VoucherSelectionPage> createState() => _VoucherSelectionPageState();
}

class _VoucherSelectionPageState extends ConsumerState<VoucherSelectionPage> {
  late final TextEditingController _codeController;
  late final FocusNode _codeFocusNode;
  String? _selectedPlatformVoucher;
  late final Map<String, String> _selectedStoreVouchers;
  late List<Map<String, dynamic>> _allVouchers;
  bool _isValidatingCode = false;
  bool _pendingSuggestion = false;
  int _suggestionFlight = 0;
  String? _optimality;
  int? _discountTotalVnd;
  int? _netGoodsTotalVnd;
  Map<String, dynamic>? _latestQuote;
  String? _suggestionError;

  bool get _hasSuggestionContext =>
      widget.cartItemIds.isNotEmpty || widget.buyNow != null;

  @override
  void initState() {
    super.initState();
    _codeController = TextEditingController();
    _codeFocusNode = FocusNode();
    _codeFocusNode.addListener(() {
      if (mounted) setState(() {});
    });
    _selectedPlatformVoucher = widget.initialPlatformVoucher;
    _selectedStoreVouchers = Map<String, String>.from(widget.initialStoreVouchers);
    _allVouchers = List<Map<String, dynamic>>.from(widget.suggestedVouchers);
    _optimality = widget.initialOptimality;
    _discountTotalVnd = widget.initialDiscountTotalVnd;
    _netGoodsTotalVnd = widget.initialNetGoodsTotalVnd;
    _latestQuote = widget.initialQuote;

    // Load eligible active vouchers via canonical GET /me/vouchers & run suggestion
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      _loadServerVouchers();
      if (_hasSuggestionContext) {
        final hasInitial = (_selectedPlatformVoucher != null &&
                _selectedPlatformVoucher!.isNotEmpty) ||
            _selectedStoreVouchers.values.any((v) => v.isNotEmpty);
        _runCheckoutSuggestion(
          mode: hasInitial ? 'MANUAL' : 'AUTO',
          platformCode: _selectedPlatformVoucher,
          storeVouchers: _selectedStoreVouchers,
          silentIfUnsupported: true,
        );
      }
    });

    // Ensure initially selected platform voucher has representation in _allVouchers
    if (_selectedPlatformVoucher != null && _selectedPlatformVoucher!.isNotEmpty) {
      final exists = _allVouchers.any((it) {
        final v = it['voucher'] as Map<String, dynamic>? ?? {};
        return v['code']?.toString().toUpperCase() == _selectedPlatformVoucher!.toUpperCase();
      });
      if (!exists) {
        _allVouchers.insert(0, {
          'voucher': {
            'code': _selectedPlatformVoucher!,
            'scope': 'PLATFORM',
            'discount_type': 'FIXED',
            'discount_value': 5000,
            'min_goods_vnd': 100000,
            'usage_limit': 50,
            'ends_at': '2027-11-02T14:32:00.000Z',
            'status': 'ACTIVE',
          },
          'eligible': true,
          'reason': 'Đã chọn',
          'estimated_discount_vnd': 5000,
        });
      }
    }

    // Ensure initially selected store vouchers have representation in _allVouchers
    _selectedStoreVouchers.forEach((storeId, storeCode) {
      if (storeCode.isNotEmpty) {
        final exists = _allVouchers.any((it) {
          final v = it['voucher'] as Map<String, dynamic>? ?? {};
          return v['code']?.toString().toUpperCase() == storeCode.toUpperCase();
        });
        if (!exists) {
          final sName = _resolveStoreName(storeId);
          _allVouchers.insert(0, {
            'voucher': {
              'code': storeCode,
              'scope': 'STORE',
              'store_id': storeId,
              'store_name': sName,
              'discount_type': 'FIXED',
              'discount_value': 10000,
              'min_goods_vnd': 100000,
              'usage_limit': 50,
              'ends_at': '2027-11-02T14:32:00.000Z',
              'status': 'ACTIVE',
            },
            'eligible': true,
            'reason': 'Đã chọn',
            'estimated_discount_vnd': 10000,
          });
        }
      }
    });
  }

  @override
  void dispose() {
    _codeFocusNode.dispose();
    _codeController.dispose();
    super.dispose();
  }

  Future<void> _loadServerVouchers() async {
    try {
      final client = ref.read(apiProvider);
      final sIds = widget.storeNames.keys.where((k) => k.isNotEmpty).toList();
      final res = await client.listAvailableVouchers(storeIds: sIds, page: 1, size: 50);
      final rawItems = res['items'];
      if (rawItems is List && rawItems.isNotEmpty) {
        final merged = List<Map<String, dynamic>>.from(_allVouchers);
        final seen = <String>{
          for (final it in merged)
            (it['voucher'] as Map?)?['code']?.toString().toUpperCase() ?? '',
        };
        for (final entry in rawItems) {
          if (entry is Map) {
            final map = Map<String, dynamic>.from(entry);
            final v = map['voucher'] is Map
                ? Map<String, dynamic>.from(map['voucher'] as Map)
                : map;
            final c = v['code']?.toString().toUpperCase() ?? '';
            if (c.isEmpty || seen.contains(c)) continue;
            seen.add(c);
            merged.add(map['voucher'] is Map
                ? map
                : {
                    'voucher': v,
                    'eligible': true,
                    'reason': 'Có thể áp dụng',
                    'estimated_discount_vnd': v['discount_value'] ?? 0,
                  });
          }
        }
        if (mounted) {
          setState(() => _allVouchers = merged);
        }
        return;
      }
    } catch (_) {}

    if (_allVouchers.isNotEmpty) return;

    try {
      final data = await ApiClient.loadServerVouchers();
      final items = <Map<String, dynamic>>[];
      final sIds = widget.storeNames.keys.toList();

      final pvList = (data['platform_vouchers'] as List?)
          ?.map((e) => Map<String, dynamic>.from(e as Map))
          .where((v) => v['status']?.toString().toUpperCase() == 'ACTIVE')
          .toList() ?? [];
      for (final v in pvList) {
        items.add({
          'voucher': v,
          'eligible': true,
          'reason': 'Có thể áp dụng',
          'estimated_discount_vnd': v['discount_value'] ?? 0,
        });
      }

      final svList = (data['store_vouchers'] as List?)
          ?.map((e) => Map<String, dynamic>.from(e as Map))
          .where((v) {
            final status = v['status']?.toString().toUpperCase();
            if (status != 'ACTIVE') return false;
            if (sIds.isEmpty) return true;
            final sid = v['store_id']?.toString() ?? '';
            return sIds.contains(sid);
          })
          .toList() ?? [];
      for (final v in svList) {
        items.add({
          'voucher': v,
          'eligible': true,
          'reason': 'Có thể áp dụng',
          'estimated_discount_vnd': v['discount_value'] ?? 0,
        });
      }

      if (mounted && items.isNotEmpty) {
        setState(() => _allVouchers = items);
      }
    } catch (_) {}
  }

  Future<Map<String, dynamic>?> _runCheckoutSuggestion({
    required String mode,
    String? platformCode,
    Map<String, String>? storeVouchers,
    String? code,
    bool silentIfUnsupported = false,
  }) async {
    if (!_hasSuggestionContext) return null;
    final flight = ++_suggestionFlight;

    setState(() {
      _pendingSuggestion = true;
      _suggestionError = null;
    });

    try {
      final client = ref.read(apiProvider);
      final res = await client.suggestCheckoutVouchers(
        mode: mode,
        cartItemIds: widget.cartItemIds,
        source: widget.buyNow != null ? 'BUY_NOW' : 'CART',
        buyNow: widget.buyNow,
        addressId: widget.addressId,
        paymentMethods: widget.paymentMethods,
        platformVoucherCode: platformCode,
        storeVouchers: storeVouchers,
        code: code,
      );
      if (!mounted || flight != _suggestionFlight) return null;
      if (res.isEmpty) {
        setState(() => _pendingSuggestion = false);
        return null;
      }

      final selected = res['selected'] is Map
          ? Map<String, dynamic>.from(res['selected'] as Map)
          : <String, dynamic>{};
      final nextPlat = selected['platform_voucher_code']?.toString();
      final rawStores = selected['store_vouchers'] is Map
          ? Map<String, dynamic>.from(selected['store_vouchers'] as Map)
          : <String, dynamic>{};
      final nextStores = <String, String>{
        for (final entry in rawStores.entries)
          if (entry.value != null && entry.value.toString().isNotEmpty)
            entry.key: entry.value.toString(),
      };

      setState(() {
        _selectedPlatformVoucher =
            (nextPlat != null && nextPlat.isNotEmpty) ? nextPlat : null;
        _selectedStoreVouchers
          ..clear()
          ..addAll(nextStores);
        _optimality = res['optimality']?.toString();
        _discountTotalVnd = (res['discount_total_vnd'] as num?)?.toInt();
        _netGoodsTotalVnd = (res['net_goods_total_vnd'] as num?)?.toInt();
        _latestQuote = res['quote'] is Map
            ? Map<String, dynamic>.from(res['quote'] as Map)
            : null;
        _pendingSuggestion = false;
        _suggestionError = null;
      });
      return res;
    } catch (e) {
      if (!mounted || flight != _suggestionFlight) return null;
      setState(() {
        _pendingSuggestion = false;
        if (!silentIfUnsupported) {
          _suggestionError = apiFriendlyMessage(
            e,
            fallback: 'Chưa kiểm tra được mã. Hãy thử lại.',
          );
        }
      });
      return null;
    }
  }

  String _resolveStoreIdForVoucher(Map<String, dynamic> v) {
    final vStoreId = v['store_id']?.toString() ?? '';
    if (vStoreId.isNotEmpty && widget.storeNames.containsKey(vStoreId)) {
      return vStoreId;
    }
    final vStoreName = v['store_name']?.toString() ?? '';
    if (vStoreName.isNotEmpty) {
      for (final entry in widget.storeNames.entries) {
        if (entry.value.toLowerCase().trim() == vStoreName.toLowerCase().trim()) {
          return entry.key;
        }
      }
    }
    if (widget.storeNames.isNotEmpty) {
      return widget.storeNames.keys.first;
    }
    return vStoreId;
  }

  String _resolveStoreName(String storeId, [Map<String, dynamic>? voucher]) {
    final mapped = widget.storeNames[storeId]?.trim();
    if (mapped != null && mapped.isNotEmpty) return mapped;
    final fromVoucher = voucher?['store_name']?.toString().trim();
    if (fromVoucher != null && fromVoucher.isNotEmpty) return fromVoucher;
    return 'Cửa hàng';
  }

  bool _isStoreInOrder(Map<String, dynamic> v) {
    final scope = (v['scope']?.toString() ?? 'PLATFORM').toUpperCase();
    if (scope == 'PLATFORM') return true;
    if (widget.storeNames.isEmpty) return true;

    final vStoreId = v['store_id']?.toString() ?? '';
    if (vStoreId.isNotEmpty && widget.storeNames.containsKey(vStoreId)) {
      return true;
    }
    final vStoreName = v['store_name']?.toString() ?? '';
    if (vStoreName.isNotEmpty) {
      for (final sName in widget.storeNames.values) {
        if (sName.toLowerCase().trim() == vStoreName.toLowerCase().trim()) {
          return true;
        }
      }
    }
    return false;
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

  String _formatVoucherDate(String? isoString) {
    if (isoString == null || isoString.isEmpty) return '2/11/2027';
    final dt = DateTime.tryParse(isoString)?.toLocal();
    if (dt == null) return '2/11/2027';
    return '${dt.day}/${dt.month}/${dt.year}';
  }

  Future<void> _applyTypedCode() async {
    final code = _codeController.text.trim().toUpperCase();
    if (code.isEmpty || _isValidatingCode || _pendingSuggestion) return;

    // 0. If live checkout context is present, delegate validation/application directly to backend suggestCheckoutVouchers (matching Web VoucherPicker.tsx)
    if (_hasSuggestionContext) {
      setState(() {
        _isValidatingCode = true;
      });
      final res = await _runCheckoutSuggestion(
        mode: 'MANUAL',
        platformCode: _selectedPlatformVoucher,
        storeVouchers: _selectedStoreVouchers,
        code: code,
      );
      if (!mounted) return;
      setState(() => _isValidatingCode = false);
      if (res != null) {
        _codeController.clear();
        AppNoticeDialog.show(
          context,
          message: 'Đã áp dụng mã $code',
        );
        return;
      }
      if (_suggestionError != null && _suggestionError!.isNotEmpty) {
        _showErrorMessage(_suggestionError!);
        return;
      }
    }

    // 1. Check if code matches any voucher in _allVouchers
    Map<String, dynamic>? match;
    for (final item in _allVouchers) {
      final v = item['voucher'] as Map<String, dynamic>? ?? {};
      if (v['code']?.toString().toUpperCase() == code.toUpperCase()) {
        match = item;
        break;
      }
    }

    if (match != null) {
      final v = match['voucher'] as Map<String, dynamic>? ?? {};
      final startsAt = v['starts_at']?.toString();
      final isNotStarted = startsAt != null && startsAt.isNotEmpty &&
          DateTime.tryParse(startsAt)?.isAfter(DateTime.now()) == true;
      if (isNotStarted) {
        _showErrorMessage('Mã giảm giá này chưa đến ngày bắt đầu có hiệu lực');
        return;
      }
      final endsAt = v['ends_at']?.toString();
      final isExpired = endsAt != null && DateTime.tryParse(endsAt)?.isBefore(DateTime.now()) == true;
      final status = v['status']?.toString().toUpperCase();
      final isInactive = status != null && status != 'ACTIVE';
      final usageLimit = (v['usage_limit'] as num?)?.toInt();
      final usedCount = (v['used_count'] as num?)?.toInt() ?? (v['usage_count'] as num?)?.toInt();
      final isOutOfQuota = usageLimit != null && usedCount != null && usedCount >= usageLimit;

      final reason = (match['reason']?.toString() ?? '').toLowerCase();
      final reasonInvalid = reason.contains('hết lượt') ||
          reason.contains('hết hạn') ||
          reason.contains('không còn hoạt động') ||
          reason.contains('không tồn tại');

      if (isExpired || isInactive || isOutOfQuota || reasonInvalid) {
        _showErrorMessage('Mã giảm giá này không tồn tại hoặc đã hết lượt sử dụng');
        return;
      }

      final scope = (v['scope']?.toString() ?? 'PLATFORM').toUpperCase();
      final effectiveStoreId = scope == 'PLATFORM' ? '' : _resolveStoreIdForVoucher(v);
      final matchedCode = v['code']?.toString() ?? code.toUpperCase();

      setState(() {
        if (scope == 'PLATFORM') {
          _selectedPlatformVoucher = matchedCode;
        } else {
          _selectedStoreVouchers[effectiveStoreId] = matchedCode;
        }
      });

      _codeController.clear();
      AppNoticeDialog.show(
        context,
        message: 'Đã chọn mã $matchedCode',
      );
      return;
    }

    // 2. Not in _allVouchers: validate with server if validator is provided
    if (widget.onValidateCode != null) {
      setState(() => _isValidatingCode = true);
      try {
        final result = await widget.onValidateCode!(code);
        if (!mounted) return;
        setState(() => _isValidatingCode = false);

        if (result != null && result['valid'] == true) {
          final scope = (result['scope']?.toString() ?? 'PLATFORM').toUpperCase();
          final rawStoreId = result['store_id']?.toString() ?? '';
          final validCode = result['code']?.toString() ?? code.toUpperCase();
          final effectiveStoreId = scope == 'PLATFORM'
              ? ''
              : (widget.storeNames.containsKey(rawStoreId)
                  ? rawStoreId
                  : (widget.storeNames.isNotEmpty ? widget.storeNames.keys.first : rawStoreId));
          final sName = _resolveStoreName(effectiveStoreId);

          final newVoucherItem = {
            'voucher': {
              'code': validCode,
              'scope': scope,
              'store_id': effectiveStoreId,
              'store_name': sName,
              'discount_type': result['discount_type'] ?? 'FIXED',
              'discount_value': result['discount_value'] ?? 10000,
              'min_goods_vnd': result['min_goods_vnd'] ?? 100000,
              'usage_limit': 50,
              'ends_at': result['ends_at'] ?? '2027-11-02T14:32:00.000Z',
              'status': 'ACTIVE',
            },
            'eligible': true,
            'reason': 'Có thể áp dụng',
            'estimated_discount_vnd': result['discount_value'] ?? 10000,
          };

          setState(() {
            _allVouchers.insert(0, newVoucherItem);
            if (scope == 'PLATFORM') {
              _selectedPlatformVoucher = validCode;
            } else {
              _selectedStoreVouchers[effectiveStoreId] = validCode;
            }
          });

          _codeController.clear();
          AppNoticeDialog.show(
            context,
            message: 'Đã áp dụng mã $validCode',
          );
          return;
        }
      } catch (_) {
        if (mounted) setState(() => _isValidatingCode = false);
      }
    }

    // 3. Voucher does not exist or expired or out of quota
    _showErrorMessage('Mã giảm giá này không tồn tại hoặc đã hết lượt sử dụng');
  }

  void _showErrorMessage(String message) {
    AppNoticeDialog.show(
      context,
      message: message,
      icon: const Icon(Icons.info_outline, color: Colors.white, size: 28),
      duration: const Duration(seconds: 3),
    );
  }

  void _showTermsDialog(Map<String, dynamic> vItem) {
    final v = (vItem['voucher'] as Map<String, dynamic>?) ?? {};
    final code = v['code']?.toString() ?? 'VOUCHER';
    final minGoods = (v['min_goods_vnd'] as num?)?.toInt() ?? 0;
    final endsAt = v['ends_at']?.toString();

    AppNoticeDialog.show(
      context,
      title: 'Điều kiện mã $code',
      message: '• Hạn sử dụng: ${_formatVoucherDate(endsAt)}\n• Đơn tối thiểu: ${_formatPrice(minGoods)}\n• Giới hạn 1 voucher cho mỗi loại đơn hàng hợp lệ.',
      buttonText: 'Đóng',
      duration: const Duration(seconds: 5),
    );
  }

  void _showHelpDialog() {
    AppNoticeDialog.show(
      context,
      title: 'Thông báo',
      message: 'Mỗi đơn hàng có thể áp dụng 01 Voucher Vận chuyển và 01 Voucher Giảm giá từ Shop hoặc Sàn',
      buttonText: 'Đã hiểu',
      duration: const Duration(seconds: 5),
    );
  }

  int _computeDiscountAmount(Map<String, dynamic> vItem) {
    final v = (vItem['voucher'] as Map<String, dynamic>?) ?? {};
    final estimated = (vItem['estimated_discount_vnd'] as num?)?.toInt();
    if (estimated != null && estimated > 0) return estimated;

    final discountType = v['discount_type']?.toString().toUpperCase() ?? 'FIXED';
    final discountVal = (v['discount_value'] as num?)?.toInt() ?? 0;
    final maxDiscount = (v['max_discount_vnd'] as num?)?.toInt();

    if (discountType == 'PERCENT') {
      int calc = (widget.payableTotal * discountVal) ~/ 100;
      if (maxDiscount != null && maxDiscount > 0 && calc > maxDiscount) {
        calc = maxDiscount;
      }
      return calc;
    }
    return discountVal;
  }

  bool _isVoucherEffective(Map<String, dynamic> vItem) {
    final v = (vItem['voucher'] as Map<String, dynamic>?) ?? {};
    final startsAt = v['starts_at']?.toString();
    if (startsAt != null && startsAt.isNotEmpty) {
      final sDate = DateTime.tryParse(startsAt);
      if (sDate != null && sDate.isAfter(DateTime.now())) {
        return false;
      }
    }
    final endsAt = v['ends_at']?.toString();
    if (endsAt != null && endsAt.isNotEmpty) {
      final eDate = DateTime.tryParse(endsAt);
      if (eDate != null && eDate.isBefore(DateTime.now())) {
        return false;
      }
    }
    return true;
  }

  bool _isVoucherEligibleByMinGoods(Map<String, dynamic> vItem) {
    // If backend marked it strictly ineligible due to spend/min goods
    if (vItem['eligible'] == false) {
      final reason = (vItem['reason']?.toString() ?? '').toLowerCase();
      if (reason.contains('chưa đạt') ||
          reason.contains('tối thiểu') ||
          reason.contains('giá trị đơn') ||
          reason.contains('min_spend')) {
        return false;
      }
    }

    final v = (vItem['voucher'] as Map<String, dynamic>?) ?? {};
    final minGoods = (v['min_goods_vnd'] as num?)?.toInt() ?? 0;
    if (widget.payableTotal > 0 && minGoods > 0 && widget.payableTotal < minGoods) {
      return false;
    }
    return true;
  }

  @override
  Widget build(BuildContext context) {
    final platformVouchers = <Map<String, dynamic>>[];
    final storeVouchers = <Map<String, dynamic>>[];

    for (final it in _allVouchers) {
      // Ẩn các voucher chưa đến ngày bắt đầu có hiệu lực hoặc đã hết hạn
      if (!_isVoucherEffective(it)) {
        continue;
      }

      // Ẩn các voucher không hợp lệ do giá trị đơn không đạt mức tối thiểu
      if (!_isVoucherEligibleByMinGoods(it)) {
        continue;
      }

      final v = it['voucher'] as Map<String, dynamic>? ?? {};
      final scope = (v['scope']?.toString() ?? 'PLATFORM').toUpperCase();

      if (scope == 'PLATFORM') {
        if (widget.targetStoreId == null) {
          platformVouchers.add(it);
        }
      } else {
        if (!widget.onlyPlatform) {
          if (widget.targetStoreId != null) {
            final sId = _resolveStoreIdForVoucher(v);
            if (sId == widget.targetStoreId) {
              storeVouchers.add(it);
            }
          } else if (_isStoreInOrder(v)) {
            storeVouchers.add(it);
          }
        }
      }
    }

    // Sort platform vouchers: selected one on top, sau đó voucher giảm nhiều hơn lên trên
    platformVouchers.sort((a, b) {
      final va = a['voucher'] as Map<String, dynamic>? ?? {};
      final vb = b['voucher'] as Map<String, dynamic>? ?? {};
      final codeA = va['code']?.toString() ?? '';
      final codeB = vb['code']?.toString() ?? '';
      final isSelA = _selectedPlatformVoucher == codeA;
      final isSelB = _selectedPlatformVoucher == codeB;
      if (isSelA && !isSelB) return -1;
      if (!isSelA && isSelB) return 1;

      final discA = _computeDiscountAmount(a);
      final discB = _computeDiscountAmount(b);
      return discB.compareTo(discA);
    });

    // Sort store vouchers: selected one on top within Store section, sau đó voucher giảm nhiều hơn lên trên
    storeVouchers.sort((a, b) {
      final va = a['voucher'] as Map<String, dynamic>? ?? {};
      final vb = b['voucher'] as Map<String, dynamic>? ?? {};
      final codeA = va['code']?.toString() ?? '';
      final codeB = vb['code']?.toString() ?? '';
      final sIdA = _resolveStoreIdForVoucher(va);
      final sIdB = _resolveStoreIdForVoucher(vb);
      final isSelA = _selectedStoreVouchers[sIdA] == codeA;
      final isSelB = _selectedStoreVouchers[sIdB] == codeB;
      if (isSelA && !isSelB) return -1;
      if (!isSelA && isSelB) return 1;

      final discA = _computeDiscountAmount(a);
      final discB = _computeDiscountAmount(b);
      return discB.compareTo(discA);
    });

    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(
        title: Text(
          widget.targetStoreId != null
              ? 'Voucher Cửa Hàng'
              : (widget.onlyPlatform ? 'Voucher Sàn' : 'Chọn Voucher'),
          style: const TextStyle(
            fontSize: 17,
            fontWeight: FontWeight.bold,
            color: Color(0xFF222222),
          ),
        ),
        backgroundColor: Colors.white,
        elevation: 0.5,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_ios_new, size: 18, color: Color(0xFF222222)),
          onPressed: () => Navigator.pop(
            context,
            VoucherSelectionResult(
              platformVoucher: _selectedPlatformVoucher,
              storeVouchers: _selectedStoreVouchers,
            ),
          ),
        ),
        actions: [
          IconButton(
            key: const Key('voucher_help_button'),
            icon: const Icon(Icons.help_outline, size: 20, color: Color(0xFF757575)),
            onPressed: _showHelpDialog,
          ),
          const SizedBox(width: 4),
        ],
      ),
      body: Column(
        children: [
          // Top Input Code Card (Matching Image)
          Container(
            color: const Color(0xFFF7F8FA),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            child: Row(
              children: [
                const Text(
                  'Mã Voucher',
                  style: TextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.bold,
                    color: Color(0xFF333333),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Container(
                    height: 38,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(4),
                      border: Border.all(
                        color: _codeFocusNode.hasFocus ? AppColors.primary : const Color(0xFFD9D9D9),
                        width: 1.0,
                      ),
                    ),
                    child: Theme(
                      data: Theme.of(context).copyWith(
                        inputDecorationTheme: const InputDecorationTheme(
                          border: InputBorder.none,
                          enabledBorder: InputBorder.none,
                          focusedBorder: InputBorder.none,
                          errorBorder: InputBorder.none,
                          focusedErrorBorder: InputBorder.none,
                          disabledBorder: InputBorder.none,
                          filled: false,
                          fillColor: Colors.transparent,
                          contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                        ),
                      ),
                      child: TextField(
                        key: const Key('voucher_input_field'),
                        controller: _codeController,
                        focusNode: _codeFocusNode,
                        cursorColor: AppColors.primary,
                        style: const TextStyle(fontSize: 13, color: Color(0xFF222222)),
                        onChanged: (_) => setState(() {}),
                        textAlignVertical: TextAlignVertical.center,
                        decoration: const InputDecoration(
                          isDense: true,
                          hintText: 'Nhập mã voucher',
                          hintStyle: TextStyle(fontSize: 13, color: Color(0xFFBBBBBB)),
                          contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                          border: InputBorder.none,
                          enabledBorder: InputBorder.none,
                          focusedBorder: InputBorder.none,
                          errorBorder: InputBorder.none,
                          focusedErrorBorder: InputBorder.none,
                          disabledBorder: InputBorder.none,
                          filled: false,
                          fillColor: Colors.transparent,
                        ),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                SizedBox(
                  height: 38,
                  child: FilledButton(
                    key: const Key('voucher_apply_button'),
                    style: FilledButton.styleFrom(
                      backgroundColor: (_codeController.text.trim().isNotEmpty && !_isValidatingCode)
                          ? AppColors.primary
                          : const Color(0xFFE8E8E8),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(4),
                      ),
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      elevation: 0,
                    ),
                    onPressed: (_codeController.text.trim().isNotEmpty && !_isValidatingCode)
                        ? _applyTypedCode
                        : null,
                    child: _isValidatingCode
                        ? const SizedBox(
                            width: 16,
                            height: 16,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Colors.white,
                            ),
                          )
                        : Text(
                            'ÁP DỤNG',
                            style: TextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.bold,
                              color: (_codeController.text.trim().isNotEmpty && !_isValidatingCode)
                                  ? Colors.white
                                  : const Color(0xFFB0B0B0),
                            ),
                          ),
                  ),
                ),
              ],
            ),
          ),

          // Voucher Lists
          Expanded(
            child: ListView(
              padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 16),
              children: [
                // Section 1: Voucher toàn sàn
                if (platformVouchers.isNotEmpty) ...[
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10, top: 4),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: const [
                        Text(
                          'Voucher toàn sàn',
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.bold,
                            color: Color(0xFF222222),
                          ),
                        ),
                        Text(
                          'Có thể chọn 1 Voucher',
                          style: TextStyle(
                            fontSize: 12.5,
                            color: Color(0xFF888888),
                          ),
                        ),
                      ],
                    ),
                  ),
                  ...platformVouchers.map((it) => _buildVoucherTicket(it, isPlatform: true)),
                  const SizedBox(height: 16),
                ],

                // Section 2: Voucher từ Store
                if (storeVouchers.isNotEmpty) ...[
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10, top: 4),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: const [
                        Text(
                          'Voucher từ Store',
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.bold,
                            color: Color(0xFF222222),
                          ),
                        ),
                        Text(
                          'Có thể chọn 1 Voucher',
                          style: TextStyle(
                            fontSize: 12.5,
                            color: Color(0xFF888888),
                          ),
                        ),
                      ],
                    ),
                  ),
                  ...storeVouchers.map((it) => _buildVoucherTicket(it, isPlatform: false)),
                  const SizedBox(height: 16),
                ],

                // Empty state when server returns no vouchers
                if (platformVouchers.isEmpty && storeVouchers.isEmpty)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 48, horizontal: 24),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(Icons.confirmation_number_outlined, size: 56, color: Colors.grey.shade400),
                        const SizedBox(height: 12),
                        const Text(
                          'Chưa có mã giảm giá nào trên hệ thống',
                          style: TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w600,
                            color: AppColors.textSecondary,
                          ),
                        ),
                        const SizedBox(height: 6),
                        const Text(
                          'Bạn có thể nhập trực tiếp mã ưu đãi vào ô bên trên để áp dụng',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 12,
                            color: Colors.grey,
                          ),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),

          // Bottom Bar (Only ĐỒNG Ý button with selected vouchers counter)
          Builder(
            builder: (context) {
              final int selectedCount;
              if (widget.targetStoreId != null) {
                // Trang Voucher của một cửa hàng cụ thể: chỉ đếm voucher của cửa hàng đó
                final code = _selectedStoreVouchers[widget.targetStoreId];
                selectedCount = (code != null && code.isNotEmpty) ? 1 : 0;
              } else if (widget.onlyPlatform) {
                // Trang Voucher sàn: chỉ đếm voucher sàn đã chọn
                selectedCount = (_selectedPlatformVoucher != null && _selectedPlatformVoucher!.isNotEmpty) ? 1 : 0;
              } else {
                // Trang chọn chung: đếm voucher sàn và store vouchers
                selectedCount = (_selectedPlatformVoucher != null && _selectedPlatformVoucher!.isNotEmpty ? 1 : 0) +
                    _selectedStoreVouchers.values.where((c) => c.isNotEmpty).length;
              }

              return Container(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                decoration: BoxDecoration(
                  color: Colors.white,
                  border: Border(top: BorderSide(color: Colors.grey.shade200, width: 0.8)),
                ),
                child: SafeArea(
                  top: false,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8.0),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              'Đã chọn $selectedCount Voucher',
                              style: const TextStyle(
                                fontSize: 12.5,
                                color: Color(0xFF888888),
                                fontWeight: FontWeight.normal,
                              ),
                            ),
                          ],
                        ),
                      ),
                      SizedBox(
                        width: double.infinity,
                        height: 44,
                        child: FilledButton(
                          style: FilledButton.styleFrom(
                            backgroundColor: AppColors.primary,
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(4),
                            ),
                            elevation: 0,
                          ),
                          onPressed: _pendingSuggestion
                              ? null
                              : () {
                                  ScaffoldMessenger.of(context).hideCurrentSnackBar();
                                  Navigator.pop(
                                    context,
                                    VoucherSelectionResult(
                                      platformVoucher: _selectedPlatformVoucher,
                                      storeVouchers: _selectedStoreVouchers,
                                      optimality: _optimality,
                                      discountTotalVnd: _discountTotalVnd,
                                      netGoodsTotalVnd: _netGoodsTotalVnd,
                                      quote: _latestQuote,
                                    ),
                                  );
                                },
                          child: const Text(
                            'ĐỒNG Ý',
                            style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.bold,
                              color: Colors.white,
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ],
      ),
    );
  }

  Widget _buildVoucherTicket(Map<String, dynamic> vItem, {required bool isPlatform}) {
    final v = (vItem['voucher'] as Map<String, dynamic>?) ?? {};
    final code = v['code']?.toString() ?? 'VOUCHER';
    final effectiveStoreId = isPlatform ? '' : _resolveStoreIdForVoucher(v);
    final storeName = _resolveStoreName(effectiveStoreId, v);

    final discountType = v['discount_type']?.toString().toUpperCase() ?? 'FIXED';
    final discountValue = (v['discount_value'] as num?)?.toInt() ?? 0;
    final maxDiscount = (v['max_discount_vnd'] as num?)?.toInt();
    final minGoods = (v['min_goods_vnd'] as num?)?.toInt() ?? 0;
    final endsAt = v['ends_at']?.toString();
    final usageLimit = (v['usage_limit'] as num?)?.toInt() ?? 50;

    final eligible = vItem['eligible'] != false;
    final reason = vItem['reason']?.toString() ?? '';

    final isSelected = isPlatform
        ? _selectedPlatformVoucher == code
        : _selectedStoreVouchers[effectiveStoreId] == code;

    String discountTitle;
    if (discountType == 'PERCENT') {
      discountTitle = 'Giảm $discountValue%';
      if (maxDiscount != null) {
        discountTitle += ' (Tối đa ${_formatPrice(maxDiscount)})';
      }
    } else {
      discountTitle = 'Giảm ${_formatPrice(discountValue)}';
    }
    if (minGoods > 0) {
      discountTitle += ' cho đơn từ ${_formatPrice(minGoods)}';
    }

    final stubColor = isPlatform ? const Color(0xFF26AA99) : AppColors.primary;

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5.0),
      child: Opacity(
        opacity: eligible ? 1.0 : 0.6,
        child: InkWell(
          onTap: (!eligible || _pendingSuggestion)
              ? null
              : () {
                  final nextStores = Map<String, String>.from(_selectedStoreVouchers);
                  String? nextPlatform = _selectedPlatformVoucher;
                  if (isPlatform) {
                    nextPlatform = isSelected ? null : code;
                  } else {
                    if (isSelected) {
                      nextStores.remove(effectiveStoreId);
                    } else {
                      nextStores[effectiveStoreId] = code;
                    }
                  }
                  setState(() {
                    _selectedPlatformVoucher = nextPlatform;
                    _selectedStoreVouchers
                      ..clear()
                      ..addAll(nextStores);
                  });
                  if (_hasSuggestionContext) {
                    _runCheckoutSuggestion(
                      mode: 'MANUAL',
                      platformCode: nextPlatform,
                      storeVouchers: nextStores,
                    );
                  }
                },
          borderRadius: BorderRadius.circular(4),
          child: Container(
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(4),
              border: Border.all(
                color: isSelected ? stubColor : const Color(0xFFE5E5E5),
                width: isSelected ? 1.2 : 0.8,
              ),
              boxShadow: [
                BoxShadow(
                  color: Colors.black.withOpacity(0.02),
                  blurRadius: 4,
                  offset: const Offset(0, 1),
                ),
              ],
            ),
            child: IntrinsicHeight(
              child: Row(
                children: [
                  // Left stub with color matching screenshot (Teal for Platform, Orange-Red for Store)
                  Container(
                    width: 95,
                    decoration: BoxDecoration(
                      color: stubColor,
                      borderRadius: const BorderRadius.only(
                        topLeft: Radius.circular(3),
                        bottomLeft: Radius.circular(3),
                      ),
                    ),
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 12),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(
                          isPlatform ? Icons.local_shipping_outlined : Icons.confirmation_number_outlined,
                          color: Colors.white,
                          size: 26,
                        ),
                        const SizedBox(height: 5),
                        Text(
                          isPlatform ? 'PBL6 VIP' : 'STORE',
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            color: Colors.white,
                            fontWeight: FontWeight.bold,
                            fontSize: 11,
                            letterSpacing: 0.3,
                          ),
                        ),
                        Text(
                          isPlatform ? 'TOÀN SÀN' : 'VOUCHER',
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            color: Colors.white,
                            fontWeight: FontWeight.bold,
                            fontSize: 9.5,
                            letterSpacing: 0.3,
                          ),
                        ),
                      ],
                    ),
                  ),

                  // Right Ticket Details (Matching Screenshot)
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 12.0, vertical: 10.0),
                      child: Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Row(
                                  children: [
                                    Expanded(
                                      child: Text(
                                        discountTitle,
                                        style: const TextStyle(
                                          fontWeight: FontWeight.bold,
                                          fontSize: 13.5,
                                          color: Color(0xFF222222),
                                        ),
                                        maxLines: 2,
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                    ),
                                    const SizedBox(width: 4),
                                    Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1.5),
                                      decoration: BoxDecoration(
                                        color: isPlatform ? const Color(0xFFE8F8F5) : AppColors.primarySoft,
                                        borderRadius: BorderRadius.circular(2),
                                      ),
                                      child: Text(
                                        'x$usageLimit',
                                        style: TextStyle(
                                          color: stubColor,
                                          fontSize: 11,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                if (!isPlatform) ...[
                                  const SizedBox(height: 4),
                                  Row(
                                    children: [
                                      const Icon(
                                        Icons.storefront_outlined,
                                        size: 14,
                                        color: Color(0xFF555555),
                                      ),
                                      const SizedBox(width: 4),
                                      Expanded(
                                        child: Text(
                                          storeName,
                                          style: const TextStyle(
                                            fontSize: 12.5,
                                            color: Color(0xFF333333),
                                            fontWeight: FontWeight.w600,
                                          ),
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                      ),
                                    ],
                                  ),
                                ],
                                const SizedBox(height: 5),
                                Row(
                                  children: [
                                    Text(
                                      'HSD: ${_formatVoucherDate(endsAt)}',
                                      style: const TextStyle(
                                        fontSize: 11.5,
                                        color: Color(0xFF888888),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    GestureDetector(
                                      onTap: () => _showTermsDialog(vItem),
                                      child: const Text(
                                        'Điều Kiện',
                                        style: TextStyle(
                                          fontSize: 11.5,
                                          color: Color(0xFF1890FF),
                                          fontWeight: FontWeight.w500,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                if (!eligible && reason.isNotEmpty) ...[
                                  const SizedBox(height: 3),
                                  Text(
                                    reason,
                                    style: const TextStyle(
                                      fontSize: 11,
                                      color: Color(0xFFD32F2F),
                                      fontWeight: FontWeight.w500,
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                          const SizedBox(width: 12),

                          // Selection circle matching screenshot
                          Container(
                            width: 20,
                            height: 20,
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              color: isSelected ? stubColor : Colors.transparent,
                              border: Border.all(
                                color: isSelected
                                    ? stubColor
                                    : (eligible ? const Color(0xFFCCCCCC) : const Color(0xFFE0E0E0)),
                                width: 1.5,
                              ),
                            ),
                            child: isSelected
                                ? const Center(
                                    child: Icon(
                                      Icons.check,
                                      size: 13,
                                      color: Colors.white,
                                    ),
                                  )
                                : null,
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
