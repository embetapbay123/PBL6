import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../../core/app_theme.dart';
import '../../../core/labels.dart';
import '../../catalog/product_detail_page.dart';
import '../store_model.dart';

String _formatStorefrontVnd(num value) {
  final s = value.toInt().toString();
  final formatted = s.replaceAllMapped(
    RegExp(r'(\d{1,3})(?=(\d{3})+(?!\d))'),
    (m) => '${m[1]}.',
  );
  return '$formatted đ';
}

/// Shared Storefront CMS sections widget used on both public `StorePage` and `StorefrontCmsPage` preview,
/// matching Web's `StorefrontSections.tsx`.
class StorefrontSectionsView extends StatelessWidget {
  const StorefrontSectionsView({
    super.key,
    required this.data,
    this.publicBannerUrl,
    this.previewBannerBytes,
    this.preview = false,
    this.onExploreAllProducts,
    this.onViewAllGroup,
  });

  final PublicStorefrontData data;
  final String? publicBannerUrl;
  final Uint8List? previewBannerBytes;
  final bool preview;
  final VoidCallback? onExploreAllProducts;
  final void Function(String groupKind)? onViewAllGroup;

  @override
  Widget build(BuildContext context) {
    final content = data.content;
    if (!content.enabled || !data.hasVisibleContent) {
      return const SizedBox.shrink();
    }

    final curatedById = <String, Map<String, dynamic>>{
      for (final p in data.products.curated)
        if (p['id'] != null) p['id'].toString(): p,
    };

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (content.banner != null) ...[
          _buildBannerCard(context, content.banner!),
          const SizedBox(height: 14),
        ],
        if (content.campaign != null && data.campaignVoucher != null) ...[
          _buildCampaignCard(context, content.campaign!, data.campaignVoucher!),
          const SizedBox(height: 16),
        ],
        for (final group in content.groups) ...[
          _buildGroupSection(context, group, curatedById),
        ],
      ],
    );
  }

  Widget _buildBannerCard(BuildContext context, StorefrontBanner banner) {
    final hasMemory =
        previewBannerBytes != null && previewBannerBytes!.isNotEmpty;
    final hasNetwork =
        !hasMemory && publicBannerUrl != null && publicBannerUrl!.isNotEmpty;

    return Container(
      margin: const EdgeInsets.symmetric(horizontal: 16),
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(4),
        color: const Color(0xFF1E293B),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.08),
            blurRadius: 12,
            offset: const Offset(0, 4),
          ),
        ],
      ),
      child: InkWell(
        onTap: preview
            ? null
            : () {
                if (banner.linkType == 'PRODUCT' &&
                    banner.productId != null &&
                    banner.productId!.isNotEmpty) {
                  Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (_) =>
                          ProductDetailPage(productId: banner.productId!),
                    ),
                  );
                } else {
                  onExploreAllProducts?.call();
                }
              },
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            AspectRatio(
              aspectRatio: 16 / 6,
              child: hasMemory
                  ? Image.memory(
                      previewBannerBytes!,
                      width: double.infinity,
                      fit: BoxFit.cover,
                    )
                  : (hasNetwork
                      ? Image.network(
                          publicBannerUrl!,
                          width: double.infinity,
                          fit: BoxFit.cover,
                          errorBuilder: (_, _, _) => Container(
                            decoration: const BoxDecoration(
                              gradient: AppColors.aiBannerGradient,
                            ),
                            child: const Center(
                              child: Icon(Icons.storefront_rounded,
                                  color: Colors.white54, size: 42),
                            ),
                          ),
                        )
                      : Container(
                          decoration: const BoxDecoration(
                            gradient: AppColors.aiBannerGradient,
                          ),
                          child: const Center(
                            child: Icon(Icons.storefront_rounded,
                                color: Colors.white54, size: 42),
                          ),
                        )),
            ),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(14),
              decoration: const BoxDecoration(
                gradient: LinearGradient(
                  colors: [Color(0xFF1E293B), Color(0xFF0F172A)],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'TỪ GIAN HÀNG',
                    style: TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 0.8,
                      color: Color(0xFFFCA5A5),
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    banner.title,
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w800,
                      color: Colors.white,
                    ),
                  ),
                  if (banner.subtitle != null &&
                      banner.subtitle!.trim().isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(
                      banner.subtitle!,
                      style: const TextStyle(
                        fontSize: 12.5,
                        color: Color(0xFFCBD5E1),
                      ),
                    ),
                  ],
                  const SizedBox(height: 8),
                  Text(
                    banner.linkType == 'PRODUCT'
                        ? 'Xem sản phẩm →'
                        : 'Khám phá sản phẩm →',
                    style: const TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFFFDBA74),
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

  Widget _buildCampaignCard(
    BuildContext context,
    StorefrontCampaign campaign,
    Map<String, dynamic> voucher,
  ) {
    final discountType =
        (voucher['discount_type'] ?? 'FIXED').toString().toUpperCase();
    final discountVal = (voucher['discount_value'] as num?)?.toInt() ?? 0;
    final maxDiscount = (voucher['max_discount_vnd'] as num?)?.toInt();
    final minGoods = (voucher['min_goods_vnd'] as num?)?.toInt() ?? 0;
    final code = voucher['code']?.toString() ?? '';

    final discountSummary = discountType == 'PERCENT'
        ? 'Giảm $discountVal%${maxDiscount != null ? ' · tối đa ${_formatStorefrontVnd(maxDiscount)}' : ''}'
        : 'Giảm ${_formatStorefrontVnd(discountVal)}';

    final endsDt = DateTime.tryParse(campaign.endsAt)?.toLocal();
    final endsLabel = endsDt != null
        ? '${endsDt.day.toString().padLeft(2, '0')}/${endsDt.month.toString().padLeft(2, '0')}/${endsDt.year}'
        : campaign.endsAt;

    return Container(
      margin: const EdgeInsets.symmetric(horizontal: 16),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: const Color(0xFFFFF7ED),
        borderRadius: BorderRadius.circular(4),
        border: Border.all(color: const Color(0xFFFED7AA)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'ƯU ĐÃI ĐANG DIỄN RA',
                  style: TextStyle(
                    fontSize: 10.5,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.7,
                    color: Color(0xFFC2410C),
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  campaign.title,
                  style: const TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w800,
                    color: Color(0xFF0F172A),
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  discountSummary,
                  style: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                    color: AppColors.primary,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  'Đơn tối thiểu ${_formatStorefrontVnd(minGoods)} · đến $endsLabel',
                  style: const TextStyle(
                    fontSize: 11.5,
                    color: Color(0xFF64748B),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 10),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              const Text(
                'Mã tại thanh toán',
                style: TextStyle(fontSize: 10, color: Color(0xFF64748B)),
              ),
              const SizedBox(height: 4),
              InkWell(
                onTap: code.isEmpty
                    ? null
                    : () {
                        Clipboard.setData(ClipboardData(text: code));
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text('Đã sao chép mã $code'),
                            duration: const Duration(seconds: 2),
                          ),
                        );
                      },
                borderRadius: BorderRadius.circular(4),
                child: Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(4),
                    border: Border.all(color: const Color(0xFFFDBA74)),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        code,
                        style: const TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w800,
                          color: Color(0xFF9A3412),
                        ),
                      ),
                      const SizedBox(width: 4),
                      const Icon(Icons.copy_rounded,
                          size: 13, color: Color(0xFF9A3412)),
                    ],
                  ),
                ),
              ),
              if (!preview && onExploreAllProducts != null) ...[
                const SizedBox(height: 8),
                InkWell(
                  onTap: onExploreAllProducts,
                  child: const Text(
                    'Chọn sản phẩm →',
                    style: TextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w700,
                      color: AppColors.primary,
                    ),
                  ),
                ),
              ],
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildGroupSection(
    BuildContext context,
    StorefrontGroup group,
    Map<String, Map<String, dynamic>> curatedById,
  ) {
    final List<Map<String, dynamic>> items;
    final String heading;
    if (group.kind == 'CURATED') {
      items = group.productIds
          .map((id) => curatedById[id])
          .whereType<Map<String, dynamic>>()
          .take(12)
          .toList();
      heading = group.title;
    } else if (group.kind == 'NEW') {
      items = data.products.newest.take(12).toList();
      heading = 'Mới lên kệ';
    } else {
      if (!data.products.bestsellersComplete) return const SizedBox.shrink();
      items = data.products.bestsellers.take(12).toList();
      heading = 'Bán chạy 30 ngày';
    }

    if (items.isEmpty) return const SizedBox.shrink();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 4),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  heading,
                  style: const TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                    color: Color(0xFF0F172A),
                  ),
                ),
              ),
              if (!preview)
                TextButton(
                  onPressed: () {
                    if (onViewAllGroup != null) {
                      onViewAllGroup!(group.kind);
                    } else {
                      onExploreAllProducts?.call();
                    }
                  },
                  style: TextButton.styleFrom(
                    padding: const EdgeInsets.symmetric(horizontal: 6),
                    minimumSize: Size.zero,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  ),
                  child: const Text(
                    'Xem tất cả →',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      color: AppColors.primary,
                    ),
                  ),
                ),
            ],
          ),
        ),
        if (group.kind == 'BEST_SELLING')
          const Padding(
            padding: EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: Text(
              'Theo số lượng trong đơn hoàn tất, trừ hàng trả đã xác nhận nhận.',
              style: TextStyle(fontSize: 11.5, color: Color(0xFF64748B)),
            ),
          )
        else
          const SizedBox(height: 6),
        SizedBox(
          height: 222,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16),
            itemCount: items.length,
            separatorBuilder: (_, _) => const SizedBox(width: 10),
            itemBuilder: (context, index) =>
                _buildStorefrontProductTile(context, items[index]),
          ),
        ),
        const SizedBox(height: 16),
      ],
    );
  }

  Widget _buildStorefrontProductTile(
    BuildContext context,
    Map<String, dynamic> item,
  ) {
    final pid = item['id']?.toString() ?? '';
    final title = item['title']?.toString() ?? 'Sản phẩm';
    final imgUrl = _extractImageUrl(item);
    final price = _extractPriceVnd(item);
    final sold = (item['sold_count'] as num?)?.toInt() ?? 0;

    return Container(
      width: 146,
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(4),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: preview || pid.isEmpty
            ? null
            : () {
                Navigator.push(
                  context,
                  MaterialPageRoute(
                    builder: (_) => ProductDetailPage(productId: pid),
                  ),
                );
              },
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: Container(
                width: double.infinity,
                color: const Color(0xFFF8FAFC),
                child: imgUrl != null && imgUrl.isNotEmpty
                    ? Image.network(
                        imgUrl,
                        fit: BoxFit.cover,
                        errorBuilder: (_, _, _) => const Center(
                          child: Icon(Icons.shopping_bag_outlined,
                              color: Color(0xFF94A3B8), size: 28),
                        ),
                      )
                    : const Center(
                        child: Icon(Icons.shopping_bag_outlined,
                            color: Color(0xFF94A3B8), size: 28),
                      ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      height: 1.25,
                      color: Color(0xFF0F172A),
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    price > 0 ? _formatStorefrontVnd(price) : 'Liên hệ',
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w800,
                      color: AppColors.primary,
                    ),
                  ),
                  if (sold > 0) ...[
                    const SizedBox(height: 2),
                    Text(
                      soldLabel('$sold'),
                      style: const TextStyle(
                          fontSize: 10.5, color: Color(0xFF64748B)),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  String? _extractImageUrl(Map<String, dynamic> item) {
    final images = item['images'] as List?;
    if (images != null && images.isNotEmpty) {
      final first = images.first;
      if (first is Map) {
        return (first['image_url'] ?? first['url'])?.toString();
      }
      if (first is String) return first;
    }
    return item['image_url']?.toString();
  }

  int _extractPriceVnd(Map<String, dynamic> item) {
    final direct = item['price_vnd'] ?? item['min_price_vnd'];
    if (direct is num) return direct.toInt();
    if (direct != null) {
      final parsed = int.tryParse(direct.toString());
      if (parsed != null) return parsed;
    }
    final variants = item['variants'];
    if (variants is List && variants.isNotEmpty && variants.first is Map) {
      final vPrice = (variants.first as Map)['price_vnd'];
      if (vPrice is num) return vPrice.toInt();
      if (vPrice != null) return int.tryParse(vPrice.toString()) ?? 0;
    }
    return 0;
  }
}
