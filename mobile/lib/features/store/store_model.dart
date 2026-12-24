class StoreProfile {
  final String id;
  final String name;
  final String? logoUrl;
  final String slogan;
  final double rating;
  final int followersCount;
  final int positiveFeedbackRate;
  final String productCount;
  final String reviewCount;
  final String activeDuration;
  final int? shippingFee;

  const StoreProfile({
    required this.id,
    required this.name,
    this.logoUrl,
    this.slogan = '',
    this.rating = 0.0,
    this.followersCount = 0,
    this.positiveFeedbackRate = 98,
    this.productCount = '0',
    this.reviewCount = '0',
    this.activeDuration = '0',
    this.shippingFee = 30000,
  });

  StoreProfile copyWith({
    String? id,
    String? name,
    String? logoUrl,
    String? slogan,
    double? rating,
    int? followersCount,
    int? positiveFeedbackRate,
    String? productCount,
    String? reviewCount,
    String? activeDuration,
    int? shippingFee,
  }) {
    return StoreProfile(
      id: id ?? this.id,
      name: name ?? this.name,
      logoUrl: logoUrl ?? this.logoUrl,
      slogan: slogan ?? this.slogan,
      rating: rating ?? this.rating,
      followersCount: followersCount ?? this.followersCount,
      positiveFeedbackRate: positiveFeedbackRate ?? this.positiveFeedbackRate,
      productCount: productCount ?? this.productCount,
      reviewCount: reviewCount ?? this.reviewCount,
      activeDuration: activeDuration ?? this.activeDuration,
      shippingFee: shippingFee ?? this.shippingFee,
    );
  }

  String get formattedFollowers {
    if (followersCount >= 1000) {
      final k = (followersCount / 1000).toStringAsFixed(1).replaceAll('.', ',');
      return '${k}K người theo dõi';
    }
    return '$followersCount người theo dõi';
  }

  factory StoreProfile.fromJson(Map<String, dynamic> json, {String? defaultName}) {
    final serverName = json['name']?.toString() ?? json['store_name']?.toString() ?? '';
    final name = (defaultName != null && defaultName.isNotEmpty)
        ? defaultName
        : (serverName.isNotEmpty ? serverName : 'Cửa hàng');
    String slogan = '';
    if (json['slogan'] != null && json['slogan'].toString().isNotEmpty) {
      slogan = json['slogan'].toString();
    } else if (json['description'] != null && json['description'].toString().isNotEmpty) {
      final desc = json['description'].toString();
      if (desc.toLowerCase().contains('công nghệ chính hãng')) {
        slogan = 'Công nghệ chính hãng';
      } else {
        slogan = desc;
      }
    }
    if (slogan.isEmpty) {
      if (name.toLowerCase().contains('mây xanh')) {
        slogan = 'Đồ dùng cho góc nhà và bàn làm việc. Mây Xanh Living mang tới không gian sống xanh, tối giản và tiện ích.';
      } else if (name.toLowerCase().contains('an nhiên')) {
        slogan = 'Thời trang thiết kế trẻ trung, chất liệu organic thoáng mát.';
      } else if (name.toLowerCase().contains('techzone')) {
        slogan = 'Công nghệ chính hãng';
      }
    }
    final logoUrl = json['logo_url']?.toString() ??
        json['avatar_url']?.toString() ??
        json['image_url']?.toString();

    // Rating
    double rating = 0.0;
    final rawRating = json['rating'] ?? json['avg_rating'] ?? json['rating_average'];
    if (rawRating is num) rating = rawRating.toDouble();
    if (rawRating is String) rating = double.tryParse(rawRating) ?? 0.0;

    // Followers
    int followers = 0;
    final rawFollowers = json['followers_count'] ?? json['followers'];
    if (rawFollowers is num) followers = rawFollowers.toInt();
    if (rawFollowers is String) followers = int.tryParse(rawFollowers) ?? 0;

    // Positive feedback %
    int positive = 98;
    final rawPositive = json['positive_feedback_pct'] ?? json['positive_response_rate'];
    if (rawPositive is num) positive = rawPositive.toInt();
    if (rawPositive is String) positive = int.tryParse(rawPositive.replaceAll('%', '').trim()) ?? 98;

    // Product count
    String pCount = '0';
    final rawPCount = json['product_count'] ?? json['products_count'] ?? json['total_products'];
    if (rawPCount is num) {
      pCount = rawPCount >= 1000
          ? '${(rawPCount / 1000).toStringAsFixed(1).replaceAll('.', ',')}K'
          : rawPCount.toString();
    } else if (rawPCount is String && rawPCount.isNotEmpty) {
      pCount = rawPCount;
    }

    // Review / Rating score
    String rCount = '0';
    final rawRCount = json['rating_count'] ?? json['reviews_count'] ?? json['total_reviews'];
    if (rawRCount is num) {
      rCount = rawRCount >= 1000
          ? '${(rawRCount / 1000).toStringAsFixed(1).replaceAll('.', ',')}K'
          : rawRCount.toString();
    } else if (rawRCount is String && rawRCount.isNotEmpty) {
      rCount = rawRCount;
    }

    // Active duration
    String active = '0';
    final rawActive = json['active_duration'] ?? json['active_years'] ?? json['active_time'];
    if (rawActive != null && rawActive.toString().isNotEmpty) {
      active = rawActive.toString();
    } else if (json['created_at'] != null) {
      try {
        final created = DateTime.parse(json['created_at'].toString());
        final diffDays = DateTime.now().difference(created).inDays;
        final years = (diffDays / 365).floor();
        if (years >= 1) {
          active = '$years năm';
        } else {
          final months = (diffDays / 30).floor();
          active = '${months > 0 ? months : 1} tháng';
        }
      } catch (_) {}
    }

    final fee = json['shipping_fee_vnd'] is num ? (json['shipping_fee_vnd'] as num).toInt() : 30000;

    return StoreProfile(
      id: json['id']?.toString() ?? '',
      name: name,
      logoUrl: logoUrl,
      slogan: slogan,
      rating: rating,
      followersCount: followers,
      positiveFeedbackRate: positive,
      productCount: pCount,
      reviewCount: rCount,
      activeDuration: active,
      shippingFee: fee,
    );
  }
}

