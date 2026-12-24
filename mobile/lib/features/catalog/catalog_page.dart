import 'search_history_provider.dart';
import 'recently_viewed_provider.dart';
import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/app_theme.dart';
import '../../core/product_utils.dart';
import '../../main.dart';
import '../chat/chat_ai_modal.dart';
import '../customer/favorites_page.dart';
import '../cart/cart_variant_modal.dart';
import '../shared/app_bottom_nav.dart';
import '../banner/hero_banner_carousel.dart';
import 'product_detail_page.dart';

class CatalogPage extends ConsumerStatefulWidget {
  const CatalogPage({super.key, this.initialSearch});

  final String? initialSearch;

  @override
  ConsumerState<CatalogPage> createState() => _CatalogPageState();
}

class _CatalogPageState extends ConsumerState<CatalogPage> {
  late final TextEditingController _searchController;
  late final ScrollController _scrollController;
  final TextEditingController _minPriceController = TextEditingController();
  final TextEditingController _maxPriceController = TextEditingController();
  final FocusNode _searchFocusNode = FocusNode();
  final FocusNode _suggestionFocusNode = FocusNode();
  bool _isSearchHovered = false;
  bool _isSearchSuggesting = false;
  final List<String> _searchHistory = [];
  final List<String> _recentlyInteractedProductIds = [];
  String _searchQuery = '';
  String _liveSearchQuery = '';
  Timer? _liveSearchTimer;
  String? _selectedCategory;
  String _sort = 'best_selling';
  int _page = 1;
  bool _forceSearchMode = false;
  bool _isListView = false;
  int _forYouPage = 1;
  static const int _forYouPageSize = 4;
  int? _minPrice;
  int? _maxPrice;

  @override
  void initState() {
    super.initState();
    _searchQuery = widget.initialSearch ?? '';
    _liveSearchQuery = _searchQuery;
    _searchController = TextEditingController(text: _searchQuery);
    _scrollController = ScrollController();
    _searchFocusNode.addListener(() {
      if (_searchFocusNode.hasFocus && !_isSearchSuggesting) {
        _openSearchSuggestions();
      } else if (mounted) {
        setState(() {});
      }
    });
  }

