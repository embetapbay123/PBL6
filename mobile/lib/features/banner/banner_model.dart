import 'package:flutter/material.dart';

/// Mô hình thông tin banner và danh sách sản phẩm liên quan
class BannerItem {
  final String id;
  final String subtitle;
  final String title;
  final String description;
  final String actionText;
  /// Path on the server the app talks to.
  final String imageUrl;
  final String categoryName;
  final Color backgroundColor;

  const BannerItem({
    required this.id,
    required this.subtitle,
    required this.title,
    required this.description,
    required this.actionText,
    required this.imageUrl,
    required this.categoryName,
    this.backgroundColor = const Color(0xFFF7F2EC),
  });
}

/// Kho dữ liệu banner chứa thông tin và sản phẩm của từng banner
class BannerRepository {
  static const List<BannerItem> defaultBanners = [
    BannerItem(
      id: 'fashion_simple',
      subtitle: 'TỪ NHỮNG ĐIỀU GIẢN ĐƠN',
      title: 'Chọn món bạn thích.\nThêm vui mỗi ngày.',
      description: 'Trang phục dễ mặc, góc nhà dễ thương và những món đồ dùng thật hữu ích.',
      actionText: 'Khám phá thời trang',
      imageUrl: '/catalog/rack-of-blank-tshirts.webp',
      categoryName: 'Thời trang',
      backgroundColor: Color(0xFFF7F2EC),
    ),
    BannerItem(
      id: 'home_sweet_home',
      subtitle: 'CHĂM CHÚT GÓC NHỎ',
      title: 'Nhà là nơi\nbạn muốn về.',
      description: 'Góc làm việc gọn gàng, không gian sống ấm áp và những món đồ trang trí tối giản.',
      actionText: 'Xem đồ dùng cho nhà',
      imageUrl: '/catalog/a-minimal-yet-cosy-workspace.webp',
      categoryName: 'Góc làm việc',
      backgroundColor: Color(0xFFF5EFE6),
    ),
  ];
}
