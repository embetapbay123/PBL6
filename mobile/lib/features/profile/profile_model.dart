class UserProfile {
  final String userId;
  final String email;
  final String displayName;
  final String? phone;
  final String? avatarUrl;
  final List<String> roles;
  final String tier;
  final int unreadMessagesCount;
  final String? emailVerifiedAt;

  const UserProfile({
    required this.userId,
    required this.email,
    required this.displayName,
    this.phone,
    this.avatarUrl,
    this.roles = const ['CUSTOMER'],
    this.tier = 'CUSTOMER',
    this.unreadMessagesCount = 0,
    this.emailVerifiedAt,
  });

  factory UserProfile.fromJson(Map<String, dynamic> json) {
    final userId = json['user_id']?.toString() ?? json['id']?.toString() ?? '';
    final email = json['email']?.toString() ?? '';
    final displayName = json['display_name']?.toString() ??
        json['name']?.toString() ??
        json['username']?.toString() ??
        'Khách hàng';
    final phone = json['phone']?.toString() ?? json['phone_number']?.toString();
    final avatarUrl = json['avatar_url']?.toString() ?? json['image_url']?.toString();

    // Roles
    final List<String> roles;
    if (json['roles'] is List) {
      roles = (json['roles'] as List).map((e) => e.toString()).toList();
    } else {
      roles = const ['CUSTOMER'];
    }

    // Tier / Member Badge
    final tier = json['membership_tier']?.toString() ??
        json['tier']?.toString() ??
        (roles.isNotEmpty ? roles.first : 'CUSTOMER');

    // Unread messages count
    int unreadMessages = 0;
    final rawUnread = json['unread_messages_count'] ??
        json['unread_chat_count'] ??
        json['unread_count'];
    if (rawUnread is num) unreadMessages = rawUnread.toInt();
    if (rawUnread is String) unreadMessages = int.tryParse(rawUnread) ?? 0;

    return UserProfile(
      userId: userId,
      email: email,
      displayName: displayName,
      phone: phone,
      avatarUrl: avatarUrl,
      roles: roles,
      tier: tier,
      unreadMessagesCount: unreadMessages,
      emailVerifiedAt: json['email_verified_at']?.toString(),
    );
  }

  Map<String, dynamic> toMap() {
    return {
      'user_id': userId,
      'email': email,
      'display_name': displayName,
      'phone': phone,
      'avatar_url': avatarUrl,
      'roles': roles,
      'membership_tier': tier,
      'email_verified_at': emailVerifiedAt,
    };
  }
}