class StoreVoucherItem {
  final String id;
  final String title;
  final String condition;
  final String expiry;
  final String? code;
  final int discountVnd;
  final int minOrderVnd;

  const StoreVoucherItem({
    required this.id,
    required this.title,
    required this.condition,
    required this.expiry,
    this.code,
    this.discountVnd = 50000,
    this.minOrderVnd = 500000,
  });

  static String _formatNum(int n) {
    final s = n.toString();
    final buffer = StringBuffer();
    int count = 0;
    for (int i = s.length - 1; i >= 0; i--) {
      buffer.write(s[i]);
      count++;
      if (count % 3 == 0 && i > 0) buffer.write('.');
    }
    return buffer.toString().split('').reversed.join('');
  }

  factory StoreVoucherItem.fromJson(Map<String, dynamic> json) {
    final discountType = json['discount_type']?.toString().toUpperCase() ?? 'FIXED';
    final discountVal = json['discount_value'] is num
        ? (json['discount_value'] as num).toInt()
        : (json['discount_vnd'] is num ? (json['discount_vnd'] as num).toInt() : 0);
    final minGoods = json['min_goods_vnd'] is num
        ? (json['min_goods_vnd'] as num).toInt()
        : (json['min_order_vnd'] is num ? (json['min_order_vnd'] as num).toInt() : 0);

    String title = json['title']?.toString() ?? json['name']?.toString() ?? '';
    if (title.isEmpty) {
      if (discountType == 'PERCENT') {
        title = 'Giảm $discountVal%';
      } else if (discountVal > 0) {
        title = 'Giảm ${_formatNum(discountVal)} đ';
      } else {
        title = 'Ưu đãi cửa hàng';
      }
    }

    String condition = json['condition']?.toString() ?? '';
    if (condition.isEmpty) {
      condition = minGoods > 0 ? 'Đơn từ ${_formatNum(minGoods)} đ' : 'Cho mọi đơn hàng';
    }

    String expiry = json['expiry']?.toString() ?? '';
    if (expiry.isEmpty && json['ends_at'] != null) {
      final dt = DateTime.tryParse(json['ends_at'].toString())?.toLocal();
      if (dt != null) {
        final d = dt.day.toString().padLeft(2, '0');
        final m = dt.month.toString().padLeft(2, '0');
        final y = dt.year.toString();
        expiry = 'HSD: $d/$m/$y';
      }
    }
    if (expiry.isEmpty) expiry = 'HSD: 31/12/2026';

    return StoreVoucherItem(
      id: json['id']?.toString() ?? json['code']?.toString() ?? '',
      title: title,
      condition: condition,
      expiry: expiry,
      code: json['code']?.toString(),
      discountVnd: discountVal,
      minOrderVnd: minGoods,
    );
  }
}

