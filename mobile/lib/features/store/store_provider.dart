import 'dart:convert';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../main.dart';
import 'store_model.dart';

/// Provider for fetching Store Profile details and stats from server
final storeProfileProvider = FutureProvider.family<StoreProfile, (String, String)>(
  (ref, args) async {
    final (storeId, defaultName) = args;
    final client = ref.read(apiProvider);
    final data = await client.getStore(storeId);
    return StoreProfile.fromJson(data, defaultName: defaultName);
  },
);

/// Provider for fetching Store Products from server
final storeProductsListProvider = FutureProvider.family<List<Map<String, dynamic>>, String>(
  (ref, storeId) async {
    final client = ref.read(apiProvider);
    final res = await client.getStoreProducts(storeId, page: 1, size: 100);
    return (res['items'] as List? ?? const [])
        .map((e) => Map<String, dynamic>.from(e as Map))
        .toList();
  },
);

/// Provider for server-side search and sorting of a Store's products
final storeProductsQueryProvider = FutureProvider.family<List<Map<String, dynamic>>, String>(
  (ref, queryKey) async {
    final params = jsonDecode(queryKey) as Map<String, dynamic>;
    final storeId = params['store_id']?.toString() ?? '';
    if (storeId.isEmpty) return [];
    final client = ref.read(apiProvider);
    final res = await client.getStoreProducts(
      storeId,
      q: params['q'] as String?,
      categoryId: params['category_id'] as String?,
      sort: params['sort'] as String?,
      page: (params['page'] as int?) ?? 1,
      size: (params['size'] as int?) ?? 100,
    );
    final items = res['items'] as List?;
    if (items != null) {
      return items.map((e) => Map<String, dynamic>.from(e as Map)).toList();
    }
    return [];
  },
);

/// Provider for fetching Store Vouchers from server
final storeVouchersListProvider = FutureProvider.family<List<StoreVoucherItem>, String>(
  (ref, storeId) async {
    final client = ref.read(apiProvider);
    try {
      final items = await client.getStoreVouchers(storeId);
      if (items.isNotEmpty) {
        return items.map((e) => StoreVoucherItem.fromJson(e)).toList();
      }
    } catch (_) {}
    return const [];
  },
);

/// Whether the Shop is taking orders now (`GET /stores/:id/opening`).
final storeOpeningProvider =
    FutureProvider.autoDispose.family<Map<String, dynamic>, String>(
  (ref, storeId) => ref.read(apiProvider).getStoreOpening(storeId),
);

/// Auth context provider returning roles & store_membership from `/me/context`.
final authContextProvider = FutureProvider<Map<String, dynamic>?>((ref) async {
  final client = ref.read(apiProvider);
  if (!client.isAuthenticated) return null;
  try {
    return await client.getAuthContext();
  } catch (_) {
    return null;
  }
});

/// Provider for fetching Public Storefront CMS sections (`GET /stores/:id/storefront`).
final publicStorefrontProvider =
    FutureProvider.family<PublicStorefrontData?, String>((ref, storeId) async {
  if (storeId.isEmpty) return null;
  final client = ref.read(apiProvider);
  try {
    final res = await client.getPublicStorefront(storeId);
    return PublicStorefrontData.fromJson(res);
  } catch (_) {
    return null;
  }
});

/// Provider for fetching Store Overview (`total` and real server `categories`).
final storeOverviewProvider =
    FutureProvider.family<Map<String, dynamic>, String>((ref, storeId) async {
  if (storeId.isEmpty) return const {};
  final client = ref.read(apiProvider);
  try {
    return await client.getStoreProducts(
      storeId,
      page: 1,
      size: 20,
      sort: 'rating',
      includeCategories: true,
    );
  } catch (_) {
    return const {};
  }
});
