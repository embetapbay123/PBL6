import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/app_theme.dart';
import '../../main.dart';
import '../profile/profile_provider.dart';
import '../shared/chat_badge_button.dart';
import '../store/store_page.dart';
import '../store/store_provider.dart';

enum SettingsTab {
  privacy,
  security,
  merchant,
}

class CustomerSettingsPage extends ConsumerStatefulWidget {
  final SettingsTab? initialTab;

  const CustomerSettingsPage({
    super.key,
    this.initialTab,
  });

  @override
  ConsumerState<CustomerSettingsPage> createState() =>
      _CustomerSettingsPageState();
}

class _CustomerSettingsPageState extends ConsumerState<CustomerSettingsPage> {
  SettingsTab _activeTab = SettingsTab.privacy;

  // Quyền riêng tư (Consent state)
  bool _consentLoading = true;
  bool _consentBusy = false;
  bool _granted = true;
  int _consentVersion = 1;
  String? _consentError;
  bool _showTechInfo = false;

  // Lời mời Store state
  bool _invitationsLoading = false;
  List<Map<String, dynamic>> _invitations = [];
  bool _loggingOut = false;

  @override
  void initState() {
    super.initState();
    if (widget.initialTab != null) {
      _activeTab = widget.initialTab!;
    }
    _loadConsent();
    _loadInvitations();
  }

  Future<void> _loadConsent() async {
    setState(() {
      _consentLoading = true;
      _consentError = null;
    });

    try {
      final client = ref.read(apiProvider);
      final res = await client.getPersonalizationConsent();
      if (mounted) {
        setState(() {
          _granted = res['status'] == 'GRANTED';
          _consentVersion = (res['version'] as num?)?.toInt() ?? 1;
          _consentLoading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _consentError = errorMessage(e);
          _consentLoading = false;
          _granted = true;
          _consentVersion = 1;
        });
      }
    }
  }

