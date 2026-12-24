import 'dart:async';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import '../../core/api_client.dart';
import '../../core/chat_media_utils.dart';
import '../../main.dart';
import '../catalog/product_detail_page.dart';
import 'chat_media_widgets.dart';

/// Full screen Chat Center Page for route `/chat`
class ChatCenterPage extends StatelessWidget {
  const ChatCenterPage({
    super.key,
    this.initialPrompt,
    this.productContext,
    this.initialTab = 0,
    this.initialStoreName,
    this.initialStoreId,
    this.initialConversationId,
    this.initialOrderId,
  });

  final String? initialPrompt;
  final Map<String, dynamic>? productContext;
  final int initialTab;
  final String? initialStoreName;
  final String? initialStoreId;
  final String? initialConversationId;
  final String? initialOrderId;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF6F6F6),
      body: SafeArea(
        child: ChatCenterView(
          isPage: true,
          initialPrompt: initialPrompt,
          productContext: productContext,
          initialTab: initialTab,
          initialStoreName: initialStoreName,
          initialStoreId: initialStoreId,
          initialConversationId: initialConversationId,
          initialOrderId: initialOrderId,
          onClose: () => Navigator.of(context).pop(),
        ),
      ),
    );
  }
}

/// Modal Bottom Sheet wrapper for Chat Center
class ChatAiModal extends StatelessWidget {
  const ChatAiModal({
    super.key,
    this.initialPrompt,
    this.productContext,
    this.initialTab = 0,
    this.initialStoreName,
    this.initialStoreId,
    this.initialConversationId,
    this.initialOrderId,
  });

  final String? initialPrompt;
  final Map<String, dynamic>? productContext;
  final int initialTab;
  final String? initialStoreName;
  final String? initialStoreId;
  final String? initialConversationId;
  final String? initialOrderId;

  static Future<void> show(
    BuildContext context, {
    String? initialPrompt,
    Map<String, dynamic>? productContext,
    int initialTab = 0,
    String? initialStoreName,
    String? initialStoreId,
    String? initialConversationId,
    String? initialOrderId,
    WidgetRef? ref,
  }) async {
    // If ref is provided or can be looked up, check auth state
    if (ref != null) {
      final isAuth = ref.read(apiProvider).isAuthenticated;
      final profileAsync = ref.read(profileProvider);
      final isUnauth = profileAsync.hasError &&
          errorMessage(profileAsync.error!).toLowerCase().contains('đăng nhập');
      if (!isAuth || isUnauth) {
        Navigator.pushNamed(context, '/login');
        return;
      }
    }

    return showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => ChatAiModal(
        initialPrompt: initialPrompt,
        productContext: productContext,
        initialTab: initialTab,
        initialStoreName: initialStoreName,
        initialStoreId: initialStoreId,
        initialConversationId: initialConversationId,
        initialOrderId: initialOrderId,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      height: MediaQuery.of(context).size.height * 0.92,
      decoration: const BoxDecoration(
        color: Color(0xFFF6F6F6),
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      clipBehavior: Clip.antiAlias,
      child: ChatCenterView(
        isPage: false,
        initialPrompt: initialPrompt,
        productContext: productContext,
        initialTab: initialTab,
        initialStoreName: initialStoreName,
        initialStoreId: initialStoreId,
        initialConversationId: initialConversationId,
        initialOrderId: initialOrderId,
        onClose: () => Navigator.of(context).pop(),
      ),
    );
  }
}

/// Core Chat Center View matching the PBL6 Web Marketplace design
class ChatCenterView extends ConsumerStatefulWidget {
  const ChatCenterView({
    super.key,
    required this.isPage,
    required this.onClose,
    this.initialPrompt,
    this.productContext,
    this.initialTab = 0,
    this.initialStoreName,
    this.initialStoreId,
    this.initialConversationId,
    this.initialOrderId,
  });

  final bool isPage;
  final VoidCallback onClose;
  final String? initialPrompt;
  final Map<String, dynamic>? productContext;
  final int initialTab;
  final String? initialStoreName;
  final String? initialStoreId;
  final String? initialConversationId;
  final String? initialOrderId;

  @override
  ConsumerState<ChatCenterView> createState() => _ChatCenterViewState();
}

class ChatHistoryItem {
  final String id;
  final String title;
  final DateTime createdAt;
  final List<Map<String, dynamic>> messages;

  ChatHistoryItem({
    required this.id,
    required this.title,
    required this.createdAt,
    this.messages = const [],
  });

  String get shortId {
    final clean = id.replaceAll('-', '').toUpperCase();
    if (clean.length >= 4) {
      return '#${clean.substring(clean.length - 4)}';
    }
    return '#${clean.padLeft(4, '0')}';
  }

  String get formattedTime {
    final hh = createdAt.hour.toString().padLeft(2, '0');
    final mm = createdAt.minute.toString().padLeft(2, '0');
    final dd = createdAt.day.toString().padLeft(2, '0');
    final month = createdAt.month.toString().padLeft(2, '0');
    return '$hh:$mm $dd-$month · $shortId';
  }
}

class StoreConversationItem {
  final String id;
  final String? storeId;
  final String name;
  final String initials;
  final String category;
  final String rating;
  final String shipping;
  final String lastMessage;
  final String time;
  final String status;
  final String? orderId;
  final bool isServerConversation;

  const StoreConversationItem({
    required this.id,
    this.storeId,
    required this.name,
    required this.initials,
    required this.category,
    required this.rating,
    required this.shipping,
    required this.lastMessage,
    required this.time,
    this.status = 'Đang trực tuyến',
    this.orderId,
    this.isServerConversation = false,
  });
}

class _ChatCenterViewState extends ConsumerState<ChatCenterView> {
  final TextEditingController _controller = TextEditingController();
  final ScrollController _scrollController = ScrollController();
  final FocusNode _inputFocusNode = FocusNode();
  final TextEditingController _demoPasswordController = TextEditingController();
  final List<Map<String, dynamic>> _messages = [];
  final List<Map<String, dynamic>> _storeMessages = [];

  bool _isTyping = false;
  bool _disposed = false;
  String? _sessionId;
  String? _chatKey;
  int _activeTab = 0; // 0: Trợ lý AI, 1: Gian hàng
  bool _showHistory = false;
  bool _isInputHovered = false;

  List<ChatHistoryItem> _historySessions = [];
  bool _isLoadingHistory = false;
  final TextEditingController _historySearchController = TextEditingController();
  int _historyPage = 1;
  static const int _historyPageSize = 5;

  // Draft attachments per scope (matching Web's separate AI vs Store upload state)
  final List<ChatDraftAttachment> _aiDrafts = [];
  final List<ChatDraftAttachment> _storeDrafts = [];

  // AI Media capabilities & turn polling state
  bool _aiMediaEnabled = true;
  int _aiMediaRemaining = 10;
  int _aiMediaLimit = 10;
  bool _aiDemoPasswordRequired = false;
  bool _aiMediaConsent = false;
  bool _isPollingAiTurn = false;
  String? _pendingAiTurnClientMessageId;
  String? _aiMediaError;

  // Store conversations & active conversation state
  List<StoreConversationItem> _serverStoreConversations = [];
  bool _hasLoadedServerConversations = false;
  bool _isLoadingStoreConversations = false;
  bool _isLoadingStoreMessages = false;
  String? _activeStoreId;
  String? _activeConversationId;
  String? _activeOrderId;

  // Store conversations list matching Image 1
  final List<StoreConversationItem> _storeConversations = const [
    StoreConversationItem(
      id: 'store-an-nhien',
      name: 'An Nhiên Studio',
      initials: 'AN',
      category: 'Gốm sứ & Thủ công',
      rating: '5.0 ★',
      shipping: 'Đồng giá 25.000 đ',
      lastMessage: 'Dạ bên em có thể giải đáp thông tin sản phẩm và chính sách bảo hành bạn nhé.',
      time: '01:30 03-11',
    ),
    StoreConversationItem(
      id: 'store-may-xanh',
      name: 'Mây Xanh Living',
      initials: 'MX',
      category: 'Nhà cửa & Đời sống',
      rating: '4.9 ★',
      shipping: 'Đồng giá 30.000 đ',
      lastMessage: 'Dạ bên em còn sẵn mẫu này đủ các màu ạ!',
      time: '14:20 02-11',
    ),
    StoreConversationItem(
      id: 'store-techzone',
      name: 'TechZone Store',
      initials: 'TZ',
      category: 'Thiết bị & Phụ kiện',
      rating: '4.8 ★',
      shipping: 'Miễn phí từ 500k',
      lastMessage: 'Sản phẩm được bảo hành chính hãng 12 tháng bạn nhé.',
      time: '09:15 01-11',
    ),
    StoreConversationItem(
      id: 'store-everyday',
      name: 'Everyday Living',
      initials: 'EL',
      category: 'Gia dụng gia đình',
      rating: '4.9 ★',
      shipping: 'Đồng giá 30.000 đ',
      lastMessage: 'Cảm ơn bạn đã nhắn tin cho gian hàng!',
      time: '18:45 30-10',
    ),
  ];

  // Selected store for Store Chat tab
  String? _selectedStoreName;

  List<ChatDraftAttachment> get _activeDrafts =>
      _activeTab == 0 ? _aiDrafts : _storeDrafts;

  List<StoreConversationItem> get _displayedStoreConversations {
    final isAuth = ref.read(apiProvider).isAuthenticated;
    if (isAuth && (_hasLoadedServerConversations || _isLoadingStoreConversations)) {
      return _serverStoreConversations;
    }
    return _storeConversations;
  }

