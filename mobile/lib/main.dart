import 'dart:convert';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'core/api_client.dart';
import 'core/app_theme.dart';
import 'core/product_utils.dart';
import 'features/auth/login_page.dart';
import 'features/auth/register_page.dart';
import 'features/auth/verify_email_page.dart';
import 'features/auth/forgot_password_page.dart';
import 'features/auth/change_password_page.dart';
import 'features/profile/profile_page.dart';
import 'features/profile/edit_profile_page.dart';
import 'features/profile/store_messages_page.dart';
import 'features/address/address_list_page.dart';
import 'features/address/address_form_page.dart';

import 'features/catalog/catalog_page.dart';
import 'features/catalog/product_detail_page.dart';
import 'features/catalog/recently_viewed_provider.dart';
import 'features/cart/cart_page.dart';
import 'features/checkout/checkout_page.dart';
import 'features/checkout/order_success_page.dart';
import 'features/orders/order_list_page.dart';
import 'features/orders/order_detail_page.dart';
import 'features/orders/returns_page.dart';
import 'features/customer/own_reviews_page.dart';
import 'features/customer/store_application_page.dart';
import 'features/customer/customer_settings_page.dart';
import 'features/customer/favorites_page.dart';
import 'features/customer/recently_viewed_page.dart';
import 'features/customer/wallet_page.dart';
import 'features/customer/wallet_provider.dart';
import 'features/notifications/notifications_page.dart';
import 'features/profile/profile_provider.dart';
import 'features/seller/storefront_cms_page.dart';
import 'features/chat/chat_ai_modal.dart';

import 'features/store/store_provider.dart';

final Provider<ApiClient> apiProvider = Provider<ApiClient>((ref) {
  final client = ApiClient();
  client.onSessionChanged = () {
    ref.invalidate(profileProvider);
    ref.invalidate(userProfileProvider);
    ref.invalidate(userSocialStatsProvider);
    ref.invalidate(authContextProvider);
    ref.invalidate(walletBalanceProvider);
    ref.invalidate(walletProvider);
    ref.invalidate(addressListProvider);
    ref.invalidate(cartItemsProvider);
    ref.invalidate(storeUnreadMessagesCountProvider);
    ref.invalidate(recommendationProvider);
    ref.invalidate(forYouProductsProvider);
    ref.invalidate(customerOrdersProvider);
    ref.invalidate(serverNotificationsProvider);
    ref.invalidate(storeApplicationsProvider);
  };
  return client;
});

int? _parseCatalogInt(dynamic value) {
  if (value is int) return value;
  if (value is num) return value.toInt();
  if (value is String) return int.tryParse(value.trim());
  return null;
}

int _catalogSoldCount(Map<String, dynamic> p) {
  final v = p['sold_count'] ??
      p['monthly_sales'] ??
      p['sales_monthly'] ??
      p['sales'] ??
      p['sold'];
  return _parseCatalogInt(v) ?? 0;
}

double _catalogRating(Map<String, dynamic> p) {
  final rs = p['review_summary'];
  final raw = (rs is Map ? rs['average'] : null) ??
      p['rating'] ??
      p['rating_average'] ??
      p['avg_rating'];
  if (raw is num) return raw.toDouble();
  if (raw is String) return double.tryParse(raw) ?? 0.0;
  return 0.0;
}

DateTime? _catalogPublishedDate(Map<String, dynamic> p) {
  final raw = p['first_published_at'] ??
      p['published_at'] ??
      p['created_at'] ??
      p['updated_at'];
  if (raw is DateTime) return raw;
  if (raw is int) return DateTime.fromMillisecondsSinceEpoch(raw);
  if (raw != null) return DateTime.tryParse(raw.toString());
  return null;
}

