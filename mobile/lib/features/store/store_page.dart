import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/app_theme.dart';
import '../../core/labels.dart';
import '../../core/product_utils.dart';
import '../../main.dart';
import '../cart/cart_variant_modal.dart';
import '../catalog/product_detail_page.dart';
import '../chat/chat_ai_modal.dart';
import '../customer/favorites_page.dart';
import '../shared/app_bottom_nav.dart';
import 'store_model.dart';
import 'store_provider.dart';
import 'widgets/store_header_view.dart';
import 'widgets/storefront_sections_view.dart';

class StorePage extends ConsumerStatefulWidget {
  const StorePage({
    super.key,
    required this.shopId,
    this.shopName,
  });

  final String shopId;
  final String? shopName;

  @override
  ConsumerState<StorePage> createState() => _StorePageState();
}

/// Backward compatibility alias
typedef ShopPage = StorePage;

class _StorePageState extends ConsumerState<StorePage> with SingleTickerProviderStateMixin {
  late TabController _tabController;
  final ScrollController _nestedScrollController = ScrollController();
  String? _selectedCategory;
  String? _selectedCategoryId;
  String _productSort = 'popular';

  final TextEditingController _searchController = TextEditingController();
  String _searchQuery = '';
  bool _isSearching = false;

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 3, vsync: this);
    _tabController.addListener(() {
      if (!_tabController.indexIsChanging) {
        setState(() {});
      }
    });
    _searchController.addListener(() {
      setState(() => _searchQuery = _searchController.text.trim());
    });
  }

  @override
  void dispose() {
    _tabController.dispose();
    _nestedScrollController.dispose();
    _searchController.dispose();
    super.dispose();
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

  String _extractCategory(Map<String, dynamic> item) {
    if (item['category'] != null) {
      if (item['category'] is String && item['category'].toString().isNotEmpty) {
        return item['category'].toString();
      }
      if (item['category'] is Map && item['category']['name'] != null) {
        return item['category']['name'].toString();
      }
    }
    if (item['category_name'] != null && item['category_name'].toString().isNotEmpty) {
      return item['category_name'].toString();
    }
    final title = (item['title'] ?? item['name'] ?? '').toString().toLowerCase();
    if (title.contains('điện thoại') || title.contains('phone')) return 'Điện thoại';
    if (title.contains('tai nghe') || title.contains('earbuds') || title.contains('headphone')) return 'Tai nghe';
    if (title.contains('đồng hồ') || title.contains('watch')) return 'Đồng hồ';
    if (title.contains('sạc') || title.contains('cáp') || title.contains('phụ kiện') || title.contains('pin')) return 'Phụ kiện';
    if (title.contains('laptop') || title.contains('máy tính')) return 'Laptop';
    if (title.contains('camera')) return 'Camera';
    if (title.contains('áo') || title.contains('quần') || title.contains('thời trang')) return 'Thời trang';
    if (title.contains('sổ') || title.contains('bút') || title.contains('văn phòng')) return 'Văn phòng phẩm';
    if (title.contains('mèo') || title.contains('chó') || title.contains('thú cưng') || title.contains('pet')) return 'Thú cưng';
    return 'Khác';
  }

  IconData _getCategoryIcon(String category) {
    final lower = category.toLowerCase();
    if (lower.contains('thoại') || lower.contains('phone')) return Icons.phone_iphone_rounded;
    if (lower.contains('tai nghe') || lower.contains('headphone') || lower.contains('earbud')) return Icons.headphones_rounded;
    if (lower.contains('đồng hồ') || lower.contains('watch')) return Icons.watch_rounded;
    if (lower.contains('phụ kiện') || lower.contains('cáp') || lower.contains('sạc') || lower.contains('pin')) return Icons.cable_rounded;
    if (lower.contains('laptop') || lower.contains('máy tính')) return Icons.laptop_mac_rounded;
    if (lower.contains('camera') || lower.contains('máy ảnh')) return Icons.videocam_rounded;
    if (lower.contains('thời trang') || lower.contains('áo') || lower.contains('quần')) return Icons.checkroom_rounded;
    if (lower.contains('sổ') || lower.contains('văn phòng') || lower.contains('bút')) return Icons.menu_book_rounded;
    if (lower.contains('thú cưng') || lower.contains('chó') || lower.contains('mèo') || lower.contains('pet')) return Icons.pets_rounded;
    return Icons.category_outlined;
  }

  int _extractPrice(Map<String, dynamic> item) {
    if (item['price_vnd'] != null) {
      return int.tryParse(item['price_vnd'].toString()) ?? 0;
    }
    if (item['variants'] is List && (item['variants'] as List).isNotEmpty) {
      final first = (item['variants'] as List).first;
      if (first is Map && first['price_vnd'] != null) {
        return int.tryParse(first['price_vnd'].toString()) ?? 0;
      }
    }
    return 0;
  }

  int _extractSold(Map<String, dynamic> item) {
    final rawVal = item['sold_count'] ?? item['monthly_sales'] ?? item['sold'];
    if (rawVal is num) return rawVal.toInt();
    final raw = rawVal?.toString() ?? '0';
    if (raw.endsWith('K') || raw.endsWith('k')) {
      final numPart = double.tryParse(raw.replaceAll(RegExp(r'[kK,]'), '.')) ?? 0;
      return (numPart * 1000).toInt();
    }
    return int.tryParse(raw) ?? 0;
  }

  String _mapStoreBackendSort() {
    switch (_productSort) {
      case 'latest':
        return 'newest';
      case 'best_selling':
        return 'best_selling';
      case 'price_asc':
        return 'price_asc';
      case 'price_desc':
        return 'price_desc';
      case 'popular':
      default:
        return 'title';
    }
  }

  @override
  Widget build(BuildContext context) {
    final effectiveShopName = (widget.shopName != null && widget.shopName!.isNotEmpty)
        ? widget.shopName!
        : (ApiClient.getStoreNameStatic(widget.shopId) ?? '');

    final storeProfileAsync = ref.watch(
      storeProfileProvider((widget.shopId, effectiveShopName)),
    );
    final publishedStorefront =
        ref.watch(publicStorefrontProvider(widget.shopId)).valueOrNull;
    final overviewData =
        ref.watch(storeOverviewProvider(widget.shopId)).valueOrNull;
    final authContext = ref.watch(authContextProvider).valueOrNull;
    final cartCount = ref.watch(cartBadgeCountProvider);
    final storeProductsAsync = ref.watch(storeProductsListProvider(widget.shopId));
    final storeProducts = storeProductsAsync.valueOrNull ?? [];
    final hasCategoryIdFilter =
        _selectedCategoryId != null && _selectedCategoryId!.isNotEmpty;
    final storeQueryKey = jsonEncode({
      'store_id': widget.shopId,
      'q': _searchQuery,
      'category_id': _selectedCategoryId ?? '',
      'sort': _mapStoreBackendSort(),
      'page': 1,
      'size': 100,
    });
    final storeQueriedAsync = (storeProducts.isNotEmpty &&
            (_searchQuery.isNotEmpty ||
                _productSort != 'popular' ||
                hasCategoryIdFilter))
        ? ref.watch(storeProductsQueryProvider(storeQueryKey))
        : null;
    final storeVouchersAsync = ref.watch(storeVouchersListProvider(widget.shopId));

    final membership = authContext?['store_membership'];
    final isStoreOwner = membership is Map &&
        membership['store_id']?.toString() == widget.shopId &&
        membership['role']?.toString().toUpperCase() == 'OWNER' &&
        membership['status']?.toString().toUpperCase() == 'ACTIVE';

    final profile = storeProfileAsync.valueOrNull ??
        StoreProfile(
          id: widget.shopId,
          name: effectiveShopName.isNotEmpty ? effectiveShopName : 'Shop',
        );

    final storeVouchers = storeVouchersAsync.valueOrNull ?? const [];

    // Find products belonging to this store from catalog if API storeProducts is empty
    final catalogAsync = ref.watch(catalogProductsProvider(''));
    final catalogProducts = (catalogAsync.valueOrNull?['items'] as List?)
            ?.map((e) => Map<String, dynamic>.from(e as Map))
            .where((p) {
              final sId = p['store_id']?.toString();
              final sName = p['store_name']?.toString() ??
                  (p['store'] is Map ? p['store']['name']?.toString() : null);
              if (widget.shopId.isNotEmpty && sId == widget.shopId) return true;
              if (effectiveShopName.isNotEmpty &&
                  sName != null &&
                  sName.toLowerCase() == effectiveShopName.toLowerCase()) {
                return true;
              }
              return false;
            }).toList() ??
        [];

    final displayProducts = storeProducts.isNotEmpty
        ? storeProducts
        : catalogProducts;

    final List<Map<String, dynamic>> filteredDisplayProducts;
    if (storeProducts.isNotEmpty && storeQueriedAsync?.hasValue == true) {
      filteredDisplayProducts = storeQueriedAsync!.value!;
    } else {
      filteredDisplayProducts = _searchQuery.isEmpty
          ? displayProducts
          : displayProducts.where((p) {
              final q = _searchQuery.toLowerCase();
              final title = (p['title'] ?? p['name'] ?? '').toString().toLowerCase();
              final desc = (p['description'] ?? '').toString().toLowerCase();
              final sku = (p['sku'] ?? '').toString().toLowerCase();
              final cat = _extractCategory(p).toLowerCase();
              return title.contains(q) || desc.contains(q) || sku.contains(q) || cat.contains(q);
            }).toList();
    }

    // Calculate real stats from actual store products
    final actualProductCount = displayProducts.length;
    final formattedProductCount = (profile.productCount != '0' && profile.productCount.isNotEmpty)
        ? profile.productCount
        : (actualProductCount >= 1000
            ? '${(actualProductCount / 1000).toStringAsFixed(1).replaceAll('.', ',')}K'
            : actualProductCount.toString());

    double sumRatings = 0.0;
    int ratedCount = 0;
    int totalReviews = 0;

    for (final p in displayProducts) {
      // Check review_summary: { count: int, average: num }
      final rs = p['review_summary'];
      if (rs is Map) {
        final avg = (rs['average'] as num?)?.toDouble() ?? 0.0;
        final cnt = (rs['count'] as num?)?.toInt() ?? 0;
        if (cnt > 0) {
          totalReviews += cnt;
          if (avg > 0) {
            sumRatings += avg * cnt;
            ratedCount += cnt;
          }
        }
      } else {
        final r = p['rating'] ?? p['avg_rating'] ?? p['rating_average'];
        if (r is num && r > 0) {
          sumRatings += r.toDouble();
          ratedCount++;
        }
        final rev = p['reviews_count'] ?? p['review_count'] ?? p['rating_count'];
        if (rev is num && rev > 0) {
          totalReviews += rev.toInt();
        }
      }

    }

    final double storeRating = profile.rating > 0
        ? profile.rating
        : (ratedCount > 0 ? (sumRatings / ratedCount) : 0.0);

    final String reviewCountStr = (profile.reviewCount != '0' && profile.reviewCount.isNotEmpty)
        ? profile.reviewCount
        : (totalReviews > 0
            ? (totalReviews >= 1000
                ? '${(totalReviews / 1000).toStringAsFixed(1).replaceAll('.', ',')}K'
                : totalReviews.toString())
            : '0');

    final effectiveProfile = profile.copyWith(
      productCount: formattedProductCount,
      reviewCount: reviewCountStr,
      rating: storeRating,
    );

    // Prefer server-returned store categories; fall back to local extraction
    final storeCategories = <String>[];
    final categoryIdByName = <String, String>{};
    final categoryCountByName = <String, int>{};
    final rawServerCats = overviewData?['categories'];
    if (rawServerCats is List && rawServerCats.isNotEmpty) {
      for (final rawCat in rawServerCats) {
        if (rawCat is Map) {
          final parsed = StoreCategoryItem.fromJson(
            Map<String, dynamic>.from(rawCat),
          );
          if (parsed.name.isNotEmpty && !storeCategories.contains(parsed.name)) {
            storeCategories.add(parsed.name);
            categoryIdByName[parsed.name.toLowerCase()] = parsed.id;
            categoryCountByName[parsed.name.toLowerCase()] = parsed.productCount;
          }
        }
      }
    }
    if (storeCategories.isEmpty) {
      for (final p in displayProducts) {
        final cat = _extractCategory(p);
        if (cat.isNotEmpty && !storeCategories.contains(cat)) {
          storeCategories.add(cat);
        }
        if (cat.isNotEmpty) {
          categoryCountByName[cat.toLowerCase()] =
              (categoryCountByName[cat.toLowerCase()] ?? 0) + 1;
        }
      }
    }
    final totalStoreProductsCount = _searchQuery.isEmpty
        ? ((overviewData?['total'] as num?)?.toInt() ?? displayProducts.length)
        : filteredDisplayProducts.length;

    return Scaffold(
      backgroundColor: AppColors.background,
      bottomNavigationBar: AppBottomNav(
        currentIndex: 0,
        onTap: (index) {
          if (index == 0) {
            Navigator.popUntil(context, (route) => route.isFirst);
          } else if (index == 1) {
            Navigator.pushNamed(context, '/cart');
          } else if (index == 2) {
            ChatAiModal.show(context, ref: ref);
          } else if (index == 3) {
            Navigator.pushNamed(context, '/profile');
          }
        },
      ),
      body: NestedScrollView(
        controller: _nestedScrollController,
        headerSliverBuilder: (context, innerBoxIsScrolled) {
          final topPadding = MediaQuery.of(context).padding.top;
          return [
            SliverAppBar(
              expandedHeight: _isSearching ? (kToolbarHeight + topPadding) : (188 + topPadding),
              pinned: true,
              backgroundColor: const Color(0xFFEE4D2D),
              foregroundColor: Colors.white,
              leading: IconButton(
                icon: const Icon(Icons.arrow_back_ios_new, size: 20, color: Colors.white),
                onPressed: () {
                  if (_isSearching) {
                    setState(() {
                      _isSearching = false;
                      _searchController.clear();
                      _searchQuery = '';
                    });
                  } else {
                    Navigator.pop(context);
                  }
                },
              ),
              title: _isSearching
                  ? Container(
                      height: 38,
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(4),
                        boxShadow: const [
                          BoxShadow(
                            color: Colors.black12,
                            blurRadius: 2,
                            offset: Offset(0, 1),
                          ),
                        ],
                      ),
                      padding: const EdgeInsets.symmetric(horizontal: 14),
                      alignment: Alignment.center,
                      child: TextField(
                        controller: _searchController,
                        autofocus: true,
                        style: const TextStyle(
                          fontSize: 14.5,
                          color: Color(0xFF1F2937),
                          fontWeight: FontWeight.w500,
                        ),
                        cursorColor: const Color(0xFFEE4D2D),
                        decoration: const InputDecoration(
                          hintText: 'Tìm trong Shop',
                          hintStyle: TextStyle(
                            fontSize: 13.5,
                            color: Color(0xFF9CA3AF),
                          ),
                          border: InputBorder.none,
                          enabledBorder: InputBorder.none,
                          focusedBorder: InputBorder.none,
                          disabledBorder: InputBorder.none,
                          errorBorder: InputBorder.none,
                          isDense: true,
                          filled: false,
                          fillColor: Colors.transparent,
                          contentPadding: EdgeInsets.zero,
                        ),
                      ),
                    )
                  : (innerBoxIsScrolled
                      ? Text(
                          effectiveProfile.name,
                          style: const TextStyle(
                            fontWeight: FontWeight.bold,
                            fontSize: 16,
                            color: Colors.white,
                          ),
                        )
                      : null),
              actions: [
                if (_isSearching)
                  IconButton(
                    icon: const Icon(Icons.close, color: Colors.white),
                    tooltip: 'Đóng tìm kiếm',
                    onPressed: () {
                      setState(() {
                        _isSearching = false;
                        _searchController.clear();
                        _searchQuery = '';
                      });
                    },
                  )
                else ...[
                  IconButton(
                    icon: const Icon(Icons.search, color: Colors.white),
                    tooltip: 'Tìm kiếm',
                    onPressed: () {
                      setState(() {
                        _isSearching = true;
                        _tabController.animateTo(1);
                      });
                    },
                  ),
                  IconButton(
                    icon: const Icon(Icons.share_outlined, color: Colors.white),
                    tooltip: 'Chia sẻ',
                    onPressed: () {
                      Clipboard.setData(
                        ClipboardData(
                          text: ref
                              .read(apiProvider)
                              .webLink('/stores/${widget.shopId}'),
                        ),
                      );
                      AppNoticeDialog.show(
                        context,
                        message: 'Đã sao chép liên kết Shop.',
                      );
                    },
                  ),
                  Stack(
                    alignment: Alignment.center,
                    children: [
                      IconButton(
                        icon: const Icon(Icons.shopping_cart_outlined, color: Colors.white),
                        onPressed: () => Navigator.pushNamed(context, '/cart'),
                      ),
                      if (cartCount > 0)
                        Positioned(
                          top: 8,
                          right: 8,
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
                            decoration: const BoxDecoration(
                              color: Colors.white,
                              shape: BoxShape.circle,
                            ),
                            constraints: const BoxConstraints(minWidth: 16, minHeight: 16),
                            child: Center(
                              child: Text(
                                cartCount > 99 ? '99+' : '$cartCount',
                                style: const TextStyle(
                                  color: Color(0xFFEE4D2D),
                                  fontSize: 9,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ],
              ],
              flexibleSpace: _isSearching
                  ? null
                  : FlexibleSpaceBar(
                      background: Container(
                        decoration: const BoxDecoration(
                          gradient: LinearGradient(
                            begin: Alignment.topLeft,
                            end: Alignment.bottomRight,
                            colors: [
                              Color(0xFFEE4D2D),
                              Color(0xFFFF5722),
                            ],
                          ),
                        ),
                        padding: EdgeInsets.fromLTRB(16, topPadding + 48, 16, 8),
                        child: StoreHeaderView(
                          profile: effectiveProfile,
                          showRating: totalReviews > 0,
                        ),
                      ),
                    ),
            ),
          ];
        },
        body: ListView(
          padding: EdgeInsets.zero,
          children: [
            // Tab Bar
            Container(
              color: Colors.white,
              child: TabBar(
                controller: _tabController,
                onTap: (index) => setState(() {}),
                indicatorColor: AppColors.primary,
                labelColor: AppColors.primary,
                unselectedLabelColor: AppColors.textSecondary,
                labelStyle: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                tabs: const [
                  Tab(text: 'Trang chủ'),
                  Tab(text: 'Sản phẩm'),
                  Tab(text: 'Danh mục'),
                ],
              ),
            ),
            if (ref.watch(storeOpeningProvider(widget.shopId)).valueOrNull
                case {'paused': true} && final opening)
              _buildPausedNotice(opening),
            if (storeProductsAsync.hasError && displayProducts.isEmpty)
              Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  children: [
                    Text(
                      errorMessage(storeProductsAsync.error!),
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: 8),
                    OutlinedButton(
                      onPressed: () => ref.invalidate(
                        storeProductsListProvider(widget.shopId),
                      ),
                      child: const Text('Thử lại'),
                    ),
                  ],
                ),
              )
            else if (_tabController.index == 0)
              ..._buildHomeTab(
                effectiveProfile,
                filteredDisplayProducts,
                storeVouchers,
                storeProductsAsync.isLoading,
                storeCategories,
                categoryIdByName: categoryIdByName,
                publishedStorefront: publishedStorefront,
                isStoreOwner: isStoreOwner,
              )
            else if (_tabController.index == 1)
              ..._buildProductsTab(
                filteredDisplayProducts,
                storeCategories,
                totalCount: totalStoreProductsCount,
                categoryCountByName: categoryCountByName,
                categoryIdByName: categoryIdByName,
                serverFilteredByCategory:
                    hasCategoryIdFilter && storeQueriedAsync?.hasValue == true,
              )
            else
              ..._buildCategoriesTab(
                filteredDisplayProducts,
                storeCategories,
                categoryCountByName: categoryCountByName,
                categoryIdByName: categoryIdByName,
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildPausedNotice(Map opening) {
    final resume = opening['resume_on']?.toString() ?? '';
    final note = opening['pause_note']?.toString().trim() ?? '';
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      color: const Color(0xFFFFFBEB),
      child: Text(
        'Shop đang tạm nghỉ, chưa nhận đơn mới'
        '${resume.isEmpty ? '' : '. Mở lại ngày ${resume.split('-').reversed.join('/')}'}.'
        '${note.isEmpty ? '' : ' Lời nhắn: $note'}',
        style: const TextStyle(fontSize: 13, color: Color(0xFF92400E)),
      ),
    );
  }

  Widget _buildVoucherCard(StoreVoucherItem voucher) {
    return Container(
      width: 290,
      margin: const EdgeInsets.only(right: 12),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: AppColors.primarySoft,
        borderRadius: BorderRadius.circular(4),
        border: Border.all(color: AppColors.primary.withAlpha(50)),
      ),
      child: Row(
        children: [
          Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(4),
            ),
            child: const Icon(Icons.confirmation_number_outlined, color: AppColors.primary, size: 22),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Text(
                  voucher.title,
                  style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 12.5, color: AppColors.primary),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                Text(
                  voucher.condition,
                  style: const TextStyle(fontSize: 10.5, color: AppColors.textSecondary),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                if (voucher.expiry.isNotEmpty)
                  Text(
                    voucher.expiry,
                    style: const TextStyle(fontSize: 9.5, color: AppColors.textMuted),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
              ],
            ),
          ),
          FilledButton(
            onPressed: () => _tabController.animateTo(1),
            style: FilledButton.styleFrom(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
              minimumSize: const Size(0, 30),
              visualDensity: VisualDensity.standard,
            ),
            child: const Text('Dùng ngay', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold)),
          ),
        ],
      ),
    );
  }

  List<Widget> _buildHomeTab(
    StoreProfile profile,
    List<Map<String, dynamic>> displayProducts,
    List<StoreVoucherItem> storeVouchers,
    bool isLoading,
    List<String> categories, {
    Map<String, String> categoryIdByName = const {},
    PublicStorefrontData? publishedStorefront,
    bool isStoreOwner = false,
  }) {
    final hasCms = publishedStorefront != null && publishedStorefront.hasVisibleContent;
    final bannerAssetId = publishedStorefront?.content.banner?.assetId;
    final publicBannerUrl = (bannerAssetId != null && bannerAssetId.isNotEmpty)
        ? ref.read(apiProvider).publicStorefrontBannerUrl(widget.shopId, bannerAssetId)
        : null;

    return [
      if (isStoreOwner)
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(
              color: const Color(0xFFFFF7ED),
              borderRadius: BorderRadius.circular(4),
              border: Border.all(color: AppColors.primary.withAlpha(70)),
            ),
            child: Row(
              children: [
                const Icon(Icons.storefront_outlined, size: 18, color: AppColors.primary),
                const SizedBox(width: 8),
                const Expanded(
                  child: Text(
                    'Bạn là chủ Shop này',
                    style: TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                      color: AppColors.textPrimary,
                    ),
                  ),
                ),
                TextButton.icon(
                  onPressed: () async {
                    await Navigator.pushNamed(context, '/seller/storefront');
                    if (mounted) {
                      ref.invalidate(publicStorefrontProvider(widget.shopId));
                    }
                  },
                  icon: const Icon(Icons.edit_outlined, size: 16),
                  label: const Text(
                    'Quản lý CMS',
                    style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700),
                  ),
                ),
              ],
            ),
          ),
        ),
      if (profile.slogan.isNotEmpty)
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
          child: Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(4),
              border: Border.all(color: const Color(0xFFE5E7EB), width: 0.8),
            ),
            child: Text(
              profile.slogan,
              style: const TextStyle(
                fontSize: 12.5,
                color: Color(0xFF4B5563),
                fontWeight: FontWeight.w500,
                height: 1.45,
              ),
              maxLines: 3,
              overflow: TextOverflow.ellipsis,
            ),
          ),
        ),
      const SizedBox(height: 12),

      if (hasCms)
        StorefrontSectionsView(
          data: publishedStorefront,
          publicBannerUrl: publicBannerUrl,
          onExploreAllProducts: () {
            setState(() => _tabController.animateTo(1));
          },
          onViewAllGroup: (kind) {
            setState(() {
              _selectedCategory = null;
              _selectedCategoryId = null;
              if (kind == 'NEW') {
                _productSort = 'latest';
              } else if (kind == 'BEST_SELLING') {
                _productSort = 'best_selling';
              } else {
                _productSort = 'popular';
              }
              _tabController.animateTo(1);
            });
          },
        ),

      const SizedBox(height: 16),

      // Shop Vouchers Section (loaded from server)
      if (storeVouchers.isNotEmpty) ...[
        const Padding(
          padding: EdgeInsets.symmetric(horizontal: 16, vertical: 8),
          child: Row(
            children: [
              Icon(Icons.confirmation_num_outlined, color: AppColors.primary, size: 18),
              SizedBox(width: 6),
              Text(
                'Mã giảm giá của Shop',
                style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
              ),
            ],
          ),
        ),

        // Voucher Cards Horizontal List
        SizedBox(
          height: 96,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16),
            children: storeVouchers.map((v) => _buildVoucherCard(v)).toList(),
          ),
        ),

        const SizedBox(height: 16),
      ],

      // Shop Category Circles (scrollable horizontally, only categories of products in store, no "Xem thêm")
      if (categories.isNotEmpty)
        SizedBox(
          height: 84,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16),
            itemCount: categories.length,
            separatorBuilder: (context, index) => const SizedBox(width: 12),
            itemBuilder: (context, index) {
              final cat = categories[index];
              return _buildCategoryCircle(
                _getCategoryIcon(cat),
                cat,
                onTap: () {
                  setState(() {
                    _selectedCategory = cat;
                    _selectedCategoryId = categoryIdByName[cat.toLowerCase()];
                    _tabController.animateTo(1);
                  });
                },
              );
            },
          ),
        ),

      const SizedBox(height: 20),

      // Featured Products Section
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: Row(
          children: [
            const Icon(Icons.local_fire_department, color: AppColors.primary, size: 20),
            const SizedBox(width: 6),
            const Text(
              'Sản phẩm nổi bật',
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16),
            ),
            const Spacer(),
            TextButton(
              onPressed: () {
                setState(() {
                  _selectedCategory = null;
                  _selectedCategoryId = null;
                  _tabController.animateTo(1);
                });
              },
              child: const Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text('Xem tất cả', style: TextStyle(color: AppColors.primary, fontSize: 12)),
                  Icon(Icons.chevron_right, color: AppColors.primary, size: 14),
                ],
              ),
            ),
          ],
        ),
      ),

      // Products Grid
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: isLoading
            ? const Center(
                child: Padding(
                  padding: EdgeInsets.all(32),
                  child: CircularProgressIndicator(color: AppColors.primary),
                ),
              )
            : Builder(
                builder: (context) {
                  final homeProducts = _sortProductsWithOutOfStockAtBottom(displayProducts);
                  return GridView.builder(
                    shrinkWrap: true,
                    physics: const NeverScrollableScrollPhysics(),
                    itemCount: homeProducts.length,
                    gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                      crossAxisCount: 2,
                      mainAxisSpacing: 12,
                      crossAxisSpacing: 12,
                      childAspectRatio: 0.58,
                    ),
                    itemBuilder: (context, index) {
                      final item = homeProducts[index];
                      return _buildProductCard(item);
                    },
                  );
                },
              ),
      ),

      const SizedBox(height: 24),
    ];
  }

  List<Map<String, dynamic>> _sortProductsWithOutOfStockAtBottom(
    List<Map<String, dynamic>> products,
  ) {
    final inStock = <Map<String, dynamic>>[];
    final outOfStock = <Map<String, dynamic>>[];
    for (final p in products) {
      if (isProductOutOfStock(p)) {
        outOfStock.add(p);
      } else {
        inStock.add(p);
      }
    }
    return [...inStock, ...outOfStock];
  }

  List<Widget> _buildProductsTab(
    List<Map<String, dynamic>> allProducts,
    List<String> categories, {
    int? totalCount,
    Map<String, int> categoryCountByName = const {},
    Map<String, String> categoryIdByName = const {},
    bool serverFilteredByCategory = false,
  }) {
    // Filter by selected category if not already filtered server-side
    var filtered = allProducts;
    if (!serverFilteredByCategory &&
        _selectedCategory != null &&
        _selectedCategory!.isNotEmpty) {
      filtered = allProducts
          .where((p) => _extractCategory(p).toLowerCase() == _selectedCategory!.toLowerCase())
          .toList();
    }

    // Sort products with in-stock first and out-of-stock at bottom
    final sorted = List<Map<String, dynamic>>.from(filtered);
    sorted.sort((a, b) {
      final aOos = isProductOutOfStock(a);
      final bOos = isProductOutOfStock(b);
      if (aOos != bOos) {
        return aOos ? 1 : -1;
      }
      if (_productSort == 'best_selling') {
        return _extractSold(b).compareTo(_extractSold(a));
      } else if (_productSort == 'price_asc') {
        return _extractPrice(a).compareTo(_extractPrice(b));
      } else if (_productSort == 'price_desc') {
        return _extractPrice(b).compareTo(_extractPrice(a));
      }
      return 0;
    });

    return [
      // Sort Toolbar (matching Image 2: Phổ biến | Mới nhất | Bán chạy | Giá ⇅)
      Container(
        decoration: BoxDecoration(
          color: Colors.white,
          border: Border(
            bottom: BorderSide(color: Colors.grey.shade200),
          ),
        ),
        child: Row(
          children: [
            _buildSortTab('Phổ biến', 'popular'),
            _buildSortTab('Mới nhất', 'latest'),
            _buildSortTab('Bán chạy', 'best_selling'),
            _buildSortTab(
              _productSort == 'price_asc'
                  ? 'Giá ↑'
                  : (_productSort == 'price_desc' ? 'Giá ↓' : 'Giá ⇅'),
              'price',
            ),
          ],
        ),
      ),

      // Categories filter chips bar
      if (categories.isNotEmpty)
        Container(
          color: Colors.white,
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: SizedBox(
            height: 36,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              children: [
                _buildCategoryFilterChip(
                  label: 'Tất cả (${totalCount ?? allProducts.length})',
                  isSelected: _selectedCategory == null,
                  onTap: () => setState(() {
                    _selectedCategory = null;
                    _selectedCategoryId = null;
                  }),
                ),
                const SizedBox(width: 8),
                ...categories.map((cat) {
                  final count = categoryCountByName[cat.toLowerCase()] ??
                      allProducts
                          .where((p) => _extractCategory(p).toLowerCase() == cat.toLowerCase())
                          .length;
                  return Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: _buildCategoryFilterChip(
                      label: '$cat ($count)',
                      isSelected: _selectedCategory?.toLowerCase() == cat.toLowerCase(),
                      onTap: () => setState(() {
                        if (_selectedCategory?.toLowerCase() == cat.toLowerCase()) {
                          _selectedCategory = null;
                          _selectedCategoryId = null;
                        } else {
                          _selectedCategory = cat;
                          _selectedCategoryId = categoryIdByName[cat.toLowerCase()];
                        }
                      }),
                    ),
                  );
                }),
              ],
            ),
          ),
        ),

      const SizedBox(height: 12),

      // Products Grid
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: sorted.isEmpty
            ? Center(
                child: Padding(
                  padding: const EdgeInsets.all(40),
                  child: Column(
                    children: [
                      Icon(Icons.inbox_outlined, size: 48, color: Colors.grey.shade400),
                      const SizedBox(height: 8),
                      Text(
                        _searchQuery.isNotEmpty
                            ? 'Không tìm thấy sản phẩm phù hợp với "$_searchQuery"'
                            : 'Không có sản phẩm nào thuộc danh mục này',
                        style: TextStyle(color: Colors.grey.shade600, fontSize: 13),
                        textAlign: TextAlign.center,
                      ),
                    ],
                  ),
                ),
              )
            : GridView.builder(
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                itemCount: sorted.length,
                gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                  crossAxisCount: 2,
                  mainAxisSpacing: 12,
                  crossAxisSpacing: 12,
                  childAspectRatio: 0.58,
                ),
                itemBuilder: (context, index) {
                  final item = sorted[index];
                  return _buildProductCard(item);
                },
              ),
      ),

      const SizedBox(height: 24),
    ];
  }

  Widget _buildSortTab(String title, String key) {
    final bool isSelected;
    if (key == 'price') {
      isSelected = _productSort == 'price_asc' || _productSort == 'price_desc';
    } else {
      isSelected = _productSort == key;
    }

    return Expanded(
      child: InkWell(
        onTap: () {
          setState(() {
            if (key == 'price') {
              if (_productSort == 'price_asc') {
                _productSort = 'price_desc';
              } else {
                _productSort = 'price_asc';
              }
            } else {
              _productSort = key;
            }
          });
        },
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 12),
          decoration: BoxDecoration(
            border: Border(
              bottom: BorderSide(
                color: isSelected ? AppColors.primary : Colors.transparent,
                width: 2,
              ),
            ),
          ),
          child: Center(
            child: Text(
              title,
              style: TextStyle(
                color: isSelected ? AppColors.primary : AppColors.textSecondary,
                fontWeight: isSelected ? FontWeight.bold : FontWeight.w500,
                fontSize: 13,
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildCategoryFilterChip({
    required String label,
    required bool isSelected,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(4),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
        decoration: BoxDecoration(
          color: isSelected ? AppColors.primary.withAlpha(20) : Colors.grey.shade100,
          borderRadius: BorderRadius.circular(4),
          border: Border.all(
            color: isSelected ? AppColors.primary : Colors.grey.shade300,
          ),
        ),
        child: Center(
          child: Text(
            label,
            style: TextStyle(
              color: isSelected ? AppColors.primary : AppColors.textPrimary,
              fontWeight: isSelected ? FontWeight.bold : FontWeight.normal,
              fontSize: 12,
            ),
          ),
        ),
      ),
    );
  }

  List<Widget> _buildCategoriesTab(
    List<Map<String, dynamic>> allProducts,
    List<String> categories, {
    Map<String, int> categoryCountByName = const {},
    Map<String, String> categoryIdByName = const {},
  }) {
    return [
      const SizedBox(height: 12),
      ListView.separated(
        shrinkWrap: true,
        physics: const NeverScrollableScrollPhysics(),
        padding: const EdgeInsets.symmetric(horizontal: 16),
        itemCount: categories.length,
        separatorBuilder: (context, index) => const Divider(height: 1),
        itemBuilder: (context, index) {
          final cat = categories[index];
          final count = categoryCountByName[cat.toLowerCase()] ??
              allProducts
                  .where((p) => _extractCategory(p).toLowerCase() == cat.toLowerCase())
                  .length;
          return ListTile(
            contentPadding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
            leading: Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(
                color: Colors.grey.shade100,
                shape: BoxShape.circle,
              ),
              child: Icon(_getCategoryIcon(cat), color: AppColors.primary),
            ),
            title: Text(
              cat,
              style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
            ),
            subtitle: Text(
              '$count sản phẩm',
              style: const TextStyle(color: AppColors.textMuted, fontSize: 12),
            ),
            trailing: const Icon(Icons.chevron_right, color: Colors.grey),
            onTap: () {
              setState(() {
                _selectedCategory = cat;
                _selectedCategoryId = categoryIdByName[cat.toLowerCase()];
                _tabController.animateTo(1);
              });
            },
          );
        },
      ),
      const SizedBox(height: 24),
    ];
  }


  Widget _buildCategoryCircle(IconData icon, String label, {VoidCallback? onTap}) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(4),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 52,
              height: 52,
              decoration: BoxDecoration(
                color: Colors.grey.shade100,
                shape: BoxShape.circle,
              ),
              child: Icon(icon, color: Colors.grey.shade800, size: 24),
            ),
            const SizedBox(height: 6),
            SizedBox(
              width: 64,
              child: Text(
                label,
                style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w500),
                textAlign: TextAlign.center,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildProductCard(Map<String, dynamic> item) {
    final id = item['id']?.toString() ?? '';
    final title = item['title']?.toString() ?? '';

    // Price extraction
    int priceInt = 0;
    if (item['price_vnd'] != null) {
      priceInt = int.tryParse(item['price_vnd'].toString()) ?? 0;
    } else if (item['variants'] is List && (item['variants'] as List).isNotEmpty) {
      final firstVariant = (item['variants'] as List).first;
      if (firstVariant is Map && firstVariant['price_vnd'] != null) {
        priceInt = int.tryParse(firstVariant['price_vnd'].toString()) ?? 0;
      }
    }
    final originalPriceInt = item['original_price_vnd'] != null
        ? int.tryParse(item['original_price_vnd'].toString())
        : null;

    // Image extraction
    String? imageUrl;
    final images = item['images'] as List?;
    if (images != null && images.isNotEmpty) {
      final firstImg = images.first;
      if (firstImg is Map && firstImg['image_url'] != null) {
        imageUrl = firstImg['image_url'].toString();
      } else if (firstImg is String) {
        imageUrl = firstImg;
      }
    } else if (item['image_url'] != null) {
      imageUrl = item['image_url'].toString();
    }

    final summary = item['review_summary'];
    final average =
        summary is Map && ((summary['count'] as num?) ?? 0) > 0
            ? (summary['average'] as num?)
            : null;
    final rating = average?.toStringAsFixed(1) ?? '';
    final rawSold = item['sold'] ??
        item['sold_count'] ??
        item['monthly_sales'] ??
        item['sales_monthly'] ??
        item['sales'] ??
        item['total_sold'];
    final sold = (rawSold != null && rawSold.toString().isNotEmpty) ? rawSold.toString() : '0';
    final isOutOfStock = isProductOutOfStock(item);

    return GestureDetector(
      onTap: () {
        Navigator.push(
          context,
          MaterialPageRoute(
            builder: (_) => ProductDetailPage(
              productId: id,
              initialProduct: item,
            ),
          ),
        );
      },
      child: Container(
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(4),
          border: Border.all(color: AppColors.border),
          boxShadow: [
            BoxShadow(
              color: Colors.black.withAlpha(8),
              blurRadius: 6,
              offset: const Offset(0, 2),
            ),
          ],
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Image area + discount badge + favorite
            Expanded(
              child: Stack(
                fit: StackFit.expand,
                children: [
                  ClipRRect(
                    borderRadius: const BorderRadius.vertical(top: Radius.circular(4)),
                    child: Container(
                      color: Colors.grey.shade50,
                      child: imageUrl != null && imageUrl.startsWith('http')
                          ? Image.network(
                              imageUrl,
                              fit: BoxFit.cover,
                              errorBuilder: (ctx, err, stack) => Center(
                                child: Icon(
                                  item['icon'] as IconData? ?? Icons.shopping_bag_outlined,
                                  size: 48,
                                  color: item['color'] as Color? ?? AppColors.primary,
                                ),
                              ),
                            )
                          : Center(
                              child: Icon(
                                item['icon'] as IconData? ?? Icons.shopping_bag_outlined,
                                size: 48,
                                color: item['color'] as Color? ?? AppColors.primary,
                              ),
                            ),
                    ),
                  ),
                  if (originalPriceInt != null && originalPriceInt > priceInt)
                  Positioned(
                    top: 8,
                    left: 8,
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: AppColors.primary,
                        borderRadius: BorderRadius.circular(4),
                      ),
                      child: Text(
                        '-${((1 - priceInt / originalPriceInt) * 100).round()}%',
                        style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.bold),
                      ),
                    ),
                  ),
                  Positioned(
                    top: 2,
                    right: 2,
                    child: Consumer(
                      builder: (context, ref, _) {
                        final isFav = ref.watch(favoritesProvider).any((f) => f.id == id);
                        return GestureDetector(
                          behavior: HitTestBehavior.opaque,
                          onTap: () {
                            final client = ref.read(apiProvider);
                            final profileAsync = ref.read(profileProvider);
                            final isExplicitlyUnauth = profileAsync.hasError &&
                                errorMessage(profileAsync.error!).toLowerCase().contains('đăng nhập');
                            if (!client.isAuthenticated || isExplicitlyUnauth) {
                              Navigator.pushNamed(context, '/login');
                              return;
                            }
                            ref.read(favoritesProvider.notifier).toggleFavorite(item);
                            AppNoticeDialog.show(
                              context,
                              message: isFav
                                  ? 'Đã xóa khỏi danh sách yêu thích.'
                                  : 'Đã thêm vào danh sách yêu thích!',
                            );
                          },
                          child: Container(
                            width: 44,
                            height: 44,
                            alignment: Alignment.center,
                            child: Container(
                              width: 32,
                              height: 32,
                              decoration: const BoxDecoration(
                                color: Colors.white,
                                shape: BoxShape.circle,
                                boxShadow: [
                                  BoxShadow(
                                    color: Colors.black12,
                                    blurRadius: 4,
                                    offset: Offset(0, 1),
                                  ),
                                ],
                              ),
                              child: Center(
                                child: Icon(
                                  isFav ? Icons.favorite_rounded : Icons.favorite_border_rounded,
                                  size: 17,
                                  color: isFav ? const Color(0xFFDC2626) : const Color(0xFF6B7280),
                                ),
                              ),
                            ),
                          ),
                        );
                      },
                    ),
                  ),
                  if (isOutOfStock)
                    Center(
                      child: Container(
                        width: 58,
                        height: 58,
                        decoration: const BoxDecoration(
                          shape: BoxShape.circle,
                          color: Color(0xCC262626),
                        ),
                        alignment: Alignment.center,
                        child: const Text(
                          'Đã hết',
                          style: TextStyle(
                            color: Colors.white,
                            fontSize: 12,
                            fontWeight: FontWeight.bold,
                            letterSpacing: 0.3,
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
            // Details area with Add to Cart button
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 4, 8, 6),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  SizedBox(
                    height: 32,
                    child: Text(
                      title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: AppColors.textPrimary,
                        height: 1.25,
                      ),
                    ),
                  ),
                  const SizedBox(height: 3),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.baseline,
                    textBaseline: TextBaseline.alphabetic,
                    children: [
                      Text(
                        _formatPrice(priceInt),
                        style: const TextStyle(
                          color: AppColors.primary,
                          fontWeight: FontWeight.bold,
                          fontSize: 13.5,
                        ),
                      ),
                      if (originalPriceInt != null && originalPriceInt > priceInt) ...[
                        const SizedBox(width: 4),
                        Text(
                          _formatPrice(originalPriceInt),
                          style: const TextStyle(
                            color: AppColors.textMuted,
                            fontSize: 10,
                            decoration: TextDecoration.lineThrough,
                          ),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 2),
                  Row(
                    children: [
                      if (rating.isNotEmpty) ...[
                        const Icon(Icons.star_rounded, color: AppColors.star, size: 13),
                        const SizedBox(width: 2),
                        Text(
                          rating,
                          style: const TextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.bold,
                            color: AppColors.textPrimary,
                          ),
                        ),
                        const SizedBox(width: 6),
                      ],
                      Text(
                        soldLabel('$sold'),
                        style: const TextStyle(
                          fontSize: 10,
                          color: AppColors.textSecondary,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  // "Thêm vào giỏ" Button
                  SizedBox(
                    width: double.infinity,
                    height: 30,
                    child: OutlinedButton(
                      style: ButtonStyle(
                        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        visualDensity: VisualDensity.compact,
                        backgroundColor: WidgetStateProperty.resolveWith<Color?>((states) {
                          if (isOutOfStock) return const Color(0xFFF3F4F6);
                          if (states.contains(WidgetState.hovered) || states.contains(WidgetState.pressed)) {
                            return AppColors.primary;
                          }
                          return Colors.white;
                        }),
                        foregroundColor: WidgetStateProperty.resolveWith<Color?>((states) {
                          if (isOutOfStock) return const Color(0xFF9CA3AF);
                          if (states.contains(WidgetState.hovered) || states.contains(WidgetState.pressed)) {
                            return Colors.white;
                          }
                          return const Color(0xFF374151);
                        }),
                        side: WidgetStateProperty.resolveWith<BorderSide>((states) {
                          if (isOutOfStock) return const BorderSide(color: Color(0xFFE5E7EB));
                          if (states.contains(WidgetState.hovered) || states.contains(WidgetState.pressed)) {
                            return const BorderSide(color: AppColors.primary);
                          }
                          return const BorderSide(color: Color(0xFFD1D5DB));
                        }),
                        padding: const WidgetStatePropertyAll(
                          EdgeInsets.symmetric(horizontal: 4, vertical: 0),
                        ),
                        minimumSize: const WidgetStatePropertyAll(Size(0, 30)),
                        shape: WidgetStatePropertyAll(
                          RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
                        ),
                      ),
                      onPressed: isOutOfStock ? null : () => _quickAddToCart(item),
                      child: Text(
                        isOutOfStock ? 'Hết hàng' : 'Thêm vào giỏ',
                        style: const TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w600,
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ),
                ],
              ),
            )
          ],
        ),
      ),
    );
  }

  Future<void> _quickAddToCart(Map<String, dynamic> product) async {
    final client = ref.read(apiProvider);
    if (!client.isAuthenticated) {
      Navigator.pushNamed(context, '/login');
      return;
    }

    final variants = (product['variants'] as List?) ?? [];
    final productId = product['id']?.toString() ?? '';

    // If product has multiple variants (> 1), show variant selection modal first
    if (variants.length > 1) {
      final images = product['images'] as List?;
      final imageUrl = (images != null && images.isNotEmpty)
          ? (images[0] is Map ? images[0]['image_url']?.toString() : images[0]?.toString())
          : (product['image_url']?.toString() ?? product['thumbnail']?.toString());

      await CartVariantModal.show(
        context: context,
        cartItem: {
          'product_id': productId,
          'variant_id': (variants.first as Map)['id']?.toString() ?? '',
          'quantity': 1,
          'image_url': imageUrl,
        },
        initialProduct: product,
        onConfirm: (selectedVariant, quantity) async {
          final selVariantId = selectedVariant['id']?.toString() ?? '';
          if (selVariantId.isEmpty) return;
          try {
            final client = ref.read(apiProvider);
            await client.addToCart(
              variantId: selVariantId,
              productId: productId,
              quantity: quantity,
            );
            if (!mounted) return;
            ref.invalidate(cartItemsProvider);
            ref.invalidate(cartBadgeCountProvider);
            AppNoticeDialog.show(
              context,
              message: 'Đã thêm "${product['title'] ?? 'Sản phẩm'}" vào giỏ hàng!',
            );
          } catch (e) {
            if (mounted) {
              AppNoticeDialog.show(
                context,
                message: errorMessage(e),
              );
            }
          }
        },
      );
      return;
    }

    final variantId = variants.isNotEmpty
        ? (variants.first as Map)['id']?.toString() ?? ''
        : '';

    if (variantId.isEmpty || productId.isEmpty) {
      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => ProductDetailPage(productId: productId, initialProduct: product),
        ),
      );
      return;
    }

    try {
      final client = ref.read(apiProvider);
      await client.addToCart(
        variantId: variantId,
        productId: productId,
        quantity: 1,
      );
      if (!mounted) return;
      ref.invalidate(cartItemsProvider);
      ref.invalidate(cartBadgeCountProvider);
      AppNoticeDialog.show(
        context,
        message: 'Đã thêm "${product['title'] ?? 'Sản phẩm'}" vào giỏ hàng!',
      );
    } catch (e) {
      if (mounted) {
        AppNoticeDialog.show(
          context,
          message: errorMessage(e),
        );
      }
    }
  }
}