  void _openSearchSuggestions() {
    if (_isSearchSuggesting) return;
    _searchFocusNode.unfocus();
    if (_searchController.text.isNotEmpty) {
      _searchController.selection = TextSelection.fromPosition(
        TextPosition(offset: _searchController.text.length),
      );
    }
    setState(() {
      _liveSearchQuery = _searchController.text.trim();
      _isSearchSuggesting = true;
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && _isSearchSuggesting) {
        _suggestionFocusNode.requestFocus();
      }
    });
  }

  void _closeSearchSuggestions() {
    _liveSearchTimer?.cancel();
    _suggestionFocusNode.unfocus();
    _searchFocusNode.unfocus();
    setState(() {
      _isSearchSuggesting = false;
    });
  }

  String get _catalogKey => jsonEncode({
        'q': _searchQuery,
        'category_id': _selectedCategory,
        'min_price_vnd': _minPrice,
        'max_price_vnd': _maxPrice,
        'sort': _sort,
        'page': _page,
      });

  @override
  void dispose() {
    _liveSearchTimer?.cancel();
    _searchFocusNode.dispose();
    _suggestionFocusNode.dispose();
    _searchController.dispose();
    _scrollController.dispose();
    _minPriceController.dispose();
    _maxPriceController.dispose();
    super.dispose();
  }

  void _onLiveSearchInputChanged(String val) {
    _liveSearchTimer?.cancel();
    final trimmed = val.trim();
    if (trimmed.isEmpty) {
      setState(() {
        _liveSearchQuery = '';
      });
      return;
    }
    _liveSearchTimer = Timer(const Duration(milliseconds: 280), () {
      if (mounted && _isSearchSuggesting) {
        setState(() {
          _liveSearchQuery = trimmed;
        });
      }
    });
  }

  void _onSearch(String val) {
    _liveSearchTimer?.cancel();
    final trimmed = val.trim();
    if (trimmed.isNotEmpty) {
      ref.read(searchHistoryProvider.notifier).addSearch(trimmed);
      _searchHistory.remove(trimmed);
      _searchHistory.insert(0, trimmed);
    }
    _suggestionFocusNode.unfocus();
    _searchFocusNode.unfocus();
    setState(() {
      _searchQuery = trimmed;
      _liveSearchQuery = trimmed;
      _forceSearchMode = _searchQuery.isNotEmpty;
      _isSearchSuggesting = false;
      _sort = 'best_selling';
      _page = 1;
    });
  }

  void _onSortChanged(String sort) {
    setState(() {
      _sort = sort;
      _page = 1;
    });
  }

  String _getSortLabel(String sort) {
    switch (sort) {
      case 'title':
        return _searchQuery.isNotEmpty ? 'Liên quan nhất' : 'Mặc định';
      case 'best_selling':
        return 'Bán chạy';
      case 'newest':
        return 'Mới nhất';
      case 'rating':
        return 'Đánh giá cao';
      case 'price_asc':
        return 'Giá tăng dần';
      case 'price_desc':
        return 'Giá giảm dần';
      default:
        return 'Bán chạy';
    }
  }

  PopupMenuItem<String> _buildSortMenuItem(String value, String label) {
    final isSelected = _sort == value;
    return PopupMenuItem<String>(
      value: value,
      height: 36,
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
        decoration: BoxDecoration(
          color: isSelected ? const Color(0xFFE5E7EB) : Colors.transparent,
          borderRadius: BorderRadius.circular(4),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 12,
            fontWeight: isSelected ? FontWeight.w600 : FontWeight.w400,
            color: isSelected ? const Color(0xFF111827) : const Color(0xFF374151),
          ),
        ),
      ),
    );
  }

  int _getProductMonthlySales(Map<String, dynamic> product) {
    final v = product['monthly_sales'] ??
        product['sales_monthly'] ??
        product['sold_count'] ??
        product['sales'] ??
        product['sold'];
    if (v is num) return v.toInt();
    if (v is String) return int.tryParse(v) ?? 0;
    return 0;
  }

  String _formatSalesCount(int sales) {
    if (sales >= 1000) {
      final k = (sales / 1000).toStringAsFixed(1);
      return k.endsWith('.0') ? '${k.substring(0, k.length - 2)}k' : '${k}k';
    }
    return '$sales';
  }

  DateTime _getProductCreatedAt(Map<String, dynamic> product) {
    final v = product['first_published_at'] ??
        product['published_at'] ??
        product['created_at'] ??
        product['publish_date'] ??
        product['posted_at'] ??
        product['date'];
    if (v is DateTime) return v;
    if (v is int) return DateTime.fromMillisecondsSinceEpoch(v);
    if (v != null) {
      final parsed = DateTime.tryParse(v.toString());
      if (parsed != null) return parsed;
    }
    final key = product['id']?.toString() ?? product['title']?.toString() ?? '';
    final daysAgo = key.hashCode.abs() % 90;
    return DateTime.now().subtract(Duration(days: daysAgo));
  }

  double _getProductRating(Map<String, dynamic> product) {
    final rs = product['review_summary'];
    final raw = (rs is Map ? rs['average'] : null) ??
        product['rating'] ??
        product['rating_average'] ??
        product['avg_rating'];
    if (raw is num) return raw.toDouble();
    if (raw is String) return double.tryParse(raw) ?? 0.0;
    return 0.0;
  }

  String _formatProductRating(Map<String, dynamic> product) {
    final val = _getProductRating(product);
    return val > 0 ? val.toStringAsFixed(1) : '0';
  }

  int _getProductMinPrice(Map<String, dynamic> product) {
    final variants = (product['variants'] as List?) ?? [];
    if (variants.isNotEmpty) {
      int min = 1 << 30;
      for (final v in variants) {
        if (v is Map) {
          final p = v['price_vnd'];
          if (p is num && p.toInt() < min) min = p.toInt();
          if (p is String) {
            final parsed = int.tryParse(p);
            if (parsed != null && parsed < min) min = parsed;
          }
        }
      }
      if (min != 1 << 30) return min;
    }
    final pv = product['price_vnd'] ?? product['price'];
    if (pv is num) return pv.toInt();
    if (pv is String) return int.tryParse(pv) ?? 0;
    return 0;
  }

  List<Map<String, dynamic>> _applySort(List<Map<String, dynamic>> items) {
    // For 'title' (server search relevance / default), preserve server order directly.
    if (_sort == 'title') {
      return List<Map<String, dynamic>>.from(items);
    }

    final list = List<Map<String, dynamic>>.from(items);
    switch (_sort) {
      case 'best_selling':
        list.sort((a, b) {
          final aSales = _getProductMonthlySales(a);
          final bSales = _getProductMonthlySales(b);
          final cmp = bSales.compareTo(aSales);
          if (cmp != 0) return cmp;
          return (a['title']?.toString() ?? '').compareTo(b['title']?.toString() ?? '');
        });
        break;
      case 'rating':
        list.sort((a, b) {
          final cmp = _getProductRating(b).compareTo(_getProductRating(a));
          if (cmp != 0) return cmp;
          return _getProductMonthlySales(b).compareTo(_getProductMonthlySales(a));
        });
        break;
      case 'price_asc':
        list.sort((a, b) => _getProductMinPrice(a).compareTo(_getProductMinPrice(b)));
        break;
      case 'price_desc':
        list.sort((a, b) => _getProductMinPrice(b).compareTo(_getProductMinPrice(a)));
        break;
      case 'newest':
        final viewedList = ref.watch(recentlyViewedProvider);
        final viewedIds = viewedList.map((e) => e.id).toSet();
        list.sort((a, b) {
          final aId = a['id']?.toString() ?? '';
          final bId = b['id']?.toString() ?? '';
          final aViewed = viewedIds.contains(aId);
          final bViewed = viewedIds.contains(bId);

          // 1. Chưa xem lên trước đã xem
          if (aViewed != bViewed) {
            return aViewed ? 1 : -1;
          }

          // 2. Sản phẩm mới nhất lên trước
          final aDate = _getProductCreatedAt(a);
          final bDate = _getProductCreatedAt(b);
          final cmp = bDate.compareTo(aDate);
          if (cmp != 0) return cmp;
          return (a['title']?.toString() ?? '').compareTo(b['title']?.toString() ?? '');
        });
        break;
    }
    return list;
  }

  void _selectCategory(String? categoryId) {
    setState(() {
      _searchController.clear();
      _searchQuery = '';
      if (_selectedCategory == categoryId) {
        _selectedCategory = null;
        _forceSearchMode = false;
      } else {
        _selectedCategory = categoryId;
        _forceSearchMode = true;
      }
      _page = 1;
    });
  }

  void _resetToExplore() {
    _suggestionFocusNode.unfocus();
    _searchFocusNode.unfocus();
    setState(() {
      _searchController.clear();
      _searchQuery = '';
      _selectedCategory = null;
      _forceSearchMode = false;
      _isSearchSuggesting = false;
      _minPrice = null;
      _maxPrice = null;
      _minPriceController.clear();
      _maxPriceController.clear();
      _sort = 'best_selling';
      _page = 1;
    });
    if (Navigator.canPop(context)) {
      Navigator.popUntil(context, (route) => route.isFirst);
    }
    if (_scrollController.hasClients) {
      _scrollController.jumpTo(0);
    }
  }

  @override
  Widget build(BuildContext context) {
    final productsAsync = ref.watch(catalogProductsProvider(_catalogKey));
    final categoriesAsync = ref.watch(categoriesProvider);
    final cartCount = ref.watch(cartBadgeCountProvider);
    final cartAsync = ref.watch(cartItemsProvider);
    final searchHint = _getBestSellingProductName(productsAsync);
    final isSearchMode = _searchQuery.isNotEmpty ||
        _selectedCategory != null ||
        _forceSearchMode ||
        _minPrice != null ||
        _maxPrice != null;

    if (_isSearchSuggesting) {
      return _buildSearchSuggestionScreen(context, productsAsync, cartAsync);
    }


    return Scaffold(
      backgroundColor: AppColors.background,
      bottomNavigationBar: AppBottomNav(
        currentIndex: 0,
        cartCount: cartCount,
        onTap: (index) {
          switch (index) {
            case 0:
              _resetToExplore();
              break;
            case 1:
              Navigator.pushNamed(context, '/cart');
              break;
            case 2:
              ChatAiModal.show(context, ref: ref);
              break;
            case 3:
              Navigator.pushNamed(context, '/profile');
              break;
          }
        },
      ),
      body: RefreshIndicator(
        color: AppColors.primary,
        onRefresh: () async {
          ref.invalidate(filteredCatalogPoolProvider);
          ref.invalidate(catalogProductsProvider);
          ref.invalidate(categoriesProvider);
          ref.invalidate(recommendationProvider);
        },
        child: CustomScrollView(
          controller: _scrollController,
          slivers: isSearchMode
              ? [
                  // Top Bar & Navbar & Search Bar
                  SliverToBoxAdapter(
                    child: _buildWebTopSection(context, cartCount, isSearchMode: true, searchHint: searchHint),
                  ),

                  // Dedicated Search & Category View Header (Breadcrumb, Title, Counter, Toolbar, Active Tags)
                  SliverToBoxAdapter(
                    child: _buildDedicatedSearchHeader(context, productsAsync, categoriesAsync),
                  ),

                  // Dedicated Products Sliver (Grid 2-column or List view matching Web Screenshot)
                  _buildDedicatedProductsSliver(productsAsync, categoriesAsync),

                  // Pagination Component matching web
                  SliverToBoxAdapter(
                    child: _buildPagination(productsAsync),
                  ),

                  const SliverToBoxAdapter(
                    child: SizedBox(height: 32),
                  ),
                ]
              : [
                  // Top Bar & Navbar & Search Bar
                  SliverToBoxAdapter(
                    child: _buildWebTopSection(context, cartCount, isSearchMode: false, searchHint: searchHint),
                  ),

                  // Hero Banner ("TỪ NHỮNG ĐIỀU GIẢN ĐƠN ...")
                  SliverToBoxAdapter(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
                      child: _buildHeroBanner(context, categoriesAsync),
                    ),
                  ),

            // "Bạn đang tìm gì?" Section with 4 category cards
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 20, 16, 0),
                child: _buildWhatAreYouLookingFor(categoriesAsync),
              ),
            ),

            // Active Category Filter Indicator (if any)
            if (_selectedCategory != null)
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFBF2ED),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: const Color(0xFFF3D2C4)),
                    ),
                    child: Row(
                      children: [
                        const Icon(Icons.filter_list_rounded, size: 16, color: AppColors.primary),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            'Đang xem danh mục: ${_getCategoryName(_selectedCategory, categoriesAsync)}',
                            style: const TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w700,
                              color: AppColors.primary,
                            ),
                          ),
                        ),
                        InkWell(
                          onTap: () => _selectCategory(null),
                          borderRadius: BorderRadius.circular(12),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                            decoration: BoxDecoration(
                              color: Colors.white,
                              borderRadius: BorderRadius.circular(8),
                              border: Border.all(color: const Color(0xFFE5E7EB)),
                            ),
                            child: const Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(Icons.close, size: 12, color: Color(0xFF64748B)),
                                SizedBox(width: 4),
                                Text(
                                  'Bỏ lọc',
                                  style: TextStyle(
                                    fontSize: 11.5,
                                    fontWeight: FontWeight.w600,
                                    color: Color(0xFF64748B),
                                  ),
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

            // Section "Khám phá sản phẩm" Header (Khớp với web)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 20, 16, 10),
                child: Row(
                  children: [
                    const Text(
                      'Khám phá sản phẩm',
                      style: TextStyle(
                        fontSize: 20,
                        fontWeight: FontWeight.w800,
                        color: Color(0xFF1F2937),
                        letterSpacing: -0.5,
                      ),
                    ),
                    const Spacer(),
                    if (_searchQuery.isNotEmpty)
                      Text(
                        'Kết quả: "$_searchQuery"',
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 12,
                        ),
                      ),
                  ],
                ),
              ),
            ),

            // Sort Filter Chips (Bán chạy, Mới nhất, Giá tăng dần, Giá giảm dần - No Icons, No Tên sản phẩm) + Nút "..."
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      _buildSortChip(
                        label: 'Bán chạy',
                        selected: _sort == 'best_selling',
                        onTap: () => _onSortChanged('best_selling'),
                      ),
                      const SizedBox(width: 8),
                      _buildSortChip(
                        label: 'Mới nhất',
                        selected: _sort == 'newest',
                        onTap: () => _onSortChanged('newest'),
                      ),
                      const SizedBox(width: 8),
                      _buildSortChip(
                        label: 'Giá tăng dần',
                        selected: _sort == 'price_asc',
                        onTap: () => _onSortChanged('price_asc'),
                      ),
                      const SizedBox(width: 8),
                      _buildSortChip(
                        label: 'Giá giảm dần',
                        selected: _sort == 'price_desc',
                        onTap: () => _onSortChanged('price_desc'),
                      ),
                      const SizedBox(width: 8),
                      // Button "..." mở trang riêng hiển thị Danh mục và Khoảng giá
                      InkWell(
                        onTap: () async {
                          final res = await Navigator.push<Map<String, dynamic>>(
                            context,
                            MaterialPageRoute(
                              builder: (_) => CatalogFilterPage(
                                initialCategoryId: _selectedCategory,
                                initialMinPrice: _minPrice,
                                initialMaxPrice: _maxPrice,
                                categories: categoriesAsync.asData?.value ?? [],
                              ),
                            ),
                          );
                          if (!mounted) return;
                          if (res != null) {
                            setState(() {
                              _selectedCategory = res['category_id'] as String?;
                              _minPrice = res['min_price'] as int?;
                              _maxPrice = res['max_price'] as int?;
                              if (_minPrice != null) {
                                _minPriceController.text = '${_minPrice!}';
                              } else {
                                _minPriceController.clear();
                              }
                              if (_maxPrice != null) {
                                _maxPriceController.text = '${_maxPrice!}';
                              } else {
                                _maxPriceController.clear();
                              }
                              _forceSearchMode = true;
                              _page = 1;
                            });
                          }
                        },
                        borderRadius: BorderRadius.circular(20),
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
                          decoration: BoxDecoration(
                            color: (_selectedCategory != null || _minPrice != null || _maxPrice != null)
                                ? AppColors.primary.withAlpha(20)
                                : Colors.white,
                            borderRadius: BorderRadius.circular(20),
                            border: Border.all(
                              color: (_selectedCategory != null || _minPrice != null || _maxPrice != null)
                                  ? AppColors.primary
                                  : Colors.grey.shade300,
                              width: (_selectedCategory != null || _minPrice != null || _maxPrice != null) ? 1.2 : 0.8,
                            ),
                          ),
                          child: Icon(
                            Icons.more_horiz_rounded,
                            size: 16,
                            color: (_selectedCategory != null || _minPrice != null || _maxPrice != null)
                                ? AppColors.primary
                                : const Color(0xFF4B5563),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),

            // Products Grid Content (Image 1)
            SliverPadding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              sliver: _buildProductsSliver(productsAsync),
            ),

            // Pagination Component matching web
            SliverToBoxAdapter(
              child: _buildPagination(productsAsync),
            ),

            // Section "Dành cho bạn" (Web CustomerRecommendations.tsx - Hiển thị dưới phần phân trang của danh sách Khám phá sản phẩm)
            if (_selectedCategory == null && _searchQuery.isEmpty)
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 20, 16, 0),
                  child: _buildForYouSection(),
                ),
              ),

            // Section "Đã xem gần đây" (Web gM / boot-card)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 20, 16, 24),
                child: _buildRecentlyViewedSection(productsAsync),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildPagination(AsyncValue<Map<String, dynamic>> productsAsync) {
    final data = productsAsync.valueOrNull;
    if (data == null) return const SizedBox.shrink();

    final total = (data['total'] as int?) ?? 0;
    final size = (data['size'] as int?) ?? 20;
    final totalPages = (total / size).ceil();
    if (totalPages <= 1) return const SizedBox.shrink();

    final currentPage = _page.clamp(1, totalPages);

    // Xây dựng danh sách trang giống logic web:
    // Nếu totalPages <= 7: [1, 2, 3, 4, 5, 6, 7]
    // Ngược lại nếu currentPage <= 4: [1, 2, 3, 4, "...", totalPages]
    // Ngược lại nếu currentPage >= totalPages - 3: [1, "...", totalPages-3, totalPages-2, totalPages-1, totalPages]
    // Ngược lại: [1, "...", currentPage-1, currentPage, currentPage+1, "...", totalPages]
    final pages = <dynamic>[];
    if (totalPages <= 7) {
      for (int i = 1; i <= totalPages; i++) {
        pages.add(i);
      }
    } else {
      if (currentPage <= 4) {
        pages.addAll([1, 2, 3, 4, '...', totalPages]);
      } else if (currentPage >= totalPages - 3) {
        pages.addAll([
          1,
          '...',
          totalPages - 3,
          totalPages - 2,
          totalPages - 1,
          totalPages,
        ]);
      } else {
        pages.addAll([
          1,
          '...',
          currentPage - 1,
          currentPage,
          currentPage + 1,
          '...',
          totalPages,
        ]);
      }
    }

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 20, horizontal: 16),
      child: Center(
        child: SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          physics: const BouncingScrollPhysics(),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              // Nút < (Trang trước)
              _buildPaginationButton(
                child: const Text('<', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Color(0xFF475569))),
                isActive: false,
                isDisabled: currentPage <= 1,
                onTap: currentPage > 1 ? () => _goToPage(currentPage - 1) : null,
              ),
              const SizedBox(width: 8),

              // Các nút số trang
              for (final p in pages) ...[
                if (p == '...')
                  const Padding(
                    padding: EdgeInsets.symmetric(horizontal: 4),
                    child: Text('…', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 16)),
                  )
                else
                  _buildPaginationButton(
                    child: Text(
                      '$p',
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: p == currentPage ? FontWeight.w700 : FontWeight.w600,
                        color: p == currentPage ? Colors.white : const Color(0xFF334155),
                      ),
                    ),
                    isActive: p == currentPage,
                    isDisabled: false,
                    onTap: p != currentPage ? () => _goToPage(p as int) : null,
                  ),
                const SizedBox(width: 8),
              ],

              // Nút > (Trang sau)
              _buildPaginationButton(
                child: const Text('>', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Color(0xFF475569))),
                isActive: false,
                isDisabled: currentPage >= totalPages,
                onTap: currentPage < totalPages ? () => _goToPage(currentPage + 1) : null,
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildPaginationButton({
    required Widget child,
    required bool isActive,
    required bool isDisabled,
    VoidCallback? onTap,
  }) {
    return InkWell(
      onTap: isDisabled ? null : onTap,
      borderRadius: BorderRadius.circular(8),
      child: Container(
        width: 38,
        height: 38,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: isActive
              ? AppColors.primary
              : (isDisabled ? const Color(0xFFF8FAFC) : Colors.white),
          borderRadius: BorderRadius.circular(8),
          border: Border.all(
            color: isActive
                ? AppColors.primary
                : (isDisabled ? const Color(0xFFE2E8F0) : const Color(0xFFCBD5E1)),
            width: 1,
          ),
          boxShadow: (!isDisabled && !isActive)
              ? [
                  BoxShadow(
                    color: Colors.black.withAlpha(8),
                    blurRadius: 2,
                    offset: const Offset(0, 1),
                  ),
                ]
              : null,
        ),
        child: Opacity(
          opacity: isDisabled ? 0.4 : 1.0,
          child: child,
        ),
      ),
    );
  }

  void _goToPage(int page) {
    setState(() {
      _page = page;
    });
    final inSearchMode = _searchQuery.isNotEmpty ||
        _selectedCategory != null ||
        _forceSearchMode ||
        _minPrice != null ||
        _maxPrice != null;
    // Cuộn nhẹ lên đầu danh sách sản phẩm
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollController.hasClients) {
        _scrollController.animateTo(
          inSearchMode ? 0 : 650,
          duration: const Duration(milliseconds: 300),
          curve: Curves.easeOutCubic,
        );
      }
    });
  }

  String _getBestSellingProductName(AsyncValue<Map<String, dynamic>> productsAsync) {
    final allProducts = <Map<String, dynamic>>[];
    final pData = productsAsync.valueOrNull;
    if (pData != null && pData['items'] is List) {
      for (final item in (pData['items'] as List)) {
        if (item is Map<String, dynamic> && !isProductOutOfStock(item)) {
          allProducts.add(item);
        }
      }
    }
    if (allProducts.isEmpty) return 'Bạn đang tìm sản phẩm gì?';

    final sorted = List<Map<String, dynamic>>.from(allProducts);
    sorted.sort((a, b) => _getProductMonthlySales(b).compareTo(_getProductMonthlySales(a)));
    final top = sorted.first;
    final title = (top['title'] ?? top['name'])?.toString().trim();
    if (title != null && title.isNotEmpty) {
      return title;
    }
    return 'Bạn đang tìm sản phẩm gì?';
  }

  /// Web-like top section: Announcement Bar + Brand Navbar + Search Bar
  Widget _buildWebTopSection(
    BuildContext context,
    int cartCount, {
    bool isSearchMode = false,
    String searchHint = 'Bạn đang tìm sản phẩm gì?',
  }) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // 1. Terracotta Top Announcement Bar
        Container(
          color: AppColors.primary,
          child: SafeArea(
            bottom: false,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
              child: Row(
                children: [
                  Expanded(
                    child: InkWell(
                      onTap: _resetToExplore,
                      child: const Text(
                        'PBL6 Market · Bản trải nghiệm với dữ liệu mẫu',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: Colors.white,
                          fontSize: 11.5,
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  InkWell(
                    onTap: () {
                      final isAuth = ref.read(apiProvider).isAuthenticated;
                      Navigator.pushNamed(
                        context,
                        isAuth ? '/store-applications' : '/login',
                      );
                    },
                    child: const Text(
                      'Bán hàng cùng PBL6',
                      style: TextStyle(
                        color: Colors.white,
                        fontSize: 11.5,
                        fontWeight: FontWeight.w600,
                        decoration: TextDecoration.underline,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),

        // 2. Main White Brand Header
        Container(
          color: AppColors.primary,
          child: Container(
            decoration: const BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
            ),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          child: Row(
            children: [
              // Clickable PBL6 Market logo & brand title -> route to Explore page
              InkWell(
                onTap: _resetToExplore,
                borderRadius: BorderRadius.circular(8),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    // Terracotta P6 Badge
                    Container(
                      width: 36,
                      height: 36,
                      decoration: BoxDecoration(
                        color: AppColors.primary,
                        borderRadius: BorderRadius.circular(8),
                      ),
                      alignment: Alignment.center,
                      child: const Text(
                        'P6',
                        style: TextStyle(
                          color: Colors.white,
                          fontWeight: FontWeight.w900,
                          fontSize: 17,
                          letterSpacing: -0.5,
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    const Text(
                      'PBL6 Market',
                      style: TextStyle(
                        color: Color(0xFF1F2937),
                        fontWeight: FontWeight.w800,
                        fontSize: 18,
                        letterSpacing: -0.3,
                      ),
                    ),
                  ],
                ),
              ),
              const Spacer(),
              // Notification Icon
              Tooltip(
                message: 'Thông báo',
                child: InkWell(
                  onTap: () => Navigator.pushNamed(context, '/notifications'),
                  borderRadius: BorderRadius.circular(20),
                  child: const Padding(
                    padding: EdgeInsets.all(6),
                    child: Icon(
                      Icons.notifications_outlined,
                      size: 24,
                      color: Color(0xFF374151),
                    ),
                  ),
                ),
              ),

            ],
          ),
          ),
        ),

        // Divider
        Container(
          color: Colors.white,
          child: const Divider(height: 1, thickness: 1, color: Color(0xFFE5E7EB)),
        ),

        // 3. Search Bar Section
        Container(
          decoration: const BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.vertical(bottom: Radius.circular(20)),
          ),
          padding: EdgeInsets.fromLTRB(isSearchMode ? 6 : 16, 12, 16, 14),
          child: Row(
            children: [
              if (isSearchMode)
                Padding(
                  padding: const EdgeInsets.only(right: 4),
                  child: IconButton(
                    icon: const Icon(
                      Icons.arrow_back,
                      color: Color(0xFF1F2937),
                      size: 24,
                    ),
                    tooltip: 'Quay lại',
                    onPressed: _resetToExplore,
                  ),
                ),
              Expanded(
                child: MouseRegion(
                  onEnter: (_) => setState(() => _isSearchHovered = true),
                  onExit: (_) => setState(() => _isSearchHovered = false),
                  child: GestureDetector(
                    behavior: HitTestBehavior.opaque,
                    onTap: _openSearchSuggestions,
                    child: Container(
                height: 40,
                clipBehavior: Clip.antiAlias,
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(
                    color: (_searchFocusNode.hasFocus || _isSearchHovered)
                        ? AppColors.primary
                        : const Color(0xFFD1D5DB),
                    width: (_searchFocusNode.hasFocus || _isSearchHovered) ? 1.5 : 1.2,
                  ),
                  boxShadow: _searchFocusNode.hasFocus
                      ? [
                          BoxShadow(
                            color: AppColors.primary.withValues(alpha: 0.08),
                            blurRadius: 6,
                            offset: const Offset(0, 1),
                          ),
                        ]
                      : null,
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Padding(
                      padding: const EdgeInsets.only(left: 12),
                      child: Center(
                        child: Icon(
                          Icons.search,
                          color: (_searchFocusNode.hasFocus || _isSearchHovered)
                              ? AppColors.primary
                              : const Color(0xFF9CA3AF),
                          size: 20,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Center(
                        child: TextField(
                          focusNode: _searchFocusNode,
                          controller: _searchController,
                          onTap: _openSearchSuggestions,
                          onSubmitted: (val) {
                            final trimmed = val.trim();
                            if (trimmed.isEmpty && searchHint != 'Bạn đang tìm sản phẩm gì?') {
                              _searchController.text = searchHint;
                              _onSearch(searchHint);
                            } else {
                              _onSearch(val);
                            }
                          },
                          decoration: InputDecoration(
                            hintText: searchHint,
                            hintStyle: const TextStyle(
                              color: Color(0xFF9CA3AF),
                              fontSize: 13.5,
                            ),
                            filled: false,
                            fillColor: Colors.transparent,
                            border: InputBorder.none,
                            enabledBorder: InputBorder.none,
                            focusedBorder: InputBorder.none,
                            disabledBorder: InputBorder.none,
                            errorBorder: InputBorder.none,
                            focusedErrorBorder: InputBorder.none,
                            isDense: true,
                            contentPadding: EdgeInsets.zero,
                          ),
                        ),
                      ),
                    ),
                    if (_searchController.text.isNotEmpty)
                      Center(
                        child: IconButton(
                          icon: const Icon(Icons.clear, size: 16, color: Color(0xFF9CA3AF)),
                          padding: EdgeInsets.zero,
                          constraints: const BoxConstraints(),
                          onPressed: () {
                            _searchController.clear();
                            _onSearch('');
                          },
                        ),
                      ),
                    Material(
                      color: AppColors.primary,
                      borderRadius: const BorderRadius.only(
                        topLeft: Radius.circular(8),
                        bottomLeft: Radius.circular(8),
                      ),
                      clipBehavior: Clip.antiAlias,
                      child: InkWell(
                        borderRadius: const BorderRadius.only(
                          topLeft: Radius.circular(8),
                          bottomLeft: Radius.circular(8),
                        ),
                        onTap: () {
                          final query = _searchController.text.trim();
                          if (query.isEmpty && searchHint != 'Bạn đang tìm sản phẩm gì?') {
                            _searchController.text = searchHint;
                            _onSearch(searchHint);
                          } else {
                            _onSearch(_searchController.text);
                          }
                        },
                        child: const Padding(
                          padding: EdgeInsets.symmetric(horizontal: 16),
                          child: Center(
                            child: Text(
                              'Tìm kiếm',
                              style: TextStyle(
                                color: Colors.white,
                                fontWeight: FontWeight.bold,
                                fontSize: 13,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
          ),
          ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  /// Screen displayed when user taps/clicks the search bar (Image 2)
  Widget _buildSearchSuggestionScreen(
    BuildContext context,
    AsyncValue<Map<String, dynamic>> productsAsync,
    AsyncValue<Map<String, dynamic>> cartAsync,
  ) {
    final allProducts = <Map<String, dynamic>>[];
    final pData = productsAsync.valueOrNull;
    if (pData != null && pData['items'] is List) {
      for (final item in (pData['items'] as List)) {
        if (item is Map<String, dynamic> && !isProductOutOfStock(item)) {
          allProducts.add(item);
        }
      }
    }

    final cartItems = (cartAsync.valueOrNull?['items'] as List?) ?? [];
    final searchHistory = ref.watch(searchHistoryProvider);
    final effectiveHistory = searchHistory.isNotEmpty ? searchHistory : _searchHistory;
    final suggestedProducts = _getSuggestedProducts(allProducts, cartItems, effectiveHistory);
    final searchHint = _getBestSellingProductName(productsAsync);

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) return;
        _closeSearchSuggestions();
      },
      child: Scaffold(
        backgroundColor: Colors.white,
        body: SafeArea(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // Top Bar: < Back arrow + Search Bar matching Image 2
              Padding(
                padding: const EdgeInsets.fromLTRB(6, 8, 16, 8),
                child: Row(
                  children: [
                    IconButton(
                      icon: const Icon(
                        Icons.arrow_back,
                        color: AppColors.primary,
                        size: 24,
                      ),
                      onPressed: _closeSearchSuggestions,
                    ),
                    Expanded(
                      child: GestureDetector(
                        behavior: HitTestBehavior.opaque,
                        onTap: () => _suggestionFocusNode.requestFocus(),
                        child: Container(
                          height: 40,
                          clipBehavior: Clip.antiAlias,
                          decoration: BoxDecoration(
                            color: Colors.white,
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(
                              color: AppColors.primary,
                              width: 1.5,
                            ),
                          ),
                          padding: const EdgeInsets.only(left: 10),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Tooltip(
                                message: 'Tìm kiếm bằng hình ảnh',
                                child: InkWell(
                                  borderRadius: BorderRadius.circular(6),
                                  onTap: () {
                                    ChatAiModal.show(
                                      context,
                                      initialTab: 0,
                                      ref: ref,
                                    );
                                  },
                                  child: const Padding(
                                    padding: EdgeInsets.symmetric(horizontal: 4),
                                    child: Center(
                                      child: Icon(
                                        Icons.camera_alt_outlined,
                                        size: 20,
                                        color: Color(0xFF888888),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Center(
                                  child: TextField(
                                    focusNode: _suggestionFocusNode,
                                    controller: _searchController,
                                    autofocus: true,
                                    textInputAction: TextInputAction.search,
                                  onChanged: _onLiveSearchInputChanged,
                                  onSubmitted: (val) {
                                    final trimmed = val.trim();
                                    if (trimmed.isEmpty && searchHint != 'Bạn đang tìm sản phẩm gì?') {
                                      _searchController.text = searchHint;
                                      _onSearch(searchHint);
                                    } else {
                                      _onSearch(val);
                                    }
                                  },
                                  decoration: InputDecoration(
                                    hintText: searchHint,
                                    hintStyle: const TextStyle(
                                      color: Color(0xFF9CA3AF),
                                      fontSize: 13.5,
                                    ),
                                    filled: false,
                                    fillColor: Colors.transparent,
                                    border: InputBorder.none,
                                    enabledBorder: InputBorder.none,
                                    focusedBorder: InputBorder.none,
                                    disabledBorder: InputBorder.none,
                                    errorBorder: InputBorder.none,
                                    focusedErrorBorder: InputBorder.none,
                                    isDense: true,
                                    contentPadding: EdgeInsets.zero,
                                  ),
                                ),
                              ),
                            ),
                            if (_searchController.text.isNotEmpty)
                              Center(
                                child: IconButton(
                                  icon: const Icon(Icons.clear, size: 16, color: Color(0xFF9CA3AF)),
                                  padding: EdgeInsets.zero,
                                  constraints: const BoxConstraints(),
                                  onPressed: () {
                                    _liveSearchTimer?.cancel();
                                    _searchController.clear();
                                    setState(() {
                                      _liveSearchQuery = '';
                                    });
                                  },
                                ),
                              ),
                            Material(
                              color: AppColors.primary,
                              borderRadius: const BorderRadius.only(
                                topLeft: Radius.circular(8),
                                bottomLeft: Radius.circular(8),
                              ),
                              clipBehavior: Clip.antiAlias,
                              child: InkWell(
                                borderRadius: const BorderRadius.only(
                                  topLeft: Radius.circular(8),
                                  bottomLeft: Radius.circular(8),
                                ),
                                onTap: () {
                                  final query = _searchController.text.trim();
                                  if (query.isEmpty && searchHint != 'Bạn đang tìm sản phẩm gì?') {
                                    _searchController.text = searchHint;
                                    _onSearch(searchHint);
                                  } else {
                                    _onSearch(_searchController.text);
                                  }
                                },
                                child: const Padding(
                                  padding: EdgeInsets.symmetric(horizontal: 14),
                                  child: Center(
                                    child: Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        Icon(
                                          Icons.search,
                                          size: 16,
                                          color: Colors.white,
                                        ),
                                        SizedBox(width: 4),
                                        Text(
                                          'Tìm kiếm',
                                          style: TextStyle(
                                            color: Colors.white,
                                            fontWeight: FontWeight.bold,
                                            fontSize: 12.5,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
                ),
              ),

              // Search History / Tags + Live Server Results + Gợi ý tìm kiếm + Grid of products
              Expanded(
                child: ListView(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  children: [
                    if (_liveSearchQuery.isNotEmpty) ...[
                      _buildLiveSearchResultsSection(context),
                      const SizedBox(height: 16),
                    ],
                    _buildSearchTagsSection(allProducts, effectiveHistory),
                    const SizedBox(height: 12),
                    const Text(
                      'Gợi ý tìm kiếm',
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.bold,
                        color: Color(0xFF1F2937),
                      ),
                    ),
                    const SizedBox(height: 12),
                    _buildSuggestedProductsGrid(context, suggestedProducts),
                    const SizedBox(height: 24),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildLiveSearchResultsSection(BuildContext context) {
    final liveKey = jsonEncode({
      'q': _liveSearchQuery,
      'sort': 'title',
      'page': 1,
      'size': 8,
    });
    final liveAsync = ref.watch(catalogProductsProvider(liveKey));

    return liveAsync.when(
      loading: () => const Padding(
        padding: EdgeInsets.symmetric(vertical: 16),
        child: Center(
          child: SizedBox(
            width: 22,
            height: 22,
            child: CircularProgressIndicator(strokeWidth: 2, color: AppColors.primary),
          ),
        ),
      ),
      error: (_, _) => const SizedBox.shrink(),
      data: (data) {
        final raw = (data['items'] as List?) ?? [];
        final items = raw
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .where((p) => !isProductOutOfStock(p))
            .take(6)
            .toList();
        final total = (data['total'] as int?) ?? items.length;

        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'Kết quả cho "$_liveSearchQuery" ($total)',
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFF1F2937),
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                TextButton(
                  onPressed: () => _onSearch(_searchController.text),
                  style: TextButton.styleFrom(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    visualDensity: VisualDensity.compact,
                  ),
                  child: const Text(
                    'Xem tất cả',
                    style: TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                      color: AppColors.primary,
                    ),
                  ),
                ),
              ],
            ),
            if (items.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 8),
                child: Text(
                  'Không tìm thấy sản phẩm phù hợp từ server.',
                  style: TextStyle(fontSize: 13, color: Color(0xFF6B7280)),
                ),
              )
            else
              ...items.map((product) {
                final id = product['id']?.toString() ?? '';
                final title = product['title']?.toString() ?? 'Sản phẩm';
                final price = _getProductMinPrice(product);
                final images = product['images'] as List?;
                final imageUrl = (images != null && images.isNotEmpty)
                    ? (images[0] is Map ? images[0]['image_url']?.toString() : images[0]?.toString())
                    : (product['image_url']?.toString() ?? product['thumbnail']?.toString());

                return InkWell(
                  onTap: () {
                    if (id.isNotEmpty) {
                      _recentlyInteractedProductIds.remove(id);
                      _recentlyInteractedProductIds.insert(0, id);
                    }
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => ProductDetailPage(
                          productId: id,
                          initialProduct: product,
                        ),
                      ),
                    );
                  },
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: Row(
                      children: [
                        ClipRRect(
                          borderRadius: BorderRadius.circular(6),
                          child: Container(
                            width: 40,
                            height: 40,
                            color: const Color(0xFFF3F4F6),
                            child: (imageUrl != null && imageUrl.isNotEmpty)
                                ? Image.network(
                                    imageUrl,
                                    fit: BoxFit.cover,
                                    errorBuilder: (_, _, _) => const Icon(
                                      Icons.shopping_bag_outlined,
                                      size: 18,
                                      color: Color(0xFF9CA3AF),
                                    ),
                                  )
                                : const Icon(
                                    Icons.shopping_bag_outlined,
                                    size: 18,
                                    color: Color(0xFF9CA3AF),
                                  ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w600,
                                  color: Color(0xFF1F2937),
                                ),
                              ),
                              if (price > 0)
                                Text(
                                  _formatPrice(price),
                                  style: const TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w700,
                                    color: AppColors.primary,
                                  ),
                                ),
                            ],
                          ),
                        ),
                        const Icon(Icons.north_west_rounded, size: 15, color: Color(0xFF9CA3AF)),
                      ],
                    ),
                  ),
                );
              }),
          ],
        );
      },
    );
  }

  Widget _buildSearchTagsSection(
    List<Map<String, dynamic>> products,
    List<String> searchHistory,
  ) {
    final bool hasHistory = searchHistory.isNotEmpty;
    final List<String> tags;
    if (hasHistory) {
      tags = searchHistory.take(10).toList();
    } else {
      tags = products
          .map((p) => (p['title'] ?? p['name'])?.toString().trim() ?? '')
          .where((name) => name.isNotEmpty)
          .toSet()
          .take(10)
          .toList();
    }

    if (tags.isEmpty) {
      return const SizedBox.shrink();
    }

    return Padding(
      padding: const EdgeInsets.only(top: 4, bottom: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (hasHistory) ...[
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text(
                  'Lịch sử tìm kiếm',
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.bold,
                    color: Color(0xFF1F2937),
                  ),
                ),
                InkWell(
                  onTap: () {
                    ref.read(searchHistoryProvider.notifier).clearHistory();
                    setState(() {
                      _searchHistory.clear();
                    });
                  },
                  borderRadius: BorderRadius.circular(12),
                  child: const Padding(
                    padding: EdgeInsets.symmetric(horizontal: 4, vertical: 2),
                    child: Icon(
                      Icons.delete_outline_rounded,
                      size: 18,
                      color: Color(0xFF9CA3AF),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
          ],
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: tags.map((tag) {
              return InkWell(
                onTap: () {
                  _searchController.text = tag;
                  _onSearch(tag);
                },
                borderRadius: BorderRadius.circular(16),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                  decoration: BoxDecoration(
                    color: const Color(0xFFF3F4F6),
                    borderRadius: BorderRadius.circular(16),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        tag,
                        style: const TextStyle(
                          fontSize: 12.5,
                          color: Color(0xFF374151),
                          fontWeight: FontWeight.w400,
                        ),
                      ),
                      if (hasHistory) ...[
                        const SizedBox(width: 4),
                        GestureDetector(
                          behavior: HitTestBehavior.opaque,
                          onTap: () {
                            ref.read(searchHistoryProvider.notifier).removeSearch(tag);
                            setState(() {
                              _searchHistory.remove(tag);
                            });
                          },
                          child: const Icon(
                            Icons.close,
                            size: 14,
                            color: Color(0xFF9CA3AF),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              );
            }).toList(),
          ),
        ],
      ),
    );
  }

  List<Map<String, dynamic>> _getSuggestedProducts(
    List<Map<String, dynamic>> allProducts,
    List<dynamic> cartItems,
    List<String> searchHistory,
  ) {
    final bool hasSearchHistory = searchHistory.isNotEmpty;
    final bool hasCartItems = cartItems.isNotEmpty;
    final bool hasRecentInteractions = _recentlyInteractedProductIds.isNotEmpty;

    // Nếu người dùng là mới (chưa từng thêm giỏ hay tìm kiếm) -> hiện các sản phẩm bán chạy
    if (!hasSearchHistory && !hasCartItems && !hasRecentInteractions) {
      final sorted = List<Map<String, dynamic>>.from(allProducts);
      sorted.sort((a, b) => _getProductMonthlySales(b).compareTo(_getProductMonthlySales(a)));
      return sorted.take(10).toList();
    }

    // Người dùng đã có tương tác: tìm các sản phẩm theo lịch sử tìm kiếm, thêm giỏ, hoặc tương tác gần đây
    final List<Map<String, dynamic>> results = [];
    final Set<String> addedIds = {};

    // 1. Sản phẩm trong giỏ hàng gần đây
    for (final item in cartItems) {
      final pId = (item['product_id'] ?? item['id'])?.toString();
      if (pId != null && !addedIds.contains(pId)) {
        final match = allProducts.firstWhere(
          (p) => p['id']?.toString() == pId,
          orElse: () => <String, dynamic>{},
        );
        if (match.isNotEmpty) {
          results.add(match);
          addedIds.add(pId);
        }
      }
    }

    // 2. Sản phẩm người dùng vừa tương tác gần đây
    for (final pId in _recentlyInteractedProductIds) {
      if (!addedIds.contains(pId)) {
        final match = allProducts.firstWhere(
          (p) => p['id']?.toString() == pId,
          orElse: () => <String, dynamic>{},
        );
        if (match.isNotEmpty) {
          results.add(match);
          addedIds.add(pId);
        }
      }
    }

    // 3. Sản phẩm liên quan đến từ khóa tìm kiếm gần đây
    for (final query in searchHistory) {
      final qLower = query.toLowerCase();
      for (final prod in allProducts) {
        final pId = prod['id']?.toString() ?? '';
        if (!addedIds.contains(pId)) {
          final title = (prod['title'] ?? '').toString().toLowerCase();
          final desc = (prod['description'] ?? '').toString().toLowerCase();
          final store = (prod['store_name'] ?? '').toString().toLowerCase();
          if (title.contains(qLower) || desc.contains(qLower) || store.contains(qLower)) {
            results.add(prod);
            addedIds.add(pId);
          }
        }
      }
    }

    // Nếu số lượng ít hơn 6, bổ sung sản phẩm bán chạy nhất
    if (results.length < 6) {
      final sorted = List<Map<String, dynamic>>.from(allProducts);
      sorted.sort((a, b) => _getProductMonthlySales(b).compareTo(_getProductMonthlySales(a)));
      for (final p in sorted) {
        final pId = p['id']?.toString() ?? '';
        if (!addedIds.contains(pId)) {
          results.add(p);
          addedIds.add(pId);
          if (results.length >= 10) break;
        }
      }
    }

    return results.take(10).toList();
  }

  Widget _buildSuggestedProductsGrid(
    BuildContext context,
    List<Map<String, dynamic>> products,
  ) {
    if (products.isEmpty) {
      return const SizedBox(
        height: 120,
        child: Center(
          child: Text(
            'Không có sản phẩm gợi ý',
            style: TextStyle(color: Color(0xFF9CA3AF)),
          ),
        ),
      );
    }

    return GridView.builder(
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      itemCount: products.length,
      gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
        crossAxisCount: 2,
        childAspectRatio: 0.82,
        crossAxisSpacing: 10,
        mainAxisSpacing: 10,
      ),
      itemBuilder: (context, index) {
        final product = products[index];
        final id = product['id']?.toString() ?? '';
        final title = product['title']?.toString() ?? 'Sản phẩm';
        final images = product['images'] as List?;
        final imageUrl = (images != null && images.isNotEmpty)
            ? (images[0] is Map ? images[0]['image_url']?.toString() : images[0]?.toString())
            : (product['image_url']?.toString() ?? product['thumbnail']?.toString());

        return InkWell(
          onTap: () {
            if (id.isNotEmpty) {
              _recentlyInteractedProductIds.remove(id);
              _recentlyInteractedProductIds.insert(0, id);
            }
            Navigator.push(
              context,
              MaterialPageRoute(
                builder: (_) => ProductDetailPage(
                  productId: id,
                  initialProduct: product,
                ),
              ),
            );
          },
          borderRadius: BorderRadius.circular(8),
          child: Container(
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(8),
              border: Border.all(
                color: const Color(0xFFE5E7EB),
                width: 0.8,
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Expanded(
                  child: ClipRRect(
                    borderRadius: const BorderRadius.vertical(top: Radius.circular(8)),
                    child: Container(
                      color: const Color(0xFFF9FAFB),
                      child: (imageUrl != null && imageUrl.isNotEmpty && imageUrl.startsWith('http'))
                          ? Image.network(
                              imageUrl,
                              fit: BoxFit.cover,
                              errorBuilder: (ctx, err, stack) => const Center(
                                child: Icon(
                                  Icons.image_outlined,
                                  size: 36,
                                  color: Color(0xFFCBD5E1),
                                ),
                              ),
                            )
                          : const Center(
                              child: Icon(
                                Icons.image_outlined,
                                size: 36,
                                color: Color(0xFFCBD5E1),
                              ),
                            ),
                    ),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 10),
                  child: Text(
                    title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: Color(0xFF1F2937),
                      height: 1.25,
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  /// Hero Banner Carousel (Thời trang, Góc làm việc: Nhà là nơi bạn muốn về)
  Widget _buildHeroBanner(
    BuildContext context,
    AsyncValue<List<Map<String, dynamic>>> categoriesAsync,
  ) {
    return HeroBannerCarousel(
      onCategoryTapped: (categoryName) {
        _onCategoryCardTapped(categoryName, categoriesAsync);
      },
    );
  }

  String _getCategoryImage(String name) {
    final lower = name.toLowerCase();
    if (lower.contains('thời trang')) return 'https://demo.congnguyen.me/catalog/rack-of-blank-tshirts.webp';
    if (lower.contains('túi') || lower.contains('phụ kiện')) return 'https://demo.congnguyen.me/catalog/black-fashion-backpack.webp';
    if (lower.contains('nhà cửa') || lower.contains('đời sống')) return 'https://demo.congnguyen.me/catalog/plants-and-table-decorations.webp';
    if (lower.contains('làm việc') || lower.contains('bàn')) return 'https://demo.congnguyen.me/catalog/a-minimal-yet-cosy-workspace.webp';
    if (lower.contains('chăm sóc') || lower.contains('cá nhân')) return 'https://demo.congnguyen.me/catalog/makeup-brushes-on-marble.webp';
    if (lower.contains('thoại') || lower.contains('phone')) return 'https://images.unsplash.com/photo-1511707171634-5f897ff02560?w=400&q=80';
    if (lower.contains('tai nghe') || lower.contains('âm thanh')) return 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=400&q=80';
    if (lower.contains('đồng hồ') || lower.contains('trang sức')) return 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=400&q=80';
    if (lower.contains('sách') || lower.contains('văn phòng')) return 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=400&q=80';
    if (lower.contains('bếp') || lower.contains('gia dụng')) return 'https://images.unsplash.com/photo-1556911220-e15b29be8c8f?w=400&q=80';
    return 'https://images.unsplash.com/photo-1472851294608-062f824d29cc?w=400&q=80';
  }

  IconData _getCategoryIcon(String name) {
    final lower = name.toLowerCase();
    if (lower.contains('thoại') || lower.contains('phone')) return Icons.phone_iphone_rounded;
    if (lower.contains('tai nghe') || lower.contains('âm thanh')) return Icons.headphones_rounded;
    if (lower.contains('đồng hồ') || lower.contains('trang sức')) return Icons.watch_rounded;
    if (lower.contains('sách') || lower.contains('văn phòng')) return Icons.menu_book_rounded;
    if (lower.contains('làm việc') || lower.contains('laptop') || lower.contains('máy tính')) return Icons.computer_rounded;
    if (lower.contains('nhà cửa') || lower.contains('đời sống')) return Icons.chair_outlined;
    if (lower.contains('thời trang') || lower.contains('áo') || lower.contains('quần')) return Icons.checkroom_rounded;
    if (lower.contains('túi') || lower.contains('phụ kiện')) return Icons.shopping_bag_outlined;
    if (lower.contains('bếp') || lower.contains('gia dụng')) return Icons.kitchen_rounded;
    return Icons.category_rounded;
  }

  /// Section "Dành cho bạn" (Giao diện và phân trang 1 2 3 4 giống phần Khám phá sản phẩm)
  Widget _buildForYouSection() {
    final forYouAsync = ref.watch(forYouProductsProvider);

    return forYouAsync.when(
      loading: () => const SizedBox.shrink(),
      error: (e, st) => const SizedBox.shrink(),
      data: (items) {
        if (items.isEmpty) return const SizedBox.shrink();

        final total = items.length;
        final totalPages = (total / _forYouPageSize).ceil();
        final currentPage = _forYouPage.clamp(1, totalPages > 0 ? totalPages : 1);

        final startIndex = (currentPage - 1) * _forYouPageSize;
        final endIndex = (startIndex + _forYouPageSize).clamp(0, total);
        final displayItems = items.sublist(startIndex, endIndex);

        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Padding(
              padding: EdgeInsets.only(bottom: 12),
              child: Text(
                'Dành cho bạn',
                style: TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w800,
                  color: Color(0xFF1F2937),
                  letterSpacing: -0.5,
                ),
              ),
            ),
            GridView.builder(
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              itemCount: displayItems.length,
              gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: 2,
                mainAxisSpacing: 12,
                crossAxisSpacing: 12,
                childAspectRatio: 0.58,
              ),
              itemBuilder: (context, index) {
                return _buildProductCard(context, displayItems[index]);
              },
            ),
            if (totalPages > 1)
              _buildForYouPagination(totalPages, currentPage),
          ],
        );
      },
    );
  }

  Widget _buildForYouPagination(int totalPages, int currentPage) {
    final pages = <dynamic>[];
    if (totalPages <= 7) {
      for (int i = 1; i <= totalPages; i++) {
        pages.add(i);
      }
    } else {
      if (currentPage <= 4) {
        pages.addAll([1, 2, 3, 4, '...', totalPages]);
      } else if (currentPage >= totalPages - 3) {
        pages.addAll([
          1,
          '...',
          totalPages - 3,
          totalPages - 2,
          totalPages - 1,
          totalPages,
        ]);
      } else {
        pages.addAll([
          1,
          '...',
          currentPage - 1,
          currentPage,
          currentPage + 1,
          '...',
          totalPages,
        ]);
      }
    }

    return Padding(
      padding: const EdgeInsets.only(top: 16, bottom: 8),
      child: Center(
        child: SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          physics: const BouncingScrollPhysics(),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              // Nút < (Trang trước)
              _buildPaginationButton(
                child: const Text('<', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Color(0xFF475569))),
                isActive: false,
                isDisabled: currentPage <= 1,
                onTap: currentPage > 1 ? () => setState(() => _forYouPage = currentPage - 1) : null,
              ),
              const SizedBox(width: 8),

              // Các nút số trang
              for (final p in pages) ...[
                if (p == '...')
                  const Padding(
                    padding: EdgeInsets.symmetric(horizontal: 4),
                    child: Text('…', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 16)),
                  )
                else
                  _buildPaginationButton(
                    child: Text(
                      '$p',
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: p == currentPage ? FontWeight.w700 : FontWeight.w600,
                        color: p == currentPage ? Colors.white : const Color(0xFF334155),
                      ),
                    ),
                    isActive: p == currentPage,
                    isDisabled: false,
                    onTap: p != currentPage ? () => setState(() => _forYouPage = p as int) : null,
                  ),
                const SizedBox(width: 8),
              ],

              // Nút > (Trang sau)
              _buildPaginationButton(
                child: const Text('>', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Color(0xFF475569))),
                isActive: false,
                isDisabled: currentPage >= totalPages,
                onTap: currentPage < totalPages ? () => setState(() => _forYouPage = currentPage + 1) : null,
              ),
            ],
          ),
        ),
      ),
    );
  }

  /// "Bạn đang tìm gì?" Section matching Web Screenshot (Visual category cards scrollable horizontally in 2 rows)
  Widget _buildWhatAreYouLookingFor(AsyncValue<List<Map<String, dynamic>>> categoriesAsync) {
    final serverCategories = categoriesAsync.asData?.value ?? [];

    final List<Map<String, dynamic>> categories;
    if (serverCategories.isNotEmpty) {
      categories = serverCategories.map((sCat) {
        final name = sCat['name']?.toString() ?? '';
        final id = sCat['id']?.toString() ?? '';
        return {
          'id': id,
          'title': name,
          'image': _getCategoryImage(name),
          'icon': _getCategoryIcon(name),
        };
      }).where((c) => (c['title'] as String).isNotEmpty).toList();
    } else {
      // Fallback categories chỉ khi server chưa load xong hoặc rỗng
      categories = [
        {
          'id': 'cd314f70-d4f7-4b34-bb05-33df23027833',
          'title': 'Góc làm việc',
          'image': 'https://demo.congnguyen.me/catalog/a-minimal-yet-cosy-workspace.webp',
          'icon': Icons.computer_rounded,
        },
        {
          'id': '33e0b2c4-c52c-4839-9796-41d6214e3bcd',
          'title': 'Nhà cửa & đời sống',
          'image': 'https://demo.congnguyen.me/catalog/plants-and-table-decorations.webp',
          'icon': Icons.chair_outlined,
        },
        {
          'id': '3aeb8256-3d88-46be-8321-89bb43aaf300',
          'title': 'Thời trang',
          'image': 'https://demo.congnguyen.me/catalog/rack-of-blank-tshirts.webp',
          'icon': Icons.checkroom_rounded,
        },
        {
          'id': 'ddba6c89-1cf9-4733-9fb9-034c222846c9',
          'title': 'Túi & phụ kiện',
          'image': 'https://demo.congnguyen.me/catalog/black-fashion-backpack.webp',
          'icon': Icons.shopping_bag_outlined,
        },
      ];
    }

    final row0 = <Map<String, dynamic>>[];
    final row1 = <Map<String, dynamic>>[];
    for (int i = 0; i < categories.length; i++) {
      if (i == 0 || i == 1) {
        row0.add(categories[i]);
      } else if (i == 2 || i == 3) {
        row1.add(categories[i]);
      } else if (row0.length <= row1.length) {
        row0.add(categories[i]);
      } else {
        row1.add(categories[i]);
      }
    }
    final columnCount = row0.length > row1.length ? row0.length : row1.length;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // Section Header without "Xem tất cả"
        const Text(
          'Bạn đang tìm gì?',
          style: TextStyle(
            fontSize: 17,
            fontWeight: FontWeight.w800,
            color: Color(0xFF1F2937),
          ),
        ),
        const SizedBox(height: 12),

        // 2-row horizontally scrolling category cards
        LayoutBuilder(
          builder: (context, constraints) {
            final cardWidth = constraints.maxWidth > 500
                ? 170.0
                : ((constraints.maxWidth - 12) / 2).clamp(150.0, 240.0);
            return SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              physics: const BouncingScrollPhysics(),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  for (int c = 0; c < columnCount; c++) ...[
                    if (c > 0) const SizedBox(width: 12),
                    SizedBox(
                      width: cardWidth,
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          _buildCategoryCard(row0[c], categoriesAsync),
                          if (c < row1.length) ...[
                            const SizedBox(height: 12),
                            _buildCategoryCard(row1[c], categoriesAsync),
                          ],
                        ],
                      ),
                    ),
                  ],
                ],
              ),
            );
          },
        ),
      ],
    );
  }

  Widget _buildCategoryCard(
    Map<String, dynamic> item,
    AsyncValue<List<Map<String, dynamic>>> categoriesAsync,
  ) {
    final title = item['title'] as String;
    final imageUrl = item['image'] as String;
    final icon = item['icon'] as IconData;
    final id = item['id']?.toString();

    final isSelected = (_selectedCategory != null && _selectedCategory == id) ||
        (_selectedCategory == '3aeb8256-3d88-46be-8321-89bb43aaf300' && title == 'Thời trang') ||
        (_selectedCategory == 'cd314f70-d4f7-4b34-bb05-33df23027833' && title == 'Góc làm việc') ||
        (_selectedCategory == '33e0b2c4-c52c-4839-9796-41d6214e3bcd' && title == 'Nhà cửa & đời sống') ||
        (_selectedCategory == 'ddba6c89-1cf9-4733-9fb9-034c222846c9' && title == 'Túi & phụ kiện');

    return Material(
      color: isSelected ? const Color(0xFFFBF2ED) : Colors.white,
      borderRadius: BorderRadius.circular(12),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => _onCategoryCardTapped(title, categoriesAsync, id),
        borderRadius: BorderRadius.circular(12),
        child: Container(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(12),
            border: Border.all(
              color: isSelected ? AppColors.primary : const Color(0xFFE5E7EB),
              width: isSelected ? 2 : 1,
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              SizedBox(
                height: 95,
                child: Image.network(
                  imageUrl,
                  fit: BoxFit.cover,
                  errorBuilder: (ctx, err, stack) => Container(
                    color: const Color(0xFFF3F4F6),
                    child: Center(
                      child: Icon(icon, color: AppColors.primary, size: 30),
                    ),
                  ),
                  loadingBuilder: (ctx, child, progress) {
                    if (progress == null) return child;
                    return Container(
                      color: const Color(0xFFF3F4F6),
                      child: const Center(
                        child: SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: AppColors.primary,
                          ),
                        ),
                      ),
                    );
                  },
                ),
              ),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                child: Text(
                  title,
                  textAlign: TextAlign.center,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                    color: isSelected ? AppColors.primary : const Color(0xFF1F2937),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _onCategoryCardTapped(
    String title, [
    AsyncValue<List<Map<String, dynamic>>>? categoriesAsync,
    String? explicitCategoryId,
  ]) {
    _searchController.clear();
    _searchQuery = '';

    String? categoryId = explicitCategoryId;
    if (categoryId == null || categoryId.isEmpty) {
      final list = categoriesAsync?.asData?.value ?? [];
      final query = title.toLowerCase();
      Map<String, dynamic>? match;
      for (final c in list) {
        final cName = (c['name']?.toString() ?? '').toLowerCase();
        if (cName.contains(query) ||
            (query.contains('thời trang') && cName.contains('thời trang')) ||
            (query.contains('làm việc') &&
                (cName.contains('làm việc') || cName.contains('điện tử') || cName.contains('laptop') || cName.contains('tech'))) ||
            (query.contains('nhà cửa') &&
                (cName.contains('nhà cửa') || cName.contains('gia dụng') || cName.contains('đời sống') || cName.contains('nhà'))) ||
            (query.contains('phụ kiện') &&
                (cName.contains('phụ kiện') || cName.contains('túi')))) {
          match = c;
          break;
        }
      }

      categoryId = match?['id']?.toString();
      if (categoryId == null) {
        if (query.contains('thời trang')) {
          categoryId = '3aeb8256-3d88-46be-8321-89bb43aaf300';
        } else if (query.contains('làm việc')) {
          categoryId = 'cd314f70-d4f7-4b34-bb05-33df23027833';
        } else if (query.contains('nhà cửa')) {
          categoryId = '33e0b2c4-c52c-4839-9796-41d6214e3bcd';
        } else if (query.contains('phụ kiện')) {
          categoryId = 'ddba6c89-1cf9-4733-9fb9-034c222846c9';
        }
      }
    }

    if (categoryId != null) {
      _selectCategory(categoryId);
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scrollController.hasClients) {
          _scrollController.animateTo(
            500,
            duration: const Duration(milliseconds: 350),
            curve: Curves.easeOutCubic,
          );
        }
      });
    } else {
      _searchController.text = title;
      _onSearch(title);
    }
  }

  Widget _buildSortChip({
    required String label,
    IconData? icon,
    required bool selected,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(20),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
        decoration: BoxDecoration(
          color: selected ? AppColors.primary.withAlpha(20) : Colors.white,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(
            color: selected ? AppColors.primary : Colors.grey.shade300,
            width: selected ? 1.2 : 0.8,
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (icon != null) ...[
              Icon(
                icon,
                size: 14,
                color: selected ? AppColors.primary : Colors.grey.shade600,
              ),
              const SizedBox(width: 5),
            ],
            Text(
              label,
              style: TextStyle(
                fontSize: 12.5,
                fontWeight: selected ? FontWeight.bold : FontWeight.w500,
                color: selected ? AppColors.primary : AppColors.textPrimary,
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Products Grid matching Image 1
  Widget _buildProductsSliver(AsyncValue<Map<String, dynamic>> productsAsync) {
    return productsAsync.when(
      loading: () => const SliverToBoxAdapter(
        child: Padding(
          padding: EdgeInsets.all(40),
          child: Center(
            child: CircularProgressIndicator(color: AppColors.primary),
          ),
        ),
      ),
      error: (error, _) => SliverToBoxAdapter(
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.error_outline, size: 48, color: AppColors.primary),
                const SizedBox(height: 12),
                Text(
                  errorMessage(error),
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: AppColors.primary),
                ),
                const SizedBox(height: 16),
                FilledButton(
                  onPressed: () {
                    ref.invalidate(filteredCatalogPoolProvider);
                    ref.invalidate(catalogProductsProvider);
                  },
                  child: const Text('Thử lại'),
                ),
              ],
            ),
          ),
        ),
      ),
      data: (result) {
        final rawItems = (result['items'] as List?) ?? [];
        final inStockItems = rawItems
            .where((e) => e is Map && !isProductOutOfStock(e))
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
        final items = _applySort(inStockItems);
        if (items.isEmpty) {
          return SliverToBoxAdapter(
            child: Center(
              child: Padding(
                padding: const EdgeInsets.all(32),
                child: Column(
                  children: [
                    const Icon(
                      Icons.search_off_outlined,
                      size: 64,
                      color: AppColors.textMuted,
                    ),
                    const SizedBox(height: 12),
                    const Text(
                      'Không tìm thấy sản phẩm nào',
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const SizedBox(height: 6),
                    const Text(
                      'Hãy thử tìm kiếm với từ khóa khác hoặc xóa bộ lọc.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: AppColors.textSecondary),
                    ),
                    if (_searchQuery.isNotEmpty || _selectedCategory != null) ...[
                      const SizedBox(height: 16),
                      OutlinedButton(
                        onPressed: () {
                          _searchController.clear();
                          setState(() {
                            _searchQuery = '';
                            _selectedCategory = null;
                          });
                        },
                        child: const Text('Xóa bộ lọc'),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          );
        }

        return SliverGrid(
          gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
            crossAxisCount: 2,
            mainAxisSpacing: 12,
            crossAxisSpacing: 12,
            childAspectRatio: 0.58,
          ),
          delegate: SliverChildBuilderDelegate(
            (context, index) {
              final product = items[index];
              return _buildProductCard(context, product);
            },
            childCount: items.length,
          ),
        );
      },
    );
  }

  /// Modern Product Card matching Image 1
  Widget _buildProductCard(BuildContext context, Map<String, dynamic> product) {
    final id = product['id']?.toString() ?? '';
    final title = product['title']?.toString() ?? 'Sản phẩm';
    final variants = product['variants'] as List?;
    int? lowestPrice;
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

    int? discountPercent = (product['discount_percent'] as num?)?.toInt() ??
        (product['discount'] is num ? (product['discount'] as num).toInt() : null);
    if (discountPercent == null && product['discount'] is String) {
      discountPercent = int.tryParse((product['discount'] as String).replaceAll(RegExp(r'[^\d]'), ''));
    }
    final int? originalPriceInt = (product['original_price_vnd'] as num?)?.toInt() ??
        (product['original_price'] as num?)?.toInt();
    final bool hasDiscount = (discountPercent != null && discountPercent > 0) ||
        (originalPriceInt != null && originalPriceInt > lowestPrice);

    final images = product['images'] as List?;
    final imageUrl = (images != null && images.isNotEmpty)
        ? (images[0] is Map ? images[0]['image_url']?.toString() : images[0]?.toString())
        : (product['image_url']?.toString() ?? product['thumbnail']?.toString());

    final ratingStr = _formatProductRating(product);

    return GestureDetector(
      onTap: () {
        Navigator.push(
          context,
          MaterialPageRoute(
            builder: (_) => ProductDetailPage(
              productId: id,
              initialProduct: product,
            ),
          ),
        );
      },
      child: Container(
        decoration: AppDecorations.card(radius: 14),
        clipBehavior: Clip.antiAlias,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Product Image & Badges
            Expanded(
              child: Stack(
                fit: StackFit.expand,
                children: [
                  Container(
                    color: const Color(0xFFF9FAFB),
                    child: (imageUrl != null && imageUrl.isNotEmpty && imageUrl.startsWith('http'))
                        ? Image.network(
                            imageUrl,
                            fit: BoxFit.cover,
                            errorBuilder: (ctx, err, stack) => const Center(
                              child: Icon(
                                Icons.shopping_bag_outlined,
                                size: 42,
                                color: Color(0xFFCBD5E1),
                              ),
                            ),
                          )
                        : const Center(
                            child: Icon(
                              Icons.shopping_bag_outlined,
                              size: 42,
                              color: Color(0xFFCBD5E1),
                            ),
                          ),
                  ),
                  // Discount Badge Top-Left (only if item has real discount from server)
                  if (hasDiscount)
                    Positioned(
                      top: 8,
                      left: 8,
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2.5),
                        decoration: AppDecorations.discountTag,
                        child: Text(
                          discountPercent != null
                              ? '-$discountPercent%'
                              : '-${(((originalPriceInt! - lowestPrice) / originalPriceInt) * 100).round()}%',
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 9.5,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                    ),
                  // Favorite Heart Button Top-Right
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
                            ref.read(favoritesProvider.notifier).toggleFavorite(product);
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
                              decoration: BoxDecoration(
                                color: Colors.white,
                                shape: BoxShape.circle,
                                boxShadow: const [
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
                ],
              ),
            ),

            // Product Details
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 4, 8, 6),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  // Title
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

                  // Price Row
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.baseline,
                    textBaseline: TextBaseline.alphabetic,
                    children: [
                      Text(
                        '$lowestPrice ₫',
                        style: const TextStyle(
                          color: AppColors.primary,
                          fontWeight: FontWeight.bold,
                          fontSize: 13.5,
                        ),
                      ),
                      if (originalPriceInt != null && originalPriceInt > lowestPrice) ...[
                        const SizedBox(width: 4),
                        Flexible(
                          child: Text(
                            '$originalPriceInt ₫',
                            style: const TextStyle(
                              color: AppColors.textMuted,
                              fontSize: 10,
                              decoration: TextDecoration.lineThrough,
                            ),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 2),
                  // Rating & Sold Row
                  Row(
                    children: [
                      const Icon(Icons.star_rounded, color: AppColors.star, size: 13),
                      const SizedBox(width: 2),
                      Text(
                        ratingStr,
                        style: const TextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.bold,
                          color: AppColors.textPrimary,
                        ),
                      ),
                      const SizedBox(width: 4),
                      Text(
                        '• Đã bán ${_formatSalesCount(_getProductMonthlySales(product))}',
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
                          if (states.contains(WidgetState.hovered) || states.contains(WidgetState.pressed)) {
                            return AppColors.primary;
                          }
                          return Colors.white;
                        }),
                        foregroundColor: WidgetStateProperty.resolveWith<Color?>((states) {
                          if (states.contains(WidgetState.hovered) || states.contains(WidgetState.pressed)) {
                            return Colors.white;
                          }
                          return const Color(0xFF374151);
                        }),
                        side: WidgetStateProperty.resolveWith<BorderSide>((states) {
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
                          RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
                        ),
                      ),
                      onPressed: isProductOutOfStock(product)
                          ? null
                          : () => _quickAddToCart(product),
                      child: Text(
                        isProductOutOfStock(product) ? 'Hết hàng' : 'Thêm vào giỏ',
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

  Widget _buildRecentlyViewedSection(AsyncValue<Map<String, dynamic>> productsAsync) {
    final recentItems = ref.watch(recentlyViewedProvider);
    if (recentItems.isEmpty) return const SizedBox.shrink();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text(
          'Đã xem gần đây',
          style: TextStyle(
            fontSize: 15,
            fontWeight: FontWeight.bold,
            color: AppColors.textPrimary,
          ),
        ),
        const SizedBox(height: 10),
        SizedBox(
          height: 265,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            itemCount: recentItems.length,
            separatorBuilder: (_, index) => const SizedBox(width: 12),
            itemBuilder: (context, idx) {
              return _buildRecentlyViewedCard(context, recentItems[idx]);
            },
          ),
        ),
      ],
    );
  }

  Widget _buildRecentlyViewedCard(BuildContext context, RecentlyViewedItem item) {
    final rawProduct = item.rawProduct.isNotEmpty
        ? Map<String, dynamic>.from(item.rawProduct)
        : <String, dynamic>{
            'id': item.id,
            'title': item.title,
            'price_vnd': item.priceVnd,
            'image_url': item.imageUrl,
          };
    final id = item.id;
    final title = item.title;
    final lowestPrice = item.priceVnd;
    final imageUrl = item.imageUrl;

    int? discountPercent = (rawProduct['discount_percent'] as num?)?.toInt() ??
        (rawProduct['discount'] is num ? (rawProduct['discount'] as num).toInt() : null);
    if (discountPercent == null && rawProduct['discount'] is String) {
      discountPercent = int.tryParse((rawProduct['discount'] as String).replaceAll(RegExp(r'[^\d]'), ''));
    }
    final int? originalPriceInt = (rawProduct['original_price_vnd'] as num?)?.toInt() ??
        (rawProduct['original_price'] as num?)?.toInt();
    final bool hasDiscount = (discountPercent != null && discountPercent > 0) ||
        (originalPriceInt != null && originalPriceInt > lowestPrice);

    final ratingNum = rawProduct['rating'] ?? rawProduct['rating_average'] ?? rawProduct['avg_rating'];
    final ratingStr = (ratingNum is num)
        ? (ratingNum > 0 ? ratingNum.toStringAsFixed(1) : '4.8')
        : (ratingNum is String && double.tryParse(ratingNum) != null
            ? (double.parse(ratingNum) > 0 ? double.parse(ratingNum).toStringAsFixed(1) : '4.8')
            : '4.8');
    final salesCount = _getProductMonthlySales(rawProduct);

    return GestureDetector(
      onTap: () {
        Navigator.push(
          context,
          MaterialPageRoute(
            builder: (_) => ProductDetailPage(
              productId: id,
              initialProduct: rawProduct,
            ),
          ),
        );
      },
      child: Container(
        width: 155,
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: const Color(0xFFE5E7EB), width: 1),
          boxShadow: const [
            BoxShadow(
              color: Color(0x08000000),
              blurRadius: 6,
              offset: Offset(0, 2),
            ),
          ],
        ),
        clipBehavior: Clip.antiAlias,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Image Stack
            Expanded(
              child: Stack(
                fit: StackFit.expand,
                children: [
                  Container(
                    color: const Color(0xFFF9FAFB),
                    child: (imageUrl.isNotEmpty && imageUrl.startsWith('http'))
                        ? Image.network(
                            imageUrl,
                            fit: BoxFit.cover,
                            errorBuilder: (ctx, err, stack) => const Center(
                              child: Icon(
                                Icons.shopping_bag_outlined,
                                size: 36,
                                color: Color(0xFFCBD5E1),
                              ),
                            ),
                          )
                        : const Center(
                            child: Icon(
                              Icons.shopping_bag_outlined,
                              size: 36,
                              color: Color(0xFFCBD5E1),
                            ),
                          ),
                  ),
                  if (hasDiscount)
                    Positioned(
                      top: 8,
                      left: 8,
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2.5),
                        decoration: AppDecorations.discountTag,
                        child: Text(
                          discountPercent != null
                              ? '-$discountPercent%'
                              : '-${(((originalPriceInt! - lowestPrice) / originalPriceInt) * 100).round()}%',
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 9.5,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                    ),
                  Positioned(
                    top: 4,
                    right: 4,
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
                            ref.read(favoritesProvider.notifier).toggleFavorite(rawProduct);
                            AppNoticeDialog.show(
                              context,
                              message: isFav
                                  ? 'Đã xóa khỏi danh sách yêu thích.'
                                  : 'Đã thêm vào danh sách yêu thích!',
                            );
                          },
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
                                size: 16,
                                color: isFav ? const Color(0xFFDC2626) : const Color(0xFF6B7280),
                              ),
                            ),
                          ),
                        );
                      },
                    ),
                  ),
                ],
              ),
            ),

            // Details
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 6, 8, 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  SizedBox(
                    height: 32,
                    child: Text(
                      title,
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: AppColors.textPrimary,
                        height: 1.25,
                      ),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  const SizedBox(height: 3),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.baseline,
                    textBaseline: TextBaseline.alphabetic,
                    children: [
                      Text(
                        _formatPrice(lowestPrice),
                        style: const TextStyle(
                          color: AppColors.primary,
                          fontWeight: FontWeight.bold,
                          fontSize: 13.5,
                        ),
                      ),
                      if (originalPriceInt != null && originalPriceInt > lowestPrice) ...[
                        const SizedBox(width: 4),
                        Flexible(
                          child: Text(
                            _formatPrice(originalPriceInt),
                            style: const TextStyle(
                              color: AppColors.textMuted,
                              fontSize: 10,
                              decoration: TextDecoration.lineThrough,
                            ),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 2),
                  Row(
                    children: [
                      const Icon(Icons.star_rounded, color: AppColors.star, size: 13),
                      const SizedBox(width: 2),
                      Text(
                        ratingStr,
                        style: const TextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.bold,
                          color: AppColors.textPrimary,
                        ),
                      ),
                      const SizedBox(width: 4),
                      Text(
                        '• Đã bán ${_formatSalesCount(salesCount)}',
                        style: const TextStyle(
                          fontSize: 10,
                          color: AppColors.textSecondary,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  SizedBox(
                    width: double.infinity,
                    height: 30,
                    child: OutlinedButton(
                      style: ButtonStyle(
                        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        visualDensity: VisualDensity.compact,
                        padding: const WidgetStatePropertyAll(
                          EdgeInsets.symmetric(horizontal: 4, vertical: 0),
                        ),
                        minimumSize: const WidgetStatePropertyAll(Size(0, 30)),
                        shape: WidgetStatePropertyAll(
                          RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
                        ),
                        backgroundColor: WidgetStateProperty.resolveWith<Color?>((states) {
                          if (states.contains(WidgetState.hovered) || states.contains(WidgetState.pressed)) {
                            return AppColors.primary;
                          }
                          return Colors.white;
                        }),
                        foregroundColor: WidgetStateProperty.resolveWith<Color?>((states) {
                          if (states.contains(WidgetState.hovered) || states.contains(WidgetState.pressed)) {
                            return Colors.white;
                          }
                          return const Color(0xFF374151);
                        }),
                        side: WidgetStateProperty.resolveWith<BorderSide>((states) {
                          if (states.contains(WidgetState.hovered) || states.contains(WidgetState.pressed)) {
                            return const BorderSide(color: AppColors.primary);
                          }
                          return const BorderSide(color: Color(0xFFD1D5DB));
                        }),
                      ),
                      onPressed: isProductOutOfStock(rawProduct)
                          ? null
                          : () => _quickAddToCart(rawProduct),
                      child: Text(
                        isProductOutOfStock(rawProduct) ? 'Hết hàng' : 'Thêm vào giỏ',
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
            ),
          ],
        ),
      ),
    );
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
    return '${buffer.toString().split('').reversed.join('')} ₫';
  }

  String _getCategoryName(
    String? categoryId,
    AsyncValue<List<Map<String, dynamic>>> categoriesAsync,
  ) {
    if (categoryId == null) return '';
    final list = categoriesAsync.asData?.value ?? [];
    for (final c in list) {
      if (c['id']?.toString() == categoryId) {
        return c['name']?.toString() ?? 'Danh mục';
      }
    }
    if (categoryId == '3aeb8256-3d88-46be-8321-89bb43aaf300') return 'Thời trang';
    if (categoryId == 'cd314f70-d4f7-4b34-bb05-33df23027833') return 'Góc làm việc';
    if (categoryId == '33e0b2c4-c52c-4839-9796-41d6214e3bcd') return 'Nhà cửa & đời sống';
    if (categoryId == 'ddba6c89-1cf9-4733-9fb9-034c222846c9') return 'Túi & phụ kiện';
    if (categoryId == 'cat-books') return 'Sách & Văn phòng phẩm';
    if (categoryId == 'cat-tech') return 'Điện tử & Thiết bị số';
    if (categoryId == 'cat-audio') return 'Âm thanh & Tai nghe';
    if (categoryId == 'cat-watches') return 'Đồng hồ & Trang sức';
    if (categoryId == 'cat-kitchen') return 'Đồ gia dụng & Bếp';
    if (categoryId == 'cat-beauty') return 'Làm đẹp & Sức khỏe';
    return 'Danh mục';
  }

  Future<void> _quickAddToCart(Map<String, dynamic> product) async {
    if (isProductOutOfStock(product)) {
      AppNoticeDialog.show(
        context,
        message: 'Sản phẩm hiện đã hết hàng.',
      );
      return;
    }
    final client = ref.read(apiProvider);
    final profileAsync = ref.read(profileProvider);
    final isExplicitlyUnauth = profileAsync.hasError &&
        errorMessage(profileAsync.error!).toLowerCase().contains('đăng nhập');
    if (!client.isAuthenticated || isExplicitlyUnauth) {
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
              message: 'Đã thêm "${product['title']}" vào giỏ hàng!',
            );
          } catch (e) {
            if (mounted) {
              final errText = errorMessage(e);
              if (errText.toLowerCase().contains('đăng nhập') ||
                  e is StateError ||
                  errText.toLowerCase().contains('hết hạn') ||
                  errText.toLowerCase().contains('không hợp lệ')) {
                Navigator.pushNamed(context, '/login');
                return;
              }
              AppNoticeDialog.show(
                context,
                message: errText,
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
      await client.addToCart(variantId: variantId, productId: productId, quantity: 1);
      if (!mounted) return;
      ref.invalidate(cartItemsProvider);
      ref.invalidate(cartBadgeCountProvider);
      AppNoticeDialog.show(
        context,
        message: 'Đã thêm "${product['title']}" vào giỏ hàng!',
      );
    } catch (e) {
      if (mounted) {
        final errText = errorMessage(e);
        if (errText.toLowerCase().contains('đăng nhập') ||
            e is StateError ||
            errText.toLowerCase().contains('hết hạn') ||
            errText.toLowerCase().contains('không hợp lệ')) {
          Navigator.pushNamed(context, '/login');
          return;
        }
        AppNoticeDialog.show(
          context,
          message: errText,
        );
      }
    }
  }

  /// Dedicated Header for Search & Category Results View (matching Web Screenshot)
  Widget _buildDedicatedSearchHeader(
    BuildContext context,
    AsyncValue<Map<String, dynamic>> productsAsync,
    AsyncValue<List<Map<String, dynamic>>> categoriesAsync,
  ) {
    final data = productsAsync.asData?.value;
    final rawItems = (data?['items'] as List?) ?? [];
    final totalCount = (data?['total'] as int?) ?? rawItems.length;
    final currentTitle = _selectedCategory != null
        ? _getCategoryName(_selectedCategory, categoriesAsync)
        : (_searchQuery.isNotEmpty ? _searchQuery : 'Tất cả sản phẩm');

    return Container(
      color: Colors.white,
      padding: const EdgeInsets.only(bottom: 6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // 1. Breadcrumb: Trang chủ / <Category or Query>
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
            child: Row(
              children: [
                InkWell(
                  onTap: _resetToExplore,
                  child: const Text(
                    'Trang chủ',
                    style: TextStyle(
                      fontSize: 12.5,
                      color: Color(0xFF6B7280),
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ),
                const Text(
                  '  /  ',
                  style: TextStyle(fontSize: 12.5, color: Color(0xFF9CA3AF)),
                ),
                Expanded(
                  child: Text(
                    currentTitle,
                    style: const TextStyle(
                      fontSize: 12.5,
                      color: Color(0xFF1F2937),
                      fontWeight: FontWeight.w600,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ],
            ),
          ),

          // 2. Title & Total count Row
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
            child: Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(
                      child: Text(
                        currentTitle,
                        style: const TextStyle(
                          fontSize: 23,
                          fontWeight: FontWeight.w800,
                          color: Color(0xFF111827),
                          letterSpacing: -0.5,
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.center,
                      children: [
                        Text(
                          '$totalCount',
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.w800,
                            color: Color(0xFF111827),
                            height: 1.0,
                          ),
                        ),
                        const SizedBox(height: 2),
                        const Text(
                          'sản phẩm',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 10.5,
                            color: Color(0xFF6B7280),
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
          ),

          // 3. Toolbar Row: Nút Bộ lọc, Sắp xếp dropdown, Toggle Grid/List
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: Row(
              children: [
                // Nút Bộ lọc
                InkWell(
                  onTap: () => _openFilterModal(context, categoriesAsync),
                  borderRadius: BorderRadius.circular(8),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6.5),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: const Color(0xFFE5E7EB), width: 1.2),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.tune_rounded, size: 15, color: Color(0xFF374151)),
                        const SizedBox(width: 5),
                        const Text(
                          'Bộ lọc',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: Color(0xFF374151),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),

                const Spacer(),

                // Dropdown Sắp xếp (mặc định xổ xuống dưới)
                PopupMenuButton<String>(
                  position: PopupMenuPosition.under,
                  offset: const Offset(0, 4),
                  elevation: 4,
                  shadowColor: Colors.black26,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(8),
                    side: const BorderSide(color: Color(0xFFE5E7EB), width: 1.2),
                  ),
                  color: Colors.white,
                  padding: EdgeInsets.zero,
                  onSelected: (val) {
                    _onSortChanged(val);
                  },
                  itemBuilder: (context) => [
                    _buildSortMenuItem(
                      'title',
                      _searchQuery.isNotEmpty ? 'Liên quan nhất' : 'Mặc định',
                    ),
                    _buildSortMenuItem('best_selling', 'Bán chạy'),
                    _buildSortMenuItem('newest', 'Mới nhất'),
                    _buildSortMenuItem('rating', 'Đánh giá cao'),
                    _buildSortMenuItem('price_asc', 'Giá tăng dần'),
                    _buildSortMenuItem('price_desc', 'Giá giảm dần'),
                  ],
                  child: Container(
                    height: 33,
                    padding: const EdgeInsets.symmetric(horizontal: 10),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: const Color(0xFFE5E7EB), width: 1.2),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          _getSortLabel(_sort),
                          style: const TextStyle(
                            fontSize: 11.5,
                            color: Color(0xFF374151),
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                        const SizedBox(width: 4),
                        const Icon(
                          Icons.keyboard_arrow_down,
                          size: 15,
                          color: Color(0xFF6B7280),
                        ),
                      ],
                    ),
                  ),
                ),

                const SizedBox(width: 8),

                // Toggle Grid/List mode (single button toggling between grid and list)
                Tooltip(
                  message: _isListView ? 'Chuyển sang dạng lưới' : 'Chuyển sang dạng danh sách',
                  child: InkWell(
                    onTap: () => setState(() => _isListView = !_isListView),
                    borderRadius: BorderRadius.circular(8),
                    child: Container(
                      width: 33,
                      height: 33,
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: const Color(0xFFE5E7EB), width: 1.2),
                      ),
                      alignment: Alignment.center,
                      child: Icon(
                        _isListView ? Icons.view_agenda_outlined : Icons.grid_view_rounded,
                        size: 16,
                        color: AppColors.primary,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  /// Dedicated Products Sliver: Grid or List view
  Widget _buildDedicatedProductsSliver(
    AsyncValue<Map<String, dynamic>> productsAsync,
    AsyncValue<List<Map<String, dynamic>>> categoriesAsync,
  ) {
    return productsAsync.when(
      loading: () => const SliverToBoxAdapter(
        child: SizedBox(
          height: 250,
          child: Center(child: CircularProgressIndicator(color: AppColors.primary)),
        ),
      ),
      error: (err, _) => SliverToBoxAdapter(
        child: Padding(
          padding: const EdgeInsets.all(24.0),
          child: Center(
            child: Text(
              'Lỗi tải sản phẩm: ${errorMessage(err)}',
              style: const TextStyle(color: Colors.red),
            ),
          ),
        ),
      ),
      data: (data) {
        final rawItems = (data['items'] as List?) ?? [];
        final filteredItems = rawItems
            .where((e) => e is Map && !isProductOutOfStock(e))
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
        final items = _applySort(filteredItems);

        if (items.isEmpty) {
          return SliverToBoxAdapter(
            child: _buildEmptyDedicatedResults(),
          );
        }

        if (_isListView) {
          return SliverPadding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
            sliver: SliverList(
              delegate: SliverChildBuilderDelegate(
                (context, index) => _buildDedicatedProductListItem(
                  context,
                  items[index],
                  categoriesAsync,
                ),
                childCount: items.length,
              ),
            ),
          );
        }

        return SliverPadding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
          sliver: SliverGrid(
            gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: 2,
              mainAxisSpacing: 12,
              crossAxisSpacing: 12,
              childAspectRatio: 0.58,
            ),
            delegate: SliverChildBuilderDelegate(
              (context, index) => _buildDedicatedProductGridCard(
                context,
                items[index],
                categoriesAsync,
              ),
              childCount: items.length,
            ),
          ),
        );
      },
    );
  }

  /// Product Card in Grid view matching Web Screenshot
  Widget _buildDedicatedProductGridCard(
    BuildContext context,
    Map<String, dynamic> product,
    AsyncValue<List<Map<String, dynamic>>> categoriesAsync,
  ) {
    final id = product['id']?.toString() ?? '';
    final title = product['title']?.toString() ?? 'Sản phẩm';

    final variants = (product['variants'] as List?) ?? [];
    int? lowestPrice;
    if (variants.isNotEmpty) {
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
        : (product['image_url']?.toString() ?? product['thumbnail']?.toString());

    final ratingStr = _formatProductRating(product);
    final salesCount = _getProductMonthlySales(product);

    return GestureDetector(
      onTap: () {
        Navigator.push(
          context,
          MaterialPageRoute(
            builder: (_) => ProductDetailPage(productId: id, initialProduct: product),
          ),
        );
      },
      child: Container(
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: const Color(0xFFE5E7EB), width: 1),
          boxShadow: const [
            BoxShadow(
              color: Color(0x06000000),
              blurRadius: 4,
              offset: Offset(0, 1),
            ),
          ],
        ),
        clipBehavior: Clip.antiAlias,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // 1. Thumbnail Image with Favorite Button on Top-Right
            Expanded(
              child: Stack(
                fit: StackFit.expand,
                children: [
                  Container(
                    color: const Color(0xFFF9FAFB),
                    child: imageUrl != null && imageUrl.isNotEmpty
                        ? Image.network(
                            imageUrl,
                            fit: BoxFit.cover,
                            errorBuilder: (context, error, stackTrace) => const Center(
                              child: Icon(Icons.shopping_bag_outlined, color: Colors.grey, size: 36),
                            ),
                          )
                        : const Center(
                            child: Icon(Icons.shopping_bag_outlined, color: Colors.grey, size: 36),
                          ),
                  ),
                  // Button yêu thích ở góc trên cùng bên phải trên ảnh sản phẩm
                  Positioned(
                    top: 6,
                    right: 6,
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
                            ref.read(favoritesProvider.notifier).toggleFavorite(product);
                            AppNoticeDialog.show(
                              context,
                              message: isFav
                                  ? 'Đã xóa khỏi danh sách yêu thích.'
                                  : 'Đã thêm vào danh sách yêu thích!',
                            );
                          },
                          child: Container(
                            width: 30,
                            height: 30,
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
                                size: 16,
                                color: isFav ? const Color(0xFFDC2626) : const Color(0xFF6B7280),
                              ),
                            ),
                          ),
                        );
                      },
                    ),
                  ),
                ],
              ),
            ),

            // 2. Details Column
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 4, 8, 6),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  // Tên sản phẩm
                  SizedBox(
                    height: 32,
                    child: Text(
                      title,
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: Color(0xFF1F2937),
                        height: 1.25,
                      ),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  const SizedBox(height: 3),
                  // Giá tiền
                  Text(
                    _formatPrice(lowestPrice),
                    style: const TextStyle(
                      color: Color(0xFFBA3416),
                      fontWeight: FontWeight.bold,
                      fontSize: 13.5,
                    ),
                  ),
                  const SizedBox(height: 2),
                  // Số lượt bán và số sao
                  Row(
                    children: [
                      const Icon(Icons.star_rounded, color: AppColors.star, size: 13),
                      const SizedBox(width: 2),
                      Text(
                        ratingStr,
                        style: const TextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.bold,
                          color: Color(0xFF1F2937),
                        ),
                      ),
                      const SizedBox(width: 4),
                      Text(
                        '• Đã bán ${_formatSalesCount(salesCount)}',
                        style: const TextStyle(
                          fontSize: 10,
                          color: Color(0xFF6B7280),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  // Button thêm vào giỏ
                  SizedBox(
                    width: double.infinity,
                    height: 30,
                    child: OutlinedButton(
                      style: ButtonStyle(
                        backgroundColor: WidgetStateProperty.resolveWith<Color?>((states) {
                          if (states.contains(WidgetState.hovered) || states.contains(WidgetState.pressed)) {
                            return AppColors.primary;
                          }
                          return Colors.white;
                        }),
                        foregroundColor: WidgetStateProperty.resolveWith<Color?>((states) {
                          if (states.contains(WidgetState.hovered) || states.contains(WidgetState.pressed)) {
                            return Colors.white;
                          }
                          return const Color(0xFF374151);
                        }),
                        side: WidgetStateProperty.resolveWith<BorderSide>((states) {
                          if (states.contains(WidgetState.hovered) || states.contains(WidgetState.pressed)) {
                            return const BorderSide(color: AppColors.primary);
                          }
                          return const BorderSide(color: Color(0xFFD1D5DB));
                        }),
                        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        visualDensity: VisualDensity.compact,
                        padding: const WidgetStatePropertyAll(
                          EdgeInsets.symmetric(horizontal: 4, vertical: 0),
                        ),
                        minimumSize: const WidgetStatePropertyAll(Size(0, 30)),
                        shape: WidgetStatePropertyAll(
                          RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
                        ),
                      ),
                      onPressed: isProductOutOfStock(product)
                          ? null
                          : () => _quickAddToCart(product),
                      child: Text(
                        isProductOutOfStock(product) ? 'Hết hàng' : 'Thêm vào giỏ',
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

  /// Product Card in List view
  Widget _buildDedicatedProductListItem(
    BuildContext context,
    Map<String, dynamic> product,
    AsyncValue<List<Map<String, dynamic>>> categoriesAsync,
  ) {
    final id = product['id']?.toString() ?? '';
    final title = product['title']?.toString() ?? 'Sản phẩm';

    final variants = (product['variants'] as List?) ?? [];
    int? lowestPrice;
    if (variants.isNotEmpty) {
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
        : (product['image_url']?.toString() ?? product['thumbnail']?.toString());

    final ratingStr = _formatProductRating(product);
    final salesCount = _getProductMonthlySales(product);

    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: const Color(0xFFE5E7EB)),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () {
          Navigator.push(
            context,
            MaterialPageRoute(
              builder: (_) => ProductDetailPage(productId: id, initialProduct: product),
            ),
          );
        },
        child: Padding(
          padding: const EdgeInsets.all(10),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Left Image with Favorite Heart Button on Top-Right
              ClipRRect(
                borderRadius: BorderRadius.circular(8),
                child: SizedBox(
                  width: 90,
                  height: 90,
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      Container(
                        color: const Color(0xFFF9FAFB),
                        child: imageUrl != null && imageUrl.isNotEmpty
                            ? Image.network(imageUrl, fit: BoxFit.cover)
                            : const Center(child: Icon(Icons.shopping_bag_outlined, color: Colors.grey)),
                      ),
                      Positioned(
                        top: 4,
                        right: 4,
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
                                ref.read(favoritesProvider.notifier).toggleFavorite(product);
                                AppNoticeDialog.show(
                                  context,
                                  message: isFav
                                      ? 'Đã xóa khỏi danh sách yêu thích.'
                                      : 'Đã thêm vào danh sách yêu thích!',
                                );
                              },
                              child: Container(
                                width: 24,
                                height: 24,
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
                                    size: 13,
                                    color: isFav ? const Color(0xFFDC2626) : const Color(0xFF6B7280),
                                  ),
                                ),
                              ),
                            );
                          },
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: 12),
              // Right Details
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    // Tên sản phẩm
                    Text(
                      title,
                      style: const TextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w600,
                        color: Color(0xFF1F2937),
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    const SizedBox(height: 3),
                    // Giá tiền (của phân loại rẻ nhất, bỏ chữ "từ" đi)
                    Text(
                      _formatPrice(lowestPrice),
                      style: const TextStyle(
                        fontSize: 14.5,
                        fontWeight: FontWeight.bold,
                        color: Color(0xFFBA3416),
                      ),
                    ),
                    const SizedBox(height: 3),
                    // Số sao và số lượt bán
                    Row(
                      children: [
                        const Icon(Icons.star_rounded, color: AppColors.star, size: 13),
                        const SizedBox(width: 2),
                        Text(
                          ratingStr,
                          style: const TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.bold,
                            color: Color(0xFF1F2937),
                          ),
                        ),
                        const SizedBox(width: 4),
                        Text(
                          '• Đã bán ${_formatSalesCount(salesCount)}',
                          style: const TextStyle(
                            fontSize: 10.5,
                            color: Color(0xFF6B7280),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Row(
                      children: [
                        OutlinedButton(
                          style: ButtonStyle(
                            backgroundColor: WidgetStateProperty.resolveWith<Color?>((states) {
                              if (states.contains(WidgetState.hovered) || states.contains(WidgetState.pressed)) {
                                return AppColors.primary;
                              }
                              return Colors.white;
                            }),
                            foregroundColor: WidgetStateProperty.resolveWith<Color?>((states) {
                              if (states.contains(WidgetState.hovered) || states.contains(WidgetState.pressed)) {
                                return Colors.white;
                              }
                              return const Color(0xFF374151);
                            }),
                            side: WidgetStateProperty.resolveWith<BorderSide>((states) {
                              if (states.contains(WidgetState.hovered) || states.contains(WidgetState.pressed)) {
                                return const BorderSide(color: AppColors.primary);
                              }
                              return const BorderSide(color: Color(0xFFD1D5DB));
                            }),
                            padding: const WidgetStatePropertyAll(
                              EdgeInsets.symmetric(horizontal: 10, vertical: 0),
                            ),
                            minimumSize: const WidgetStatePropertyAll(Size(0, 30)),
                            shape: WidgetStatePropertyAll(
                              RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
                            ),
                          ),
                          onPressed: isProductOutOfStock(product)
                              ? null
                              : () => _quickAddToCart(product),
                          child: Text(
                            isProductOutOfStock(product) ? 'Hết hàng' : 'Thêm vào giỏ',
                            style: const TextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildEmptyDedicatedResults() {
    return Padding(
      padding: const EdgeInsets.all(32.0),
      child: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 72,
              height: 72,
              decoration: const BoxDecoration(
                color: Color(0xFFF3F4F6),
                shape: BoxShape.circle,
              ),
              child: const Icon(
                Icons.search_off_rounded,
                size: 36,
                color: Color(0xFF9CA3AF),
              ),
            ),
            const SizedBox(height: 16),
            const Text(
              'Không tìm thấy sản phẩm nào',
              style: TextStyle(
                fontSize: 16,
                fontWeight: FontWeight.bold,
                color: Color(0xFF1F2937),
              ),
            ),
            const SizedBox(height: 6),
            const Text(
              'Hãy thử tìm kiếm với từ khóa khác hoặc xóa bớt các bộ lọc đang chọn.',
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 12.5,
                color: Color(0xFF6B7280),
              ),
            ),
            const SizedBox(height: 18),
            OutlinedButton(
              style: OutlinedButton.styleFrom(
                side: const BorderSide(color: Color(0xFFD1D5DB)),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
              ),
              onPressed: () {
                setState(() {
                  _searchController.clear();
                  _searchQuery = '';
                  _selectedCategory = null;
                  _minPrice = null;
                  _maxPrice = null;
                  _minPriceController.clear();
                  _maxPriceController.clear();
                  _forceSearchMode = false;
                  _page = 1;
                });
              },
              child: const Text('Xóa toàn bộ bộ lọc'),
            ),
          ],
        ),
      ),
    );
  }

  /// Open filter bottom sheet
  void _openFilterModal(
    BuildContext context,
    AsyncValue<List<Map<String, dynamic>>> categoriesAsync,
  ) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) {
        String? tempCategory = _selectedCategory;
        final minCtrl = TextEditingController(text: _minPrice != null ? '$_minPrice' : '');
        final maxCtrl = TextEditingController(text: _maxPrice != null ? '$_maxPrice' : '');

        return StatefulBuilder(
          builder: (modalCtx, setModalState) {
            final categoriesList = categoriesAsync.asData?.value ?? [];

            return Container(
              constraints: BoxConstraints(
                maxHeight: MediaQuery.of(context).size.height * 0.85,
              ),
              decoration: const BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
              ),
              child: SafeArea(
                top: false,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    // Handle
                    Center(
                      child: Container(
                        width: 36,
                        height: 4,
                        margin: const EdgeInsets.only(top: 8, bottom: 4),
                        decoration: BoxDecoration(
                          color: Colors.grey.shade300,
                          borderRadius: BorderRadius.circular(2),
                        ),
                      ),
                    ),

                    // Header
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 8, 8, 8),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          const Text(
                            'Bộ lọc tìm kiếm',
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.bold,
                              color: Color(0xFF1F2937),
                            ),
                          ),
                          IconButton(
                            icon: const Icon(Icons.close, size: 20, color: Color(0xFF6B7280)),
                            onPressed: () => Navigator.pop(ctx),
                          ),
                        ],
                      ),
                    ),
                    const Divider(height: 1, color: Color(0xFFE5E7EB)),

                    // Body
                    Flexible(
                      child: SingleChildScrollView(
                        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            // Danh mục Section
                            const Text(
                              'Danh mục',
                              style: TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.bold,
                                color: Color(0xFF1F2937),
                              ),
                            ),
                            const SizedBox(height: 10),
                            Wrap(
                              spacing: 8,
                              runSpacing: 8,
                              children: [
                                _buildCategoryFilterChip(
                                  label: 'Tất cả sản phẩm',
                                  isSelected: tempCategory == null,
                                  onTap: () => setModalState(() => tempCategory = null),
                                ),
                                ...categoriesList.map((c) {
                                  final cId = c['id']?.toString();
                                  final cName = c['name']?.toString() ?? 'Danh mục';
                                  return _buildCategoryFilterChip(
                                    label: cName,
                                    isSelected: tempCategory == cId,
                                    onTap: () => setModalState(() => tempCategory = cId),
                                  );
                                }),
                              ],
                            ),

                            const SizedBox(height: 20),
                            const Divider(height: 1, color: Color(0xFFE5E7EB)),
                            const SizedBox(height: 16),

                            // Khoảng giá Section matching screenshot
                            const Text(
                              'Khoảng giá (₫)',
                              style: TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.bold,
                                color: Color(0xFF1F2937),
                              ),
                            ),
                            const SizedBox(height: 10),
                            Row(
                              children: [
                                Expanded(
                                  child: TextField(
                                    controller: minCtrl,
                                    keyboardType: TextInputType.number,
                                    decoration: InputDecoration(
                                      hintText: 'Giá từ',
                                      hintStyle: const TextStyle(fontSize: 12.5, color: Color(0xFF9CA3AF)),
                                      isDense: true,
                                      contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                                      border: OutlineInputBorder(
                                        borderRadius: BorderRadius.circular(8),
                                        borderSide: const BorderSide(color: Color(0xFFD1D5DB)),
                                      ),
                                    ),
                                  ),
                                ),
                                const Padding(
                                  padding: EdgeInsets.symmetric(horizontal: 8),
                                  child: Text('-', style: TextStyle(color: Color(0xFF6B7280))),
                                ),
                                Expanded(
                                  child: TextField(
                                    controller: maxCtrl,
                                    keyboardType: TextInputType.number,
                                    decoration: InputDecoration(
                                      hintText: 'Giá đến',
                                      hintStyle: const TextStyle(fontSize: 12.5, color: Color(0xFF9CA3AF)),
                                      isDense: true,
                                      contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                                      border: OutlineInputBorder(
                                        borderRadius: BorderRadius.circular(8),
                                        borderSide: const BorderSide(color: Color(0xFFD1D5DB)),
                                      ),
                                    ),
                                  ),
                                ),
                              ],
                            ),

                            const SizedBox(height: 12),
                            // Quick price chips
                            Wrap(
                              spacing: 8,
                              runSpacing: 8,
                              children: [
                                _buildQuickPriceChip('< 200.000 ₫', () {
                                  minCtrl.text = '0';
                                  maxCtrl.text = '200000';
                                }),
                                _buildQuickPriceChip('200k - 500k', () {
                                  minCtrl.text = '200000';
                                  maxCtrl.text = '500000';
                                }),
                                _buildQuickPriceChip('> 500.000 ₫', () {
                                  minCtrl.text = '500000';
                                  maxCtrl.text = '10000000';
                                }),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ),

                    const Divider(height: 1, color: Color(0xFFE5E7EB)),

                    // Footer Buttons
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                      child: Row(
                        children: [
                          Expanded(
                            child: OutlinedButton(
                              style: OutlinedButton.styleFrom(
                                padding: const EdgeInsets.symmetric(vertical: 12),
                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                                side: const BorderSide(color: Color(0xFFD1D5DB)),
                              ),
                              onPressed: () {
                                minCtrl.clear();
                                maxCtrl.clear();
                                setModalState(() => tempCategory = null);
                              },
                              child: const Text(
                                'Thiết lập lại',
                                style: TextStyle(
                                  fontWeight: FontWeight.w600,
                                  color: Color(0xFF4B5563),
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: ElevatedButton(
                              style: ElevatedButton.styleFrom(
                                backgroundColor: AppColors.primary,
                                padding: const EdgeInsets.symmetric(vertical: 12),
                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                                elevation: 0,
                              ),
                              onPressed: () {
                                final normalized = normalizeCatalogPriceRange(
                                  minCtrl.text,
                                  maxCtrl.text,
                                );
                                Navigator.pop(ctx);
                                setState(() {
                                  _selectedCategory = tempCategory;
                                  _minPrice = normalized.minPrice;
                                  _maxPrice = normalized.maxPrice;
                                  _minPriceController.text =
                                      _minPrice != null ? '$_minPrice' : '';
                                  _maxPriceController.text =
                                      _maxPrice != null ? '$_maxPrice' : '';
                                  _forceSearchMode = true;
                                  _page = 1;
                                });
                              },
                              child: const Text(
                                'Áp dụng',
                                style: TextStyle(
                                  fontWeight: FontWeight.bold,
                                  color: Colors.white,
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  Widget _buildCategoryFilterChip({
    required String label,
    required bool isSelected,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(8),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
        decoration: BoxDecoration(
          color: isSelected ? const Color(0xFFFBF2ED) : const Color(0xFFF3F4F6),
          borderRadius: BorderRadius.circular(8),
          border: Border.all(
            color: isSelected ? AppColors.primary : Colors.transparent,
            width: 1.2,
          ),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 12.5,
            fontWeight: isSelected ? FontWeight.w700 : FontWeight.w500,
            color: isSelected ? AppColors.primary : const Color(0xFF374151),
          ),
        ),
      ),
    );
  }

  Widget _buildQuickPriceChip(String label, VoidCallback onTap) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(6),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        decoration: BoxDecoration(
          color: const Color(0xFFF9FAFB),
          borderRadius: BorderRadius.circular(6),
          border: Border.all(color: const Color(0xFFE5E7EB)),
        ),
        child: Text(
          label,
          style: const TextStyle(fontSize: 11.5, color: Color(0xFF4B5563)),
        ),
      ),
    );
  }

}

/// Trang riêng hiển thị Bộ lọc (Danh mục & Khoảng giá) tương tự như trên web
({int? minPrice, int? maxPrice}) normalizeCatalogPriceRange(
  String minRaw,
  String maxRaw,
) {
  var minVal = int.tryParse(minRaw.trim());
  var maxVal = int.tryParse(maxRaw.trim());
  if (minVal != null && minVal < 0) minVal = 0;
  if (maxVal != null && maxVal < 0) maxVal = 0;
  if (minVal != null && maxVal != null && minVal > maxVal) {
    final swapped = minVal;
    minVal = maxVal;
    maxVal = swapped;
  }
  return (minPrice: minVal, maxPrice: maxVal);
}

class CatalogFilterPage extends StatefulWidget {
  const CatalogFilterPage({
    super.key,
    required this.initialCategoryId,
    required this.initialMinPrice,
    required this.initialMaxPrice,
    required this.categories,
  });

  final String? initialCategoryId;
  final int? initialMinPrice;
  final int? initialMaxPrice;
  final List<Map<String, dynamic>> categories;

  @override
  State<CatalogFilterPage> createState() => _CatalogFilterPageState();
}

class _CatalogFilterPageState extends State<CatalogFilterPage> {
  late String? _selectedCategory;
  late final TextEditingController _minPriceController;
  late final TextEditingController _maxPriceController;

  @override
  void initState() {
    super.initState();
    _selectedCategory = widget.initialCategoryId;
    _minPriceController = TextEditingController(
      text: widget.initialMinPrice != null ? '${widget.initialMinPrice}' : '',
    );
    _maxPriceController = TextEditingController(
      text: widget.initialMaxPrice != null ? '${widget.initialMaxPrice}' : '',
    );
  }

  @override
  void dispose() {
    _minPriceController.dispose();
    _maxPriceController.dispose();
    super.dispose();
  }

  void _applyFilter() {
    final normalized = normalizeCatalogPriceRange(
      _minPriceController.text,
      _maxPriceController.text,
    );
    Navigator.pop(context, {
      'category_id': _selectedCategory,
      'min_price': normalized.minPrice,
      'max_price': normalized.maxPrice,
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF9FAFB),
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        surfaceTintColor: Colors.transparent,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 20, color: Color(0xFF1F2937)),
          onPressed: () => Navigator.pop(context),
        ),
        title: const Text(
          'Bộ lọc tìm kiếm',
          style: TextStyle(
            fontSize: 17,
            fontWeight: FontWeight.w700,
            color: Color(0xFF1F2937),
          ),
        ),
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(1),
          child: Container(color: const Color(0xFFE5E7EB), height: 1),
        ),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 20),
        child: Container(
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(12),
            boxShadow: const [
              BoxShadow(
                color: Color(0x0A000000),
                blurRadius: 10,
                offset: Offset(0, 2),
              ),
            ],
          ),
          padding: const EdgeInsets.all(18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Danh mục Title
              const Text(
                'Danh mục',
                style: TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                  color: Color(0xFF1F2937),
                ),
              ),
              const SizedBox(height: 12),

              // Tất cả sản phẩm option
              _buildCategoryItem(
                label: 'Tất cả sản phẩm',
                isSelected: _selectedCategory == null,
                onTap: () {
                  setState(() {
                    _selectedCategory = null;
                  });
                },
              ),

              // Category options list
              ...widget.categories.map((c) {
                final cId = c['id']?.toString();
                final cName = c['name']?.toString() ?? 'Danh mục';
                final isSel = _selectedCategory == cId;
                return _buildCategoryItem(
                  label: cName,
                  isSelected: isSel,
                  onTap: () {
                    setState(() {
                      _selectedCategory = cId;
                    });
                  },
                );
              }),

              const SizedBox(height: 16),
              const Divider(height: 1, color: Color(0xFFF3F4F6)),
              const SizedBox(height: 20),

              // Khoảng giá Title with '₫'
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: const [
                  Text(
                    'Khoảng giá',
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFF1F2937),
                    ),
                  ),
                  Text(
                    '₫',
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                      color: Color(0xFF6B7280),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),

              // Giá từ / Giá đến inputs
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Giá từ',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w500,
                            color: Color(0xFF6B7280),
                          ),
                        ),
                        const SizedBox(height: 6),
                        SizedBox(
                          height: 42,
                          child: TextField(
                            controller: _minPriceController,
                            keyboardType: TextInputType.number,
                            style: const TextStyle(fontSize: 14, color: Color(0xFF1F2937)),
                            decoration: InputDecoration(
                              hintText: '0',
                              hintStyle: const TextStyle(fontSize: 13, color: Color(0xFF9CA3AF)),
                              contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                              filled: true,
                              fillColor: Colors.white,
                              enabledBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(8),
                                borderSide: const BorderSide(color: Color(0xFFD1D5DB)),
                              ),
                              focusedBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(8),
                                borderSide: const BorderSide(color: AppColors.primary, width: 1.5),
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Giá đến',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w500,
                            color: Color(0xFF6B7280),
                          ),
                        ),
                        const SizedBox(height: 6),
                        SizedBox(
                          height: 42,
                          child: TextField(
                            controller: _maxPriceController,
                            keyboardType: TextInputType.number,
                            style: const TextStyle(fontSize: 14, color: Color(0xFF1F2937)),
                            decoration: InputDecoration(
                              hintText: 'Max',
                              hintStyle: const TextStyle(fontSize: 13, color: Color(0xFF9CA3AF)),
                              contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                              filled: true,
                              fillColor: Colors.white,
                              enabledBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(8),
                                borderSide: const BorderSide(color: Color(0xFFD1D5DB)),
                              ),
                              focusedBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(8),
                                borderSide: const BorderSide(color: AppColors.primary, width: 1.5),
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),

              const SizedBox(height: 20),

              // Nút Áp dụng (viền cam chữ cam / background nhạt hoặc cam trắng)
              SizedBox(
                width: double.infinity,
                height: 42,
                child: OutlinedButton(
                  onPressed: _applyFilter,
                  style: OutlinedButton.styleFrom(
                    side: const BorderSide(color: AppColors.primary, width: 1.2),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(8),
                    ),
                    backgroundColor: Colors.white,
                  ),
                  child: const Text(
                    'Áp dụng',
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w700,
                      color: AppColors.primary,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildCategoryItem({
    required String label,
    required bool isSelected,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(8),
      child: Container(
        width: double.infinity,
        margin: const EdgeInsets.only(bottom: 4),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(
          color: isSelected ? const Color(0xFFFBF2ED) : Colors.transparent,
          borderRadius: BorderRadius.circular(8),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 13.5,
            fontWeight: isSelected ? FontWeight.w700 : FontWeight.w500,
            color: isSelected ? AppColors.primary : const Color(0xFF4B5563),
          ),
        ),
      ),
    );
  }
}
