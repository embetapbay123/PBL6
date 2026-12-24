import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/app_theme.dart';
import '../../chat/chat_ai_modal.dart';
import '../store_model.dart';

class StoreHeaderView extends ConsumerWidget {
  final StoreProfile profile;
  final bool isFollowing;
  final VoidCallback? onToggleFollow;

  const StoreHeaderView({
    super.key,
    required this.profile,
    this.isFollowing = false,
    this.onToggleFollow,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // Store Info Row: Avatar, Name/Details, Action Buttons
        Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            // Store Avatar
            Container(
              width: 54,
              height: 54,
              decoration: BoxDecoration(
                color: Colors.white,
                shape: BoxShape.circle,
                border: Border.all(
                  color: Colors.white.withAlpha(220),
                  width: 2,
                ),
              ),
              child: ClipOval(
                child: profile.logoUrl != null && profile.logoUrl!.isNotEmpty
                    ? Image.network(
                        profile.logoUrl!,
                        fit: BoxFit.cover,
                        errorBuilder: (context, error, stackTrace) => const Center(
                          child: Icon(
                            Icons.storefront_rounded,
                            color: Color(0xFFEE4D2D),
                            size: 30,
                          ),
                        ),
                      )
                    : const Center(
                        child: Icon(
                          Icons.storefront_rounded,
                          color: Color(0xFFEE4D2D),
                          size: 30,
                        ),
                      ),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Flexible(
                        child: Text(
                          profile.name,
                          style: const TextStyle(
                            fontWeight: FontWeight.bold,
                            fontSize: 16,
                            color: Colors.white,
                          ),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      const SizedBox(width: 4),
                      const Icon(
                        Icons.verified,
                        color: Colors.white,
                        size: 16,
                      ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Row(
                    children: [
                      const Icon(
                        Icons.star,
                        color: Color(0xFFFFD700),
                        size: 14,
                      ),
                      const SizedBox(width: 2),
                      Text(
                        profile.rating.toStringAsFixed(1),
                        style: const TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 12,
                          color: Colors.white,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 2),
                  Text(
                    '${profile.positiveFeedbackRate}% phản hồi tích cực',
                    style: TextStyle(
                      color: Colors.white.withAlpha(235),
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
            ),
            OutlinedButton.icon(
              onPressed: () => ChatAiModal.show(
                context,
                initialTab: 1,
                initialStoreId: profile.id,
                initialStoreName: profile.name,
                ref: ref,
              ),
              icon: const Icon(
                Icons.chat_bubble_outline,
                size: 16,
                color: Colors.white,
              ),
              label: const Text(
                'Chat',
                style: TextStyle(
                  fontSize: 13,
                  color: Colors.white,
                  fontWeight: FontWeight.bold,
                ),
              ),
              style: OutlinedButton.styleFrom(
                side: const BorderSide(color: Colors.white, width: 1.2),
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
                minimumSize: const Size(0, 34),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(6),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        // Stats Row on translucent dark container matching Image
        Container(
          padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 10),
          decoration: BoxDecoration(
            color: Colors.black.withAlpha(25),
            borderRadius: BorderRadius.circular(8),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceAround,
            children: [
              _buildStatItem(profile.productCount, 'Sản phẩm', isLight: true),
              _buildDivider(isLight: true),
              _buildStatItem(profile.reviewCount, 'Đánh giá', isLight: true),
              _buildDivider(isLight: true),
              _buildStatItem(profile.activeDuration, 'Hoạt động', isLight: true),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildStatItem(String val, String label, {bool isLight = false}) {
    return Column(
      children: [
        Text(
          val,
          style: TextStyle(
            fontWeight: FontWeight.bold,
            fontSize: 15,
            color: isLight ? Colors.white : AppColors.textPrimary,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          label,
          style: TextStyle(
            color: isLight ? Colors.white70 : AppColors.textSecondary,
            fontSize: 12,
          ),
        ),
      ],
    );
  }

  Widget _buildDivider({bool isLight = false}) {
    return Container(
      height: 20,
      width: 1,
      color: isLight ? Colors.white24 : Colors.grey.shade200,
    );
  }
}