void _sortCatalogPool(
  List<Map<String, dynamic>> items, {
  required String? sortParam,
  required Set<String> viewedIds,
}) {
  items.sort((a, b) {
    final aOos = isProductOutOfStock(a);
    final bOos = isProductOutOfStock(b);
    if (aOos != bOos) return aOos ? 1 : -1;

    final aId = a['id']?.toString() ?? '';
    final bId = b['id']?.toString() ?? '';
    final aViewed = viewedIds.contains(aId);
    final bViewed = viewedIds.contains(bId);

    switch (sortParam) {
      case 'best_selling':
        final salesCmp = _catalogSoldCount(b).compareTo(_catalogSoldCount(a));
        if (salesCmp != 0) return salesCmp;
        if (aViewed != bViewed) return aViewed ? 1 : -1;
        return (a['title']?.toString() ?? '').compareTo(b['title']?.toString() ?? '');
      case 'rating':
        final ratingCmp = _catalogRating(b).compareTo(_catalogRating(a));
        if (ratingCmp != 0) return ratingCmp;
        final salesCmp = _catalogSoldCount(b).compareTo(_catalogSoldCount(a));
        if (salesCmp != 0) return salesCmp;
        return (a['title']?.toString() ?? '').compareTo(b['title']?.toString() ?? '');
      case 'newest':
      default:
        // Ưu tiên sản phẩm chưa xem lên trước đã xem, sau đó tới mới nhất
        if (aViewed != bViewed) return aViewed ? 1 : -1;
        final aDate = _catalogPublishedDate(a);
        final bDate = _catalogPublishedDate(b);
        if (aDate != null && bDate != null && aDate != bDate) {
          return bDate.compareTo(aDate);
        }
        if (aDate != null && bDate == null) return -1;
        if (aDate == null && bDate != null) return 1;
        final salesCmp = _catalogSoldCount(b).compareTo(_catalogSoldCount(a));
        if (salesCmp != 0) return salesCmp;
        return (a['title']?.toString() ?? '').compareTo(b['title']?.toString() ?? '');
    }
  });
}

