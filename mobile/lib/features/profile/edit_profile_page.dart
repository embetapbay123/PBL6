import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/app_theme.dart';
import '../../main.dart';
import 'profile_provider.dart';

class EditProfilePage extends ConsumerStatefulWidget {
  const EditProfilePage({super.key, this.initialProfile});
  final Map<String, dynamic>? initialProfile;

  @override
  ConsumerState<EditProfilePage> createState() => _EditProfilePageState();
}

class _EditProfilePageState extends ConsumerState<EditProfilePage> {
  late String _displayName;
  late String _phone;
  late String _email;
  bool _busy = false;
  bool _hasChanges = false;
  bool _syncedFromProvider = false;

  @override
  void initState() {
    super.initState();
    final profile = widget.initialProfile;
    _displayName = profile?['display_name']?.toString() ??
        profile?['name']?.toString() ??
        '';
    _email = profile?['email']?.toString() ?? '';
    _phone = profile?['phone']?.toString() ??
        profile?['phone_number']?.toString() ??
        '';
  }

  String _maskPhone(String phone) {
    final cleaned = phone.trim();
    if (cleaned.isEmpty) return 'Thiết lập ngay';
    if (cleaned.length <= 2) return cleaned;
    final suffix = cleaned.substring(cleaned.length - 2);
    return '*********$suffix';
  }

  String _maskEmail(String email) {
    final trimmed = email.trim();
    if (trimmed.isEmpty) return 'Thiết lập ngay';
    final parts = trimmed.split('@');
    if (parts.length != 2 || parts[0].isEmpty || parts[1].isEmpty) {
      return trimmed;
    }
    final user = parts[0];
    final domain = parts[1];
    if (user.length <= 2) {
      final first = user[0];
      return '$first*@$domain';
    }
    final firstChar = user[0];
    final lastChar = user[user.length - 1];
    return '$firstChar***********$lastChar@$domain';
  }

