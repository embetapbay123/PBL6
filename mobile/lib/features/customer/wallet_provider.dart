import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../main.dart';

/// Supported Vietnamese bank options for linking and withdrawing from wallet.
class VietnamBankOption {
  const VietnamBankOption({required this.code, required this.name});
  final String code;
  final String name;
}

const List<VietnamBankOption> kVietnamBanks = [
  VietnamBankOption(code: 'VCB', name: 'Vietcombank (Ngoại thương)'),
  VietnamBankOption(code: 'MB', name: 'MB Bank (Quân đội)'),
  VietnamBankOption(code: 'TCB', name: 'Techcombank (Kỹ thương)'),
  VietnamBankOption(code: 'BIDV', name: 'BIDV (Đầu tư & Phát triển)'),
  VietnamBankOption(code: 'CTG', name: 'VietinBank (Công thương)'),
  VietnamBankOption(code: 'ACB', name: 'ACB (Á Châu)'),
  VietnamBankOption(code: 'VPB', name: 'VPBank (Việt Nam Thịnh Vượng)'),
  VietnamBankOption(code: 'TPB', name: 'TPBank (Tiên Phong)'),
];

const List<int> kWalletTopupPresets = [
  50000,
  100000,
  200000,
  500000,
  1000000,
];

class WalletBankLink {
  const WalletBankLink({
    required this.id,
    required this.bankCode,
    required this.accountNumber,
    required this.accountHolder,
    required this.isDefault,
    this.linkedAt,
  });

  final String id;
  final String bankCode;
  final String accountNumber;
  final String accountHolder;
  final bool isDefault;
  final String? linkedAt;

  String get maskedTail => accountNumber.length > 4
      ? accountNumber.substring(accountNumber.length - 4)
      : accountNumber;

  factory WalletBankLink.fromJson(Map<String, dynamic> json) {
    return WalletBankLink(
      id: json['id']?.toString() ?? '',
      bankCode: json['bank_code']?.toString() ?? '',
      accountNumber: json['account_number']?.toString() ?? '',
      accountHolder: json['account_holder']?.toString() ?? '',
      isDefault: json['is_default'] == true,
      linkedAt: json['linked_at']?.toString(),
    );
  }
}

class WalletTransaction {
  const WalletTransaction({
    required this.id,
    required this.type,
    required this.amountVnd,
    required this.balanceAfterVnd,
    required this.referenceCode,
    required this.description,
    required this.status,
    required this.createdAt,
    this.orderId,
  });

  final String id;
  final String type; // TOPUP | REFUND | PAYMENT | WITHDRAW
  final int amountVnd;
  final int balanceAfterVnd;
  final String referenceCode;
  final String description;
  final String status; // COMPLETED | PENDING | FAILED
  final String createdAt;
  final String? orderId;

  bool get isCredit => type == 'TOPUP' || type == 'REFUND';

  factory WalletTransaction.fromJson(Map<String, dynamic> json) {
    return WalletTransaction(
      id: json['id']?.toString() ?? '',
      type: (json['type'] ?? '').toString().toUpperCase(),
      amountVnd: (json['amount_vnd'] as num?)?.toInt() ?? 0,
      balanceAfterVnd: (json['balance_after_vnd'] as num?)?.toInt() ?? 0,
      referenceCode: json['reference_code']?.toString() ?? '',
      description: json['description']?.toString() ?? '',
      status: (json['status'] ?? 'COMPLETED').toString().toUpperCase(),
      createdAt: json['created_at']?.toString() ?? '',
      orderId: json['order_id']?.toString(),
    );
  }
}

class WalletTopupQr {
  const WalletTopupQr({
    required this.referenceCode,
    required this.amountVnd,
    required this.qrUrl,
    required this.bankAccount,
    required this.bankName,
    required this.expiresAt,
    required this.instructions,
  });

  final String referenceCode;
  final int amountVnd;
  final String qrUrl;
  final String bankAccount;
  final String bankName;
  final String expiresAt;
  final String instructions;

  factory WalletTopupQr.fromJson(Map<String, dynamic> json) {
    return WalletTopupQr(
      referenceCode: json['reference_code']?.toString() ?? '',
      amountVnd: (json['amount_vnd'] as num?)?.toInt() ?? 0,
      qrUrl: json['qr_url']?.toString() ?? '',
      bankAccount: json['bank_account']?.toString() ?? '',
      bankName: json['bank_name']?.toString() ?? '',
      expiresAt: json['expires_at']?.toString() ?? '',
      instructions: json['instructions']?.toString() ?? '',
    );
  }
}

class WalletState {
  const WalletState({
    this.balanceVnd = 0,
    this.status = 'ACTIVE',
    this.bankLinks = const [],
    this.transactions = const [],
    this.isLoading = false,
    this.error,
  });

