import 'dart:convert';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class RecentlyViewedItem {
  final String id;
  final String title;
  final int priceVnd;
  final String priceDisplay;
  final String imageUrl;
  final String storeName;
  final Map<String, dynamic> rawProduct;

  const RecentlyViewedItem({
    required this.id,
    required this.title,
    required this.priceVnd,
    required this.priceDisplay,
    required this.imageUrl,
    this.storeName = 'Cửa hàng',
    this.rawProduct = const {},
  });

  Map<String, dynamic> toJson() => {
    'id': id,
    'title': title,
    'price_vnd': priceVnd,
    'price_display': priceDisplay,
    'image_url': imageUrl,
    'store_name': storeName,
    'raw_product': rawProduct,
  };

  factory RecentlyViewedItem.fromJson(Map<String, dynamic> json) =>
      RecentlyViewedItem(
        id: json['id']?.toString() ?? '',
        title: json['title']?.toString() ?? 'Sản phẩm',
        priceVnd: (json['price_vnd'] as num?)?.toInt() ?? 0,
        priceDisplay: json['price_display']?.toString() ?? '',
        imageUrl: json['image_url']?.toString() ?? '',
        storeName: json['store_name']?.toString() ?? 'Cửa hàng',
        rawProduct: (json['raw_product'] is Map)
            ? Map<String, dynamic>.from(json['raw_product'] as Map)
            : const {},
      );

  factory RecentlyViewedItem.fromProduct(Map<String, dynamic> product) {
    final id = product['id']?.toString() ?? '';
    final title = product['title']?.toString() ?? product['name']?.toString() ?? 'Sản phẩm';
    final storeName = product['store_name']?.toString() ??
        (product['attributes'] is Map ? product['attributes']['brand']?.toString() : null) ??
        'Cửa hàng';

    int? lowestPrice;
    final variants = product['variants'] as List?;
    if (variants != null && variants.isNotEmpty) {
      for (final v in variants) {
        if (v is Map) {
          final p = v['price_vnd'];
          int? pInt;
          if (p is num) pInt = p.toInt();
          if (p is String) pInt = int.tryParse(p);
          if (pInt != null && pInt > 0) {
            if (lowestPrice == null || pInt < lowestPrice) {
              lowestPrice = pInt;
            }
          }
        }
      }
    }
    if (lowestPrice == null) {
      final p = product['price_vnd'] ?? product['min_price_vnd'];
      if (p is num) lowestPrice = p.toInt();
      if (p is String) lowestPrice = int.tryParse(p);
      lowestPrice ??= 100000;
    }

    final images = product['images'] as List?;
    final imageUrl = (images != null && images.isNotEmpty)
        ? (images[0] is Map ? images[0]['image_url']?.toString() : images[0]?.toString())
        : (product['image_url']?.toString() ?? product['thumbnail']?.toString() ?? '');

    return RecentlyViewedItem(
      id: id,
      title: title,
      priceVnd: lowestPrice,
      priceDisplay: _formatPrice(lowestPrice),
      imageUrl: imageUrl ?? '',
      storeName: storeName,
      rawProduct: product,
    );
  }

  static String _formatPrice(int price) {
    final s = price.toString();
    final buffer = StringBuffer();
    int count = 0;
    for (int i = s.length - 1; i >= 0; i--) {
      buffer.write(s[i]);
      count++;
      if (count % 3 == 0 && i > 0) buffer.write('.');
    }
    return buffer.toString().split('').reversed.join('');
  }
}

class RecentlyViewedNotifier extends StateNotifier<List<RecentlyViewedItem>> {
  RecentlyViewedNotifier([List<RecentlyViewedItem>? initial]) : super(initial ?? const []) {
    _load();
  }

  static const _storageKey = 'recently_viewed_products';
  final _storage = const FlutterSecureStorage();
  bool _mutated = false;

  Future<void> _load() async {
    try {
      final val = await _storage.read(key: _storageKey);
      if (!mounted || _mutated) return;
      if (val != null && val.isNotEmpty) {
        final decoded = jsonDecode(val);
        if (decoded is List) {
          state = decoded
              .whereType<Map>()
              .map((e) => RecentlyViewedItem.fromJson(Map<String, dynamic>.from(e)))
              .toList();
        }
      }
    } catch (_) {}
  }

  Future<void> addProduct(Map<String, dynamic> product) async {
    final id = product['id']?.toString() ?? '';
    if (id.isEmpty) return;

    _mutated = true;
    final item = RecentlyViewedItem.fromProduct(product);
    // Remove if already exists so we can bump to the top
    final filtered = state.where((e) => e.id != id).toList();
    // Prepend to the top of the list, keep at most 50
    final updated = [item, ...filtered].take(50).toList();
    state = updated;
    try {
      await _storage.write(
        key: _storageKey,
        value: jsonEncode(updated.map((e) => e.toJson()).toList()),
      );
    } catch (_) {}
  }

  Future<void> clear() async {
    _mutated = true;
    state = const [];
    try {
      await _storage.delete(key: _storageKey);
    } catch (_) {}
  }
}

final recentlyViewedProvider =
    StateNotifierProvider<RecentlyViewedNotifier, List<RecentlyViewedItem>>(
  (ref) => RecentlyViewedNotifier(),
);