class StoreCategoryItem {
  const StoreCategoryItem({
    required this.id,
    required this.name,
    this.productCount = 0,
  });

  final String id;
  final String name;
  final int productCount;

  factory StoreCategoryItem.fromJson(Map<String, dynamic> json) {
    return StoreCategoryItem(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      productCount: (json['product_count'] as num?)?.toInt() ?? 0,
    );
  }
}

class StorefrontBanner {
  const StorefrontBanner({
    required this.assetId,
    required this.title,
    this.subtitle,
    this.linkType = 'ALL_PRODUCTS',
    this.productId,
  });

  final String assetId;
  final String title;
  final String? subtitle;
  final String linkType; // 'ALL_PRODUCTS' | 'PRODUCT'
  final String? productId;

  StorefrontBanner copyWith({
    String? assetId,
    String? title,
    String? subtitle,
    bool clearSubtitle = false,
    String? linkType,
    String? productId,
    bool clearProductId = false,
  }) {
    return StorefrontBanner(
      assetId: assetId ?? this.assetId,
      title: title ?? this.title,
      subtitle: clearSubtitle ? null : (subtitle ?? this.subtitle),
      linkType: linkType ?? this.linkType,
      productId: clearProductId ? null : (productId ?? this.productId),
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'asset_id': assetId,
      'title': title,
      if (subtitle != null && subtitle!.isNotEmpty) 'subtitle': subtitle,
      'link_type': linkType,
      if (linkType == 'PRODUCT' && productId != null && productId!.isNotEmpty)
        'product_id': productId,
    };
  }

  factory StorefrontBanner.fromJson(Map<String, dynamic> json) {
    return StorefrontBanner(
      assetId: json['asset_id']?.toString() ?? '',
      title: json['title']?.toString() ?? '',
      subtitle: json['subtitle']?.toString(),
      linkType: json['link_type']?.toString() ?? 'ALL_PRODUCTS',
      productId: json['product_id']?.toString(),
    );
  }
}

class StorefrontCampaign {
  const StorefrontCampaign({
    required this.title,
    required this.voucherId,
    required this.startsAt,
    required this.endsAt,
  });

  final String title;
  final String voucherId;
  final String startsAt;
  final String endsAt;

  StorefrontCampaign copyWith({
    String? title,
    String? voucherId,
    String? startsAt,
    String? endsAt,
  }) {
    return StorefrontCampaign(
      title: title ?? this.title,
      voucherId: voucherId ?? this.voucherId,
      startsAt: startsAt ?? this.startsAt,
      endsAt: endsAt ?? this.endsAt,
    );
  }

  Map<String, dynamic> toJson() => {
        'title': title,
        'voucher_id': voucherId,
        'starts_at': startsAt,
        'ends_at': endsAt,
      };

  factory StorefrontCampaign.fromJson(Map<String, dynamic> json) {
    return StorefrontCampaign(
      title: json['title']?.toString() ?? '',
      voucherId: json['voucher_id']?.toString() ?? '',
      startsAt: json['starts_at']?.toString() ?? '',
      endsAt: json['ends_at']?.toString() ?? '',
    );
  }
}

class StorefrontGroup {
  const StorefrontGroup({
    required this.id,
    required this.kind,
    required this.title,
    this.productIds = const [],
  });