  final int balanceVnd;
  final String status;
  final List<WalletBankLink> bankLinks;
  final List<WalletTransaction> transactions;
  final bool isLoading;
  final String? error;

  WalletState copyWith({
    int? balanceVnd,
    String? status,
    List<WalletBankLink>? bankLinks,
    List<WalletTransaction>? transactions,
    bool? isLoading,
    String? error,
    bool clearError = false,
  }) {
    return WalletState(
      balanceVnd: balanceVnd ?? this.balanceVnd,
      status: status ?? this.status,
      bankLinks: bankLinks ?? this.bankLinks,
      transactions: transactions ?? this.transactions,
      isLoading: isLoading ?? this.isLoading,
      error: clearError ? null : (error ?? this.error),
    );
  }

  factory WalletState.fromJson(Map<String, dynamic> json) {
    final bal = (json['balance_vnd'] as num?)?.toInt() ??
        (json['balance'] as num?)?.toInt() ??
        (json['amount_vnd'] as num?)?.toInt() ??
        0;
    final links = (json['bank_links'] as List? ?? [])
        .whereType<Map>()
        .map((e) => WalletBankLink.fromJson(Map<String, dynamic>.from(e)))
        .toList();
    final txs = (json['transactions'] as List? ?? [])
        .whereType<Map>()
        .map((e) => WalletTransaction.fromJson(Map<String, dynamic>.from(e)))
        .toList();
    return WalletState(
      balanceVnd: bal,
      status: (json['status'] ?? 'ACTIVE').toString(),
      bankLinks: links,
      transactions: txs,
      isLoading: false,
    );
  }
}

class WalletNotifier extends StateNotifier<WalletState> {
  WalletNotifier(this._ref) : super(const WalletState(isLoading: true));

  final Ref _ref;
  Future<void>? _inFlight;

  Future<void> reload({bool silent = false}) {
    if (_inFlight != null) return _inFlight!;
    final future = _fetch(silent: silent);
    _inFlight = future;
    return future.whenComplete(() {
      if (_inFlight == future) _inFlight = null;
    });
  }

  Future<void> _fetch({bool silent = false}) async {
    if (!mounted) return;
    final client = _ref.read(apiProvider);
    if (!client.isAuthenticated) {
      if (mounted) {
        state = const WalletState(isLoading: false);
      }
      return;
    }
    if (!silent && mounted) {
      state = state.copyWith(isLoading: true, clearError: true);
    }
    try {
      final res = await client.getWallet();
      if (!mounted) return;
      final parsed = WalletState.fromJson(res);
      state = parsed;
    } catch (e) {
      if (!mounted) return;
      state = state.copyWith(isLoading: false, error: errorMessage(e));
    }
  }

  void _syncLegacyBalanceProvider() {
    if (!mounted) return;
    _ref.invalidate(walletBalanceProvider);
  }

  Future<WalletTopupQr> createTopupQr(int amountVnd) async {
    final res = await _ref.read(apiProvider).createWalletTopupQr(amountVnd);
    return WalletTopupQr.fromJson(res);
  }

  Future<void> addBankLink({
    required String bankCode,
    required String accountNumber,
    required String accountHolder,
    bool isDefault = false,
  }) async {
    await _ref.read(apiProvider).addWalletBankLink(
          bankCode: bankCode,
          accountNumber: accountNumber,
          accountHolder: accountHolder,
          isDefault: isDefault,
        );
    await reload();
    _syncLegacyBalanceProvider();
  }

  Future<void> deleteBankLink(String id) async {
    await _ref.read(apiProvider).deleteWalletBankLink(id);
    await reload();
    _syncLegacyBalanceProvider();
  }

  Future<Map<String, dynamic>> withdraw({
    required int amountVnd,
    String? bankLinkId,
    String? bankCode,
    String? accountNumber,
    String? accountHolder,
  }) async {
    final res = await _ref.read(apiProvider).withdrawFromWallet(
          amountVnd: amountVnd,
          bankLinkId: bankLinkId,
          bankCode: bankCode,
          accountNumber: accountNumber,
          accountHolder: accountHolder,
        );
    await reload();
    _syncLegacyBalanceProvider();
    return res;
  }

  Future<Map<String, dynamic>> payOrder(String orderId) async {
    final res = await _ref.read(apiProvider).payOrderWithWallet(orderId);
    await reload(silent: true);
    _syncLegacyBalanceProvider();
    return res;
  }
}

final walletProvider =
    StateNotifierProvider<WalletNotifier, WalletState>((ref) {
  final notifier = WalletNotifier(ref);
  ref.listen<AsyncValue<Map<String, dynamic>>>(
    profileProvider,
    (_, _) {
      Future.microtask(() => notifier.reload(silent: true));
    },
    fireImmediately: true,
  );
  return notifier;
});
