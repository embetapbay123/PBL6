import 'dart:async';
import 'dart:math';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/app_theme.dart';
import '../../core/labels.dart';
import '../../main.dart';
import '../customer/wallet_provider.dart';
import '../notifications/notifications_page.dart';
import '../orders/order_list_page.dart';
import 'order_success_page.dart';
import 'order_terms_page.dart';
import 'voucher_selection_page.dart';

class CheckoutPage extends ConsumerStatefulWidget {
  const CheckoutPage({
    super.key,
    this.cartItemIds = const [],
    this.source = 'CART',
    this.buyNow,
    this.initialSelectedItems,
  });

  final List<String> cartItemIds;
  final String source;
  final Map<String, dynamic>? buyNow;
  final List<Map<String, dynamic>>? initialSelectedItems;

  @override
  ConsumerState<CheckoutPage> createState() => _CheckoutPageState();
}

class _CheckoutPageState extends ConsumerState<CheckoutPage> {
  List<Map<String, dynamic>> _addresses = [];
  Map<String, dynamic>? _selectedAddress;
  bool _loadingAddresses = true;
  String? _addressError;

  // Payment methods per store: storeId -> "COD" | "SANDBOX"
  final Map<String, String> _paymentMethods = {};

  // Voucher codes per store: storeId -> code
  final Map<String, String> _storeVouchers = {};
  final Map<String, TextEditingController> _storeVoucherControllers = {};

  // Platform voucher
  final _platformVoucherController = TextEditingController();
  String? _appliedPlatformVoucher;

  // Terms and conditions
  bool _agreedTerms = true;

  // Wallet balance state (fetched from server)
  int _walletBalance = 0;
  bool _loadingWallet = false;

  // Suggested Vouchers State
  List<Map<String, dynamic>> _suggestedVouchers = [];
  bool _loadingVouchers = false;
  bool _triedAutomaticVouchers = false;
  final bool _validatingVouchers = false;
  String? _voucherOptimality;
  int? _suggestedDiscountTotalVnd;
  int? _suggestedNetGoodsTotalVnd;
  String? _voucherInlineError;

  // Quote State
  Map<String, dynamic>? _quote;
  bool _loadingQuote = false;
  int _quoteRequest = 0;
  String? _quoteError;
  String? _warningMessage;

  // Expiry Timer
  Timer? _quoteTimer;
  int _secondsLeft = 0;

  // Order Submission
  String? _checkoutKey;
  bool _submittingOrder = false;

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

  bool _applyCanonicalQuoteMap(Map<String, dynamic> res) {
    final expiresAt = DateTime.tryParse(res['expires_at']?.toString() ?? '');
    final amount = res['payable_total_vnd'];
    if (expiresAt == null ||
        !expiresAt.isAfter(DateTime.now()) ||
        res['quote_id'] is! String ||
        (res['quote_id'] as String).isEmpty ||
        amount is! int ||
        amount < 0 ||
        amount > 9007199254740991) {
      return false;
    }
    setState(() {
      _quote = res;
      _loadingQuote = false;
      _quoteError = null;
      _warningMessage = null;
    });
    _startTimer(expiresAt);
    return true;
  }