  final String id;
  final String kind; // 'CURATED' | 'NEW' | 'BEST_SELLING'
  final String title;
  final List<String> productIds;

  StorefrontGroup copyWith({
    String? id,
    String? kind,
    String? title,
    List<String>? productIds,
  }) {
    return StorefrontGroup(
      id: id ?? this.id,
      kind: kind ?? this.kind,
      title: title ?? this.title,
      productIds: productIds ?? this.productIds,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'kind': kind,
        'title': title,
        'product_ids': kind == 'CURATED' ? productIds : const <String>[],
      };

  factory StorefrontGroup.fromJson(Map<String, dynamic> json) {
    return StorefrontGroup(
      id: json['id']?.toString() ?? '',
      kind: json['kind']?.toString() ?? 'CURATED',
      title: json['title']?.toString() ?? '',
      productIds: (json['product_ids'] as List? ?? [])
          .map((e) => e.toString())
          .where((id) => id.isNotEmpty)
          .toList(),
    );
  }
}

class StorefrontContent {
  const StorefrontContent({
    this.enabled = false,
    this.banner,
    this.campaign,
    this.groups = const [],
  });

  final bool enabled;
  final StorefrontBanner? banner;
  final StorefrontCampaign? campaign;
  final List<StorefrontGroup> groups;

  StorefrontContent copyWith({
    bool? enabled,
    StorefrontBanner? banner,
    bool clearBanner = false,
    StorefrontCampaign? campaign,
    bool clearCampaign = false,
    List<StorefrontGroup>? groups,
  }) {
    return StorefrontContent(
      enabled: enabled ?? this.enabled,
      banner: clearBanner ? null : (banner ?? this.banner),
      campaign: clearCampaign ? null : (campaign ?? this.campaign),
      groups: groups ?? this.groups,
    );
  }

  Map<String, dynamic> toJson() => {
        'enabled': enabled,
        if (banner != null) 'banner': banner!.toJson(),
        if (campaign != null) 'campaign': campaign!.toJson(),
        'groups': groups.map((g) => g.toJson()).toList(),
      };

  factory StorefrontContent.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const StorefrontContent();
    return StorefrontContent(
      enabled: json['enabled'] == true,
      banner: json['banner'] is Map
          ? StorefrontBanner.fromJson(
              Map<String, dynamic>.from(json['banner'] as Map),
            )
          : null,
      campaign: json['campaign'] is Map
          ? StorefrontCampaign.fromJson(
              Map<String, dynamic>.from(json['campaign'] as Map),
            )
          : null,
      groups: (json['groups'] as List? ?? [])
          .whereType<Map>()
          .map((e) => StorefrontGroup.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
    );
  }
}

class StorefrontProducts {
  const StorefrontProducts({
    this.curated = const [],
    this.newest = const [],
    this.bestsellers = const [],
    this.bestsellersComplete = true,
  });

  final List<Map<String, dynamic>> curated;
  final List<Map<String, dynamic>> newest;
  final List<Map<String, dynamic>> bestsellers;
  final bool bestsellersComplete;

  factory StorefrontProducts.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const StorefrontProducts();
    List<Map<String, dynamic>> parseList(dynamic raw) => (raw as List? ?? [])
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .toList();
    return StorefrontProducts(
      curated: parseList(json['curated']),
      newest: parseList(json['newest']),
      bestsellers: parseList(json['bestsellers']),
      bestsellersComplete: json['bestsellers_complete'] != false,
    );
  }
}

class PublicStorefrontData {
  const PublicStorefrontData({
    required this.storeId,
    required this.version,
    this.publishedAt,
    required this.content,
    required this.products,
    this.campaignVoucher,
  });

  final String storeId;
  final int version;
  final String? publishedAt;
  final StorefrontContent content;
  final StorefrontProducts products;
  final Map<String, dynamic>? campaignVoucher;

  bool get hasVisibleGroups {
    final curatedMap = {
      for (final p in products.curated)
        if (p['id'] != null) p['id'].toString(): p,
    };
    return content.groups.any((g) {
      if (g.kind == 'CURATED') {
        return g.productIds.any((id) => curatedMap.containsKey(id));
      }
      if (g.kind == 'NEW') return products.newest.isNotEmpty;
      return products.bestsellersComplete && products.bestsellers.isNotEmpty;
    });
  }