/// Server-filtered full product pool (cached per filter criteria, up to 1000 items)
/// used for global server-backed sorting (`best_selling`, `newest`, `rating`)
/// while `title`, `price_asc`, `price_desc` query paginated directly from server.
final filteredCatalogPoolProvider =
    FutureProvider.family<List<Map<String, dynamic>>, String>((ref, filterKey) async {
      final params = jsonDecode(filterKey) as Map<String, dynamic>;
      final client = ref.read(apiProvider);
      final q = params['q'] as String?;
      final categoryId = params['category_id'] as String?;
      final productTypeId = params['product_type_id'] as String?;
      final minPriceVnd = _parseCatalogInt(params['min_price_vnd']);
      final maxPriceVnd = _parseCatalogInt(params['max_price_vnd']);
      final ids = params['ids'] as String?;

      final first = await client.getProducts(
        q: q,
        categoryId: categoryId,
        productTypeId: productTypeId,
        minPriceVnd: minPriceVnd,
        maxPriceVnd: maxPriceVnd,
        ids: ids,
        page: 1,
        size: 100,
      );

      final allItems = <Map<String, dynamic>>[
        ...((first['items'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e)),
      ];
      final total = _parseCatalogInt(first['total']) ?? allItems.length;
      final totalPages = ((total + 99) ~/ 100).clamp(1, 10);

      if (totalPages > 1) {
        final rest = await Future.wait([
          for (int p = 2; p <= totalPages; p++)
            client.getProducts(
              q: q,
              categoryId: categoryId,
              productTypeId: productTypeId,
              minPriceVnd: minPriceVnd,
              maxPriceVnd: maxPriceVnd,
              ids: ids,
              page: p,
              size: 100,
            ),
        ]);
        for (final pageRes in rest) {
          final pageItems = (pageRes['items'] as List?) ?? [];
          allItems.addAll(
            pageItems.whereType<Map>().map((e) => Map<String, dynamic>.from(e)),
          );
        }
      }

      return allItems;
    });

final catalogProductsProvider =
    FutureProvider.family<Map<String, dynamic>, String>((ref, query) async {
      final params = query.startsWith('{')
          ? jsonDecode(query) as Map<String, dynamic>
          : {'q': query};
      final q = params['q'] as String?;
      final categoryId = params['category_id'] as String?;
      final productTypeId = params['product_type_id'] as String?;
      final minPriceVnd = _parseCatalogInt(params['min_price_vnd']);
      final maxPriceVnd = _parseCatalogInt(params['max_price_vnd']);
      final ids = params['ids'] as String?;
      final sortParam = params['sort'] as String?;
      final page = _parseCatalogInt(params['page']) ?? 1;
      final size = _parseCatalogInt(params['size']) ?? 20;

      // Server-native paginated sorts (title/relevance, price_asc, price_desc)
      if (sortParam == 'title' ||
          sortParam == 'price_asc' ||
          sortParam == 'price_desc') {
        return await ref.read(apiProvider).getProducts(
              q: q,
              categoryId: categoryId,
              productTypeId: productTypeId,
              minPriceVnd: minPriceVnd,
              maxPriceVnd: maxPriceVnd,
              ids: ids,
              sort: sortParam,
              page: page,
              size: size,
            );
      }

      // Global server-filtered sorts (best_selling, newest, rating, or default)
      if (sortParam == 'best_selling' ||
          sortParam == 'newest' ||
          sortParam == 'rating') {
        final filterKey = jsonEncode({
          'q': q,
          'category_id': categoryId,
          'product_type_id': productTypeId,
          'min_price_vnd': minPriceVnd,
          'max_price_vnd': maxPriceVnd,
          'ids': ids,
        });
        final pool = await ref.watch(filteredCatalogPoolProvider(filterKey).future);
        final viewedList = ref.watch(recentlyViewedProvider);
        final viewedIds = viewedList.map((e) => e.id).toSet();

        final inStockPool = pool.where((p) => !isProductOutOfStock(p)).toList();
        _sortCatalogPool(
          inStockPool,
          sortParam: sortParam,
          viewedIds: viewedIds,
        );

        final total = inStockPool.length;
        final safePage = page < 1 ? 1 : page;
        final start = (safePage - 1) * size;
        final pageItems = start >= total
            ? <Map<String, dynamic>>[]
            : inStockPool.sublist(start, (start + size).clamp(0, total));

        return {
          'items': pageItems,
          'total': total,
          'page': safePage,
          'size': size,
        };
      }

      // Generic fallback call (e.g. catalogProductsProvider(''))
      final res = await ref.read(apiProvider).getProducts(
            q: q,
            categoryId: categoryId,
            productTypeId: productTypeId,
            minPriceVnd: minPriceVnd,
            maxPriceVnd: maxPriceVnd,
            ids: ids,
            page: page,
            size: size,
          );
      if (res['items'] is List) {
        final viewedList = ref.watch(recentlyViewedProvider);
        final viewedIds = viewedList.map((e) => e.id).toSet();
        final items = List<Map<String, dynamic>>.from(
          (res['items'] as List).map((e) => Map<String, dynamic>.from(e as Map)),
        );
        _sortCatalogPool(items, sortParam: null, viewedIds: viewedIds);
        return {...res, 'items': items};
      }
      return res;
    });

final categoriesProvider = FutureProvider<List<Map<String, dynamic>>>((
  ref,
) async {
  return await ref.read(apiProvider).getCategories();
});

final recommendationProvider = FutureProvider<Map<String, dynamic>>((
  ref,
) async {
  return await ref.read(apiProvider).getRecommendations();
});

final forYouProductsProvider = FutureProvider<List<Map<String, dynamic>>>((ref) async {
  final client = ref.read(apiProvider);
  final viewedList = ref.watch(recentlyViewedProvider);
  final viewedIds = viewedList.map((e) => e.id).toSet();

  List<Map<String, dynamic>> prioritizeUnviewed(List<Map<String, dynamic>> products) {
    final list = List<Map<String, dynamic>>.from(products);
    list.sort((a, b) {
      final aId = a['id']?.toString() ?? '';
      final bId = b['id']?.toString() ?? '';
      final aViewed = viewedIds.contains(aId);
      final bViewed = viewedIds.contains(bId);

      // 1. Chưa xem lên trước đã xem
      if (aViewed != bViewed) {
        return aViewed ? 1 : -1;
      }

      // 2. Sản phẩm mới hơn lên trước
      final aDateStr = a['created_at'] ?? a['published_at'];
      final bDateStr = b['created_at'] ?? b['published_at'];
      if (aDateStr != null && bDateStr != null) {
        final aDate = DateTime.tryParse(aDateStr.toString());
        final bDate = DateTime.tryParse(bDateStr.toString());
        if (aDate != null && bDate != null && aDate != bDate) {
          return bDate.compareTo(aDate);
        }
      }

      return 0;
    });
    return list;
  }

  // 1. Thử lấy từ endpoint AI recommendations (yêu cầu đăng nhập Customer)
  try {
    final rec = await client.getRecommendations();
    final productIds = (rec['product_ids'] as List?)
            ?.map((e) => e.toString())
            .toList() ??
        [];
    if (productIds.isNotEmpty) {
      final fetched = await Future.wait(
        productIds.map((id) async {
          try {
            return await client.getProduct(id);
          } catch (_) {
            return null;
          }
        }),
      );

      final validRecs = fetched
          .whereType<Map<String, dynamic>>()
          .where((p) => p['status'] == 'ACTIVE')
          .toList();
      if (validRecs.isNotEmpty) return prioritizeUnviewed(validRecs);
    }
  } catch (_) {
    // Chưa đăng nhập hoặc chưa có hành vi cá nhân hóa từ AI
  }

  // 2. Lấy trực tiếp từ server danh sách sản phẩm nổi bật/mới nhất (100% từ server backend, không mock)
  try {
    final res = await client.getProducts(page: 1, size: 20);
    final items = (res['items'] as List?) ?? [];
    final activeItems = items
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .where((p) => p['status'] == 'ACTIVE')
        .toList();
    return prioritizeUnviewed(activeItems);
  } catch (_) {
    return [];
  }
});

final productThumbnailProvider =
    FutureProvider.family<String?, String>((ref, productId) async {
  if (productId.isEmpty) return null;
  final catalogAsync = ref.watch(catalogProductsProvider(''));
  final items = (catalogAsync.valueOrNull?['items'] as List?) ?? [];
  for (final p in items) {
    if ((p as Map)['id']?.toString() == productId) {
      final images = p['images'] as List?;
      if (images != null && images.isNotEmpty) {
        final first = images[0];
        return first is Map ? first['image_url']?.toString() : first?.toString();
      }
    }
  }

  // Fast resolution from cached catalog snapshot (supports offline / instant load)
  await ApiClient.loadCatalogCache();
  final cached = ApiClient.findCachedProductImage(productId: productId);
  if (cached != null && cached.isNotEmpty) return cached;

  try {
    final client = ref.read(apiProvider);
    final p = await client.getProduct(productId);
    final images = p['images'] as List?;
    if (images != null && images.isNotEmpty) {
      final first = images[0];
      return first is Map ? first['image_url']?.toString() : first?.toString();
    }
  } catch (_) {}
  return null;
});

final cartItemsProvider = FutureProvider<Map<String, dynamic>>((ref) async {
  final client = ref.read(apiProvider);
  if (!client.isAuthenticated) return {'items': <dynamic>[]};
  return await client.getAllCartItems();
});

final cartBadgeCountProvider = Provider<int>((ref) {
  final cartAsync = ref.watch(cartItemsProvider);
  return cartAsync.maybeWhen(
    data: (data) {
      final items = data['items'] as List?;
      if (items != null) return items.length;
      final count = data['total_items'] ?? data['count'];
      if (count is num) return count.toInt();
      return 0;
    },
    orElse: () => 0,
  );
});

final storeUnreadMessagesCountProvider = FutureProvider<int>((ref) async {
  final client = ref.read(apiProvider);
  if (!client.isAuthenticated) return 0;
  return await client.getStoreUnreadMessagesCount();
});

final chatBadgeCountProvider = Provider<int>((ref) {
  final unreadAsync = ref.watch(storeUnreadMessagesCountProvider);
  return unreadAsync.maybeWhen(
    data: (count) => count,
    orElse: () => 0,
  );
});

final FutureProvider<Map<String, dynamic>> profileProvider =
    FutureProvider<Map<String, dynamic>>((ref) async {
  final client = ref.read(apiProvider);
  if (!client.isAuthenticated) {
    throw StateError('Vui lòng đăng nhập.');
  }
  return await client.getProfile();
});

final addressListProvider = FutureProvider<List<Map<String, dynamic>>>((
  ref,
) async {
  final client = ref.read(apiProvider);
  if (!client.isAuthenticated) return const [];
  return await client.getAddresses();
});

final walletBalanceProvider = FutureProvider<Map<String, dynamic>>((ref) async {
  final client = ref.read(apiProvider);
  if (!client.isAuthenticated) return const {'balance_vnd': 0};
  return await client.getWalletBalance();
});

void main() => runApp(const ProviderScope(child: SessionBootstrap()));

class SessionBootstrap extends ConsumerStatefulWidget {
  const SessionBootstrap({super.key});
  @override
  ConsumerState<SessionBootstrap> createState() => _SessionBootstrapState();
}

class _SessionBootstrapState extends ConsumerState<SessionBootstrap> {
  bool ready = false;
  @override
  void initState() {
    super.initState();
    _restore();
  }

  Future<void> _restore() async {
    try {
      await ref.read(apiProvider).tryRestoreSession();
    } finally {
      if (mounted) setState(() => ready = true);
    }
  }

  @override
  Widget build(BuildContext context) => ready
      ? const BootstrapApp()
      : const MaterialApp(
          home: Scaffold(body: Center(child: CircularProgressIndicator())),
        );
}

class BootstrapApp extends StatelessWidget {
  const BootstrapApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'PBL6 Customer Mobile',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.lightTheme,
      initialRoute: '/',
      onGenerateRoute: (settings) {
        final uri = Uri.tryParse(settings.name ?? '');
        if (uri != null && uri.pathSegments.length == 2 && uri.pathSegments[0] == 'products') {
          return MaterialPageRoute(
            builder: (_) => ProductDetailPage(productId: uri.pathSegments[1]),
          );
        }

        switch (settings.name) {
          case '/':
          case '/products':
            final initialSearch = settings.arguments as String?;
            return MaterialPageRoute(
              builder: (_) => CatalogPage(initialSearch: initialSearch),
            );
          case '/product-detail':
            final args = settings.arguments as Map<String, dynamic>?;
            return MaterialPageRoute(
              builder: (_) => ProductDetailPage(
                productId: args?['id']?.toString() ?? '',
                initialProduct: args,
              ),
            );
          case '/cart':
            final args = settings.arguments as Map<String, dynamic>?;
            final initialVariantIds = (args?['initialSelectedVariantIds'] as Set<String>?) ??
                (args?['initialSelectedVariantIds'] as List?)?.map((e) => e.toString()).toSet();
            return MaterialPageRoute(
              builder: (_) => CartPage(initialSelectedVariantIds: initialVariantIds),
            );
          case '/checkout':
            final args = settings.arguments as Map<String, dynamic>?;
            final itemIds =
                (args?['cart_item_ids'] as List?)
                    ?.map((e) => e.toString())
                    .toList() ??
                [];
            final items = (args?['items'] as List?)
                ?.map((e) => Map<String, dynamic>.from(e as Map))
                .toList();
            final source = args?['source']?.toString() ?? 'CART';
            final buyNow = args?['buy_now'] is Map
                ? Map<String, dynamic>.from(args!['buy_now'] as Map)
                : null;
            return MaterialPageRoute(
              builder: (_) => CheckoutPage(
                cartItemIds: itemIds,
                source: source,
                buyNow: buyNow,
                initialSelectedItems: items,
              ),
            );
          case '/order-success':
            final args = settings.arguments as Map<String, dynamic>? ?? {};
            return MaterialPageRoute(
              builder: (_) => OrderSuccessPage(orderBatch: args),
            );
          case '/login':
            return MaterialPageRoute(builder: (_) => const LoginPage());
          case '/register':
            return MaterialPageRoute(builder: (_) => const RegisterPage());
          case '/verify-email':
            return MaterialPageRoute(builder: (_) => const VerifyEmailPage());
          case '/forgot-password':
            return MaterialPageRoute(
              builder: (_) => const ForgotPasswordPage(),
            );
          case '/change-password':
            return MaterialPageRoute(
              builder: (_) => const ChangePasswordPage(),
            );
          case '/profile':
            return MaterialPageRoute(builder: (_) => const ProfilePage());
          case '/customer/profile':
          case '/edit-profile':
            final args = settings.arguments as Map<String, dynamic>?;
            return MaterialPageRoute(
              builder: (_) => EditProfilePage(initialProfile: args),
            );
          case '/store-messages':
            return MaterialPageRoute(
              builder: (_) => const StoreMessagesPage(),
            );
          case '/addresses':
            return MaterialPageRoute(builder: (_) => const AddressListPage());
          case '/address-form':
            final args = settings.arguments as Map<String, dynamic>?;
            return MaterialPageRoute(
              builder: (_) => AddressFormPage(initialAddress: args),
            );
          case '/orders':
            final args = settings.arguments as Map<String, dynamic>?;
            final initialIndex = (args?['initialIndex'] as int?) ?? 0;
            return MaterialPageRoute(
              builder: (_) => OrderListPage(initialIndex: initialIndex),
            );
          case '/store-applications':
          case '/customer/store-application':
            return MaterialPageRoute(
              builder: (_) => const StoreApplicationPage(),
            );
          case '/seller/storefront':
            return MaterialPageRoute(
              builder: (_) => const StorefrontCmsPage(),
            );
          case '/customer/settings':
          case '/settings':
            final args = settings.arguments as Map<String, dynamic>?;
            final tab = args?['tab'] as SettingsTab?;
            return MaterialPageRoute(
              builder: (_) => CustomerSettingsPage(initialTab: tab),
            );
          case '/customer/returns':
            final args = settings.arguments as Map<String, dynamic>?;
            final orderId = args?['orderId']?.toString();
            return MaterialPageRoute(
              builder: (_) => ReturnsPage(initialOrderId: orderId),
            );
          case '/customer/reviews':
            final args = settings.arguments as Map<String, dynamic>?;
            final productId = args?['productId']?.toString();
            return MaterialPageRoute(
              builder: (_) => OwnReviewsPage(productId: productId),
            );
          case '/order-detail':
            final args = settings.arguments as Map<String, dynamic>? ?? {};
            final orderId = args['orderId']?.toString() ?? '';
            final order = args['order'] as Map<String, dynamic>?;
            return MaterialPageRoute(
              builder: (_) => OrderDetailPage(
                orderId: orderId,
                initialOrder: order,
              ),
            );
          case '/notifications':
            return MaterialPageRoute(
              builder: (ctx) {
                return Consumer(
                  builder: (context, ref, _) {
                    final isAuth = ref.watch(apiProvider).isAuthenticated;
                    final profileAsync = ref.watch(profileProvider);
                    final isExplicitlyUnauth = profileAsync.hasError &&
                        errorMessage(profileAsync.error!).toLowerCase().contains('đăng nhập');
                    if (!isAuth || isExplicitlyUnauth) {
                      return const LoginPage(embeddedInRouteGuard: true);
                    }
                    return const NotificationsPage();
                  },
                );
              },
            );
          case '/chat':
            return MaterialPageRoute(
              builder: (ctx) {
                return Consumer(
                  builder: (context, ref, _) {
                    final isAuth = ref.watch(apiProvider).isAuthenticated;
                    final profileAsync = ref.watch(profileProvider);
                    final isExplicitlyUnauth = profileAsync.hasError &&
                        errorMessage(profileAsync.error!).toLowerCase().contains('đăng nhập');
                    if (!isAuth || isExplicitlyUnauth) {
                      return const LoginPage(embeddedInRouteGuard: true);
                    }
                    return const ChatCenterPage();
                  },
                );
              },
            );
          case '/favorites':
          case '/customer/favorites':
            return MaterialPageRoute(
              builder: (_) => const FavoritesPage(),
            );
          case '/recently-viewed':
          case '/customer/recently-viewed':
            return MaterialPageRoute(
              builder: (_) => const RecentlyViewedPage(),
            );
          case '/wallet':
          case '/customer/wallet':
            final args = settings.arguments as Map<String, dynamic>?;
            return MaterialPageRoute(
              builder: (_) => WalletPage(
                initialTopupAmount: args?['initialTopupAmount'] as int?,
                openTopupOnStart: args?['openTopupOnStart'] == true,
              ),
            );
          default:
            return MaterialPageRoute(builder: (_) => const CatalogPage());
        }
      },
    );
  }
}