  Future<void> _fetchSuggestedVouchers({bool allowAutoApply = false}) async {
    setState(() => _loadingVouchers = true);
    try {
      final client = ref.read(apiProvider);
      final storeIds = <String>{
        ...?widget.initialSelectedItems
            ?.map((e) => e['store_id']?.toString() ?? '')
            .where((id) => id.isNotEmpty),
        if (_quote != null && _quote!['stores'] is List)
          ...(_quote!['stores'] as List)
              .map((s) => s is Map ? (s['store_id']?.toString() ?? s['id']?.toString() ?? '') : '')
              .where((id) => id.isNotEmpty),
        ..._paymentMethods.keys.where((k) => k.isNotEmpty),
      }.toList();

      final res = await client.suggestVouchers(
        cartItemIds: widget.cartItemIds,
        source: widget.source,
        buyNow: widget.buyNow,
        addressId: _selectedAddress?['id']?.toString() ?? '',
        paymentMethods: _apiPaymentMethods(),
        platformVoucherCode: _appliedPlatformVoucher,
        storeVouchers: Map<String, String>.from(_storeVouchers),
        storeIds: storeIds,
      );
      final items = (res['items'] as List?)
          ?.map((e) => Map<String, dynamic>.from(e as Map))
          .where((it) {
            final v = it['voucher'] as Map<String, dynamic>? ?? {};
            final startsAt = v['starts_at']?.toString();
            if (startsAt != null && startsAt.isNotEmpty) {
              final sDate = DateTime.tryParse(startsAt);
              if (sDate != null && sDate.isAfter(DateTime.now())) return false;
            }
            final endsAt = v['ends_at']?.toString();
            if (endsAt != null && endsAt.isNotEmpty) {
              final eDate = DateTime.tryParse(endsAt);
              if (eDate != null && eDate.isBefore(DateTime.now())) return false;
            }
            return true;
          })
          .toList();

      final rawSuggestion = res['suggestion'];
      Map<String, dynamic>? suggestion =
          rawSuggestion is Map ? Map<String, dynamic>.from(rawSuggestion) : null;

      if (mounted) {
        var appliedAuto = false;
        Map<String, dynamic>? quoteFromSuggestion;
        final hasCurrentSelection =
            (_appliedPlatformVoucher != null && _appliedPlatformVoucher!.isNotEmpty) ||
                _storeVouchers.isNotEmpty;
        if (allowAutoApply &&
            !_triedAutomaticVouchers &&
            !hasCurrentSelection &&
            suggestion != null) {
          _triedAutomaticVouchers = true;
          final sel = suggestion['selected'] is Map
              ? Map<String, dynamic>.from(suggestion['selected'] as Map)
              : <String, dynamic>{};
          final autoPlat = sel['platform_voucher_code']?.toString();
          final autoStores = sel['store_vouchers'] is Map
              ? Map<String, dynamic>.from(sel['store_vouchers'] as Map)
              : <String, dynamic>{};
          final hasAutoPlat = autoPlat != null && autoPlat.trim().isNotEmpty;
          final cleanAutoStores = <String, String>{
            for (final e in autoStores.entries)
              if (e.value != null && e.value.toString().trim().isNotEmpty)
                e.key: e.value.toString().trim(),
          };

          if (hasAutoPlat || cleanAutoStores.isNotEmpty) {
            _appliedPlatformVoucher = hasAutoPlat ? autoPlat.trim() : null;
            _platformVoucherController.text = _appliedPlatformVoucher ?? '';
            _storeVouchers
              ..clear()
              ..addAll(cleanAutoStores);
            _voucherOptimality = suggestion['optimality']?.toString();
            _suggestedDiscountTotalVnd =
                (suggestion['discount_total_vnd'] as num?)?.toInt();
            _suggestedNetGoodsTotalVnd =
                (suggestion['net_goods_total_vnd'] as num?)?.toInt();
            if (suggestion['quote'] is Map) {
              quoteFromSuggestion =
                  Map<String, dynamic>.from(suggestion['quote'] as Map);
            }
            appliedAuto = true;
          }
        }

        setState(() {
          _suggestedVouchers = items ?? [];
          _loadingVouchers = false;
          if (suggestion != null && !appliedAuto) {
            _voucherOptimality ??= suggestion['optimality']?.toString();
            _suggestedDiscountTotalVnd ??=
                (suggestion['discount_total_vnd'] as num?)?.toInt();
            _suggestedNetGoodsTotalVnd ??=
                (suggestion['net_goods_total_vnd'] as num?)?.toInt();
          }
        });

        if (appliedAuto) {
          if (quoteFromSuggestion == null ||
              !_applyCanonicalQuoteMap(quoteFromSuggestion)) {
            _fetchQuote();
          }
        }
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _suggestedVouchers = [];
          _loadingVouchers = false;
        });
      }
    }
  }

  @override
  void initState() {
    super.initState();
    _fetchWalletBalance();
    _loadAddresses();
  }

  bool get _isWalletSelected =>
      _paymentMethods.values.any((m) => m == 'WALLET');

  Map<String, String> _apiPaymentMethods() {
    return _paymentMethods.map(
      (k, v) => MapEntry(k, v == 'WALLET' ? 'SANDBOX' : v),
    );
  }

  void _openWalletTopup({int shortage = 0}) {
    Navigator.pushNamed(
      context,
      '/customer/wallet',
      arguments: {
        'openTopupOnStart': true,
        'initialTopupAmount': shortage >= 10000 ? shortage : 50000,
      },
    ).then((_) {
      if (mounted) _fetchWalletBalance();
    });
  }

  Future<void> _fetchWalletBalance() async {
    setState(() => _loadingWallet = true);
    final client = ref.read(apiProvider);
    try {
      final res = await client.getWalletBalance();
      final rawBal = res['balance_vnd'] ?? res['balance'] ?? res['amount_vnd'];
      final bal = (rawBal as num?)?.toInt() ?? 0;
      if (mounted) {
        setState(() {
          _walletBalance = bal;
          _loadingWallet = false;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _walletBalance = 0;
          _loadingWallet = false;
        });
      }
    }
  }

  @override
  void dispose() {
    _quoteTimer?.cancel();
    _platformVoucherController.dispose();
    super.dispose();
  }

  Future<void> _loadAddresses() async {
    setState(() {
      _loadingAddresses = true;
      _addressError = null;
    });
    try {
      final client = ref.read(apiProvider);
      final list = await client.getAddresses();
      if (mounted) {
        setState(() {
          _addresses = list;
          if (_addresses.isNotEmpty) {
            _selectedAddress = _addresses.firstWhere(
              (a) => a['is_default'] == true,
              orElse: () => _addresses.first,
            );
          }
          _loadingAddresses = false;
        });

        // Initialize default payment methods for stores
        final items = widget.initialSelectedItems ?? [];
        for (final item in items) {
          final sId = item['store_id']?.toString() ?? 'default-store';
          _paymentMethods.putIfAbsent(sId, () => 'COD');
          _storeVoucherControllers.putIfAbsent(
            sId,
            () => TextEditingController(),
          );
        }

        if (_selectedAddress != null) {
          _fetchQuote();
          _fetchSuggestedVouchers(allowAutoApply: true);
        }
      }
    } catch (error) {
      if (mounted) {
        setState(() {
          _loadingAddresses = false;
          _addressError = errorMessage(error);
        });
      }
    }
  }

  void _startTimer(DateTime expiresAt) {
    _quoteTimer?.cancel();
    final remaining = expiresAt.difference(DateTime.now()).inSeconds;
    setState(() {
      _secondsLeft = remaining > 0 ? remaining : 0;
    });

    _quoteTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) {
        timer.cancel();
        return;
      }
      if (_secondsLeft > 1) {
        setState(() => _secondsLeft--);
      } else {
        setState(() {
          _secondsLeft = 0;
          _quoteError =
              'Báo giá đã hết hạn. Vui lòng bấm "Cập nhật báo giá" để tính lại.';
        });
        timer.cancel();
      }
    });
  }

  Future<void> _fetchQuote() async {
    if (_submittingOrder) return;
    final request = ++_quoteRequest;
    _quoteTimer?.cancel();
    _secondsLeft = 0;
    _checkoutKey = null;
    _quote = null;

    if (widget.source != 'BUY_NOW' && widget.cartItemIds.length > 20) {
      setState(() {
        _loadingQuote = false;
        _quoteError = 'Mỗi lần mua chỉ được chọn tối đa 20 món. Vui lòng quay lại giỏ hàng và chọn lại.';
      });
      return;
    }

    if (_selectedAddress == null) return;
    final addressId = _selectedAddress!['id']?.toString() ?? '';

    setState(() {
      _loadingQuote = true;
      _quoteError = null;
      _warningMessage = null;
    });

    try {
      final client = ref.read(apiProvider);
      final res = await client.quoteCheckout(
        cartItemIds: widget.cartItemIds,
        source: widget.source,
        buyNow: widget.buyNow,
        addressId: addressId,
        paymentMethods: _apiPaymentMethods(),
        storeVouchers: Map<String, String>.from(_storeVouchers),
        platformVoucherCode: _appliedPlatformVoucher,
      );

      if (!mounted || request != _quoteRequest) return;
      final expiresAt = DateTime.tryParse(res['expires_at']?.toString() ?? '');
      final amount = res['payable_total_vnd'];
      if (expiresAt == null ||
          !expiresAt.isAfter(DateTime.now()) ||
          res['quote_id'] is! String ||
          (res['quote_id'] as String).isEmpty ||
          amount is! int ||
          amount < 0 ||
          amount > 9007199254740991) {
        throw const FormatException(
          'Báo giá thiếu dữ liệu hợp lệ hoặc đã hết hạn.',
        );
      }
      setState(() {
        _quote = res;
        _loadingQuote = false;
      });
      _startTimer(expiresAt);
    } catch (e) {
      if (mounted && request == _quoteRequest) {
        final errText = errorMessage(e), code = apiErrorCode(e) ?? '';
        setState(() {
          _loadingQuote = false;
          if (code == 'QUOTE_CHANGED') {
            _warningMessage =
                'Giá hoặc tồn kho sản phẩm vừa có thay đổi. Vui lòng kiểm tra lại trước khi chốt đơn!';
          }
          if (code.contains('VOUCHER') || errText.contains('voucher') || errText.contains('không tồn tại')) {
            _appliedPlatformVoucher = null;
            _platformVoucherController.clear();
            _storeVouchers.clear();
          }
          _quoteError = errText;
        });
      }
    }
  }

  String _generateIdempotencyKey() {
    final rand = Random().nextInt(999999);
    final timestamp = DateTime.now().millisecondsSinceEpoch;
    return 'idem-$timestamp-$rand';
  }

  Future<void> _confirmOrder() async {
    if (_submittingOrder || _loadingQuote || _secondsLeft <= 0 || !_agreedTerms) {
      return;
    }
    if (_selectedAddress == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Vui lòng chọn địa chỉ giao hàng.')),
      );
      return;
    }

    if (_quote == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Chưa có báo giá hợp lệ. Vui lòng tính lại báo giá.'),
        ),
      );
      return;
    }

    final quoteId = _quote!['quote_id']?.toString() ?? '';
    final expectedTotal = (_quote!['payable_total_vnd'] as num?)?.toInt() ?? 0;
    final addressId = _selectedAddress!['id']?.toString() ?? '';

    if (_isWalletSelected && _loadingWallet) {
      await _fetchWalletBalance();
      if (!mounted) return;
    }

    if (_isWalletSelected && _walletBalance < expectedTotal) {
      final shortage = expectedTotal - _walletBalance;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'Số dư ví (${_formatPrice(_walletBalance)}) không đủ thanh toán (${_formatPrice(expectedTotal)}). Vui lòng nạp thêm hoặc chọn phương thức khác.',
          ),
          action: SnackBarAction(
            label: 'Nạp tiền',
            onPressed: () => _openWalletTopup(shortage: shortage),
          ),
        ),
      );
      return;
    }

    final idempotencyKey = _checkoutKey ??= _generateIdempotencyKey();

    setState(() => _submittingOrder = true);
    var refreshQuote = false;

    try {
      final client = ref.read(apiProvider);
      final apiMethods = _apiPaymentMethods();
      final result = await client.confirmCheckout(
        cartItemIds: widget.cartItemIds,
        source: widget.source,
        buyNow: widget.buyNow,
        addressId: addressId,
        paymentMethods: apiMethods,
        storeVouchers: Map<String, String>.from(_storeVouchers),
        platformVoucherCode: _appliedPlatformVoucher,
        quoteId: quoteId,
        expectedPayableTotalVnd: expectedTotal,
        idempotencyKey: idempotencyKey,
      );

      final storeNamesMap = <String, String>{};
      for (final item in widget.initialSelectedItems ?? <Map<String, dynamic>>[]) {
        final sid = item['store_id']?.toString() ?? '';
        final sname = item['store_name']?.toString() ?? '';
        if (sid.isNotEmpty && sname.isNotEmpty && !ApiClient.isHexUuidPlaceholder(sname)) {
          storeNamesMap[sid] = sname;
          ApiClient.saveStoreNameStatic(sid, sname);
        }
      }

      final enrichedResult = Map<String, dynamic>.from(result);
      enrichedResult['store_names'] = storeNamesMap;
      if (enrichedResult['orders'] is List) {
        final rawOrders = (enrichedResult['orders'] as List)
            .map((o) => Map<String, dynamic>.from(o as Map))
            .toList();

        var paidAnyWithWallet = false;
        for (final m in rawOrders) {
          final sid = m['store_id']?.toString() ?? '';
          final oid = m['id']?.toString() ?? '';
          final sName = storeNamesMap[sid] ??
              ApiClient.getStoreNameStatic(sid) ??
              m['store_name']?.toString();
          if (sName != null && sName.isNotEmpty && !ApiClient.isHexUuidPlaceholder(sName)) {
            m['store_name'] = sName;
          }

          final wantsWallet = _paymentMethods[sid] == 'WALLET' ||
              (_paymentMethods.isEmpty && _isWalletSelected);
          final orderAmounts = m['amounts'] is Map ? m['amounts'] as Map : const {};
          final orderPayable = (orderAmounts['payable_vnd'] as num?)?.toInt() ?? 0;

          if (wantsWallet && oid.isNotEmpty && orderPayable > 0) {
            try {
              await client.payOrderWithWallet(oid);
              m['status'] = 'PENDING';
              m['payment_status'] = 'SUCCEEDED';
              m['payment_method'] = 'WALLET';
              m['wallet_paid'] = true;
              paidAnyWithWallet = true;
            } catch (payErr) {
              m['wallet_paid'] = false;
              m['wallet_pay_error'] = apiFriendlyMessage(payErr);
            }
          }
        }
        if (!mounted) return;
        if (paidAnyWithWallet) {
          ref.invalidate(walletProvider);
          ref.invalidate(walletBalanceProvider);
        }
        enrichedResult['orders'] = rawOrders;
      }

      if (!mounted) return;
      // Invalidate cart, orders, and notifications to reflect new order immediately
      ref.invalidate(cartItemsProvider);
      ref.invalidate(customerOrdersProvider);
      ref.invalidate(serverNotificationsProvider);

      Navigator.pushReplacement(
        context,
        MaterialPageRoute(
          builder: (_) => OrderSuccessPage(orderBatch: enrichedResult),
        ),
      );
    } catch (e) {
      if (mounted) {
        final errText = errorMessage(e), code = apiErrorCode(e) ?? '';
        if (const {'QUOTE_CHANGED', 'QUOTE_EXPIRED', 'QUOTE_NOT_FOUND'}
            .contains(code)) {
          setState(() {
            _warningMessage =
                'Giá, tồn kho hoặc địa chỉ vừa thay đổi. Kiểm tra lại tổng tiền rồi đặt hàng.';
          });
          refreshQuote = true;
        } else {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(errText), backgroundColor: const Color(0xFF4B5563)),
          );
        }
      }
    } finally {
      if (mounted) {
        setState(() => _submittingOrder = false);
        if (refreshQuote) await _fetchQuote();
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final initialItems = [
      ...?widget.initialSelectedItems,
      ...((ref.read(cartItemsProvider).valueOrNull?['items'] as List?)
              ?.whereType<Map>()
              .map((e) => Map<String, dynamic>.from(e)) ??
          []),
    ];

    Map<String, dynamic>? findMatch(Map<String, dynamic> itemMap, int index) {
      final cartItemId =
          (itemMap['cart_item_id'] ?? itemMap['id'])?.toString();
      final sku = (itemMap['sku'] ?? itemMap['variant_sku'])?.toString();
      final variantId = itemMap['variant_id']?.toString();
      final productId = itemMap['product_id']?.toString();
      final title = (itemMap['title'] ?? itemMap['product_title'])?.toString();

      for (final init in initialItems) {
        if (cartItemId != null &&
            (init['id']?.toString() == cartItemId ||
                init['cart_item_id']?.toString() == cartItemId)) {
          return init;
        }
        if (sku != null &&
            (init['sku']?.toString() == sku ||
                init['variant_sku']?.toString() == sku)) {
          return init;
        }
        if (variantId != null && init['variant_id']?.toString() == variantId) {
          return init;
        }
        if (productId != null && init['product_id']?.toString() == productId) {
          return init;
        }
        if (title != null &&
            (init['title']?.toString() == title ||
                init['product_title']?.toString() == title)) {
          return init;
        }
      }
      if (index < initialItems.length) {
        return initialItems[index];
      }
      return null;
    }

    var itemIdx = 0;
    final items = _quote == null
        ? (widget.initialSelectedItems ?? [])
        : (_quote!['stores'] as List)
              .expand(
                (store) => (store['items'] as List? ?? []).map(
                  (item) {
                    final itemMap = Map<String, dynamic>.from(item as Map);
                    final match = findMatch(itemMap, itemIdx++);
                    return {
                      if (match != null) ...match,
                      ...itemMap,
                      'store_id': store['store_id'],
                      if (itemMap['image_url'] == null &&
                          match?['image_url'] != null)
                        'image_url': match!['image_url'],
                      if (itemMap['title'] == null && match?['title'] != null)
                        'title': match!['title'],
                      if (itemMap['variant_text'] == null &&
                          match?['variant_text'] != null)
                        'variant_text': match!['variant_text'],
                    };
                  },
                ),
              )
              .toList();

    // Retain display names, but use server quote prices and quantities.
    final initialStoreNames = {
      for (final item in widget.initialSelectedItems ?? <Map<String, dynamic>>[])
        item['store_id']?.toString() ?? '': item['store_name']?.toString() ?? '',
    };

    // Group items by store_id
    final Map<String, List<Map<String, dynamic>>> storeGroups = {};
    final Map<String, String> storeNames = {};

    for (final item in items) {
      final storeId = item['store_id']?.toString() ?? 'store-default';
      final storeName =
          item['store_name']?.toString() ??
          initialStoreNames[storeId] ??
          'Cửa hàng $storeId';
      storeGroups.putIfAbsent(storeId, () => []).add(item);
      storeNames[storeId] = storeName;
    }

    final payableTotal = (_quote?['payable_total_vnd'] as num?)?.toInt() ?? 0;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        centerTitle: true,
        leading: IconButton(
          icon: const Icon(
            Icons.arrow_back_ios_new,
            size: 18,
            color: AppColors.textPrimary,
          ),
          onPressed: () => Navigator.pop(context),
        ),
        title: const Text(
          'Thanh toán',
          style: TextStyle(
            fontSize: 18,
            fontWeight: FontWeight.bold,
            color: AppColors.textPrimary,
          ),
        ),
      ),
      bottomNavigationBar: Container(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        decoration: BoxDecoration(
          color: Colors.white,
          border: Border(
            top: BorderSide(color: Colors.grey.shade200, width: 0.8),
          ),
          boxShadow: [
            BoxShadow(
              color: Colors.black.withAlpha(10),
              blurRadius: 10,
              offset: const Offset(0, -3),
            ),
          ],
        ),
        child: SafeArea(
          top: false,
          child: Row(
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Text(
                    'Tổng thanh toán',
                    style: TextStyle(
                      fontSize: 11,
                      color: AppColors.textSecondary,
                    ),
                  ),
                  Text(
                    _loadingQuote ? 'Đang tính...' : _formatPrice(payableTotal),
                    style: const TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.bold,
                      color: AppColors.primary,
                    ),
                  ),
                ],
              ),
              const Spacer(),
              FilledButton(
                onPressed:
                    (_submittingOrder ||
                        _loadingQuote ||
                        _quote == null ||
                        _secondsLeft <= 0 ||
                        !_agreedTerms)
                    ? null
                    : _confirmOrder,
                style: FilledButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 36,
                    vertical: 14,
                  ),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(4),
                  ),
                ),
                child: _submittingOrder
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      )
                    : const Text(
                        'Đặt hàng',
                        style: TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 15,
                        ),
                      ),
              ),
            ],
          ),
        ),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Warning Alert
            if (_warningMessage != null) ...[
              Container(
                padding: const EdgeInsets.all(12),
                margin: const EdgeInsets.only(bottom: 14),
                decoration: BoxDecoration(
                  color: Colors.amber.shade50,
                  borderRadius: BorderRadius.circular(4),
                  border: Border.all(color: Colors.amber.shade300),
                ),
                child: Row(
                  children: [
                    const Icon(
                      Icons.warning_amber_rounded,
                      color: Colors.amber,
                      size: 22,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        _warningMessage!,
                        style: const TextStyle(
                          color: Colors.black87,
                          fontSize: 13,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],

            // Shipping Address Card (Matching Image 4)
            _buildAddressCard(),

            const SizedBox(height: 14),

            // Store Items Cards (Matching Image 4)
            ...storeGroups.keys.map((sId) {
              final sItems = storeGroups[sId]!;
              final sName = storeNames[sId]!;

              return Container(
                margin: const EdgeInsets.only(bottom: 14),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(4),
                  border: Border.all(color: Colors.grey.shade200, width: 0.8),
                  boxShadow: [
                    BoxShadow(
                      color: Colors.black.withAlpha(5),
                      blurRadius: 8,
                      offset: const Offset(0, 2),
                    ),
                  ],
                ),
                child: Padding(
                  padding: const EdgeInsets.all(14.0),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      // Store Header
                      Row(
                        children: [
                          Container(
                            width: 26,
                            height: 26,
                            decoration: const BoxDecoration(
                              color: AppColors.primary,
                              shape: BoxShape.circle,
                            ),
                            child: const Center(
                              child: Icon(
                                Icons.storefront,
                                size: 15,
                                color: Colors.white,
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Text(
                            sName,
                            style: const TextStyle(
                              fontWeight: FontWeight.bold,
                              fontSize: 15,
                              color: AppColors.textPrimary,
                            ),
                          ),
                        ],
                      ),
                      const Divider(height: 20, color: Color(0xFFF1F3F5)),

                      // Items list in this store
                      ...sItems.map((item) {
                        final title =
                            item['title']?.toString() ??
                            item['product_title']?.toString() ??
                            'Sản phẩm';
                        final variantText =
                            item['variant_title']?.toString() ??
                            item['variant_text']?.toString() ??
                            'Phân loại tiêu chuẩn';
                        final price =
                            (item['unit_price_vnd'] as num?)?.toInt() ??
                            (item['price_vnd'] as num?)?.toInt();
                        final qty = (item['quantity'] as num?)?.toInt() ?? 1;
                        final imageUrl = item['image_url']?.toString() ??
                            (item['images'] is List &&
                                    (item['images'] as List).isNotEmpty
                                ? ((item['images'] as List).first is Map
                                    ? (item['images'] as List).first['image_url']?.toString()
                                    : (item['images'] as List).first.toString())
                                : null) ??
                            item['thumbnail']?.toString();

                        return Padding(
                          padding: const EdgeInsets.symmetric(vertical: 8.0),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              // Product Thumbnail
                              ClipRRect(
                                borderRadius: BorderRadius.circular(4),
                                child: Container(
                                  width: 80,
                                  height: 80,
                                  color: Colors.grey.shade100,
                                  child: imageUrl != null && imageUrl.isNotEmpty
                                      ? Image.network(
                                          imageUrl,
                                          fit: BoxFit.cover,
                                          errorBuilder: (ctx, _, _) =>
                                              const Center(
                                                child: Icon(
                                                  Icons.shopping_bag_outlined,
                                                  color: Colors.grey,
                                                  size: 28,
                                                ),
                                              ),
                                        )
                                      : const Center(
                                          child: Icon(
                                            Icons.shopping_bag_outlined,
                                            color: Colors.grey,
                                            size: 28,
                                          ),
                                        ),
                                ),
                              ),
                              const SizedBox(width: 14),
                              // Title & Variant
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Expanded(
                                          child: Text(
                                            title,
                                            style: const TextStyle(
                                              fontWeight: FontWeight.w600,
                                              fontSize: 15,
                                              color: AppColors.textPrimary,
                                              height: 1.3,
                                            ),
                                            maxLines: 2,
                                            overflow: TextOverflow.ellipsis,
                                          ),
                                        ),
                                        const SizedBox(width: 10),
                                        Text(
                                          'x$qty',
                                          style: TextStyle(
                                            fontSize: 13.5,
                                            color: Colors.grey.shade600,
                                            fontWeight: FontWeight.w500,
                                          ),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 6),
                                    Text(
                                      variantText.startsWith('Phân loại')
                                          ? variantText
                                          : 'Phân loại: $variantText',
                                      style: TextStyle(
                                        fontSize: 13,
                                        color: Colors.grey.shade500,
                                      ),
                                    ),
                                    const SizedBox(height: 8),
                                    Align(
                                      alignment: Alignment.centerRight,
                                      child: Text(
                                        price == null
                                            ? 'Chưa có giá'
                                            : _formatPrice(price * qty),
                                        style: const TextStyle(
                                          fontWeight: FontWeight.bold,
                                          fontSize: 16,
                                          color: AppColors.primary,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        );
                      }),

                      const Divider(height: 20, color: Color(0xFFF1F3F5)),

                      // Store Voucher selection for this shop
                      Builder(
                        builder: (ctx) {
                          final storeVoucherCode = _storeVouchers[sId];
                          final hasStoreVoucher = storeVoucherCode != null && storeVoucherCode.isNotEmpty;

                          // Find discount value if available
                          int discountVal = 0;
                          if (_quote != null && _quote!['stores'] is List) {
                            for (final sq in (_quote!['stores'] as List)) {
                              final sqId = sq['store_id']?.toString() ?? sq['id']?.toString() ?? '';
                              if (sqId == sId) {
                                discountVal = (sq['store_voucher_discount_vnd'] as num?)?.toInt() ??
                                    (sq['amounts']?['store_discount_vnd'] as num?)?.toInt() ??
                                    0;
                                break;
                              }
                            }
                          }
                          return InkWell(
                            onTap: _submittingOrder
                                ? null
                                : () => _openVoucherPage(context, targetStoreId: sId),
                            borderRadius: BorderRadius.circular(4),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(vertical: 4.0),
                              child: Row(
                                children: [
                                  const Icon(
                                    Icons.confirmation_num_outlined,
                                    size: 18,
                                    color: AppColors.primary,
                                  ),
                                  const SizedBox(width: 8),
                                  const Text(
                                    'Voucher của Shop',
                                    style: TextStyle(
                                      fontWeight: FontWeight.bold,
                                      fontSize: 13.5,
                                      color: AppColors.textPrimary,
                                    ),
                                  ),
                                  if (hasStoreVoucher) ...[
                                    const Spacer(),
                                    _buildTicketBadge(
                                      text: discountVal > 0 ? _formatKDiscount(discountVal) : 'Đã chọn',
                                      color: AppColors.primary,
                                    ),
                                    const SizedBox(width: 4),
                                  ] else ...[
                                    const SizedBox(width: 8),
                                    const Expanded(
                                      child: Text(
                                        'Chọn hoặc nhập mã',
                                        textAlign: TextAlign.end,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(
                                          fontSize: 12.5,
                                          color: Color(0xFF888888),
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 4),
                                  ],
                                  const Icon(
                                    Icons.arrow_forward_ios,
                                    size: 13,
                                    color: Color(0xFF9E9E9E),
                                  ),
                                ],
                              ),
                            ),
                          );
                        },
                      ),

                    ],
                  ),
                ),
              );
            }),

            _buildPaymentMethodSection(),
            const SizedBox(height: 14),
            _buildVoucherSection(),

            const SizedBox(height: 14),

            // Card 6: Chi tiết thanh toán (Matching Image 4)
            _buildQuoteBreakdownSection(payableTotal),

            const SizedBox(height: 14),

            // Terms and conditions checkbox (Matching Image 4)
            Row(
              children: [
                Checkbox(
                  value: _agreedTerms,
                  activeColor: AppColors.primary,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(4),
                  ),
                  onChanged: (val) {
                    setState(() => _agreedTerms = val ?? true);
                  },
                ),
                Expanded(
                  child: Wrap(
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      GestureDetector(
                        onTap: () {
                          setState(() => _agreedTerms = !_agreedTerms);
                        },
                        child: const Text(
                          'Tôi đồng ý với ',
                          style: TextStyle(
                            fontSize: 13,
                            color: AppColors.textPrimary,
                          ),
                        ),
                      ),
                      GestureDetector(
                        onTap: () async {
                          final agreed = await Navigator.push<bool>(
                            context,
                            MaterialPageRoute(
                              builder: (_) => const OrderTermsPage(),
                            ),
                          );
                          if (agreed == true && mounted) {
                            setState(() => _agreedTerms = true);
                          }
                        },
                        child: const Text(
                          'Điều khoản đặt hàng',
                          style: TextStyle(
                            fontSize: 13,
                            color: AppColors.primary,
                            decoration: TextDecoration.underline,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),

            const SizedBox(height: 32),
          ],
        ),
      ),
    );
  }

  Widget _buildAddressCard() {
    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(4),
        border: Border.all(color: Colors.grey.shade200, width: 0.8),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withAlpha(5),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: Padding(
        padding: const EdgeInsets.all(14.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  width: 32,
                  height: 32,
                  decoration: BoxDecoration(
                    color: const Color(0xFFFFF0F0),
                    borderRadius: BorderRadius.circular(4),
                  ),
                  child: const Center(
                    child: Icon(
                      Icons.location_on,
                      color: AppColors.primary,
                      size: 18,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                const Text(
                  'Địa chỉ nhận hàng',
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 15,
                    color: AppColors.textPrimary,
                  ),
                ),
                const SizedBox(width: 8),
                if (_selectedAddress != null &&
                    _selectedAddress!['is_default'] == true)
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 6,
                      vertical: 2,
                    ),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFFF0F0),
                      borderRadius: BorderRadius.circular(4),
                    ),
                    child: const Text(
                      'Mặc định',
                      style: TextStyle(
                        color: AppColors.primary,
                        fontSize: 10.5,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ),
                const Spacer(),
                if (_addresses.isNotEmpty)
                  InkWell(
                    onTap: _submittingOrder
                        ? null
                        : () => _showAddressSelector(context),
                    child: Row(
                      children: const [
                        Text(
                          'Thay đổi',
                          style: TextStyle(
                            color: AppColors.primary,
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        Icon(
                          Icons.chevron_right,
                          size: 16,
                          color: AppColors.primary,
                        ),
                      ],
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 10),
            if (_loadingAddresses)
              const Text('Đang tải địa chỉ...')
            else if (_addressError != null)
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    _addressError!,
                    style: const TextStyle(color: Colors.red, fontSize: 13),
                  ),
                  const SizedBox(height: 6),
                  OutlinedButton(
                    onPressed: _loadAddresses,
                    child: const Text('Thử tải lại địa chỉ'),
                  ),
                ],
              )
            else if (_selectedAddress == null)
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Bạn chưa có địa chỉ nhận hàng nào.',
                    style: TextStyle(color: Colors.red, fontSize: 13),
                  ),
                  const SizedBox(height: 6),
                  OutlinedButton(
                    onPressed: () async {
                      await Navigator.pushNamed(context, '/address-form');
                      if (mounted) _loadAddresses();
                    },
                    child: const Text('Thêm địa chỉ mới'),
                  ),
                ],
              )
            else ...[
              Text(
                '${_selectedAddress!['recipient_name']} • ${_selectedAddress!['phone']}',
                style: const TextStyle(
                  fontWeight: FontWeight.bold,
                  fontSize: 14,
                  color: AppColors.textPrimary,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                [
                  _selectedAddress!['line1'] ?? _selectedAddress!['street'],
                  _selectedAddress!['ward'],
                  _selectedAddress!['district'],
                  _selectedAddress!['city'] ?? _selectedAddress!['province'],
                ].map((part) => part?.toString().trim() ?? '').where((part) => part.isNotEmpty).join(', '),
                style: TextStyle(
                  color: Colors.grey.shade700,
                  fontSize: 13,
                  height: 1.3,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildPaymentMethodSection() {
    final current = _paymentMethods.values.firstOrNull ?? 'COD';
    return Container(
      decoration: AppDecorations.card(radius: 4),
      padding: const EdgeInsets.fromLTRB(14, 14, 14, 6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            'Phương thức thanh toán',
            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14.5),
          ),
          const SizedBox(height: 6),
          _buildPaymentOption(
            value: 'COD',
            icon: Icons.payments_outlined,
            label: 'Thanh toán khi nhận hàng',
            isSelected: current == 'COD',
          ),
          const Divider(height: 1, color: Color(0xFFF1F3F5)),
          _buildPaymentOption(
            value: 'SANDBOX',
            icon: Icons.qr_code_2_outlined,
            label: 'Chuyển khoản QR',
            isSelected: current == 'SANDBOX',
          ),
          const Divider(height: 1, color: Color(0xFFF1F3F5)),
          _buildPaymentOption(
            value: 'WALLET',
            icon: Icons.account_balance_wallet_outlined,
            label: 'Ví số dư (${formatVnd(_walletBalance)})',
            isSelected: current == 'WALLET',
          ),
          if (current == 'WALLET') ...[
            _buildWalletCheckoutNotice(),
            const SizedBox(height: 8),
          ],
        ],
      ),
    );
  }

  Widget _buildWalletCheckoutNotice() {
    final payableTotal = (_quote?['payable_total_vnd'] as num?)?.toInt() ?? 0;
    final hasEnough = _walletBalance >= payableTotal;
    final shortage = payableTotal > _walletBalance ? payableTotal - _walletBalance : 0;

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: hasEnough ? const Color(0xFFECFDF5) : const Color(0xFFFFFBEB),
        borderRadius: BorderRadius.circular(4),
        border: Border.all(
          color: hasEnough ? const Color(0xFFA7F3D0) : const Color(0xFFFDE68A),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                Icons.account_balance_wallet_rounded,
                size: 16,
                color: hasEnough
                    ? const Color(0xFF047857)
                    : const Color(0xFFB45309),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  'Số dư ví: ${_formatPrice(_walletBalance)}',
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w700,
                    color: hasEnough
                        ? const Color(0xFF065F46)
                        : const Color(0xFF92400E),
                  ),
                ),
              ),
              InkWell(
                onTap: () {
                  Navigator.pushNamed(context, '/customer/wallet').then((_) {
                    if (mounted) _fetchWalletBalance();
                  });
                },
                child: Text(
                  'Quản lý ví ↗',
                  style: TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w700,
                    color: hasEnough
                        ? const Color(0xFF047857)
                        : const Color(0xFF6D28D9),
                    decoration: TextDecoration.underline,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          if (hasEnough)
            Text(
              'Số dư ví đủ thanh toán. Bấm Đặt hàng sẽ trừ ${_formatPrice(payableTotal)} từ ví.',
              style: const TextStyle(
                fontSize: 11.5,
                color: Color(0xFF047857),
                height: 1.35,
              ),
            )
          else
            Row(
              children: [
                Expanded(
                  child: Text(
                    'Số dư chưa đủ (cần ${_formatPrice(payableTotal)}, còn thiếu ${_formatPrice(shortage)}).',
                    style: const TextStyle(
                      fontSize: 11.5,
                      color: Color(0xFF92400E),
                      height: 1.35,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                TextButton(
                  onPressed: () => _openWalletTopup(shortage: shortage),
                  style: TextButton.styleFrom(
                    backgroundColor: const Color(0xFF6D28D9),
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                    minimumSize: Size.zero,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  ),
                  child: const Text(
                    'Nạp tiền ngay',
                    style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700),
                  ),
                ),
              ],
            ),
        ],
      ),
    );
  }

  Widget _buildPaymentOption({
    required String value,
    required IconData icon,
    required String label,
    required bool isSelected,
  }) {
    return Semantics(
      inMutuallyExclusiveGroup: true,
      checked: isSelected,
      child: InkWell(
        key: Key('payment_$value'),
        onTap: _submittingOrder || isSelected
            ? null
            : () {
                setState(() {
                  for (final storeId in _paymentMethods.keys) {
                    _paymentMethods[storeId] = value;
                  }
                });
                _fetchQuote();
              },
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 12),
          child: Row(
            children: [
              Icon(icon, size: 20, color: AppColors.primary),
              const SizedBox(width: 10),
              Expanded(child: Text(label, style: const TextStyle(fontSize: 14))),
              Icon(
                isSelected ? Icons.check_circle : Icons.circle_outlined,
                size: 20,
                color: isSelected ? AppColors.primary : const Color(0xFFBDBDBD),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _openVoucherPage(
    BuildContext context, {
    String? targetStoreId,
    bool onlyPlatform = false,
  }) async {
    if (_suggestedVouchers.isEmpty && !_loadingVouchers) {
      await _fetchSuggestedVouchers();
    }
    if (!context.mounted) return;
    final storeIds = <String>{
      ...?widget.initialSelectedItems
          ?.map((e) => e['store_id']?.toString() ?? '')
          .where((id) => id.isNotEmpty),
      if (_quote != null && _quote!['stores'] is List)
        ...(_quote!['stores'] as List)
            .map((s) => s is Map ? (s['store_id']?.toString() ?? s['id']?.toString() ?? '') : '')
            .where((id) => id.isNotEmpty),
      ..._paymentMethods.keys.where((k) => k.isNotEmpty),
    }.toList();

    final storeNames = <String, String>{};
    if (widget.initialSelectedItems != null) {
      for (final item in widget.initialSelectedItems!) {
        final sid = item['store_id']?.toString() ?? '';
        final sname = item['store_name']?.toString() ?? '';
        if (sid.isNotEmpty && sname.isNotEmpty) {
          storeNames[sid] = sname;
        }
      }
    }
    if (_quote != null && _quote!['stores'] is List) {
      for (final s in (_quote!['stores'] as List)) {
        if (s is Map) {
          final sid = s['store_id']?.toString() ?? s['id']?.toString() ?? '';
          final sname = s['store_name']?.toString() ?? s['name']?.toString() ?? '';
          if (sid.isNotEmpty && sname.isNotEmpty) {
            storeNames[sid] = sname;
          }
        }
      }
    }
    for (final sid in storeIds) {
      if (!storeNames.containsKey(sid) || storeNames[sid]!.isEmpty) {
        final cached = ApiClient.getStoreNameStatic(sid);
        storeNames[sid] = (cached != null && cached.isNotEmpty) ? cached : 'Cửa hàng';
      }
    }

    final result = await Navigator.push<VoucherSelectionResult>(
      context,
      MaterialPageRoute(
        builder: (_) => VoucherSelectionPage(
          suggestedVouchers: _suggestedVouchers,
          initialPlatformVoucher: _appliedPlatformVoucher,
          initialStoreVouchers: Map<String, String>.from(_storeVouchers),
          payableTotal: (_quote?['payable_total_vnd'] as num?)?.toInt() ?? 0,
          storeNames: storeNames,
          targetStoreId: targetStoreId,
          onlyPlatform: onlyPlatform,
          cartItemIds: widget.cartItemIds,
          buyNow: widget.buyNow,
          addressId: _selectedAddress?['id']?.toString(),
          paymentMethods: _apiPaymentMethods(),
          initialOptimality: _voucherOptimality,
          initialDiscountTotalVnd: _suggestedDiscountTotalVnd,
          initialNetGoodsTotalVnd: _suggestedNetGoodsTotalVnd,
          initialQuote: _quote,
          onValidateCode: (code) async {
            final client = ref.read(apiProvider);
            final addressId = _selectedAddress?['id']?.toString() ?? '';
            final apiMethods = _apiPaymentMethods();
            // 1. Test platform voucher
            try {
              final res = await client.quoteCheckout(
                cartItemIds: widget.cartItemIds,
                source: widget.source,
                buyNow: widget.buyNow,
                addressId: addressId,
                paymentMethods: apiMethods,
                storeVouchers: Map<String, String>.from(_storeVouchers),
                platformVoucherCode: code,
              );
              int platDiscount = 0;
              if (res['stores'] is List) {
                for (final s in (res['stores'] as List)) {
                  if (s is! Map) continue;
                  platDiscount += (s['platform_discount_vnd'] as num?)?.toInt() ??
                      (s['platform_voucher_discount_vnd'] as num?)?.toInt() ??
                      (s['amounts']?['platform_discount_vnd'] as num?)?.toInt() ??
                      0;
                }
              }
              if (platDiscount > 0) {
                return {
                  'valid': true,
                  'code': code.toUpperCase(),
                  'scope': 'PLATFORM',
                  'discount_value': platDiscount,
                };
              }
            } catch (_) {}

            // 2. Try as store voucher for each store
            for (final sId in storeIds) {
              try {
                final testStoreVouchers = Map<String, String>.from(_storeVouchers);
                testStoreVouchers[sId] = code;
                final res = await client.quoteCheckout(
                  cartItemIds: widget.cartItemIds,
                  source: widget.source,
                  buyNow: widget.buyNow,
                  addressId: addressId,
                  paymentMethods: apiMethods,
                  storeVouchers: testStoreVouchers,
                  platformVoucherCode: _appliedPlatformVoucher,
                );
                int storeDiscount = 0;
                if (res['stores'] is List) {
                  for (final s in (res['stores'] as List)) {
                    if (s is! Map) continue;
                    final sidMatch =
                        (s['store_id']?.toString() ?? s['id']?.toString() ?? '') == sId;
                    if (!sidMatch) continue;
                    storeDiscount += (s['store_discount_vnd'] as num?)?.toInt() ??
                        (s['store_voucher_discount_vnd'] as num?)?.toInt() ??
                        (s['amounts']?['store_discount_vnd'] as num?)?.toInt() ??
                        0;
                  }
                }
                if (storeDiscount > 0) {
                  return {
                    'valid': true,
                    'code': code.toUpperCase(),
                    'scope': 'STORE',
                    'store_id': sId,
                    'discount_value': storeDiscount,
                  };
                }
              } catch (_) {}
            }
            return null;
          },
        ),
      ),
    );

    if (result != null && mounted) {
      setState(() {
        _triedAutomaticVouchers = true;
        _voucherInlineError = null;
        if (result.optimality != null) _voucherOptimality = result.optimality;
        if (result.discountTotalVnd != null) {
          _suggestedDiscountTotalVnd = result.discountTotalVnd;
        }
        if (result.netGoodsTotalVnd != null) {
          _suggestedNetGoodsTotalVnd = result.netGoodsTotalVnd;
        }
        if (onlyPlatform && result.quote == null) {
          _appliedPlatformVoucher = result.platformVoucher;
          _platformVoucherController.text = result.platformVoucher ?? '';
        } else if (targetStoreId != null && result.quote == null) {
          if (result.storeVouchers.containsKey(targetStoreId)) {
            _storeVouchers[targetStoreId] = result.storeVouchers[targetStoreId]!;
          } else {
            _storeVouchers.remove(targetStoreId);
          }
        } else {
          _appliedPlatformVoucher = result.platformVoucher;
          _platformVoucherController.text = result.platformVoucher ?? '';
          _storeVouchers.clear();
          _storeVouchers.addAll(result.storeVouchers);
        }
      });
      if (result.quote == null || !_applyCanonicalQuoteMap(result.quote!)) {
        _fetchQuote();
      }
    }
  }

  String _formatKDiscount(int amount) {
    final k = amount / 1000.0;
    if (k == k.roundToDouble()) {
      return '-${k.toInt()}kđ';
    } else {
      final s = k.toStringAsFixed(2).replaceAll(RegExp(r'0+$'), '').replaceAll(RegExp(r'\.$'), '');
      return '-${s.replaceAll('.', ',')}kđ';
    }
  }

  Widget _buildVoucherSection() {
    final applied = _appliedPlatformVoucher?.isNotEmpty == true;
    var discount = 0;
    for (final store in (_quote?['stores'] as List? ?? const [])) {
      discount += (store['platform_voucher_discount_vnd'] as num?)?.toInt() ??
          (store['amounts']?['platform_discount_vnd'] as num?)?.toInt() ??
          0;
    }
    return Container(
      decoration: AppDecorations.card(radius: 4),
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          key: const Key('checkout_voucher_field'),
          onTap: _submittingOrder
              ? null
              : () => _openVoucherPage(context, onlyPlatform: true),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Icon(
                      Icons.confirmation_num_outlined,
                      size: 18,
                      color: AppColors.primary,
                    ),
                    const SizedBox(width: 8),
                    const Text(
                      'PBL6 Voucher',
                      style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14.5),
                    ),
                    if (_loadingVouchers || _validatingVouchers || applied)
                      const Spacer()
                    else
                      const SizedBox(width: 8),
                    if (_loadingVouchers || _validatingVouchers)
                      const SizedBox(
                        width: 14,
                        height: 14,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    else if (applied)
                      _buildTicketBadge(
                        text: discount > 0 ? _formatKDiscount(discount) : 'Đã chọn',
                        color: const Color(0xFF26AA99),
                      )
                    else
                      const Expanded(
                        child: Text(
                          'Chọn hoặc nhập mã',
                          textAlign: TextAlign.end,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(fontSize: 12.5, color: Color(0xFF757575)),
                        ),
                      ),
                    const SizedBox(width: 4),
                    const Icon(Icons.arrow_forward_ios, size: 13, color: Color(0xFF9E9E9E)),
                  ],
                ),
                if (_voucherInlineError != null) ...[
                  const SizedBox(height: 6),
                  Text(
                    _voucherInlineError!,
                    style: const TextStyle(fontSize: 12, color: Color(0xFFDC2626)),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildTicketBadge({
    required String text,
    required Color color,
  }) {
    return CustomPaint(
      painter: _TicketNotchPainter(
        borderColor: color,
        notchRadius: 3.5,
        borderWidth: 1.2,
      ),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3.5),
        child: Text(
          text,
          style: TextStyle(
            color: color,
            fontSize: 12,
            fontWeight: FontWeight.w600,
            letterSpacing: 0.1,
          ),
        ),
      ),
    );
  }


  Widget _buildQuoteBreakdownSection(int payableTotal) {
    int subtotal = 0;
    int shippingFee = 0;
    int storeVch = 0;
    int platVch = 0;

    if (_quote != null && _quote!['stores'] is List) {
      for (final sq in (_quote!['stores'] as List)) {
        subtotal += (sq['items_subtotal_vnd'] as num?)?.toInt() ??
            (sq['amounts']?['goods_vnd'] as num?)?.toInt() ??
            0;
        shippingFee += (sq['shipping_fee_vnd'] as num?)?.toInt() ??
            (sq['amounts']?['shipping_vnd'] as num?)?.toInt() ??
            0;
        storeVch += (sq['store_voucher_discount_vnd'] as num?)?.toInt() ??
            (sq['amounts']?['store_discount_vnd'] as num?)?.toInt() ??
            0;
        platVch += (sq['platform_voucher_discount_vnd'] as num?)?.toInt() ??
            (sq['amounts']?['platform_discount_vnd'] as num?)?.toInt() ??
            0;
      }
    } else {
      for (final item in widget.initialSelectedItems ?? []) {
        final price = (item['unit_price_vnd'] as num?)?.toInt() ??
            (item['price_vnd'] as num?)?.toInt() ??
            0;
        final qty = (item['quantity'] as num?)?.toInt() ?? 1;
        subtotal += price * qty;
      }
    }

    final totalCount = widget.initialSelectedItems?.length ?? widget.cartItemIds.length;

    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(4),
        border: Border.all(color: Colors.grey.shade200, width: 0.8),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withAlpha(5),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: Padding(
        padding: const EdgeInsets.all(14.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: const [
                Text(
                  'Chi tiết thanh toán',
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 14.5,
                    color: AppColors.textPrimary,
                  ),
                ),
              ],
            ),
            const Divider(height: 20, color: Color(0xFFF1F3F5)),

            if (_loadingQuote)
              const Center(
                child: Padding(
                  padding: EdgeInsets.all(16.0),
                  child: CircularProgressIndicator(color: AppColors.primary),
                ),
              )
            else if (_quoteError != null)
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    _quoteError!,
                    style: const TextStyle(color: Colors.red, fontSize: 13),
                  ),
                  const SizedBox(height: 8),
                  OutlinedButton.icon(
                    onPressed: _submittingOrder ? null : _fetchQuote,
                    icon: const Icon(Icons.refresh),
                    label: const Text('Cập nhật báo giá'),
                  ),
                ],
              )
            else ...[
              _buildSummaryRow(
                'Tổng tiền hàng ($totalCount sản phẩm)',
                _formatPrice(subtotal),
              ),
              if (shippingFee > 0)
                _buildSummaryRow(
                  'Phí vận chuyển',
                  _formatPrice(shippingFee),
                ),
              if (storeVch > 0)
                _buildSummaryRow(
                  'Voucher của Shop',
                  '-${_formatPrice(storeVch)}',
                  isDiscount: true,
                ),
              if (platVch > 0)
                _buildSummaryRow(
                  'PBL6 Voucher',
                  '-${_formatPrice(platVch)}',
                  isDiscount: true,
                ),
              const Divider(height: 18, color: Color(0xFFF1F3F5)),
              _buildSummaryRow(
                'Tổng thanh toán',
                _formatPrice(payableTotal > 0 ? payableTotal : subtotal),
                isTotal: true,
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildSummaryRow(
    String label,
    String value, {
    bool isDiscount = false,
    bool isTotal = false,
  }) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4.0),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Expanded(
            child: Text(
              label,
              style: TextStyle(
                fontSize: isTotal ? 14 : 13,
                fontWeight: isTotal ? FontWeight.bold : FontWeight.normal,
                color: isTotal ? AppColors.textPrimary : AppColors.textSecondary,
              ),
            ),
          ),
          const SizedBox(width: 8),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                value,
                style: TextStyle(
                  fontSize: isTotal ? 17 : 13.5,
                  fontWeight: isTotal ? FontWeight.bold : FontWeight.w600,
                  color: isDiscount
                      ? Colors.green
                      : (isTotal ? AppColors.primary : AppColors.textPrimary),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  void _showAddressSelector(BuildContext context) {
    showModalBottomSheet(
      context: context,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(4)),
      ),
      builder: (_) {
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(16.0),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Expanded(
                      child: Text(
                        'Chọn địa chỉ nhận hàng',
                        style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold),
                      ),
                    ),
                    TextButton.icon(
                      onPressed: () async {
                        Navigator.pop(context);
                        final created =
                            await Navigator.pushNamed(this.context, '/address-form');
                        if (created == true && mounted) {
                          _loadAddresses();
                        }
                      },
                      icon: const Icon(Icons.add, size: 18),
                      label: const Text('Thêm mới'),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Flexible(
                  child: ListView.separated(
                    shrinkWrap: true,
                    itemCount: _addresses.length,
                    separatorBuilder: (context, index) => const Divider(),
                    itemBuilder: (context, idx) {
                      final addr = _addresses[idx];
                      final isSelected = addr['id'] == _selectedAddress?['id'];

                      return ListTile(
                        leading: Icon(
                          isSelected
                              ? Icons.check_circle
                              : Icons.radio_button_unchecked,
                          color: isSelected
                              ? AppColors.primary
                              : Colors.grey,
                        ),
                        title: Text(
                          '${addr['recipient_name']} (${addr['phone']})',
                          style: const TextStyle(fontWeight: FontWeight.bold),
                        ),
                        subtitle: Text(
                          '${addr['line1'] ?? addr['street']}, ${addr['ward']}, ${addr['district']}, ${addr['city'] ?? addr['province']}',
                        ),
                        onTap: () {
                          setState(() => _selectedAddress = addr);
                          Navigator.pop(context);
                          _fetchQuote();
                          _fetchSuggestedVouchers();
                        },
                      );
                    },
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

class _TicketNotchPainter extends CustomPainter {
  final Color borderColor;
  final double notchRadius;
  final double cornerRadius = 2.0;
  final double borderWidth;

  _TicketNotchPainter({
    required this.borderColor,
    this.notchRadius = 3.5,
    this.borderWidth = 1.2,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = borderColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = borderWidth;

    final w = size.width;
    final h = size.height;
    final r = cornerRadius;
    final nr = notchRadius;
    final centerY = h / 2;

    final path = Path();
    // Start at top-left after corner
    path.moveTo(r, 0);
    // Top border
    path.lineTo(w - r, 0);
    // Top-right corner
    path.arcToPoint(Offset(w, r), radius: Radius.circular(r));
    // Right border down to notch
    path.lineTo(w, centerY - nr);
    // Right notch inward (leftwards)
    path.arcToPoint(
      Offset(w, centerY + nr),
      radius: Radius.circular(nr),
      clockwise: false,
    );
    // Right border down to bottom-right corner
    path.lineTo(w, h - r);
    // Bottom-right corner
    path.arcToPoint(Offset(w - r, h), radius: Radius.circular(r));
    // Bottom border
    path.lineTo(r, h);
    // Bottom-left corner
    path.arcToPoint(Offset(0, h - r), radius: Radius.circular(r));
    // Left border up to notch
    path.lineTo(0, centerY + nr);
    // Left notch inward (rightwards)
    path.arcToPoint(
      Offset(0, centerY - nr),
      radius: Radius.circular(nr),
      clockwise: false,
    );
    // Left border up to top-left corner
    path.lineTo(0, r);
    // Top-left corner
    path.arcToPoint(Offset(r, 0), radius: Radius.circular(r));

    canvas.drawPath(path, paint);
  }

  @override
  bool shouldRepaint(covariant _TicketNotchPainter oldDelegate) {
    return oldDelegate.borderColor != borderColor ||
        oldDelegate.notchRadius != notchRadius ||
        oldDelegate.borderWidth != borderWidth;
  }
}