  Future<void> _toggleConsent() async {
    if (_consentBusy) return;

    setState(() {
      _consentBusy = true;
      _consentError = null;
    });

    final targetStatus = _granted ? 'WITHDRAWN' : 'GRANTED';
    try {
      final client = ref.read(apiProvider);
      final res = await client.updatePersonalizationConsent(
        targetStatus,
        _consentVersion,
      );
      if (mounted) {
        setState(() {
          _granted = targetStatus == 'GRANTED';
          _consentVersion = (res['version'] as num?)?.toInt() ?? (_consentVersion + 1);
          _consentBusy = false;
        });
        ref.invalidate(recommendationProvider);
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _consentError = errorMessage(e);
          _consentBusy = false;
        });
        ref.invalidate(recommendationProvider);
      }
    }
  }

  Future<void> _loadInvitations() async {
    setState(() => _invitationsLoading = true);
    try {
      final client = ref.read(apiProvider);
      final res = await client.listOwnInvitations();
      if (mounted) {
        setState(() {
          _invitations = (res['items'] as List?)
                  ?.map((e) => Map<String, dynamic>.from(e as Map))
                  .toList() ??
              [];
          _invitationsLoading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _invitations = [];
          _invitationsLoading = false;
        });
      }
    }
  }

  Future<void> _acceptInvitation(String id) async {
    try {
      final client = ref.read(apiProvider);
      await client.acceptInvitation(id);
      if (!mounted) return;
      ref.invalidate(authContextProvider);
      ref.invalidate(profileProvider);
      ref.invalidate(userProfileProvider);
      if (mounted) {
        AppNoticeDialog.show(
          context,
          message: 'Đã chấp nhận lời mời tham gia gian hàng và cập nhật quyền!',
        );
        _loadInvitations();
      }
    } catch (e) {
      if (mounted) {
        AppNoticeDialog.show(
          context,
          message: 'Lỗi khi phản hồi lời mời: ${errorMessage(e)}',
        );
      }
    }
  }

  Future<void> _handleLogout() async {
    if (_loggingOut) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Đăng xuất'),
        content: const Text('Bạn có chắc chắn muốn đăng xuất khỏi tài khoản hiện tại?'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Hủy'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Colors.red),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Đăng xuất'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    setState(() => _loggingOut = true);
    try {
      await ref.read(apiProvider).logout();
      if (!mounted) return;
      Navigator.pushNamedAndRemoveUntil(context, '/login', (route) => false);
    } finally {
      if (mounted) setState(() => _loggingOut = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        surfaceTintColor: Colors.transparent,
        leading: IconButton(
          icon: const Icon(
            Icons.arrow_back,
            color: Color(0xFF1E293B),
            size: 24,
          ),
          onPressed: () => Navigator.pop(context),
        ),
        title: const Text(
          'Trung tâm Khách hàng & Cài đặt',
          style: TextStyle(
            color: Color(0xFF0F172A),
            fontSize: 17,
            fontWeight: FontWeight.w700,
          ),
        ),
        centerTitle: false,
        actions: const [
          ChatBadgeButton(
            tooltip: 'Tin nhắn',
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
        children: [
          // Tiêu đề & mô tả chuẩn Web
          const Text(
            'Trung tâm Khách hàng & Cài đặt',
            style: TextStyle(
              fontSize: 22,
              fontWeight: FontWeight.w800,
              color: Color(0xFF0F172A),
            ),
          ),
          const SizedBox(height: 6),
          const Text(
            'Quản lý quyền riêng tư, sự đồng ý và các tiện ích tài khoản.',
            style: TextStyle(
              fontSize: 14,
              color: Color(0xFF64748B),
            ),
          ),
          const SizedBox(height: 18),

          // 3 Mục điều hướng chính giống hệt trên Web: Quyền riêng tư | Bảo mật | Bán hàng
          _buildNavTabs(),
          const SizedBox(height: 18),

          // Khối nội dung chính (boot-card) tương ứng với mục đã chọn
          _buildContentCard(),
        ],
      ),
    );
  }

  /// 3 mục điều hướng chính giống Web: Quyền riêng tư, Bảo mật, Bán hàng
  Widget _buildNavTabs() {
    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      padding: const EdgeInsets.all(6),
      child: Row(
        children: [
          Expanded(
            child: _buildTabButton(
              tab: SettingsTab.privacy,
              label: 'Quyền riêng tư',
              icon: Icons.shield_outlined,
            ),
          ),
          const SizedBox(width: 4),
          Expanded(
            child: _buildTabButton(
              tab: SettingsTab.security,
              label: 'Bảo mật',
              icon: Icons.lock_outline_rounded,
            ),
          ),
          const SizedBox(width: 4),
          Expanded(
            child: _buildTabButton(
              tab: SettingsTab.merchant,
              label: 'Bán hàng',
              icon: Icons.storefront_outlined,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildTabButton({
    required SettingsTab tab,
    required String label,
    required IconData icon,
  }) {
    final isSelected = _activeTab == tab;
    return InkWell(
      onTap: () {
        setState(() {
          _activeTab = tab;
        });
      },
      borderRadius: BorderRadius.circular(8),
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 4),
        decoration: BoxDecoration(
          color: isSelected ? Colors.white : Colors.transparent,
          borderRadius: BorderRadius.circular(8),
          border: isSelected
              ? Border.all(color: const Color(0xFFE2E8F0))
              : null,
          boxShadow: isSelected
              ? const [
                  BoxShadow(
                    color: Color(0x0A000000),
                    blurRadius: 4,
                    offset: Offset(0, 1),
                  ),
                ]
              : null,
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(
              icon,
              size: 16,
              color: isSelected ? const Color(0xFFC2410C) : const Color(0xFF64748B),
            ),
            const SizedBox(width: 6),
            Flexible(
              child: Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: isSelected ? FontWeight.w700 : FontWeight.w500,
                  color: isSelected ? const Color(0xFFC2410C) : const Color(0xFF64748B),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildContentCard() {
    switch (_activeTab) {
      case SettingsTab.privacy:
        return _buildPrivacyContent();
      case SettingsTab.security:
        return _buildSecurityContent();
      case SettingsTab.merchant:
        return _buildMerchantContent();
    }
  }

  /// 1. Mục Quyền riêng tư (Gợi ý cá nhân hóa giống 100% trên Web)
  Widget _buildPrivacyContent() {
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFE2E8F0)),
        boxShadow: const [
          BoxShadow(
            color: Color(0x06000000),
            blurRadius: 6,
            offset: Offset(0, 2),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Tiêu đề & Badge Đang bật / Đang tắt
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text(
                'Gợi ý cá nhân hóa',
                style: TextStyle(
                  fontSize: 18,
                  fontWeight: FontWeight.w700,
                  color: Color(0xFF0F172A),
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: const Color(0xFFF1F5F9),
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Text(
                  _granted ? 'Đang bật' : 'Đang tắt',
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w600,
                    color: _granted ? const Color(0xFF0F172A) : const Color(0xFF64748B),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),

          // Đoạn text mô tả giống hệt web
          const Text(
            'Khi bật, hệ thống lưu lịch sử tìm kiếm và dùng các sản phẩm bạn xem, thêm vào giỏ hoặc mua để cá nhân hóa gợi ý.',
            style: TextStyle(
              fontSize: 13.5,
              color: Color(0xFF475569),
              height: 1.45,
            ),
          ),
          const SizedBox(height: 12),
          const Text(
            'Tắt cá nhân hóa sẽ xóa lịch sử dùng để gợi ý.',
            style: TextStyle(
              fontSize: 13.5,
              color: Color(0xFF475569),
              height: 1.45,
            ),
          ),
          const SizedBox(height: 18),

          // Nút bấm: "Tắt cá nhân hóa" hoặc "Cho phép cá nhân hóa"
          if (_consentLoading)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 8),
              child: SizedBox(
                width: 20,
                height: 20,
                child: CircularProgressIndicator(strokeWidth: 2, color: AppColors.primary),
              ),
            )
          else
            OutlinedButton(
              onPressed: _consentBusy ? null : _toggleConsent,
              style: OutlinedButton.styleFrom(
                side: const BorderSide(color: Color(0xFFCBD5E1), width: 1.2),
                backgroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(8),
                ),
              ),
              child: _consentBusy
                  ? const Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        ),
                        SizedBox(width: 8),
                        Text('Đang lưu...'),
                      ],
                    )
                  : Text(
                      _granted ? 'Tắt cá nhân hóa' : 'Cho phép cá nhân hóa',
                      style: const TextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w600,
                        color: Color(0xFF0F172A),
                      ),
                    ),
            ),

          if (_consentError != null) ...[
            const SizedBox(height: 12),
            Text(_consentError!, style: const TextStyle(color: Colors.red, fontSize: 13)),
          ],

          const SizedBox(height: 20),

          // Thông tin kỹ thuật (collapsible dropdown giống web)
          InkWell(
            onTap: () {
              setState(() {
                _showTechInfo = !_showTechInfo;
              });
            },
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(
                  _showTechInfo ? Icons.arrow_drop_down : Icons.arrow_right,
                  size: 20,
                  color: const Color(0xFF0F172A),
                ),
                const SizedBox(width: 4),
                const Text(
                  'Thông tin kỹ thuật',
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                    color: Color(0xFF0F172A),
                  ),
                ),
              ],
            ),
          ),
          if (_showTechInfo) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFFF8FAFC),
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: const Color(0xFFE2E8F0)),
              ),
              child: Column(
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text(
                        'Trạng thái',
                        style: TextStyle(fontSize: 13, color: Color(0xFF64748B)),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                        decoration: BoxDecoration(
                          color: const Color(0xFFE2E8F0),
                          borderRadius: BorderRadius.circular(4),
                        ),
                        child: Text(
                          _granted ? 'GRANTED' : 'WITHDRAWN',
                          style: const TextStyle(
                            fontFamily: 'monospace',
                            fontSize: 12,
                            fontWeight: FontWeight.bold,
                            color: Color(0xFF0F172A),
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text(
                        'Phiên bản',
                        style: TextStyle(fontSize: 13, color: Color(0xFF64748B)),
                      ),
                      Text(
                        '$_consentVersion',
                        style: const TextStyle(
                          fontFamily: 'monospace',
                          fontSize: 13,
                          fontWeight: FontWeight.bold,
                          color: Color(0xFF0F172A),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

  /// 2. Mục Bảo mật (Bảo mật tài khoản giống trên Web)
  Widget _buildSecurityContent() {
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFE2E8F0)),
        boxShadow: const [
          BoxShadow(
            color: Color(0x06000000),
            blurRadius: 6,
            offset: Offset(0, 2),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            'Bảo mật tài khoản',
            style: TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.w700,
              color: Color(0xFF0F172A),
            ),
          ),
          const SizedBox(height: 8),
          const Text(
            'Quản lý mật khẩu truy cập và bảo vệ an toàn cho tài khoản.',
            style: TextStyle(
              fontSize: 13.5,
              color: Color(0xFF64748B),
            ),
          ),
          const SizedBox(height: 18),
          Wrap(
            spacing: 12,
            runSpacing: 10,
            children: [
              OutlinedButton(
                onPressed: () => Navigator.pushNamed(context, '/change-password'),
                style: OutlinedButton.styleFrom(
                  side: const BorderSide(color: Color(0xFFCBD5E1), width: 1.2),
                  backgroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(8),
                  ),
                ),
                child: const Text(
                  'Đổi mật khẩu',
                  style: TextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w600,
                    color: Color(0xFF0F172A),
                  ),
                ),
              ),
              if (ref.read(apiProvider).isAuthenticated)
                OutlinedButton.icon(
                  onPressed: _loggingOut ? null : _handleLogout,
                  icon: const Icon(Icons.logout_rounded, size: 17, color: Color(0xFFB91C1C)),
                  label: Text(
                    _loggingOut ? 'Đang đăng xuất...' : 'Đăng xuất',
                    style: const TextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w600,
                      color: Color(0xFFB91C1C),
                    ),
                  ),
                  style: OutlinedButton.styleFrom(
                    side: const BorderSide(color: Color(0xFFFECACA), width: 1.2),
                    backgroundColor: const Color(0xFFFEF2F2),
                    padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(8),
                    ),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }

  /// 3. Mục Bán hàng (Bắt đầu bán hàng: Hồ sơ mở Store, Lời mời Store giống Web)
  Widget _buildMerchantContent() {
    final authContext = ref.watch(authContextProvider).valueOrNull;
    final membership = authContext?['store_membership'];
    final activeStoreId =
        membership is Map ? membership['store_id']?.toString() : null;
    final activeStoreName =
        membership is Map ? membership['store_name']?.toString() : null;
    final roles =
        (authContext?['roles'] as List?)?.map((e) => e.toString()).toList() ??
            const <String>[];
    final isStoreOwner = roles.contains('STORE_OWNER') ||
        (membership is Map &&
            membership['role']?.toString().toUpperCase() == 'OWNER');

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _buildStorefrontCmsShortcutCard(
          isStoreOwner: isStoreOwner,
          activeStoreId: activeStoreId,
          activeStoreName: activeStoreName,
        ),
        const SizedBox(height: 12),
        _buildLegacyMerchantCard(),
      ],
    );
  }

  Widget _buildStorefrontCmsShortcutCard({
    required bool isStoreOwner,
    String? activeStoreId,
    String? activeStoreName,
  }) {
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFE2E8F0)),
        boxShadow: const [
          BoxShadow(
            color: Color(0x06000000),
            blurRadius: 6,
            offset: Offset(0, 2),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(
                Icons.storefront_rounded,
                color: AppColors.primary,
                size: 20,
              ),
              const SizedBox(width: 8),
              const Expanded(
                child: Text(
                  'Trang gian hàng (CMS)',
                  style: TextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.w700,
                    color: Color(0xFF0F172A),
                  ),
                ),
              ),
              if (isStoreOwner)
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: const Color(0xFFDCFCE7),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: const Text(
                    'Chủ gian hàng',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFF166534),
                    ),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            isStoreOwner
                ? 'Tùy chỉnh banner, chiến dịch voucher và tối đa 4 nhóm sản phẩm nổi bật hiển thị trên trang gian hàng công khai.'
                : 'Dành cho chủ gian hàng (STORE_OWNER) để thiết kế banner, chiến dịch và nhóm sản phẩm công khai.',
            style: const TextStyle(
              fontSize: 13,
              color: Color(0xFF64748B),
              height: 1.45,
            ),
          ),
          const SizedBox(height: 14),
          Wrap(
            spacing: 10,
            runSpacing: 8,
            children: [
              ElevatedButton.icon(
                onPressed: () =>
                    Navigator.pushNamed(context, '/seller/storefront'),
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  foregroundColor: Colors.white,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(8),
                  ),
                ),
                icon: const Icon(Icons.edit_note_rounded, size: 18),
                label: const Text('Quản lý Trang gian hàng (CMS)'),
              ),
              if (activeStoreId != null && activeStoreId.isNotEmpty)
                OutlinedButton.icon(
                  onPressed: () => Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (_) => StorePage(
                        shopId: activeStoreId,
                        shopName: activeStoreName,
                      ),
                    ),
                  ),
                  style: OutlinedButton.styleFrom(
                    side: const BorderSide(
                      color: Color(0xFFCBD5E1),
                      width: 1.2,
                    ),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(8),
                    ),
                  ),
                  icon: const Icon(Icons.open_in_new_rounded, size: 16),
                  label: const Text('Xem trang công khai'),
                ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildLegacyMerchantCard() {
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFE2E8F0)),
        boxShadow: const [
          BoxShadow(
            color: Color(0x06000000),
            blurRadius: 6,
            offset: Offset(0, 2),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            'Bắt đầu bán hàng',
            style: TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.w700,
              color: Color(0xFF0F172A),
            ),
          ),
          const SizedBox(height: 8),
          const Text(
            'Theo dõi hồ sơ mở Store hoặc nhận lời mời làm nhân viên từ chủ cửa hàng.',
            style: TextStyle(
              fontSize: 13.5,
              color: Color(0xFF64748B),
              height: 1.45,
            ),
          ),
          const SizedBox(height: 18),
          Wrap(
            spacing: 12,
            runSpacing: 10,
            children: [
              OutlinedButton(
                onPressed: () =>
                    Navigator.pushNamed(context, '/customer/store-application'),
                style: OutlinedButton.styleFrom(
                  side: const BorderSide(color: Color(0xFFCBD5E1), width: 1.2),
                  backgroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(8),
                  ),
                ),
                child: const Text(
                  'Hồ sơ mở Store',
                  style: TextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w600,
                    color: Color(0xFF0F172A),
                  ),
                ),
              ),
              OutlinedButton(
                onPressed: () => _showInvitationsDialog(),
                style: OutlinedButton.styleFrom(
                  side: const BorderSide(color: Color(0xFFCBD5E1), width: 1.2),
                  backgroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(8),
                  ),
                ),
                child: const Text(
                  'Xem lời mời Store',
                  style: TextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w600,
                    color: Color(0xFF0F172A),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  void _showInvitationsDialog() {
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Lời mời tham gia Store'),
        content: SizedBox(
          width: double.maxFinite,
          child: _invitationsLoading
              ? const Center(child: CircularProgressIndicator())
              : _invitations.isEmpty
                  ? const Padding(
                      padding: EdgeInsets.symmetric(vertical: 20),
                      child: Text(
                        'Không có lời mời nào từ các chủ gian hàng.',
                        textAlign: TextAlign.center,
                        style: TextStyle(color: Color(0xFF64748B)),
                      ),
                    )
                  : ListView.separated(
                      shrinkWrap: true,
                      itemCount: _invitations.length,
                      separatorBuilder: (_, __) => const Divider(),
                      itemBuilder: (_, idx) {
                        final inv = _invitations[idx];
                        final id = inv['id']?.toString() ?? '';
                        final storeName = inv['store_name']?.toString() ?? 'Gian hàng';
                        final status = inv['status']?.toString().toUpperCase() ?? 'PENDING';
                        final perms = (inv['permissions'] as List?)?.join(', ') ?? '';
                        final role = inv['role']?.toString() ?? 'STAFF';

                        return ListTile(
                          contentPadding: EdgeInsets.zero,
                          title: Text(storeName, style: const TextStyle(fontWeight: FontWeight.bold)),
                          subtitle: Text(
                            perms.isNotEmpty
                                ? 'Trạng thái: $status • Quyền: $perms'
                                : 'Vai trò: $role • Trạng thái: $status',
                          ),
                          trailing: status == 'PENDING' && id.isNotEmpty
                              ? FilledButton(
                                  onPressed: () {
                                    Navigator.pop(ctx);
                                    _acceptInvitation(id);
                                  },
                                  style: FilledButton.styleFrom(backgroundColor: AppColors.primary),
                                  child: const Text('Chấp nhận'),
                                )
                              : Text(
                                  status,
                                  style: const TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w600,
                                    color: Color(0xFF64748B),
                                  ),
                                ),
                        );
                      },
                    ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Đóng'),
          ),
        ],
      ),
    );
  }
}