  @override
  void initState() {
    super.initState();
    _activeTab = widget.initialTab;
    _selectedStoreName = widget.initialStoreName;
    _activeStoreId = widget.initialStoreId;
    _activeConversationId = widget.initialConversationId;
    _activeOrderId = widget.initialOrderId;

    if (_selectedStoreName != null &&
        _activeConversationId == null &&
        _activeStoreId == null) {
      _storeMessages.add({
        'isUser': false,
        'senderName': _selectedStoreName,
        'text':
            'Chào bạn, ${_selectedStoreName!} rất vui được hỗ trợ bạn. Bạn đang quan tâm đến sản phẩm nào của shop?',
      });
    }

    _historySessions = _getSampleHistory();
    _loadHistory();
    _loadAiMediaCapabilities();
    _initStoreConversationsIfNeeded();

    _historySearchController.addListener(() {
      if (mounted) setState(() {});
    });

    _controller.addListener(() {
      if (mounted) setState(() {});
    });

    _demoPasswordController.addListener(() {
      if (mounted) setState(() {});
    });

    _inputFocusNode.addListener(() {
      if (mounted) setState(() {});
    });

    if (widget.initialPrompt != null && widget.initialPrompt!.isNotEmpty) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        _handleSend(widget.initialPrompt!);
      });
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _controller.dispose();
    _historySearchController.dispose();
    _scrollController.dispose();
    _inputFocusNode.dispose();
    _demoPasswordController.dispose();
    super.dispose();
  }

  List<ChatHistoryItem> _getSampleHistory() {
    final now = DateTime.now();
    return [
      ChatHistoryItem(
        id: 'sess-e35f',
        title: 'Tư vấn mua sắm',
        createdAt: DateTime(now.year, 11, 4, 8, 9),
        messages: [
          {'isUser': true, 'text': 'Tư vấn giúp tôi điện thoại chụp ảnh đẹp dưới 15 triệu'},
          {'isUser': false, 'text': 'Dưới 15 triệu, bạn có thể tham khảo một số dòng máy chụp ảnh sắc nét, màu sắc tự nhiên và pin trâu.'},
        ],
      ),
      ChatHistoryItem(
        id: 'sess-cf8b',
        title: 'Tư vấn mua sắm',
        createdAt: DateTime(now.year, 11, 3, 9, 29),
        messages: [
          {'isUser': true, 'text': 'Tìm quà tặng sinh nhật cho bạn nữ phong cách thanh lịch'},
          {'isUser': false, 'text': 'Gợi ý quà tặng thanh lịch: túi xách mini nữ, nước hoa hương hoa cỏ nhẹ nhàng, hoặc set phụ kiện bạc.'},
        ],
      ),
      ChatHistoryItem(
        id: 'sess-db11',
        title: 'Tư vấn mua sắm',
        createdAt: DateTime(now.year, 11, 3, 9, 13),
        messages: [
          {'isUser': true, 'text': 'Bàn phím cơ văn phòng gõ êm không gây ồn'},
          {'isUser': false, 'text': 'Bạn nên chọn switch Red hoặc Silent Switch, có lót foam tiêu âm để gõ êm ái trong văn phòng.'},
        ],
      ),
      ChatHistoryItem(
        id: 'sess-f459',
        title: 'Tư vấn mua sắm',
        createdAt: DateTime(now.year, 11, 3, 8, 9),
        messages: [
          {'isUser': true, 'text': 'Tai nghe chống ồn bluetooth pin lâu'},
          {'isUser': false, 'text': 'Dưới đây là một số mẫu tai nghe chống ồn chủ động (ANC) với thời lượng pin trên 30 giờ rất được ưa chuộng.'},
        ],
      ),
      ChatHistoryItem(
        id: 'sess-3e0b',
        title: 'Tư vấn mua sắm',
        createdAt: DateTime(now.year, 11, 3, 7, 55),
        messages: [
          {'isUser': true, 'text': 'Áo sơ mi nam đi làm chất liệu cotton thoáng mát'},
          {'isUser': false, 'text': 'Gợi ý các mẫu sơ mi cotton 100% hoặc sợi tre thoáng mát, chống nhăn tốt cho dân công sở.'},
        ],
      ),
      ChatHistoryItem(
        id: 'sess-6d7e',
        title: 'Tư vấn mua sắm',
        createdAt: DateTime(now.year, 11, 3, 7, 32),
        messages: [
          {'isUser': true, 'text': 'Giày sneaker trắng đi học phối đồ đẹp'},
          {'isUser': false, 'text': 'Sneaker trắng dáng classic đơn giản là lựa chọn tuyệt vời, dễ phối với nhiều phong cách trang phục.'},
        ],
      ),
      ChatHistoryItem(
        id: 'sess-65d0',
        title: 'Tư vấn mua sắm',
        createdAt: DateTime(now.year, 11, 3, 2, 42),
        messages: [
          {'isUser': true, 'text': 'Nồi chiên không dầu dung tích lớn cho gia đình 4-6 người'},
          {'isUser': false, 'text': 'Dung tích 5L - 7L với khay nướng chống dính và cửa kính quan sát là gợi ý lý tưởng cho gia đình.'},
        ],
      ),
      ChatHistoryItem(
        id: 'sess-8f77',
        title: 'Tư vấn mua sắm',
        createdAt: DateTime(now.year, 11, 3, 2, 38),
        messages: [
          {'isUser': true, 'text': 'Đèn học để bàn bảo vệ thị lực chống cận'},
          {'isUser': false, 'text': 'Nên chọn đèn LED có chỉ số hoàn màu CRI > 90, ánh sáng liên tục không nhấp nháy và điều chỉnh được độ sáng.'},
        ],
      ),
      ...List.generate(11, (i) {
        final code = (0x9000 + i * 137).toRadixString(16).toUpperCase();
        return ChatHistoryItem(
          id: 'sess-$code',
          title: 'Tư vấn mua sắm',
          createdAt: DateTime(now.year, 11, 2, 20 - i, 15 + (i * 3) % 45),
          messages: [
            {'isUser': true, 'text': 'Gợi ý sản phẩm phù hợp ngân sách'},
            {'isUser': false, 'text': 'Dưới đây là một số sản phẩm đang có ưu đãi tốt trong gian hàng:'},
          ],
        );
      }),
    ];
  }

  Future<void> _loadHistory() async {
    setState(() => _isLoadingHistory = true);
    try {
      final client = ref.read(apiProvider);
      final res = await client.listOwnChatSessions(page: 1, size: 20);
      final rawItems = res['items'] as List?;
      if (rawItems != null && rawItems.isNotEmpty) {
        final loaded = <ChatHistoryItem>[];
        for (final raw in rawItems) {
          if (raw is Map) {
            final id = raw['id']?.toString() ?? 'sess-0000';
            final createdAtStr = raw['created_at']?.toString();
            final createdAt = createdAtStr != null
                ? DateTime.tryParse(createdAtStr) ?? DateTime.now()
                : DateTime.now();
            final msgs = (raw['messages']?['items'] as List?) ?? [];
            final firstUserMsg = msgs.firstWhere(
              (m) => m is Map && m['role'] == 'USER',
              orElse: () => null,
            );
            final title = firstUserMsg is Map
                ? (firstUserMsg['content']?.toString() ?? 'Tư vấn mua sắm')
                : 'Tư vấn mua sắm';
            loaded.add(ChatHistoryItem(
              id: id,
              title: title.length > 30 ? '${title.substring(0, 30)}...' : title,
              createdAt: createdAt,
              messages: msgs.map<Map<String, dynamic>>((m) {
                final rawCards = (m['product_cards'] as List?) ?? [];
                return {
                  'isUser': m['role'] == 'USER',
                  'text': m['content']?.toString() ?? '',
                  if (m['attachments'] is List &&
                      (m['attachments'] as List).isNotEmpty)
                    'attachments': List<Map<String, dynamic>>.from(
                      (m['attachments'] as List).whereType<Map>().map(
                            (e) => Map<String, dynamic>.from(e),
                          ),
                    ),
                  if (m['media_analysis'] != null)
                    'media_analysis': m['media_analysis'].toString(),
                  if (rawCards.isNotEmpty)
                    'suggestions': rawCards.whereType<Map>().map((c) {
                      final pid = (c['product_id'] ?? c['id'])?.toString();
                      final price =
                          c['current_price_vnd'] ?? c['min_price_vnd'] ?? c['price'];
                      return <String, dynamic>{
                        'id': pid,
                        'title': c['title']?.toString() ?? 'Sản phẩm gợi ý',
                        'price': _formatVnd(price),
                        'image_url': c['image_url']?.toString(),
                      };
                    }).toList(),
                  if (rawCards.isNotEmpty) '_rawCards': rawCards,
                  'sessionId': id,
                };
              }).toList(),
            ));
          }
        }
        if (loaded.isNotEmpty) {
          if (mounted) {
            setState(() {
              _historySessions = loaded;
              _isLoadingHistory = false;
            });
            return;
          }
        }
      }
    } catch (_) {
      // Fallback
    }

    if (mounted) {
      if (_historySessions.isEmpty) {
        _historySessions = _getSampleHistory();
      }
      setState(() => _isLoadingHistory = false);
    }
  }

  void _saveCurrentSessionToHistory() {
    if (_messages.isEmpty) return;
    final sessId = _sessionId ??
        'sess-${DateTime.now().millisecondsSinceEpoch.toRadixString(16).substring(4)}';
    final firstUserMsg = _messages.firstWhere(
      (m) => m['isUser'] == true,
      orElse: () => _messages.first,
    );
    final title = firstUserMsg['text']?.toString() ?? 'Tư vấn mua sắm';
    final item = ChatHistoryItem(
      id: sessId,
      title: title.length > 30 ? '${title.substring(0, 30)}...' : title,
      createdAt: DateTime.now(),
      messages: List<Map<String, dynamic>>.from(_messages),
    );
    _historySessions.removeWhere((s) => s.id == sessId);
    _historySessions.insert(0, item);
  }

  void _startNewSession() {
    _saveCurrentSessionToHistory();
    setState(() {
      _sessionId = null;
      _chatKey = null;
      _messages.clear();
      _controller.clear();
      _aiDrafts.clear();
      _aiMediaConsent = false;
      _demoPasswordController.clear();
      _pendingAiTurnClientMessageId = null;
      _isPollingAiTurn = false;
      _aiMediaError = null;
      _showHistory = false;
      _activeTab = 0;
    });
  }

  Future<void> _deleteSingleSession(ChatHistoryItem session) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text(
          'Xóa phiên trò chuyện?',
          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
        ),
        content: const Text(
          'Xóa cuộc trò chuyện này? Không thể khôi phục.',
          style: TextStyle(fontSize: 13.5, color: Color(0xFF475569)),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Hủy', style: TextStyle(color: Color(0xFF64748B))),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: const Color(0xFFDC2626)),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Xóa'),
          ),
        ],
      ),
    );

    if (confirmed != true || !mounted) return;

    try {
      final client = ref.read(apiProvider);
      await client.deleteOwnChatSession(session.id);
    } catch (_) {
      // Ignored for offline/sample fallback
    }

    if (!mounted) return;
    setState(() {
      _historySessions.removeWhere((s) => s.id == session.id);
      if (_sessionId == session.id) {
        _sessionId = null;
        _chatKey = null;
        _messages.clear();
      }
    });

    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text('Đã xóa phiên trò chuyện.'),
        duration: Duration(seconds: 2),
      ),
    );
  }

  Future<void> _clearAllSessions() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text(
          'Xóa toàn bộ lịch sử?',
          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
        ),
        content: const Text(
          'Xóa toàn bộ lịch sử AI của tài khoản? Không thể khôi phục.',
          style: TextStyle(fontSize: 13.5, color: Color(0xFF475569)),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Hủy', style: TextStyle(color: Color(0xFF64748B))),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: const Color(0xFFDC2626)),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Xóa tất cả'),
          ),
        ],
      ),
    );

    if (confirmed != true || !mounted) return;

    try {
      final client = ref.read(apiProvider);
      await client.deleteOwnChatHistory();
    } catch (_) {
      // Ignored for offline/sample fallback
    }

    if (!mounted) return;
    setState(() {
      _historySessions.clear();
      _sessionId = null;
      _chatKey = null;
      _messages.clear();
      _historyPage = 1;
    });

    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text('Đã xóa toàn bộ lịch sử trò chuyện AI.'),
        duration: Duration(seconds: 2),
      ),
    );
  }

  Future<void> _openHistorySession(ChatHistoryItem item) async {
    _saveCurrentSessionToHistory();
    setState(() {
      _sessionId = item.id;
      _aiDrafts.clear();
      _aiMediaConsent = false;
      _aiMediaError = null;
      _messages.clear();
      if (item.messages.isNotEmpty) {
        _messages.addAll(item.messages.map((m) => Map<String, dynamic>.from(m)));
      } else {
        _messages.add({
          'isUser': true,
          'text': item.title,
        });
        _messages.add({
          'isUser': false,
          'text':
              'Chào bạn! Dưới đây là thông tin tư vấn trong phiên chat ${item.shortId}. Bạn muốn tìm hiểu thêm về sản phẩm nào?',
        });
      }
      _showHistory = false;
    });
    _scrollToBottom();

    // Hydrate product cards in reopened history session with a single batched call per message
    final client = ref.read(apiProvider);
    for (var i = 0; i < _messages.length; i++) {
      final rawCards = _messages[i]['_rawCards'];
      if (rawCards is List && rawCards.isNotEmpty) {
        final resolved = await _resolveProductSuggestions(client, rawCards);
        if (!mounted || _sessionId != item.id) return;
        setState(() {
          _messages[i]['suggestions'] = resolved;
          _messages[i].remove('_rawCards');
        });
      }
    }
  }

  void _selectPrompt(String promptText) {
    _controller.text = promptText;
    _controller.selection = TextSelection.fromPosition(
      TextPosition(offset: _controller.text.length),
    );
    _inputFocusNode.requestFocus();
    setState(() {});
  }

  Future<void> _ensureSession([String? firstMessage]) async {
    if (_sessionId != null) return;
    try {
      final client = ref.read(apiProvider);
      final res = await client.createChatSession(firstMessage: firstMessage);
      _sessionId = res['id']?.toString();
      _chatKey = res['anonymous_key']?.toString();
    } catch (_) {
      // Ignored: network failure will be handled gracefully during send
    }
  }

  String _formatVnd(dynamic value) {
    if (value == null) return '';
    final numVal = int.tryParse(value.toString());
    if (numVal == null) return '$value đ';
    final formatted = numVal.toString().replaceAllMapped(
          RegExp(r'(\d{1,3})(?=(\d{3})+(?!\d))'),
          (Match m) => '${m[1]}.',
        );
    return '$formatted đ';
  }

  String _initialsFromName(String name) {
    final parts = name.trim().split(RegExp(r'\s+'));
    if (parts.isEmpty || parts.first.isEmpty) return 'GH';
    if (parts.length == 1) {
      return parts.first.substring(0, parts.first.length >= 2 ? 2 : 1).toUpperCase();
    }
    return '${parts.first[0]}${parts[1][0]}'.toUpperCase();
  }

  String _formatConversationTime(String? iso) {
    if (iso == null || iso.isEmpty) return 'Vừa xong';
    final dt = DateTime.tryParse(iso)?.toLocal();
    if (dt == null) return iso;
    final hh = dt.hour.toString().padLeft(2, '0');
    final mm = dt.minute.toString().padLeft(2, '0');
    final dd = dt.day.toString().padLeft(2, '0');
    final mo = dt.month.toString().padLeft(2, '0');
    return '$hh:$mm $dd-$mo';
  }

  Future<void> _loadAiMediaCapabilities() async {
    final client = ref.read(apiProvider);
    if (!client.isAuthenticated) return;
    try {
      final cap = await client.getChatMediaCapabilities(ChatMediaScope.ai);
      if (!mounted) return;
      final remaining = cap['remaining'];
      final limit = cap['limit'];
      final enabled = cap['enabled'];
      final demoPwdReq = cap['demo_password_required'];
      final pending = cap['pending_turn'];

      setState(() {
        if (enabled is bool) _aiMediaEnabled = enabled;
        if (remaining is int) {
          _aiMediaRemaining = remaining;
        } else if (remaining != null) {
          _aiMediaRemaining = int.tryParse(remaining.toString()) ?? _aiMediaRemaining;
        }
        if (limit is int) {
          _aiMediaLimit = limit;
        } else if (limit != null) {
          _aiMediaLimit = int.tryParse(limit.toString()) ?? _aiMediaLimit;
        }
        if (demoPwdReq is bool) _aiDemoPasswordRequired = demoPwdReq;
      });

      if (pending is Map &&
          pending['session_id'] != null &&
          pending['client_message_id'] != null) {
        final sid = pending['session_id'].toString();
        final cid = pending['client_message_id'].toString();
        if (_sessionId == null || _sessionId == sid) {
          _sessionId ??= sid;
          unawaited(_pollAiMediaTurn(sid, cid, adopted: true));
        }
      }
    } catch (_) {
      // Ignore quietly; server might be unavailable in guest/offline tests
    }
  }

  Future<void> _initStoreConversationsIfNeeded() async {
    final client = ref.read(apiProvider);
    if (!client.isAuthenticated) return;

    await _loadStoreConversations();

    if (!mounted) return;
    if (_activeConversationId != null) {
      final match = _serverStoreConversations.where((c) => c.id == _activeConversationId).toList();
      if (match.isNotEmpty) {
        await _openStoreConversation(match.first);
      } else {
        await _loadStoreMessages(_activeConversationId!);
      }
    } else if (_activeStoreId != null && _activeStoreId!.isNotEmpty) {
      await _startOrOpenStoreById(_activeStoreId!, storeName: _selectedStoreName, orderId: _activeOrderId);
    }
  }

  StoreConversationItem _parseStoreConversation(Map raw) {
    final store = raw['store'] is Map ? raw['store'] as Map : const {};
    final lastMsgObj = raw['last_message'] is Map ? raw['last_message'] as Map : const {};
    final name = (raw['store_name'] ?? store['name'] ?? 'Gian hàng').toString();
    final lastMsgText = (raw['last_message_preview'] ??
            raw['last_message_text'] ??
            lastMsgObj['content'] ??
            (raw['last_message'] is String ? raw['last_message'] : null) ??
            'Bắt đầu trao đổi với gian hàng')
        .toString();
    final timeStr = _formatConversationTime(
      (raw['last_message_at'] ?? lastMsgObj['created_at'] ?? raw['updated_at'] ?? raw['created_at'])?.toString(),
    );
    return StoreConversationItem(
      id: raw['id']?.toString() ?? '',
      storeId: (raw['store_id'] ?? store['id'])?.toString(),
      name: name,
      initials: _initialsFromName(name),
      category: (store['category'] ?? raw['category'] ?? 'Gian hàng đối tác').toString(),
      rating: store['rating'] != null ? '${store['rating']} ★' : '5.0 ★',
      shipping: (raw['order_id'] != null) ? 'Đơn hàng' : 'Trực tuyến',
      lastMessage: lastMsgText,
      time: timeStr,
      orderId: raw['order_id']?.toString(),
      isServerConversation: true,
    );
  }

  Future<void> _loadStoreConversations() async {
    final client = ref.read(apiProvider);
    if (!client.isAuthenticated) return;
    if (mounted) {
      setState(() => _isLoadingStoreConversations = true);
    }
    try {
      final res = await client.listOwnConversations(page: 1, size: 30);
      final rawItems = res['items'] as List? ?? [];
      final parsed = rawItems
          .whereType<Map>()
          .map(_parseStoreConversation)
          .where((c) => c.id.isNotEmpty)
          .toList();
      if (!mounted) return;
      setState(() {
        _serverStoreConversations = parsed;
        _hasLoadedServerConversations = true;
        _isLoadingStoreConversations = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _isLoadingStoreConversations = false);
    }
  }

  Future<void> _startOrOpenStoreById(
    String storeId, {
    String? storeName,
    String? orderId,
  }) async {
    final client = ref.read(apiProvider);
    if (!client.isAuthenticated) return;
    try {
      final res = await client.startStoreConversation(storeId, orderId: orderId);
      final item = _parseStoreConversation(res);
      if (!mounted || item.id.isEmpty) return;
      setState(() {
        _activeConversationId = item.id;
        _activeStoreId = item.storeId ?? storeId;
        _selectedStoreName = item.name.isNotEmpty ? item.name : (storeName ?? _selectedStoreName);
        _activeOrderId = item.orderId ?? orderId;
        _serverStoreConversations.removeWhere((c) => c.id == item.id);
        _serverStoreConversations.insert(0, item);
        _hasLoadedServerConversations = true;
      });
      await _loadStoreMessages(item.id);
    } catch (_) {
      // Keep graceful UI fallback if conversation creation fails
    }
  }

  Future<void> _openStoreConversation(StoreConversationItem store) async {
    setState(() {
      _selectedStoreName = store.name;
      _activeStoreId = store.storeId;
      _activeOrderId = store.orderId;
      _activeConversationId = store.isServerConversation ? store.id : null;
      _storeDrafts.clear();
      _storeMessages.clear();
      if (!store.isServerConversation) {
        _storeMessages.add({
          'isUser': false,
          'senderName': store.name,
          'text': store.lastMessage,
        });
      }
    });

    if (store.isServerConversation) {
      await _loadStoreMessages(store.id);
    } else {
      _scrollToBottom();
    }
  }

  Future<void> _loadStoreMessages(String conversationId) async {
    final client = ref.read(apiProvider);
    if (!client.isAuthenticated) return;
    if (mounted) {
      setState(() => _isLoadingStoreMessages = true);
    }
    try {
      final res = await client.listOwnConversationMessages(conversationId, page: 1, size: 50);
      final rawItems = (res['items'] as List? ?? []).whereType<Map>().toList();
      final hasTimestamps = rawItems.any((m) => m['created_at'] != null);
      if (hasTimestamps) {
        rawItems.sort((a, b) {
          final ta = DateTime.tryParse(a['created_at']?.toString() ?? '');
          final tb = DateTime.tryParse(b['created_at']?.toString() ?? '');
          if (ta != null && tb != null) return ta.compareTo(tb);
          return 0;
        });
      }
      final mapped = rawItems.map<Map<String, dynamic>>((m) {
        final role = (m['sender_side'] ?? m['sender_role'] ?? m['sender_type'] ?? '')
            .toString()
            .toUpperCase();
        final isUser = role == 'CUSTOMER' || m['is_mine'] == true;
        final atts = (m['attachments'] as List?)
                ?.whereType<Map>()
                .map((e) => Map<String, dynamic>.from(e))
                .toList() ??
            const <Map<String, dynamic>>[];
        return {
          'id': m['id']?.toString(),
          'isUser': isUser,
          if (!isUser) 'senderName': _selectedStoreName ?? 'Gian hàng',
          'text': (m['content'] ?? m['body'] ?? '').toString(),
          if (atts.isNotEmpty) 'attachments': atts,
          'scope': ChatMediaScope.customer,
          'targetId': conversationId,
        };
      }).toList();

      if (!mounted) return;
      setState(() {
        _isLoadingStoreMessages = false;
        _storeMessages
          ..clear()
          ..addAll(mapped);
      });
      _scrollToBottom();
    } catch (_) {
      if (!mounted) return;
      setState(() => _isLoadingStoreMessages = false);
    }
  }

  Future<void> _deleteStoreConversation(StoreConversationItem store) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Xóa hội thoại?', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
        content: Text(
          'Xóa cuộc trò chuyện với ${store.name}? Không thể khôi phục.',
          style: const TextStyle(fontSize: 13.5, color: Color(0xFF475569)),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Hủy', style: TextStyle(color: Color(0xFF64748B))),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: const Color(0xFFDC2626)),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Xóa'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;

    if (store.isServerConversation) {
      try {
        await ref.read(apiProvider).deleteOwnConversation(store.id);
      } catch (e) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Không thể xóa hội thoại: ${errorMessage(e)}')),
        );
        return;
      }
    }

    if (!mounted) return;
    setState(() {
      _serverStoreConversations.removeWhere((c) => c.id == store.id);
      if (_activeConversationId == store.id) {
        _activeConversationId = null;
        _selectedStoreName = null;
        _storeMessages.clear();
      }
    });
  }

  Future<List<Map<String, dynamic>>> _resolveProductSuggestions(
    ApiClient client,
    List rawCards,
  ) async {
    final normalized = <Map<String, dynamic>>[];
    final idsToFetch = <String>{};

    for (final card in rawCards.take(6)) {
      if (card is! Map) continue;
      final pid = (card['product_id'] ?? card['id'])?.toString();
      if (pid != null && pid.isNotEmpty) {
        idsToFetch.add(pid);
      }
      normalized.add(Map<String, dynamic>.from(card));
    }

    final fetchedById = <String, Map<String, dynamic>>{};
    if (idsToFetch.isNotEmpty) {
      try {
        final batchRes = await client.getProducts(
          ids: idsToFetch.join(','),
          page: 1,
          size: idsToFetch.length,
        );
        final items = batchRes['items'] as List? ?? [];
        for (final raw in items) {
          if (raw is Map && raw['id'] != null) {
            fetchedById[raw['id'].toString()] = Map<String, dynamic>.from(raw);
          }
        }
      } catch (_) {
        // Fallback smoothly to card-level fields when batch lookup fails
      }
    }

    final suggestions = <Map<String, dynamic>>[];
    for (final card in normalized) {
      final pid = (card['product_id'] ?? card['id'])?.toString();
      final prod = pid != null ? fetchedById[pid] : null;
      final price = card['current_price_vnd'] ??
          prod?['min_price_vnd'] ??
          prod?['price'] ??
          card['min_price_vnd'] ??
          card['price'];
      final title = (prod?['title'] ?? card['title'] ?? 'Sản phẩm gợi ý').toString();

      String? imageUrl = card['image_url']?.toString();
      final prodImages = (prod?['images'] ?? prod?['media']) as List?;
      if ((imageUrl == null || imageUrl.isEmpty) &&
          prodImages != null &&
          prodImages.isNotEmpty) {
        final firstImg = prodImages.first;
        if (firstImg is Map) {
          imageUrl = (firstImg['image_url'] ?? firstImg['url'])?.toString();
        } else if (firstImg is String) {
          imageUrl = firstImg;
        }
      }

      suggestions.add({
        'id': pid,
        'title': title,
        'price': _formatVnd(price),
        'image_url': imageUrl,
      });
    }
    return suggestions;
  }

  Future<void> _selectChatMedia() async {
    final scope = _activeTab == 0 ? ChatMediaScope.ai : ChatMediaScope.customer;
    final targetId = scope == ChatMediaScope.ai ? _sessionId : _activeConversationId;
    final client = ref.read(apiProvider);

    if (scope == ChatMediaScope.customer && _activeConversationId == null) {
      if (!client.isAuthenticated) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Vui lòng đăng nhập để gửi ảnh/video tới gian hàng.')),
        );
        return;
      }
      if (_activeStoreId == null) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Hội thoại mẫu chưa hỗ trợ đính kèm tệp lên máy chủ.')),
        );
        return;
      }
    }

    final choice = await showModalBottomSheet<String>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.photo_library_outlined, color: Color(0xFFBA3416)),
              title: const Text('Chọn ảnh từ thư viện (tối đa 3 ảnh)'),
              subtitle: const Text('JPG, PNG, WebP · Tối đa 5 MB/ảnh'),
              onTap: () => Navigator.pop(ctx, 'gallery'),
            ),
            ListTile(
              leading: const Icon(Icons.camera_alt_outlined, color: Color(0xFFBA3416)),
              title: const Text('Chụp ảnh trực tiếp'),
              onTap: () => Navigator.pop(ctx, 'camera'),
            ),
            ListTile(
              leading: const Icon(Icons.videocam_outlined, color: Color(0xFFBA3416)),
              title: const Text('Chọn video MP4'),
              subtitle: const Text('Tối đa 20 MB, thời lượng <= 30 giây'),
              onTap: () => Navigator.pop(ctx, 'video'),
            ),
          ],
        ),
      ),
    );

    if (choice == null || !mounted) return;
    final picker = ImagePicker();
    List<XFile> picked = [];
    try {
      if (choice == 'gallery') {
        picked = await picker.pickMultiImage();
      } else if (choice == 'camera') {
        final photo = await picker.pickImage(source: ImageSource.camera);
        if (photo != null) picked = [photo];
      } else if (choice == 'video') {
        final video = await picker.pickVideo(
          source: ImageSource.gallery,
          maxDuration: const Duration(seconds: 30),
        );
        if (video != null) picked = [video];
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Không thể mở thư viện ảnh hoặc camera. Vui lòng kiểm tra quyền thiết bị.'),
          ),
        );
      }
      return;
    }

    if (picked.isEmpty || !mounted) return;
    await _addPickedMediaFiles(picked, scope: scope, initialTargetId: targetId);
  }

  Future<void> _addPickedMediaFiles(
    List<XFile> picked, {
    required ChatMediaScope scope,
    String? initialTargetId,
  }) async {
    final newKinds = <String>[];
    final newSizes = <int>[];
    final filesData = <({String filename, String kind, Uint8List bytes})>[];

    for (final xfile in picked) {
      final bytes = await xfile.readAsBytes();
      final kind = inferChatMediaKind(xfile.name);
      if (kind == null) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Định dạng tệp "${xfile.name}" chưa được hỗ trợ (chỉ nhận JPG, PNG, WebP hoặc MP4).')),
        );
        return;
      }
      newKinds.add(kind);
      newSizes.add(bytes.length);
      filesData.add((filename: xfile.name, kind: kind, bytes: bytes));
    }

    final targetList = scope == ChatMediaScope.ai ? _aiDrafts : _storeDrafts;
    final validationError = validateChatAttachmentSelection(
      newKinds: newKinds,
      newSizes: newSizes,
      existingKinds: targetList.map((e) => e.kind).toList(),
    );
    if (validationError != null) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(validationError)));
      return;
    }

    // Ensure session / conversation target exists before binary upload
    var resolvedTargetId = initialTargetId;
    final client = ref.read(apiProvider);
    if (scope == ChatMediaScope.ai && resolvedTargetId == null) {
      await _ensureSession();
      resolvedTargetId = _sessionId;
    } else if (scope == ChatMediaScope.customer &&
        resolvedTargetId == null &&
        _activeStoreId != null) {
      await _startOrOpenStoreById(
        _activeStoreId!,
        storeName: _selectedStoreName,
        orderId: _activeOrderId,
      );
      resolvedTargetId = _activeConversationId;
    }

    if (!mounted) return;
    final newDrafts = filesData
        .map(
          (f) => ChatDraftAttachment(
            clientUploadId: generateUuidV4(),
            filename: f.filename,
            bytes: f.bytes,
            kind: f.kind,
            stage: resolvedTargetId != null ? 'UPLOADING' : 'FAILED',
            errorMessage: resolvedTargetId == null
                ? 'Không xác định được phiên trò chuyện để tải tệp lên.'
                : null,
          ),
        )
        .toList();

    setState(() {
      targetList.addAll(newDrafts);
      if (scope == ChatMediaScope.ai) _aiMediaError = null;
    });

    if (resolvedTargetId != null) {
      for (final draft in newDrafts) {
        unawaited(_uploadDraft(scope, resolvedTargetId, draft));
      }
    } else if (!client.isAuthenticated) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Cần kết nối tài khoản để tải ảnh/video lên máy chủ.')),
      );
    }
  }

  Future<void> _uploadDraft(
    ChatMediaScope scope,
    String targetId,
    ChatDraftAttachment draft,
  ) async {
    final client = ref.read(apiProvider);
    if (!mounted || _disposed) return;

    setState(() {
      draft.stage = 'UPLOADING';
      draft.progress = 0.05;
      draft.errorMessage = null;
    });

    try {
      final sha256 = computeSha256Hex(draft.bytes);
      final created = await client.createChatAttachment(
        scope,
        targetId,
        clientUploadId: draft.clientUploadId,
        kind: draft.kind,
        sizeBytes: draft.bytes.length,
        sha256: sha256,
      );
      final assetId = created['id']?.toString();
      if (assetId == null || assetId.isEmpty) {
        throw Exception('Máy chủ không trả về mã tệp đính kèm.');
      }

      if (!mounted || _disposed) return;
      setState(() {
        draft.asset = created;
        draft.progress = 0.15;
      });

      final uploaded = await client.uploadChatAttachmentContent(
        scope,
        targetId,
        assetId,
        draft.bytes,
        onProgress: (sent, total) {
          if (!mounted || _disposed || total <= 0) return;
          setState(() {
            draft.progress = (sent / total).clamp(0.15, 0.95);
          });
        },
      );

      final status = (uploaded['status'] ?? 'PROCESSING').toString().toUpperCase();
      if (!mounted || _disposed) return;
      setState(() {
        draft.asset = uploaded;
        draft.progress = 1.0;
        draft.stage = status == 'READY' ? 'READY' : (status == 'FAILED' ? 'FAILED' : 'PROCESSING');
        if (draft.stage == 'FAILED') {
          draft.errorMessage = 'Xử lý tệp thất bại.';
        }
      });

      if (draft.stage == 'PROCESSING') {
        await _pollAttachmentUntilReady(scope, targetId, draft, assetId);
      }
    } catch (e) {
      if (!mounted || _disposed) return;
      setState(() {
        draft.stage = 'FAILED';
        draft.errorMessage = errorMessage(e);
      });
    }
  }

  Future<void> _pollAttachmentUntilReady(
    ChatMediaScope scope,
    String targetId,
    ChatDraftAttachment draft,
    String assetId,
  ) async {
    final client = ref.read(apiProvider);
    for (var attempt = 0; attempt < 45; attempt++) {
      await Future.delayed(const Duration(seconds: 2));
      if (!mounted || _disposed) return;
      final list = scope == ChatMediaScope.ai ? _aiDrafts : _storeDrafts;
      if (!list.contains(draft)) return;
      try {
        final res = await client.getChatAttachment(scope, targetId, assetId);
        final status = (res['status'] ?? '').toString().toUpperCase();
        if (!mounted || _disposed) return;
        if (status == 'READY') {
          setState(() {
            draft.asset = res;
            draft.stage = 'READY';
          });
          return;
        }
        if (status == 'FAILED') {
          setState(() {
            draft.asset = res;
            draft.stage = 'FAILED';
            draft.errorMessage = res['error_message']?.toString() ?? 'Tệp không hợp lệ hoặc xử lý thất bại.';
          });
          return;
        }
      } catch (e) {
        if (!mounted || _disposed) return;
        setState(() {
          draft.stage = 'FAILED';
          draft.errorMessage = errorMessage(e);
        });
        return;
      }
    }
    if (!mounted || _disposed) return;
    setState(() {
      draft.stage = 'FAILED';
      draft.errorMessage = 'Quá thời gian xử lý tệp.';
    });
  }

  void _retryDraft(ChatDraftAttachment draft) {
    final scope = _activeTab == 0 ? ChatMediaScope.ai : ChatMediaScope.customer;
    final targetId = scope == ChatMediaScope.ai ? _sessionId : _activeConversationId;
    if (targetId == null) return;
    unawaited(_uploadDraft(scope, targetId, draft));
  }

  void _removeDraft(ChatDraftAttachment draft) {
    final scope = _activeTab == 0 ? ChatMediaScope.ai : ChatMediaScope.customer;
    final targetId = scope == ChatMediaScope.ai ? _sessionId : _activeConversationId;
    final list = scope == ChatMediaScope.ai ? _aiDrafts : _storeDrafts;
    final assetId = draft.assetId;
    setState(() {
      list.remove(draft);
    });
    if (targetId != null && assetId != null) {
      unawaited(ref.read(apiProvider).deleteChatAttachment(scope, targetId, assetId).catchError((_) => <String, dynamic>{}));
    }
  }

  Future<void> _pollAiMediaTurn(
    String sessionId,
    String clientMessageId, {
    bool adopted = false,
  }) async {
    final client = ref.read(apiProvider);
    if (!mounted || _disposed) return;
    setState(() {
      _isPollingAiTurn = true;
      _isTyping = true;
      _pendingAiTurnClientMessageId = clientMessageId;
      _aiMediaError = null;
    });

    for (var attempt = 0; attempt < 60; attempt++) {
      if (!mounted || _disposed) return;
      if (_pendingAiTurnClientMessageId != clientMessageId) return;

      try {
        final turn = await client.getAiChatMediaTurn(sessionId, clientMessageId);
        if (!mounted || _disposed) return;
        final status = (turn['status'] ?? '').toString().toUpperCase();
        if (status == 'SUCCEEDED') {
          final assistant = (turn['assistant'] is Map ? turn['assistant'] as Map : turn);
          final answerText = (assistant['content'] ?? 'Đây là kết quả tìm kiếm từ hình ảnh của bạn:').toString();
          final rawCards = (assistant['product_cards'] as List?) ?? [];
          final suggestions = await _resolveProductSuggestions(client, rawCards);
          final assistantAtts = (assistant['attachments'] as List?)
                  ?.whereType<Map>()
                  .map((e) => Map<String, dynamic>.from(e))
                  .toList() ??
              const <Map<String, dynamic>>[];
          final mediaAnalysis = assistant['media_analysis']?.toString();

          if (!mounted || _disposed) return;
          setState(() {
            _isPollingAiTurn = false;
            _isTyping = false;
            _pendingAiTurnClientMessageId = null;
            _aiDrafts.clear();
            _aiMediaConsent = false;
            _demoPasswordController.clear();
            _messages.add({
              'isUser': false,
              'text': answerText,
              if (suggestions.isNotEmpty) 'suggestions': suggestions,
              if (assistantAtts.isNotEmpty) 'attachments': assistantAtts,
              if (mediaAnalysis != null) 'media_analysis': mediaAnalysis,
              'scope': ChatMediaScope.ai,
              'targetId': sessionId,
            });
          });
          _scrollToBottom();
          unawaited(_loadAiMediaCapabilities());
          return;
        }
        if (status == 'FAILED' || status == 'CANCELLED') {
          final err = (turn['error'] ?? turn['error_message'] ?? 'Không thể phân tích hình ảnh lúc này.').toString();
          setState(() {
            _isPollingAiTurn = false;
            _isTyping = false;
            _pendingAiTurnClientMessageId = null;
            _aiMediaError = err;
            if (!adopted) {
              _messages.add({'isUser': false, 'text': 'Phân tích media thất bại: $err'});
            }
          });
          _scrollToBottom();
          return;
        }
      } catch (e) {
        if (!mounted || _disposed) return;
        setState(() {
          _isPollingAiTurn = false;
          _isTyping = false;
          _pendingAiTurnClientMessageId = null;
          _aiMediaError = errorMessage(e);
        });
        return;
      }
      await Future.delayed(const Duration(seconds: 2));
    }

    if (!mounted || _disposed) return;
    setState(() {
      _isPollingAiTurn = false;
      _isTyping = false;
      _pendingAiTurnClientMessageId = null;
      _aiMediaError = 'Hết thời gian chờ phản hồi từ AI.';
    });
  }

  Future<void> _handleSend(String text) async {
    final query = text.trim();
    final isAiTab = _activeTab == 0;
    final drafts = isAiTab ? _aiDrafts : _storeDrafts;

    if (query.isEmpty && drafts.isEmpty) return;
    if (drafts.any((d) => d.isUploading)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Vui lòng đợi tệp đính kèm tải lên hoàn tất.')),
      );
      return;
    }
    if (drafts.any((d) => d.isFailed)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Có tệp tải lên bị lỗi. Hãy thử lại hoặc xóa tệp đó trước khi gửi.')),
      );
      return;
    }

    if (!isAiTab) {
      await _handleSendStoreMessage(query);
      return;
    }

    // AI Tab validation when sending media
    if (drafts.isNotEmpty) {
      if (!_aiMediaEnabled) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Tính năng gửi ảnh/video AI hiện đang tạm tắt.')),
        );
        return;
      }
      if (!_aiMediaConsent) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Vui lòng tích đồng ý gửi ảnh/video để AI phân tích.')),
        );
        return;
      }
      if (_aiDemoPasswordRequired && _demoPasswordController.text.trim().isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Vui lòng nhập mật khẩu demo để sử dụng tìm kiếm bằng ảnh.')),
        );
        return;
      }
    }

    _controller.clear();
    final readyDrafts = List<ChatDraftAttachment>.from(drafts);
    final attachmentIds = readyDrafts
        .map((d) => d.assetId)
        .whereType<String>()
        .where((id) => id.isNotEmpty)
        .toList();

    setState(() {
      _aiMediaError = null;
      _messages.add({
        'isUser': true,
        'text': query,
        if (readyDrafts.isNotEmpty)
          'localBytesList': readyDrafts
              .where((d) => d.kind == 'IMAGE')
              .map((d) => d.bytes)
              .toList(),
        if (readyDrafts.any((d) => d.kind == 'VIDEO'))
          'localVideoCount': readyDrafts.where((d) => d.kind == 'VIDEO').length,
      });
      _isTyping = true;
    });
    _scrollToBottom();

    try {
      final client = ref.read(apiProvider);
      if (_sessionId == null) {
        await _ensureSession(query.isNotEmpty ? query : null);
      }

      final sendingSessionId = _sessionId;
      if (sendingSessionId == null) {
        if (!mounted || _disposed) return;
        setState(() {
          _isTyping = false;
          _messages.add({
            'isUser': false,
            'text': 'Không thể kết nối đến máy chủ trợ lý AI. Vui lòng kiểm tra lại kết nối mạng.',
          });
        });
        _scrollToBottom();
        return;
      }

      if (attachmentIds.isNotEmpty) {
        final clientMessageId = generateUuidV4();
        final demoPwd = _aiDemoPasswordRequired ? _demoPasswordController.text.trim() : null;
        await client.createAiChatMediaTurn(
          sendingSessionId,
          clientMessageId: clientMessageId,
          content: query,
          attachmentIds: attachmentIds,
          demoPassword: demoPwd,
        );
        if (!mounted || _disposed || _sessionId != sendingSessionId) return;
        await _pollAiMediaTurn(sendingSessionId, clientMessageId);
        return;
      }

      final res = await client.sendChatMessage(
        sendingSessionId,
        query,
        chatKey: _chatKey,
      );

      final answerText = res['content']?.toString() ?? 'Dưới đây là một số gợi ý phù hợp cho bạn:';
      final productCards = res['product_cards'] as List? ?? [];
      final suggestions = await _resolveProductSuggestions(client, productCards);

      if (!mounted || _disposed || _sessionId != sendingSessionId) return;
      setState(() {
        _isTyping = false;
        _messages.add({
          'isUser': false,
          'text': answerText,
          'suggestions': suggestions,
        });
      });
      _scrollToBottom();
    } catch (e) {
      if (!mounted || _disposed) return;
      setState(() {
        _isTyping = false;
        _messages.add({
          'isUser': false,
          'text': 'Đã có lỗi khi kết nối với Trợ lý AI: ${errorMessage(e)}',
        });
      });
      _scrollToBottom();
    }
  }

  Future<void> _handleSendStoreMessage(String query) async {
    _controller.clear();
    final readyDrafts = List<ChatDraftAttachment>.from(_storeDrafts);
    final attachmentIds = readyDrafts
        .map((d) => d.assetId)
        .whereType<String>()
        .where((id) => id.isNotEmpty)
        .toList();

    setState(() {
      _storeMessages.add({
        'isUser': true,
        'text': query,
        if (readyDrafts.isNotEmpty)
          'localBytesList': readyDrafts
              .where((d) => d.kind == 'IMAGE')
              .map((d) => d.bytes)
              .toList(),
        if (readyDrafts.any((d) => d.kind == 'VIDEO'))
          'localVideoCount': readyDrafts.where((d) => d.kind == 'VIDEO').length,
      });
      _storeDrafts.clear();
    });
    _scrollToBottom();

    final client = ref.read(apiProvider);
    if (client.isAuthenticated && (_activeConversationId != null || _activeStoreId != null)) {
      try {
        if (_activeConversationId == null && _activeStoreId != null) {
          await _startOrOpenStoreById(
            _activeStoreId!,
            storeName: _selectedStoreName,
            orderId: _activeOrderId,
          );
        }
        final convId = _activeConversationId;
        if (convId != null) {
          await client.sendOwnConversationMessage(
            convId,
            content: query,
            clientMessageId: generateUuidV4(),
            orderId: _activeOrderId,
            attachmentIds: attachmentIds,
          );
          if (!mounted || _disposed || _activeConversationId != convId) return;
          await _loadStoreMessages(convId);
          unawaited(_loadStoreConversations());
          return;
        }
      } catch (e) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Không gửi được tin nhắn: ${errorMessage(e)}')),
        );
        return;
      }
    }

    // Offline / unauthenticated / widget-test fallback simulation
    setState(() => _isTyping = true);
    await Future.delayed(const Duration(milliseconds: 500));
    if (!mounted) return;
    setState(() {
      _isTyping = false;
      _storeMessages.add({
        'isUser': false,
        'senderName': _selectedStoreName ?? 'Gian hàng',
        'text':
            'Cảm ơn bạn đã nhắn tin cho gian hàng. Tư vấn viên sẽ phản hồi bạn trong ít phút! Nếu cần hỗ trợ khẩn cấp, bạn có thể gọi hotline của shop.',
      });
    });
    _scrollToBottom();
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || _disposed || !_scrollController.hasClients) return;
      _scrollController.animateTo(
        _scrollController.position.maxScrollExtent,
        duration: const Duration(milliseconds: 300),
        curve: Curves.easeOut,
      );
    });
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      color: const Color(0xFFF6F6F6),
      child: Column(
        children: [
          // 1. Top Window Control Header (+, -)
          _buildWindowHeader(),

          const Divider(height: 1, thickness: 1, color: Color(0xFFE2E8F0)),

          // 2. Tab Bar: [🤖 Trợ lý AI]  [🏬 Gian hàng]
          _buildTabBar(),

          if (_activeTab == 0 && _showHistory) ...[
            // AI History View (Image 2)
            Expanded(child: _buildHistoryBody()),
          ] else if (_activeTab == 1 && _selectedStoreName == null) ...[
            // Store Conversations List matching Image 1 (NO Image 2 subheader card!)
            Expanded(child: _buildStoreConversationsList()),
          ] else ...[
            // 3. Subheader Channel Info Card (Only for AI tab - Image 2 subheader removed for Store tab)
            if (_activeTab == 0) ...[
              _buildSubheaderCard(),
              const Divider(height: 1, thickness: 1, color: Color(0xFFE2E8F0)),
            ],

            // Active Store chat header with back button
            if (_activeTab == 1 && _selectedStoreName != null) ...[
              _buildActiveStoreHeader(),
              const Divider(height: 1, thickness: 1, color: Color(0xFFE2E8F0)),
            ],

            // 4. Main Body: Empty State or Message List
            Expanded(
              child: _activeTab == 0 ? _buildAiChatBody() : _buildStoreChatMessagesBody(),
            ),

            // 5. Input Box Container & Disclaimer Footer
            _buildInputArea(),
          ],
        ],
      ),
    );
  }

  /// Window Header: only + (new session) and - (minimize)
  Widget _buildWindowHeader() {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      color: Colors.white,
      child: Row(
        children: [
          // Terracotta Chat Icon
          Container(
            padding: const EdgeInsets.all(4),
            child: const Icon(
              Icons.chat_bubble_outline_rounded,
              color: Color(0xFFBA3416),
              size: 22,
            ),
          ),
          const SizedBox(width: 8),
          const Text(
            'Trung tâm chat',
            style: TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.w700,
              color: Color(0xFF0F172A),
              letterSpacing: -0.2,
            ),
          ),
          const Spacer(),
          // + Button: Start new chat session
          IconButton(
            icon: const Icon(
              Icons.add_rounded,
              size: 22,
              color: Color(0xFF64748B),
            ),
            tooltip: 'Phiên mới',
            visualDensity: VisualDensity.compact,
            onPressed: _startNewSession,
          ),
          // - Button: Minimize / close modal
          IconButton(
            icon: const Icon(
              Icons.remove_rounded,
              size: 20,
              color: Color(0xFF64748B),
            ),
            tooltip: 'Thu nhỏ',
            visualDensity: VisualDensity.compact,
            onPressed: widget.onClose,
          ),
        ],
      ),
    );
  }

  /// Tab bar switcher matching Web screenshot
  Widget _buildTabBar() {
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
      color: Colors.white,
      child: Row(
        children: [
          // Tab 0: Trợ lý AI
          InkWell(
            onTap: () {
              if (_activeTab == 0) {
                // Click lại vào "Trợ lý AI" -> toggle xem lịch sử câu hỏi như ảnh 2
                setState(() {
                  _showHistory = !_showHistory;
                });
                if (_showHistory && _historySessions.isEmpty) {
                  _loadHistory();
                }
              } else {
                setState(() {
                  _activeTab = 0;
                  _showHistory = false;
                });
              }
            },
            borderRadius: BorderRadius.circular(10),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              decoration: BoxDecoration(
                color: _activeTab == 0 ? const Color(0xFFFBF2ED) : Colors.transparent,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(
                  color: _activeTab == 0 ? const Color(0xFFF3D5C5) : Colors.transparent,
                  width: 1,
                ),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(
                    Icons.smart_toy_outlined,
                    size: 16,
                    color: _activeTab == 0 ? const Color(0xFFBA3416) : const Color(0xFF64748B),
                  ),
                  const SizedBox(width: 6),
                  Text(
                    'Trợ lý AI',
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: _activeTab == 0 ? const Color(0xFFBA3416) : const Color(0xFF64748B),
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(width: 8),
          // Tab 1: Gian hàng
          InkWell(
            onTap: () {
              setState(() {
                _activeTab = 1;
                _showHistory = false;
              });
              _loadStoreConversations();
            },
            borderRadius: BorderRadius.circular(10),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              decoration: BoxDecoration(
                color: _activeTab == 1 ? const Color(0xFFFBF2ED) : Colors.transparent,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(
                  color: _activeTab == 1 ? const Color(0xFFF3D5C5) : Colors.transparent,
                  width: 1,
                ),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(
                    Icons.storefront_outlined,
                    size: 16,
                    color: _activeTab == 1 ? const Color(0xFFBA3416) : const Color(0xFF64748B),
                  ),
                  const SizedBox(width: 6),
                  Text(
                    'Gian hàng',
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: _activeTab == 1 ? const Color(0xFFBA3416) : const Color(0xFF64748B),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  /// Subheader card with channel icon and description
  Widget _buildSubheaderCard() {
    final isAi = _activeTab == 0;
    final title = isAi ? 'Trợ lý mua sắm' : (_selectedStoreName ?? 'Hỗ trợ từ Gian hàng');
    final subtitle = isAi
        ? 'Tìm sản phẩm theo nhu cầu của bạn'
        : 'Trao đổi và nhận tư vấn trực tiếp từ người bán';

    return Container(
      padding: const EdgeInsets.fromLTRB(16, 6, 16, 12),
      color: Colors.white,
      child: Row(
        children: [
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(
              color: const Color(0xFFFBF2ED),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: const Color(0xFFF3D5C5), width: 1),
            ),
            child: Center(
              child: Icon(
                isAi ? Icons.chat_bubble_outline_rounded : Icons.storefront_outlined,
                color: const Color(0xFFBA3416),
                size: 18,
              ),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w700,
                    color: Color(0xFF0F172A),
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  subtitle,
                  style: const TextStyle(
                    fontSize: 12,
                    color: Color(0xFF64748B),
                  ),
                ),
              ],
            ),
          ),
          if (!isAi && _selectedStoreName != null)
            TextButton(
              onPressed: () => setState(() => _selectedStoreName = null),
              style: TextButton.styleFrom(
                padding: const EdgeInsets.symmetric(horizontal: 8),
                minimumSize: Size.zero,
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              ),
              child: const Text('Đổi shop', style: TextStyle(fontSize: 12, color: Color(0xFFBA3416))),
            ),
        ],
      ),
    );
  }

  /// AI Chat Body: Empty State or Message List
  Widget _buildAiChatBody() {
    if (_messages.isEmpty && widget.productContext == null) {
      return SingleChildScrollView(
        controller: _scrollController,
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 20),
        child: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              // White Card wrapping Welcome Intro content
              Container(
                width: double.infinity,
                constraints: const BoxConstraints(maxWidth: 380),
                padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: const Color(0xFFE2E8F0), width: 1),
                  boxShadow: [
                    BoxShadow(
                      color: Colors.black.withAlpha(4),
                      blurRadius: 8,
                      offset: const Offset(0, 2),
                    ),
                  ],
                ),
                child: Column(
                  children: [
                    // Centered Shopping Bag Squircle Badge
                    Container(
                      width: 64,
                      height: 64,
                      decoration: BoxDecoration(
                        color: const Color(0xFFFAF5EE),
                        borderRadius: BorderRadius.circular(20),
                        border: Border.all(color: const Color(0xFFE8DFD3), width: 1.5),
                      ),
                      child: const Center(
                        child: Icon(
                          Icons.shopping_bag_outlined,
                          color: Color(0xFF9A6A38),
                          size: 28,
                        ),
                      ),
                    ),
                    const SizedBox(height: 16),

                    // Uppercase Subtitle
                    const Text(
                      'TRỢ LÝ PBL6',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 1.8,
                        color: Color(0xFF8C7E74),
                      ),
                    ),
                    const SizedBox(height: 10),

                    // Main Bold Heading
                    const Text(
                      'Bạn đang tìm\nsản phẩm gì?',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontSize: 26,
                        fontWeight: FontWeight.w800,
                        color: Color(0xFF0F172A),
                        height: 1.25,
                      ),
                    ),
                    const SizedBox(height: 12),

                    // Description
                    const Text(
                      'Kể một chút về món bạn cần.\nMình sẽ giúp bạn tìm trong gian hàng.',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontSize: 13,
                        color: Color(0xFF64748B),
                        height: 1.5,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),

              // Quick Action Prompts (matches Web Cards)
              ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 380),
                child: Column(
                  children: [
                    _buildPromptActionCard(
                      icon: Icons.card_giftcard_outlined,
                      label: 'Tìm quà tặng',
                      onTap: () => _selectPrompt('Tìm quà tặng '),
                    ),
                    const SizedBox(height: 10),
                    _buildPromptActionCard(
                      icon: Icons.account_balance_wallet_outlined,
                      label: 'Chọn theo ngân sách',
                      onTap: () => _selectPrompt('Chọn theo ngân sách '),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
            ],
          ),
        ),
      );
    }

    return ListView.builder(
      controller: _scrollController,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      itemCount: _messages.length + (_isTyping ? 1 : 0) + (widget.productContext != null ? 1 : 0),
      itemBuilder: (context, index) {
        // Product Context Banner (if triggered from Product Detail)
        if (widget.productContext != null && index == 0) {
          return _buildProductContextBanner();
        }

        final msgIndex = widget.productContext != null ? index - 1 : index;

        // Typing indicator
        if (msgIndex == _messages.length && _isTyping) {
          return _buildTypingIndicator();
        }

        final msg = _messages[msgIndex];
        return _buildMessageItem(msg);
      },
    );
  }

  /// Active Store Chat Header with Back Button
  Widget _buildActiveStoreHeader() {
    final list = _displayedStoreConversations;
    final store = list.firstWhere(
      (s) =>
          (_activeConversationId != null && s.id == _activeConversationId) ||
          s.name == _selectedStoreName,
      orElse: () => StoreConversationItem(
        id: _activeConversationId ?? 'store-custom',
        storeId: _activeStoreId,
        name: _selectedStoreName ?? 'Gian hàng',
        initials: _initialsFromName(_selectedStoreName ?? 'GH'),
        category: 'Gian hàng đối tác',
        rating: '5.0 ★',
        shipping: 'Đồng giá ship',
        lastMessage: '',
        time: '',
      ),
    );

    void exitConversation() {
      setState(() {
        _selectedStoreName = null;
        _activeConversationId = null;
        _activeStoreId = null;
        _activeOrderId = null;
        _storeDrafts.clear();
      });
    }

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      color: Colors.white,
      child: Row(
        children: [
          IconButton(
            icon: const Icon(Icons.arrow_back_rounded, size: 20, color: Color(0xFF334155)),
            tooltip: 'Quay lại hội thoại',
            visualDensity: VisualDensity.compact,
            onPressed: exitConversation,
          ),
          Container(
            width: 36,
            height: 36,
            decoration: BoxDecoration(
              color: const Color(0xFFEFECE6),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Center(
              child: Text(
                store.initials,
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.bold,
                  color: Color(0xFF4A627A),
                ),
              ),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Flexible(
                      child: Text(
                        store.name,
                        style: const TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.bold,
                          color: Color(0xFF1E293B),
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    const SizedBox(width: 4),
                    const Icon(Icons.verified, color: Color(0xFFBA3416), size: 14),
                  ],
                ),
                const SizedBox(height: 2),
                Row(
                  children: [
                    Container(
                      width: 6,
                      height: 6,
                      decoration: const BoxDecoration(
                        color: Color(0xFF10B981),
                        shape: BoxShape.circle,
                      ),
                    ),
                    const SizedBox(width: 4),
                    Text(
                      store.status,
                      style: const TextStyle(fontSize: 11, color: Color(0xFF64748B)),
                    ),
                    const SizedBox(width: 6),
                    Text(
                      '· ${store.rating}',
                      style: const TextStyle(fontSize: 11, color: Color(0xFFD97706), fontWeight: FontWeight.w600),
                    ),
                  ],
                ),
              ],
            ),
          ),
          TextButton(
            onPressed: exitConversation,
            style: TextButton.styleFrom(
              padding: const EdgeInsets.symmetric(horizontal: 8),
              minimumSize: Size.zero,
              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
            ),
            child: const Text('Đổi shop', style: TextStyle(fontSize: 12, color: Color(0xFFBA3416), fontWeight: FontWeight.w600)),
          ),
        ],
      ),
    );
  }

  /// Store Conversations List matching Image 1 (Hội thoại + badge count)
  Widget _buildStoreConversationsList() {
    final conversations = _displayedStoreConversations;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // Header: "Hội thoại" + Badge pill matching Image 1
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 10),
          child: Row(
            children: [
              const Text(
                'Hội thoại',
                style: TextStyle(
                  fontSize: 17,
                  fontWeight: FontWeight.w700,
                  color: Color(0xFF1E293B),
                ),
              ),
              const SizedBox(width: 8),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 2),
                decoration: BoxDecoration(
                  color: const Color(0xFFEFECE6),
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Text(
                  '${conversations.length}',
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: Color(0xFF475569),
                  ),
                ),
              ),
              const Spacer(),
              if (_isLoadingStoreConversations)
                const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                ),
            ],
          ),
        ),

        // Conversation items list matching Image 1
        Expanded(
          child: conversations.isEmpty && !_isLoadingStoreConversations
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: const [
                        Icon(Icons.storefront_outlined, size: 40, color: Color(0xFF94A3B8)),
                        SizedBox(height: 10),
                        Text(
                          'Chưa có hội thoại với gian hàng nào.',
                          textAlign: TextAlign.center,
                          style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Color(0xFF334155)),
                        ),
                        SizedBox(height: 4),
                        Text(
                          'Hãy mở trang gian hàng hoặc sản phẩm để bắt đầu trao đổi với người bán.',
                          textAlign: TextAlign.center,
                          style: TextStyle(fontSize: 12.5, color: Color(0xFF64748B)),
                        ),
                      ],
                    ),
                  ),
                )
              : ListView.builder(
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                  itemCount: conversations.length,
                  itemBuilder: (context, index) {
                    final store = conversations[index];
                    return Container(
                      margin: const EdgeInsets.symmetric(vertical: 4),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: const Color(0xFFE2E8F0), width: 1),
                        boxShadow: [
                          BoxShadow(
                            color: Colors.black.withAlpha(4),
                            blurRadius: 6,
                            offset: const Offset(0, 2),
                          ),
                        ],
                      ),
                      child: InkWell(
                        onTap: () => _openStoreConversation(store),
                        borderRadius: BorderRadius.circular(12),
                        child: Padding(
                          padding: const EdgeInsets.all(12),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Container(
                                width: 46,
                                height: 46,
                                decoration: BoxDecoration(
                                  color: const Color(0xFFEFECE6),
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                child: Center(
                                  child: Text(
                                    store.initials,
                                    style: const TextStyle(
                                      fontSize: 15,
                                      fontWeight: FontWeight.w700,
                                      color: Color(0xFF4A627A),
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
                                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                      children: [
                                        Flexible(
                                          child: Text(
                                            store.name,
                                            style: const TextStyle(
                                              fontWeight: FontWeight.bold,
                                              fontSize: 14.5,
                                              color: Color(0xFF1E293B),
                                            ),
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                          ),
                                        ),
                                        Row(
                                          mainAxisSize: MainAxisSize.min,
                                          children: [
                                            Container(
                                              padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1.5),
                                              decoration: BoxDecoration(
                                                color: const Color(0xFFFEF3C7),
                                                borderRadius: BorderRadius.circular(4),
                                              ),
                                              child: Text(
                                                store.rating,
                                                style: const TextStyle(
                                                  fontSize: 10.5,
                                                  fontWeight: FontWeight.bold,
                                                  color: Color(0xFFD97706),
                                                ),
                                              ),
                                            ),
                                            if (store.isServerConversation) ...[
                                              const SizedBox(width: 4),
                                              InkWell(
                                                onTap: () => _deleteStoreConversation(store),
                                                borderRadius: BorderRadius.circular(6),
                                                child: const Padding(
                                                  padding: EdgeInsets.all(2),
                                                  child: Icon(Icons.delete_outline, size: 16, color: Color(0xFF94A3B8)),
                                                ),
                                              ),
                                            ],
                                          ],
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 3),
                                    Row(
                                      children: [
                                        Text(
                                          store.time,
                                          style: const TextStyle(
                                            fontSize: 12,
                                            color: Color(0xFF64748B),
                                          ),
                                        ),
                                        const Text(
                                          ' · ',
                                          style: TextStyle(
                                            fontSize: 12,
                                            color: Color(0xFFCBD5E1),
                                          ),
                                        ),
                                        Flexible(
                                          child: Text(
                                            store.category,
                                            style: const TextStyle(
                                              fontSize: 12,
                                              color: Color(0xFF64748B),
                                            ),
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                          ),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 4),
                                    Row(
                                      children: [
                                        Expanded(
                                          child: Text(
                                            store.lastMessage,
                                            style: const TextStyle(
                                              fontSize: 12,
                                              color: Color(0xFF64748B),
                                            ),
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                          ),
                                        ),
                                        const SizedBox(width: 8),
                                        Container(
                                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
                                          decoration: BoxDecoration(
                                            color: const Color(0xFFECFDF5),
                                            borderRadius: BorderRadius.circular(4),
                                            border: Border.all(color: const Color(0xFFA7F3D0), width: 0.8),
                                          ),
                                          child: Text(
                                            store.shipping,
                                            style: const TextStyle(
                                              fontSize: 10,
                                              fontWeight: FontWeight.w600,
                                              color: Color(0xFF047857),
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
                  },
                ),
        ),
      ],
    );
  }

  /// Store Chat Messages Body
  Widget _buildStoreChatMessagesBody() {
    if (_isLoadingStoreMessages && _storeMessages.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }
    return ListView.builder(
      controller: _scrollController,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      itemCount: _storeMessages.length + (_isTyping ? 1 : 0),
      itemBuilder: (context, index) {
        if (index == _storeMessages.length && _isTyping) {
          return _buildTypingIndicator();
        }
        final msg = _storeMessages[index];
        return _buildMessageItem(msg);
      },
    );
  }

  /// Action Prompt Card with arrow ↗
  Widget _buildPromptActionCard({
    required IconData icon,
    required String label,
    required VoidCallback onTap,
  }) {
    return Material(
      color: Colors.white,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: const Color(0xFFE2E8F0), width: 1.2),
          ),
          child: Row(
            children: [
              Icon(icon, color: const Color(0xFF8C7E74), size: 20),
              const SizedBox(width: 12),
              Expanded(
                child: Text(
                  label,
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                    color: Color(0xFF334155),
                  ),
                ),
              ),
              const Icon(
                Icons.north_east_rounded,
                color: Color(0xFF94A3B8),
                size: 16,
              ),
            ],
          ),
        ),
      ),
    );
  }

  /// Product Context Banner
  Widget _buildProductContextBanner() {
    final title = widget.productContext?['title']?.toString() ?? 'Sản phẩm đang xem';
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE2E8F0)),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withAlpha(4),
            blurRadius: 4,
            offset: const Offset(0, 1),
          ),
        ],
      ),
      child: Row(
        children: [
          const Icon(Icons.info_outline, size: 16, color: Color(0xFF64748B)),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              'Đang hỏi về: $title',
              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(0xFF334155)),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
          ),
        ],
      ),
    );
  }

  /// Single Chat Message Item
  Widget _buildMessageItem(Map<String, dynamic> msg) {
    final isUser = msg['isUser'] == true;
    final text = msg['text']?.toString() ?? '';
    final senderName = msg['senderName']?.toString();
    final suggestions = msg['suggestions'] as List?;
    final serverAttachments = (msg['attachments'] as List?)
            ?.whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList() ??
        const <Map<String, dynamic>>[];
    final localBytesList = (msg['localBytesList'] as List?)?.whereType<Uint8List>().toList() ??
        const <Uint8List>[];
    final localVideoCount = (msg['localVideoCount'] as int?) ?? 0;
    final mediaAnalysis = msg['media_analysis']?.toString();
    final msgScope = msg['scope'] is ChatMediaScope
        ? msg['scope'] as ChatMediaScope
        : (_activeTab == 0 ? ChatMediaScope.ai : ChatMediaScope.customer);
    final msgTargetId = (msg['targetId'] ??
            msg['sessionId'] ??
            (msgScope == ChatMediaScope.ai ? _sessionId : _activeConversationId))
        ?.toString();
    final client = ref.read(apiProvider);

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Column(
        crossAxisAlignment: isUser ? CrossAxisAlignment.end : CrossAxisAlignment.start,
        children: [
          if (!isUser && senderName != null)
            Padding(
              padding: const EdgeInsets.only(left: 36, bottom: 4),
              child: Text(
                senderName,
                style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: Color(0xFF64748B)),
              ),
            ),
          Row(
            mainAxisAlignment: isUser ? MainAxisAlignment.end : MainAxisAlignment.start,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (!isUser) ...[
                Container(
                  width: 28,
                  height: 28,
                  margin: const EdgeInsets.only(right: 8, top: 2),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFBF2ED),
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: const Color(0xFFF3D5C5)),
                  ),
                  child: const Center(
                    child: Icon(Icons.smart_toy_outlined, color: Color(0xFFBA3416), size: 15),
                  ),
                ),
              ],
              Flexible(
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  constraints: BoxConstraints(
                    maxWidth: MediaQuery.of(context).size.width * 0.76,
                  ),
                  decoration: BoxDecoration(
                    color: isUser ? const Color(0xFFBA3416) : Colors.white,
                    borderRadius: BorderRadius.only(
                      topLeft: const Radius.circular(16),
                      topRight: const Radius.circular(16),
                      bottomLeft: Radius.circular(isUser ? 16 : 4),
                      bottomRight: Radius.circular(isUser ? 4 : 16),
                    ),
                    border: isUser ? null : Border.all(color: const Color(0xFFE2E8F0)),
                    boxShadow: isUser
                        ? null
                        : [
                            BoxShadow(
                              color: Colors.black.withAlpha(4),
                              blurRadius: 4,
                              offset: const Offset(0, 1),
                            ),
                          ],
                  ),
                  child: Column(
                    crossAxisAlignment: isUser ? CrossAxisAlignment.end : CrossAxisAlignment.start,
                    children: [
                      if (serverAttachments.isNotEmpty && msgTargetId != null)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 6),
                          child: Wrap(
                            spacing: 6,
                            runSpacing: 6,
                            children: serverAttachments
                                .map(
                                  (att) => ChatPrivateAttachmentView(
                                    apiClient: client,
                                    scope: msgScope,
                                    targetId: msgTargetId,
                                    attachment: att,
                                    isUserBubble: isUser,
                                  ),
                                )
                                .toList(),
                          ),
                        )
                      else if (localBytesList.isNotEmpty || localVideoCount > 0)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 6),
                          child: Wrap(
                            spacing: 6,
                            runSpacing: 6,
                            children: [
                              ...localBytesList.map(
                                (bytes) => ClipRRect(
                                  borderRadius: BorderRadius.circular(8),
                                  child: Image.memory(
                                    bytes,
                                    width: 84,
                                    height: 84,
                                    fit: BoxFit.cover,
                                  ),
                                ),
                              ),
                              for (var i = 0; i < localVideoCount; i++)
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                  decoration: BoxDecoration(
                                    color: Colors.black.withValues(alpha: 0.25),
                                    borderRadius: BorderRadius.circular(8),
                                  ),
                                  child: Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: const [
                                      Icon(Icons.videocam_rounded, color: Colors.white, size: 18),
                                      SizedBox(width: 6),
                                      Text(
                                        'Video MP4',
                                        style: TextStyle(color: Colors.white, fontSize: 12),
                                      ),
                                    ],
                                  ),
                                ),
                            ],
                          ),
                        ),
                      if (text.isNotEmpty)
                        Text(
                          text,
                          style: TextStyle(
                            color: isUser ? Colors.white : const Color(0xFF1E293B),
                            fontSize: 13.5,
                            height: 1.45,
                          ),
                        ),
                      if (mediaAnalysis == 'VIDEO_FRAMES')
                        Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: Text(
                            'Phân tích khung hình lấy mẫu, không có âm thanh.',
                            style: TextStyle(
                              fontSize: 11,
                              fontStyle: FontStyle.italic,
                              color: isUser ? Colors.white70 : const Color(0xFF64748B),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ],
          ),

          // Product Suggestions Cards
          if (suggestions != null && suggestions.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 8, left: 36),
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: suggestions.map((s) {
                    final item = s as Map<String, dynamic>;
                    final pid = item['id']?.toString();
                    final imageUrl = item['image_url']?.toString();

                    return Container(
                      width: 160,
                      margin: const EdgeInsets.only(right: 10),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: const Color(0xFFE2E8F0)),
                        boxShadow: [
                          BoxShadow(
                            color: Colors.black.withAlpha(6),
                            blurRadius: 6,
                            offset: const Offset(0, 2),
                          ),
                        ],
                      ),
                      child: InkWell(
                        onTap: () {
                          if (pid != null && pid.isNotEmpty) {
                            Navigator.push(
                              context,
                              MaterialPageRoute(
                                builder: (_) => ProductDetailPage(productId: pid),
                              ),
                            );
                          }
                        },
                        borderRadius: BorderRadius.circular(12),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            ClipRRect(
                              borderRadius: const BorderRadius.vertical(top: Radius.circular(12)),
                              child: Container(
                                height: 95,
                                width: double.infinity,
                                color: const Color(0xFFF8FAFC),
                                child: imageUrl != null && imageUrl.isNotEmpty
                                    ? Image.network(
                                        imageUrl,
                                        fit: BoxFit.cover,
                                        errorBuilder: (context, error, stackTrace) => const Center(
                                          child: Icon(Icons.shopping_bag_outlined, color: Color(0xFF94A3B8), size: 28),
                                        ),
                                      )
                                    : const Center(
                                        child: Icon(Icons.shopping_bag_outlined, color: Color(0xFF94A3B8), size: 28),
                                      ),
                              ),
                            ),
                            Padding(
                              padding: const EdgeInsets.all(8),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    item['title'] ?? '',
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, height: 1.3),
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    item['price'] ?? '',
                                    style: const TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.bold,
                                      color: Color(0xFFBA3416),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                    );
                  }).toList(),
                ),
              ),
            ),
        ],
      ),
    );
  }

  /// Typing indicator
  Widget _buildTypingIndicator() {
    return Padding(
      padding: const EdgeInsets.only(left: 36, top: 4, bottom: 8),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: const Color(0xFFE2E8F0)),
          boxShadow: [
            BoxShadow(
              color: Colors.black.withAlpha(4),
              blurRadius: 4,
              offset: const Offset(0, 1),
            ),
          ],
        ),
        child: const Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            SizedBox(
              width: 12,
              height: 12,
              child: CircularProgressIndicator(strokeWidth: 1.8, color: Color(0xFFBA3416)),
            ),
            SizedBox(width: 8),
            Text(
              'AI đang tìm kiếm thông tin...',
              style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
            ),
          ],
        ),
      ),
    );
  }

  /// History Body matching Image 2 & Web Screenshot
  Widget _buildHistoryBody() {
    final query = _historySearchController.text.trim().toLowerCase();
    final filteredSessions = _historySessions.where((s) {
      if (query.isEmpty) return true;
      return s.title.toLowerCase().contains(query) ||
          s.shortId.toLowerCase().contains(query) ||
          s.id.toLowerCase().contains(query);
    }).toList();

    final totalPages = (filteredSessions.length / _historyPageSize).ceil().clamp(1, 999);
    final currentPage = _historyPage.clamp(1, totalPages);
    final startIndex = (currentPage - 1) * _historyPageSize;
    final endIndex = (startIndex + _historyPageSize).clamp(0, filteredSessions.length);
    final pageSessions = startIndex < filteredSessions.length
        ? filteredSessions.sublist(startIndex, endIndex)
        : <ChatHistoryItem>[];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // Header: "Lịch sử của bạn" + Badge count (e.g. 28)
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
          child: Row(
            children: [
              const Text(
                'Lịch sử của bạn',
                style: TextStyle(
                  fontSize: 17,
                  fontWeight: FontWeight.w700,
                  color: Color(0xFF1E293B),
                ),
              ),
              const SizedBox(width: 8),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
                decoration: BoxDecoration(
                  color: const Color(0xFFE2E8F0),
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Text(
                  '${_historySessions.length}',
                  style: const TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w600,
                    color: Color(0xFF475569),
                  ),
                ),
              ),
              const Spacer(),
              if (_historySessions.isNotEmpty)
                TextButton(
                  onPressed: _clearAllSessions,
                  style: TextButton.styleFrom(
                    foregroundColor: const Color(0xFFDC2626),
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    minimumSize: Size.zero,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  ),
                  child: const Text(
                    'Xóa tất cả',
                    style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                  ),
                ),
            ],
          ),
        ),

        // "+ Phiên mới" Button matching Image 2
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
          child: InkWell(
            onTap: _startNewSession,
            borderRadius: BorderRadius.circular(8),
            child: Container(
              height: 44,
              width: double.infinity,
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: const Color(0xFFC2410C), width: 1.2),
              ),
              child: const Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(Icons.add_rounded, color: Color(0xFFC2410C), size: 20),
                  SizedBox(width: 8),
                  Text(
                    'Phiên mới',
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                      color: Color(0xFFC2410C),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),

        // Search History Section: "Tìm lịch sử AI"
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 6),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Tìm lịch sử AI',
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                  color: Color(0xFF1E293B),
                ),
              ),
              const SizedBox(height: 6),
              Container(
                height: 40,
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: const Color(0xFFCBD5E1), width: 1),
                ),
                padding: const EdgeInsets.symmetric(horizontal: 10),
                child: Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _historySearchController,
                        decoration: const InputDecoration(
                          hintText: 'Nội dung đã trò chuyện',
                          hintStyle: TextStyle(fontSize: 13, color: Color(0xFF94A3B8)),
                          border: InputBorder.none,
                          isDense: true,
                          contentPadding: EdgeInsets.zero,
                        ),
                        style: const TextStyle(fontSize: 13, color: Color(0xFF1E293B)),
                        onChanged: (_) {
                          setState(() {
                            _historyPage = 1;
                          });
                        },
                      ),
                    ),
                    if (_historySearchController.text.isNotEmpty)
                      GestureDetector(
                        onTap: () {
                          _historySearchController.clear();
                          setState(() {
                            _historyPage = 1;
                          });
                        },
                        child: const Icon(Icons.close_rounded, size: 16, color: Color(0xFF94A3B8)),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),

        // Scrollable Session List
        Expanded(
          child: _isLoadingHistory && _historySessions.isEmpty
              ? const Center(
                  child: CircularProgressIndicator(color: Color(0xFFBA3416)),
                )
              : pageSessions.isEmpty
                  ? Center(
                      child: Text(
                        _historySearchController.text.isNotEmpty
                            ? 'Không tìm thấy phiên phù hợp.'
                            : 'Chưa có phiên chat nào.',
                        style: const TextStyle(fontSize: 13, color: Color(0xFF64748B)),
                      ),
                    )
                  : Scrollbar(
                      thumbVisibility: true,
                      child: ListView.builder(
                        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                        itemCount: pageSessions.length,
                        itemBuilder: (context, index) {
                          final session = pageSessions[index];
                          final isCurrent = session.id == _sessionId;
                          return Container(
                            margin: const EdgeInsets.symmetric(vertical: 4),
                            decoration: BoxDecoration(
                              color: Colors.white,
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(
                                color: isCurrent ? const Color(0xFFC2410C) : const Color(0xFFE2E8F0),
                                width: isCurrent ? 1.2 : 1,
                              ),
                              boxShadow: [
                                BoxShadow(
                                  color: Colors.black.withAlpha(4),
                                  blurRadius: 4,
                                  offset: const Offset(0, 1),
                                ),
                              ],
                            ),
                            child: InkWell(
                              onTap: () => _openHistorySession(session),
                              borderRadius: BorderRadius.circular(12),
                              child: Padding(
                                padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 12),
                                child: Row(
                                  crossAxisAlignment: CrossAxisAlignment.center,
                                  children: [
                                    const Icon(
                                      Icons.chat_bubble_outline_rounded,
                                      size: 19,
                                      color: Color(0xFF64748B),
                                    ),
                                    const SizedBox(width: 12),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            session.title,
                                            style: TextStyle(
                                              fontSize: 14.5,
                                              fontWeight: isCurrent ? FontWeight.w700 : FontWeight.w600,
                                              color: isCurrent ? const Color(0xFFC2410C) : const Color(0xFF1E293B),
                                            ),
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                          ),
                                          const SizedBox(height: 3),
                                          Text(
                                            session.formattedTime,
                                            style: const TextStyle(
                                              fontSize: 12,
                                              color: Color(0xFF64748B),
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                    // Trash icon to delete single session
                                    IconButton(
                                      icon: const Icon(
                                        Icons.delete_outline_rounded,
                                        size: 19,
                                        color: Color(0xFF94A3B8),
                                      ),
                                      tooltip: 'Xóa phiên chat',
                                      splashRadius: 18,
                                      visualDensity: VisualDensity.compact,
                                      onPressed: () => _deleteSingleSession(session),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          );
                        },
                      ),
                    ),
        ),

        // Pagination Bar: < 1 2 > (when multiple pages exist)
        if (totalPages > 1)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                InkWell(
                  onTap: currentPage > 1
                      ? () => setState(() => _historyPage = currentPage - 1)
                      : null,
                  borderRadius: BorderRadius.circular(6),
                  child: Container(
                    width: 32,
                    height: 32,
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(6),
                      border: Border.all(color: const Color(0xFFCBD5E1)),
                    ),
                    child: Icon(
                      Icons.chevron_left_rounded,
                      size: 18,
                      color: currentPage > 1 ? const Color(0xFF1E293B) : const Color(0xFFCBD5E1),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                for (int p = 1; p <= totalPages && p <= 5; p++) ...[
                  InkWell(
                    onTap: () => setState(() => _historyPage = p),
                    borderRadius: BorderRadius.circular(6),
                    child: Container(
                      width: 32,
                      height: 32,
                      decoration: BoxDecoration(
                        color: p == currentPage ? const Color(0xFFF0907A) : Colors.white,
                        borderRadius: BorderRadius.circular(6),
                        border: Border.all(
                          color: p == currentPage ? const Color(0xFFF0907A) : const Color(0xFFCBD5E1),
                        ),
                      ),
                      alignment: Alignment.center,
                      child: Text(
                        '$p',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                          color: p == currentPage ? Colors.white : const Color(0xFF1E293B),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 6),
                ],
                InkWell(
                  onTap: currentPage < totalPages
                      ? () => setState(() => _historyPage = currentPage + 1)
                      : null,
                  borderRadius: BorderRadius.circular(6),
                  child: Container(
                    width: 32,
                    height: 32,
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(6),
                      border: Border.all(color: const Color(0xFFCBD5E1)),
                    ),
                    child: Icon(
                      Icons.chevron_right_rounded,
                      size: 18,
                      color: currentPage < totalPages ? const Color(0xFF1E293B) : const Color(0xFFCBD5E1),
                    ),
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }

  /// Input area matching the Web screenshot
  Widget _buildInputArea() {
    final drafts = _activeDrafts;
    final hasText = _controller.text.trim().isNotEmpty;
    final hasAttachments = drafts.isNotEmpty;
    final hasUploading = drafts.any((d) => d.isUploading);
    final hasFailed = drafts.any((d) => d.isFailed);
    final aiMediaBlocked = _activeTab == 0 &&
        hasAttachments &&
        (!_aiMediaEnabled ||
            !_aiMediaConsent ||
            (_aiDemoPasswordRequired && _demoPasswordController.text.trim().isEmpty));
    final canSend = (hasText || hasAttachments) &&
        !_isTyping &&
        !_isPollingAiTurn &&
        !hasUploading &&
        !hasFailed &&
        !aiMediaBlocked;
    final charCount = _controller.text.length;
    final isFocusedOrHovered = _inputFocusNode.hasFocus || _isInputHovered;

    return Container(
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border(
          top: BorderSide(color: Color(0xFFE2E8F0), width: 1),
        ),
      ),
      padding: EdgeInsets.only(
        left: 16,
        right: 16,
        top: 8,
        bottom: MediaQuery.of(context).viewInsets.bottom + 10,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (_activeTab == 0 && _aiMediaError != null && _aiMediaError!.isNotEmpty)
            Container(
              width: double.infinity,
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
              decoration: BoxDecoration(
                color: const Color(0xFFFEF2F2),
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: const Color(0xFFFECACA)),
              ),
              child: Text(
                _aiMediaError!,
                style: const TextStyle(fontSize: 12, color: Color(0xFFB91C1C)),
              ),
            ),

          if (drafts.isNotEmpty)
            ChatDraftAttachmentTray(
              items: drafts,
              locked: _isTyping || _isPollingAiTurn,
              onRemove: _removeDraft,
              onRetry: _retryDraft,
            ),

          if (_activeTab == 0 && _aiDrafts.isNotEmpty) ...[
            if (!_aiMediaEnabled)
              Container(
                width: double.infinity,
                margin: const EdgeInsets.only(bottom: 8),
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: const Color(0xFFFFFBEB),
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: const Color(0xFFFDE68A)),
                ),
                child: const Text(
                  'Tính năng tìm kiếm bằng ảnh/video AI hiện đang tạm tắt trên máy chủ.',
                  style: TextStyle(fontSize: 12, color: Color(0xFF92400E)),
                ),
              )
            else
              AiMediaConsentCard(
                remaining: _aiMediaRemaining,
                limit: _aiMediaLimit,
                hasVideo: _aiDrafts.any((d) => d.kind == 'VIDEO'),
                consent: _aiMediaConsent,
                demoPasswordRequired: _aiDemoPasswordRequired,
                demoPasswordController: _demoPasswordController,
                locked: _isTyping || _isPollingAiTurn,
                onConsentChanged: (val) => setState(() => _aiMediaConsent = val),
              ),
          ],

          // "Đính kèm: Tối đa 3 ảnh, 5 MB/ảnh hoặc 1 video MP4, 20 MB, 30 giây." Row matching Web Screenshot
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Row(
              children: [
                InkWell(
                  onTap: (_isTyping || _isPollingAiTurn) ? null : _selectChatMedia,
                  borderRadius: BorderRadius.circular(6),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: const [
                        Icon(
                          Icons.attach_file_rounded,
                          size: 16,
                          color: Color(0xFF1E293B),
                        ),
                        SizedBox(width: 4),
                        Text(
                          'Đính kèm',
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w700,
                            color: Color(0xFF1E293B),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                const Expanded(
                  child: Text(
                    'Tối đa 3 ảnh, 5 MB/ảnh hoặc 1 video MP4, 20 MB, 30 giây.',
                    style: TextStyle(
                      fontSize: 11.5,
                      color: Color(0xFF64748B),
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ],
            ),
          ),

          // Rounded Border Box with hover/focus border color change
          MouseRegion(
            onEnter: (_) => setState(() => _isInputHovered = true),
            onExit: (_) => setState(() => _isInputHovered = false),
            child: Container(
              padding: const EdgeInsets.fromLTRB(14, 10, 10, 8),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(
                  color: isFocusedOrHovered ? const Color(0xFFBA3416) : const Color(0xFFE2E8F0),
                  width: isFocusedOrHovered ? 1.5 : 1.2,
                ),
                boxShadow: _inputFocusNode.hasFocus
                    ? [
                        BoxShadow(
                          color: const Color(0xFFBA3416).withValues(alpha: 0.08),
                          blurRadius: 8,
                          offset: const Offset(0, 2),
                        ),
                      ]
                    : null,
              ),
              child: Column(
                children: [
                  TextField(
                    focusNode: _inputFocusNode,
                    controller: _controller,
                    minLines: 1,
                    maxLines: 4,
                    maxLength: 2000,
                    textInputAction: TextInputAction.send,
                    onSubmitted: canSend ? _handleSend : null,
                    decoration: InputDecoration(
                      hintText: _activeTab == 0
                          ? 'Bạn muốn tìm món gì?'
                          : 'Nhắn tin cho gian hàng...',
                      hintStyle: const TextStyle(
                        fontSize: 14,
                        color: Color(0xFF94A3B8),
                      ),
                      isDense: true,
                      filled: false,
                      fillColor: Colors.transparent,
                      contentPadding: EdgeInsets.zero,
                      border: InputBorder.none,
                      enabledBorder: InputBorder.none,
                      focusedBorder: InputBorder.none,
                      counterText: '',
                    ),
                  ),
                  const SizedBox(height: 6),
                  Row(
                    children: [
                      const Spacer(),
                      // Visual Resizer Indicator (from web screenshot //)
                      const Padding(
                        padding: EdgeInsets.only(right: 8, top: 4),
                        child: Icon(
                          Icons.filter_list,
                          size: 14,
                          color: Color(0xFFCBD5E1),
                        ),
                      ),
                      // Terracotta Circular Send Button with Up Arrow
                      GestureDetector(
                        behavior: HitTestBehavior.opaque,
                        onTap: canSend ? () => _handleSend(_controller.text) : null,
                        child: Container(
                          width: 36,
                          height: 36,
                          decoration: BoxDecoration(
                            color: canSend
                                ? const Color(0xFFBA3416)
                                : const Color(0xFFE6A394),
                            shape: BoxShape.circle,
                          ),
                          child: const Center(
                            child: Icon(
                              Icons.arrow_upward_rounded,
                              color: Colors.white,
                              size: 20,
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),

          const SizedBox(height: 6),

          // Under-Input Info: Character Counter (removed "Enter để gửi...")
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4),
            child: Align(
              alignment: Alignment.centerRight,
              child: Text(
                '$charCount/2000',
                style: const TextStyle(
                  fontSize: 10.5,
                  color: Color(0xFF94A3B8),
                ),
              ),
            ),
          ),

          const SizedBox(height: 6),

          // Centered AI Disclaimer Note (matches web screenshot)
          const Center(
            child: Text(
              'Gợi ý có hỗ trợ AI. Kiểm tra thông tin sản phẩm trước khi mua.',
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 10.5,
                color: Color(0xFF94A3B8),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