String errorMessage(Object error) {
  if (error is DioException) {
    final data = error.response?.data;
    if (data is Map) {
      final msg = data['message'] ?? 'Lỗi từ máy chủ.';
      final code = data['code'];
      final corrId = data['correlation_id'];
      final buffer = StringBuffer(msg.toString());
      if (code != null) buffer.write(' [$code]');
      if (corrId != null) buffer.write('\nMã yêu cầu: $corrId');
      return buffer.toString();
    }
    if (error.response?.statusCode == 401) {
      return 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ.';
    }
    return 'Không kết nối được API. Kiểm tra base URL và Gateway.';
  }
  return error
      .toString()
      .replaceAll('Exception: ', '')
      .replaceAll('StateError: ', '');
}

String? apiErrorCode(Object error) {
  if (error is DioException) {
    final data = error.response?.data;
    if (data is Map && data['code'] != null) {
      return data['code'].toString();
    }
  }
  return null;
}

String apiFriendlyMessage(Object error, {String fallback = 'Có lỗi xảy ra. Vui lòng thử lại.'}) {
  if (error is DioException) {
    final data = error.response?.data;
    if (data is Map && data['message'] != null && data['message'].toString().trim().isNotEmpty) {
      return data['message'].toString().trim();
    }
    if (error.response?.statusCode == 401) {
      return 'Vui lòng đăng nhập để tiếp tục.';
    }
    return 'Không kết nối được máy chủ. Vui lòng thử lại.';
  }
  return errorMessage(error).trim().isNotEmpty ? errorMessage(error) : fallback;
}

bool isUncertainApiError(Object error) {
  if (error is DioException) {
    if (error.type == DioExceptionType.connectionTimeout ||
        error.type == DioExceptionType.sendTimeout ||
        error.type == DioExceptionType.receiveTimeout ||
        error.type == DioExceptionType.connectionError ||
        error.type == DioExceptionType.unknown) {
      return true;
    }
    final status = error.response?.statusCode ?? 0;
    return status >= 500;
  }
  return false;
}

class PendingPage extends StatelessWidget {
  const PendingPage(this.feature, {super.key});
  final String feature;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(feature)),
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(24.0),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(
                Icons.construction_outlined,
                size: 64,
                color: Colors.orange,
              ),
              const SizedBox(height: 16),
              Text(
                feature,
                style: const TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.bold,
                ),
              ),
              const SizedBox(height: 8),
              const Text(
                'Khung module — nghiệp vụ chờ triển khai trong các task tiếp theo.',
                textAlign: TextAlign.center,
                style: TextStyle(color: Colors.grey),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
