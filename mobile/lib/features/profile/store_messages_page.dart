import '../../core/app_theme.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../main.dart';
import '../chat/chat_ai_modal.dart';
import '../shared/chat_badge_button.dart';

class StoreMessagesPage extends ConsumerStatefulWidget {
  const StoreMessagesPage({super.key});

  @override
  ConsumerState<StoreMessagesPage> createState() => _StoreMessagesPageState();
}

class _StoreMessagesPageState extends ConsumerState<StoreMessagesPage> {
  late final ScrollController _navScrollCtrl;
  List<Map<String, dynamic>> _serverConversations = [];
  bool _isLoading = false;

  @override
  void initState() {
    super.initState();
    // Scroll so active tab "Tin nhắn" is centered and visible on entrance
    _navScrollCtrl = ScrollController(initialScrollOffset: 230);
    _loadConversations();
  }

  @override
  void dispose() {
    _navScrollCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadConversations() async {
    final client = ref.read(apiProvider);
    if (!client.isAuthenticated) return;
    setState(() => _isLoading = true);
    try {
      final res = await client.listOwnConversations(page: 1, size: 30);
      final raw = res['items'] as List? ?? [];
      final parsed = raw.whereType<Map>().map<Map<String, dynamic>>((m) {
        final store = m['store'] is Map ? m['store'] as Map : const {};
        final lastMsg =
            m['last_message'] is Map ? m['last_message'] as Map : const {};
        final name = (m['store_name'] ?? store['name'] ?? 'Gian hàng').toString();
        final parts = name.trim().split(RegExp(r'\s+'));
        final initials = parts.length >= 2 && parts[0].isNotEmpty && parts[1].isNotEmpty
            ? '${parts[0][0]}${parts[1][0]}'.toUpperCase()
            : (name.length >= 2
                ? name.substring(0, 2).toUpperCase()
                : (name.isNotEmpty ? name.toUpperCase() : 'GH'));
        final iso =
            (m['last_message_at'] ?? lastMsg['created_at'] ?? m['updated_at'])
                ?.toString();
        final dt = iso != null ? DateTime.tryParse(iso)?.toLocal() : null;
        final timeStr = dt != null
            ? '${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')} ${dt.day.toString().padLeft(2, '0')}-${dt.month.toString().padLeft(2, '0')}'
            : 'Vừa xong';
        final snippet = (m['last_message_preview'] ??
                m['last_message_text'] ??
                lastMsg['content'] ??
                (m['last_message'] is String ? m['last_message'] : null) ??
                'Bắt đầu trao đổi với gian hàng')
            .toString();
        return {
          'id': m['id']?.toString(),
          'store_id': (m['store_id'] ?? store['id'])?.toString(),
          'initials': initials,
          'storeName': name,
          'time': timeStr,
          'message': snippet,
        };
      }).toList();

      if (!mounted) return;
      setState(() {
        _serverConversations = parsed;
        _isLoading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _isLoading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        surfaceTintColor: Colors.transparent,
        leading: IconButton(
          icon: const Icon(
            Icons.arrow_back_ios_new,
            size: 18,
            color: Color(0xFF0F172A),
          ),
          onPressed: () => Navigator.pop(context),
        ),
        title: const Text(
          'Tin nhắn với gian hàng',
          style: TextStyle(
            fontSize: 17,
            fontWeight: FontWeight.bold,
            color: Color(0xFF0F172A),
          ),
        ),
        centerTitle: true,
        actions: [
          const ChatBadgeButton(
            tooltip: 'Trung tâm chat',
          ),
        ],
      ),
      body: SingleChildScrollView(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // 1. Horizontal Sub-Navigation Tabs matching Web Screenshot
            _buildSubNavTabs(context),

            Padding(
              padding:
                  const EdgeInsets.symmetric(horizontal: 16.0, vertical: 20.0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // 2. Header Section matching Web Screenshot
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Tin nhắn với gian hàng',
                              style: TextStyle(
                                fontSize: 24,
                                fontWeight: FontWeight.w800,
                                color: Color(0xFF0F172A),
                                letterSpacing: -0.3,
                              ),
                            ),
                            SizedBox(height: 6),
                            Text(
                              'Trao đổi về sản phẩm, đơn hàng và hỗ trợ sau mua.',
                              style: TextStyle(
                                fontSize: 13.5,
                                color: Color(0xFF64748B),
                                height: 1.4,
                              ),
                            ),
                          ],
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.all(8),
                        child: const Icon(
                          Icons.chat_bubble_outline_rounded,
                          color: Color(0xFF8C7E74),
                          size: 24,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 18),

                  // 3. Conversation Card Container matching Web Screenshot
                  _buildConversationsCard(context),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Horizontal Sub-Navigation Tabs matching Web
  Widget _buildSubNavTabs(BuildContext context) {
    final tabs = [
      {'label': 'Tổng quan', 'active': false},
      {'label': 'Thông tin cá nhân', 'active': false},
      {'label': 'Đơn hàng', 'active': false},
      {'label': 'Yêu thích', 'active': false},
      {'label': 'Đánh giá của tôi', 'active': false},
      {'label': 'Tin nhắn', 'active': true},
      {'label': 'Thông báo', 'active': false},
    ];

    return Container(
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border(
          bottom: BorderSide(color: Color(0xFFE2E8F0), width: 1.2),
        ),
      ),
      child: SingleChildScrollView(
        controller: _navScrollCtrl,
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        child: Row(
          children: tabs.map((tab) {
            final isActive = tab['active'] as bool;
            final label = tab['label'] as String;

            return Padding(
              padding: const EdgeInsets.only(right: 6),
              child: InkWell(
                borderRadius: BorderRadius.circular(8),
                onTap: () {
                  if (label == 'Tổng quan') {
                    Navigator.pop(context);
                  } else if (label == 'Thông tin cá nhân') {
                    Navigator.pushReplacementNamed(context, '/edit-profile');
                  } else if (label == 'Đơn hàng') {
                    Navigator.pushNamed(context, '/orders');
                  } else if (label == 'Yêu thích') {
                    Navigator.pushNamed(context, '/customer/favorites');
                  } else if (label == 'Đánh giá của tôi') {
                    Navigator.pushNamed(context, '/customer/reviews');
                  } else if (label == 'Thông báo') {
                    Navigator.pushNamed(context, '/notifications');
                  }
                },
                child: Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                  decoration: BoxDecoration(
                    color:
                        isActive ? const Color(0xFFFBF2ED) : Colors.transparent,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    label,
                    style: TextStyle(
                      fontSize: 13.5,
                      fontWeight: isActive ? FontWeight.w700 : FontWeight.w500,
                      color: isActive
                          ? const Color(0xFFBA3416)
                          : const Color(0xFF475569),
                    ),
                  ),
                ),
              ),
            );
          }).toList(),
        ),
      ),
    );
  }

  /// Conversations Card matching Web Screenshot
  Widget _buildConversationsCard(BuildContext context) {
    final isAuth = ref.read(apiProvider).isAuthenticated;
    final useServer = isAuth;
    final badgeCount = useServer ? _serverConversations.length : 1;

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFE2E8F0), width: 1.2),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Card Header: "Hội thoại" and Badge count
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text(
                'Hội thoại',
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.bold,
                  color: Color(0xFF0F172A),
                ),
              ),
              Row(
                children: [
                  if (_isLoading)
                    const Padding(
                      padding: EdgeInsets.only(right: 8),
                      child: SizedBox(
                        width: 14,
                        height: 14,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      ),
                    ),
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF1F5F9),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text(
                      '$badgeCount',
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.bold,
                        color: Color(0xFF64748B),
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 14),

          if (useServer) ...[
            if (_isLoading && _serverConversations.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 16),
                child: Text(
                  'Đang tải hội thoại...',
                  style: TextStyle(fontSize: 13, color: Color(0xFF64748B)),
                ),
              )
            else if (_serverConversations.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 16),
                child: Text(
                  'Bạn chưa có hội thoại nào với gian hàng.',
                  style: TextStyle(fontSize: 13, color: Color(0xFF64748B)),
                ),
              )
            else
              for (var i = 0; i < _serverConversations.length; i++) ...[
                if (i > 0) const SizedBox(height: 10),
                _buildConversationTile(
                  context,
                  conversationId: _serverConversations[i]['id']?.toString(),
                  storeId: _serverConversations[i]['store_id']?.toString(),
                  initials:
                      _serverConversations[i]['initials']?.toString() ?? 'GH',
                  storeName:
                      _serverConversations[i]['storeName']?.toString() ??
                          'Gian hàng',
                  time: _serverConversations[i]['time']?.toString() ?? '',
                  message:
                      _serverConversations[i]['message']?.toString() ?? '',
                ),
              ],
          ] else ...[
            // Conversation Item 1: An Nhiên Studio (matches Web Screenshot)
            _buildConversationTile(
              context,
              initials: 'AN',
              storeName: 'An Nhiên Studio',
              time: '01:30 03-11',
              message:
                  'Chào bạn, An Nhiên Studio đã nhận được câu hỏi của bạn.',
            ),
            const SizedBox(height: 10),

            // Conversation Item 2: Mây Xanh Living
            _buildConversationTile(
              context,
              initials: 'MX',
              storeName: 'Mây Xanh Living',
              time: 'Hôm qua',
              message: 'Ấm trà kim loại hình học đang có sẵn hàng bạn nhé!',
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildConversationTile(
    BuildContext context, {
    String? conversationId,
    String? storeId,
    required String initials,
    required String storeName,
    required String time,
    required String message,
  }) {
    return Material(
      color: const Color(0xFFFAF6F2),
      borderRadius: BorderRadius.circular(12),
      child: InkWell(
        onTap: () {
          ChatAiModal.show(
            context,
            initialTab: 1,
            initialStoreName: storeName,
            initialStoreId: storeId,
            initialConversationId: conversationId,
            ref: ref,
          ).then((_) {
            if (mounted) _loadConversations();
          });
        },
        borderRadius: BorderRadius.circular(12),
        child: Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: const Color(0xFFEFE7DE), width: 1),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Avatar Squircle
              Container(
                width: 42,
                height: 42,
                decoration: BoxDecoration(
                  color: const Color(0xFFEAE3DD),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Center(
                  child: Text(
                    initials,
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.bold,
                      color: Color(0xFF574E45),
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      storeName,
                      style: const TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.bold,
                        color: Color(0xFF0F172A),
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      time,
                      style: const TextStyle(
                        fontSize: 11.5,
                        color: Color(0xFF94A3B8),
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      message,
                      style: const TextStyle(
                        fontSize: 13,
                        color: Color(0xFF64748B),
                        height: 1.35,
                      ),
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