  bool get hasVisibleContent =>
      content.enabled &&
      (content.banner != null ||
          (content.campaign != null && campaignVoucher != null) ||
          hasVisibleGroups);

  factory PublicStorefrontData.fromJson(Map<String, dynamic> json) {
    return PublicStorefrontData(
      storeId: json['store_id']?.toString() ?? '',
      version: (json['version'] as num?)?.toInt() ?? 0,
      publishedAt: json['published_at']?.toString(),
      content: StorefrontContent.fromJson(
        json['content'] is Map
            ? Map<String, dynamic>.from(json['content'] as Map)
            : null,
      ),
      products: StorefrontProducts.fromJson(
        json['products'] is Map
            ? Map<String, dynamic>.from(json['products'] as Map)
            : null,
      ),
      campaignVoucher: json['campaign_voucher'] is Map
          ? Map<String, dynamic>.from(json['campaign_voucher'] as Map)
          : null,
    );
  }
}

class OwnStorefrontDraft {
  const OwnStorefrontDraft({
    required this.storeId,
    required this.version,
    this.publishedVersion,
    this.publishedAt,
    required this.content,
  });

  final String storeId;
  final int version;
  final int? publishedVersion;
  final String? publishedAt;
  final StorefrontContent content;

  factory OwnStorefrontDraft.fromJson(Map<String, dynamic> json) {
    return OwnStorefrontDraft(
      storeId: json['store_id']?.toString() ?? '',
      version: (json['version'] as num?)?.toInt() ?? 0,
      publishedVersion: (json['published_version'] as num?)?.toInt(),
      publishedAt: json['published_at']?.toString(),
      content: StorefrontContent.fromJson(
        json['content'] is Map
            ? Map<String, dynamic>.from(json['content'] as Map)
            : null,
      ),
    );
  }
}

/// Validates storefront draft matching Web `StorefrontPage.tsx` & backend `checkStorefrontContent`.
String? validateStorefrontContent(StorefrontContent content) {
  if (content.campaign != null && content.campaign!.voucherId.trim().isEmpty) {
    return 'Chọn mã ưu đãi cho chương trình.';
  }
  if (content.campaign != null) {
    if (content.campaign!.title.trim().isEmpty) {
      return 'Nhập tên chương trình ưu đãi.';
    }
    final startsRaw = content.campaign!.startsAt.trim();
    final endsRaw = content.campaign!.endsAt.trim();
    if (startsRaw.isNotEmpty || endsRaw.isNotEmpty) {
      final start = DateTime.tryParse(startsRaw);
      final end = DateTime.tryParse(endsRaw);
      if (start == null || end == null || !end.isAfter(start)) {
        return 'Thời gian kết thúc phải sau thời gian bắt đầu.';
      }
    }
  }
  if (content.banner != null && content.banner!.title.trim().isEmpty) {
    return 'Nhập tiêu đề banner.';
  }
  if (content.banner?.linkType == 'PRODUCT' &&
      (content.banner?.productId == null ||
          content.banner!.productId!.trim().isEmpty)) {
    return 'Chọn sản phẩm đích cho banner.';
  }
  if (content.groups.length > 4) {
    return 'Tối đa 4 nhóm sản phẩm trên trang gian hàng.';
  }
  if (content.groups.any((g) => g.title.trim().isEmpty)) {
    return 'Nhập tên nhóm sản phẩm.';
  }
  if (content.groups.any((g) => g.kind == 'CURATED' && g.productIds.isEmpty)) {
    return 'Chọn ít nhất một sản phẩm cho mỗi nhóm chọn tay.';
  }
  final newCount = content.groups.where((g) => g.kind == 'NEW').length;
  final bestCount = content.groups.where((g) => g.kind == 'BEST_SELLING').length;
  if (newCount > 1 || bestCount > 1) {
    return 'Mỗi nhóm tự động chỉ xuất hiện một lần.';
  }
  return null;
}