  Future<void> _updateProfile({
    String? newName,
    String? newPhone,
  }) async {
    setState(() => _busy = true);
    try {
      final client = ref.read(apiProvider);
      final updatedName = (newName ?? _displayName).trim();
      final updatedPhone = (newPhone ?? _phone).trim();

      await client.updateProfile(
        displayName: updatedName.isNotEmpty ? updatedName : null,
        phone: updatedPhone.isNotEmpty ? updatedPhone : null,
      );

      if (!mounted) return;
      setState(() {
        _hasChanges = true;
        if (newName != null) _displayName = updatedName;
        if (newPhone != null) _phone = updatedPhone;
      });

      ref.invalidate(profileProvider);
      ref.invalidate(userProfileProvider);

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Cập nhật thông tin thành công!'),
          backgroundColor: Color(0xFF4B5563),
        ),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Không thể cập nhật: ${errorMessage(e)}'),
            backgroundColor: const Color(0xFF4B5563),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _showChangeNameDialog() {
    final nameCtrl = TextEditingController(text: _displayName);
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: Colors.white,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
        title: const Text(
          'Thay đổi tên hiển thị',
          style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold),
        ),
        content: TextField(
          controller: nameCtrl,
          autofocus: true,
          decoration: InputDecoration(
            labelText: 'Tên hiển thị',
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(4)),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Hủy', style: TextStyle(color: Color(0xFF64748B))),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: AppColors.primary,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
            ),
            onPressed: () {
              final newName = nameCtrl.text.trim();
              if (newName.isNotEmpty) {
                Navigator.pop(ctx);
                _updateProfile(newName: newName);
              }
            },
            child: const Text('Lưu'),
          ),
        ],
      ),
    );
  }

  void _showChangePhoneDialog() {
    final phoneCtrl = TextEditingController(text: _phone);
    String? phoneError;
    showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          backgroundColor: Colors.white,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
          title: const Text(
            'Thay đổi số điện thoại',
            style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold),
          ),
          content: TextField(
            controller: phoneCtrl,
            keyboardType: TextInputType.phone,
            autofocus: true,
            inputFormatters: [
              FilteringTextInputFormatter.digitsOnly,
              LengthLimitingTextInputFormatter(10),
            ],
            onChanged: (val) {
              if (phoneError != null) {
                setDialogState(() => phoneError = null);
              }
            },
            decoration: InputDecoration(
              labelText: 'Số điện thoại',
              hintText: 'Ví dụ: 0901234567',
              errorText: phoneError,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(4)),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Hủy', style: TextStyle(color: Color(0xFF64748B))),
            ),
            FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: AppColors.primary,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
              ),
              onPressed: () {
                final newPhone = phoneCtrl.text.trim();
                if (newPhone.isNotEmpty && !RegExp(r'^[0-9]{10}$').hasMatch(newPhone)) {
                  setDialogState(() => phoneError = 'Vui lòng nhập số điện thoại đúng định dạng');
                  return;
                }
                Navigator.pop(ctx);
                _updateProfile(newPhone: newPhone);
              },
              child: const Text('Lưu'),
            ),
          ],
        ),
      ),
    );
  }

  void _showEmailInfoDialog() {
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: Colors.white,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
        title: const Text(
          'Email đăng nhập',
          style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold),
        ),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              _email,
              style: const TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w600,
                color: Color(0xFF1F2937),
              ),
            ),
            const SizedBox(height: 8),
            const Text(
              'Email đăng nhập được sử dụng để xác thực tài khoản và nhận thông báo bảo mật. Vui lòng liên hệ hỗ trợ nếu bạn cần thay đổi email.',
              style: TextStyle(fontSize: 13, color: Color(0xFF6B7280)),
            ),
          ],
        ),
        actions: [
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: AppColors.primary,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
            ),
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Đóng'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (widget.initialProfile == null && !_syncedFromProvider) {
      final profileDataAsync = ref.watch(profileProvider);
      profileDataAsync.whenData((data) {
        _syncedFromProvider = true;
        final dName = data['display_name']?.toString() ?? data['name']?.toString();
        final eml = data['email']?.toString();
        final phn = data['phone']?.toString() ?? data['phone_number']?.toString();

        if (dName != null && dName.isNotEmpty && _displayName.isEmpty) {
          _displayName = dName;
        }
        if (eml != null && eml.isNotEmpty && _email.isEmpty) {
          _email = eml;
        }
        if (phn != null && phn.isNotEmpty && _phone.isEmpty) {
          _phone = phn;
        }
      });
    }

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) {
          Navigator.pop(context, _hasChanges);
        }
      },
      child: Scaffold(
      backgroundColor: const Color(0xFFF6F6F6),
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        centerTitle: true,
        surfaceTintColor: Colors.transparent,
        leading: IconButton(
          icon: const Icon(
            Icons.arrow_back,
            color: AppColors.primary,
            size: 24,
          ),
          onPressed: () => Navigator.pop(context, _hasChanges),
        ),
        title: const Text(
          'Thông tin cá nhân',
          style: TextStyle(
            fontSize: 18,
            fontWeight: FontWeight.bold,
            color: Color(0xFF1F2937),
          ),
        ),
      ),
      body: SingleChildScrollView(
        child: Column(
          children: [
            if (_busy)
              const LinearProgressIndicator(
                color: AppColors.primary,
                backgroundColor: Color(0xFFFFF0ED),
                minHeight: 2,
              ),
            const SizedBox(height: 6),
            // 2. Card 1: Basic Info (Tên, Tiểu sử)
            Container(
              margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(4),
              ),
              child: Column(
                children: [
                  _buildProfileRow(
                    title: 'Tên',
                    value: _displayName.isNotEmpty ? _displayName : 'Thiết lập ngay',
                    valueColor: _displayName.isNotEmpty
                        ? const Color(0xFF1F2937)
                        : const Color(0xFF9CA3AF),
                    onTap: _showChangeNameDialog,
                  ),
                ],
              ),
            ),

            // 4. Card 3: Contact Info & Linked Accounts (Số điện thoại, Email, Tài khoản liên kết)
            Container(
              margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(4),
              ),
              child: Column(
                children: [
                  _buildProfileRow(
                    title: 'Số điện thoại',
                    value: _maskPhone(_phone),
                    valueColor: const Color(0xFF1F2937),
                    onTap: _showChangePhoneDialog,
                    borderRadius: const BorderRadius.vertical(top: Radius.circular(4)),
                  ),
                  const Divider(height: 1, thickness: 0.6, color: Color(0xFFF3F4F6), indent: 16, endIndent: 16),
                  _buildProfileRow(
                    title: 'Email',
                    value: _maskEmail(_email),
                    valueColor: const Color(0xFF1F2937),
                    onTap: _showEmailInfoDialog,
                    borderRadius: const BorderRadius.vertical(bottom: Radius.circular(4)),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 32),
          ],
        ),
      ),
      ),
    );
  }

  Widget _buildProfileRow({
    required String title,
    required String value,
    bool showHelpIcon = false,
    Color? valueColor,
    required VoidCallback onTap,
    BorderRadius? borderRadius,
  }) {
    return Material(
      color: Colors.transparent,
      borderRadius: borderRadius,
      child: InkWell(
        onTap: onTap,
        borderRadius: borderRadius,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
          child: Row(
            children: [
              Text(
                title,
                style: const TextStyle(
                  fontSize: 14.5,
                  color: Color(0xFF1F2937),
                  fontWeight: FontWeight.w400,
                ),
              ),
              if (showHelpIcon) ...[
                const SizedBox(width: 4),
                const Icon(
                  Icons.help_outline,
                  size: 15,
                  color: Color(0xFF9CA3AF),
                ),
              ],
              const SizedBox(width: 12),
              Expanded(
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.end,
                  children: [
                    if (value.isNotEmpty)
                      Flexible(
                        child: Text(
                          value,
                          textAlign: TextAlign.right,
                          style: TextStyle(
                            fontSize: 14,
                            color: valueColor ?? const Color(0xFF1F2937),
                            fontWeight: FontWeight.w400,
                          ),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    const SizedBox(width: 4),
                    const Icon(
                      Icons.chevron_right,
                      size: 18,
                      color: Color(0xFF9CA3AF),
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
}
