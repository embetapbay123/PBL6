import 'dart:async';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/api_client.dart';
import '../../core/app_theme.dart';
import '../../core/chat_media_utils.dart';
import '../../main.dart';
import '../catalog/product_detail_page.dart';
import 'chat_media_widgets.dart';
import 'chat_uploads.dart';
import 'store_chat_thread.dart';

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
    int? initialTab,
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
        // Plain "Chat" opens the Shop list; asking about a product opens the assistant.
        initialTab: initialTab ??
            (initialPrompt == null && productContext == null ? 1 : 0),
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
        borderRadius: BorderRadius.vertical(top: Radius.circular(4)),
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

class _ChatCenterViewState extends ConsumerState<ChatCenterView>
    with ChatUploads {
  @override
  ChatMediaScope get uploadScope => ChatMediaScope.ai;
  @override
  Future<String?> uploadTarget() async {
    await _ensureSession();
    return _sessionId;
  }

  final TextEditingController _controller = TextEditingController();
  final ScrollController _scrollController = ScrollController();
  final FocusNode _inputFocusNode = FocusNode();
  final TextEditingController _demoPasswordController = TextEditingController();
  final List<Map<String, dynamic>> _messages = [];

  bool _isTyping = false;
  bool _disposed = false;
  String? _sessionId;
  String? _chatKey;
  int _activeTab = 0; // 0: Trợ lý AI, 1: Gian hàng
  bool _showHistory = false;

  List<ChatHistoryItem> _historySessions = [];
  bool _isLoadingHistory = false;
  Object? _historyError;
  final TextEditingController _historySearchController = TextEditingController();
  int _historyPage = 1;
  static const int _historyPageSize = 5;

  // AI Media capabilities & turn polling state
  bool _aiMediaEnabled = true;
  int _aiMediaRemaining = 10;
  int _aiMediaLimit = 10;
  bool _aiDemoPasswordRequired = false;
  bool _aiMediaConsent = false;
  bool _isPollingAiTurn = false;
  String? _pendingAiTurnClientMessageId;
  String? _aiMediaError;

  @override
  void initState() {
    super.initState();
    _activeTab = widget.initialTab;
    _loadHistory();
    _loadAiMediaCapabilities();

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

  Future<void> _loadHistory() async {
    setState(() {
      _isLoadingHistory = true;
      _historyError = null;
    });
    try {
      final client = ref.read(apiProvider);
      final res = await client.listOwnChatSessions(page: 1, size: 20);
      final rawItems = res['items'] as List?;
      if (rawItems != null && rawItems.isNotEmpty) {
        final loaded = <ChatHistoryItem>[];
        for (final raw in rawItems) {
          if (raw is Map) {
            final id = raw['id'].toString();
            final createdAtStr = raw['created_at']?.toString();
            final createdAt = createdAtStr != null
                ? DateTime.tryParse(createdAtStr) ?? DateTime.now()
                : DateTime.now();
            final msgs = (raw['messages']?['items'] as List?) ?? [];
            final title = msgs
                    .whereType<Map>()
                    .where((m) => m['role'] == 'USER')
                    .firstOrNull?['content']
                    ?.toString() ??
                'Tư vấn mua sắm';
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
    } catch (error) {
      _historyError = error;
    }

    if (mounted) {
      setState(() => _isLoadingHistory = false);
    }
  }

  void _saveCurrentSessionToHistory() {
    final sessId = _sessionId;
    if (_messages.isEmpty || sessId == null) return;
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
      drafts.clear();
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
    } catch (error) {
      if (mounted) showChatNotice(errorMessage(error));
      return;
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
    } catch (error) {
      if (mounted) showChatNotice(errorMessage(error));
      return;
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
      drafts.clear();
      _aiMediaConsent = false;
      _aiMediaError = null;
      _messages.clear();
      if (item.messages.isNotEmpty) {
        _messages.addAll(item.messages.map((m) => Map<String, dynamic>.from(m)));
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
            drafts.clear();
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
          const SnackBar(content: Text('Vui lòng nhập mật khẩu dùng thử để sử dụng tìm kiếm bằng ảnh.')),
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

          // 2. Tab Bar: [🤖 Trợ lý AI]  [🏬 Gian hàng]
          _buildTabBar(),

          if (_activeTab == 1)
            Expanded(
              child: StoreChatPanel(
                conversationId: widget.initialConversationId,
                storeId: widget.initialStoreId,
                storeName: widget.initialStoreName,
                orderId: widget.initialOrderId,
                product: widget.initialStoreId == null
                    ? null
                    : widget.productContext,
              ),
            )
          else if (_showHistory)
            Expanded(child: _buildHistoryBody())
          else ...[
            Expanded(child: _buildAiChatBody()),
            _buildInputArea(),
          ],
        ],
      ),
    );
  }

  Widget _buildWindowHeader() {
    return Container(
      height: 48,
      padding: const EdgeInsets.only(left: 16, right: 4),
      color: Colors.white,
      child: Row(
        children: [
          const Expanded(
            child: Text(
              'Chat',
              style: TextStyle(
                fontSize: 18,
                fontWeight: FontWeight.w500,
                color: AppColors.primary,
              ),
            ),
          ),
          if (_activeTab == 0) ...[
            IconButton(
              icon: Icon(_showHistory ? Icons.chat_outlined : Icons.history),
              tooltip: _showHistory ? 'Quay lại trò chuyện' : 'Lịch sử',
              onPressed: () {
                setState(() => _showHistory = !_showHistory);
                if (_showHistory) _loadHistory();
              },
            ),
            IconButton(
              icon: const Icon(Icons.add),
              tooltip: 'Phiên mới',
              onPressed: _startNewSession,
            ),
          ],
          IconButton(
            icon: const Icon(Icons.close),
            tooltip: 'Đóng',
            onPressed: widget.onClose,
          ),
        ],
      ),
    );
  }

  Widget _buildTabBar() {
    return Container(
      color: Colors.white,
      child: Row(
        children: [
          for (final (index, label) in const [(1, 'Shop'), (0, 'Trợ lý AI')])
            Expanded(
              child: Semantics(
                button: true,
                selected: _activeTab == index,
                child: InkWell(
                  onTap: () => setState(() {
                    _activeTab = index;
                    _showHistory = false;
                  }),
                  child: Container(
                    height: 44,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      border: Border(
                        bottom: BorderSide(
                          color: _activeTab == index
                              ? AppColors.primary
                              : AppColors.border,
                          width: _activeTab == index ? 2 : 1,
                        ),
                      ),
                    ),
                    child: Text(
                      label,
                      style: TextStyle(
                        fontSize: 14,
                        color: _activeTab == index
                            ? AppColors.primary
                            : AppColors.textPrimary,
                      ),
                    ),
                  ),
                ),
              ),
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
                  borderRadius: BorderRadius.circular(4),
                  border: Border.all(color: const Color(0xFFE2E8F0), width: 1),
                ),
                child: Column(
                  children: [
                    // Centered Shopping Bag Squircle Badge
                    Container(
                      width: 64,
                      height: 64,
                      decoration: BoxDecoration(
                        color: const Color(0xFFFAF5EE),
                        borderRadius: BorderRadius.circular(4),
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
                      'Kể một chút về món bạn cần.\nMình sẽ gợi ý sản phẩm phù hợp.',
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

  /// Action Prompt Card with arrow ↗
  Widget _buildPromptActionCard({
    required IconData icon,
    required String label,
    required VoidCallback onTap,
  }) {
    return Material(
      color: Colors.white,
      borderRadius: BorderRadius.circular(4),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(4),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(4),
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
        borderRadius: BorderRadius.circular(4),
        border: Border.all(color: const Color(0xFFE2E8F0)),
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
        : ChatMediaScope.ai;
    final msgTargetId = (msg['targetId'] ??
            msg['sessionId'] ??
            _sessionId)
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
                    borderRadius: BorderRadius.circular(4),
                    border: Border.all(color: const Color(0xFFF3D5C5)),
                  ),
                  child: const Center(
                    child: Icon(Icons.smart_toy_outlined, color: Color(0xFFEE4D2D), size: 15),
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
                    color: isUser ? const Color(0xFFD7F7EF) : Colors.white,
                    borderRadius: BorderRadius.only(
                      topLeft: const Radius.circular(4),
                      topRight: const Radius.circular(4),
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
                                  borderRadius: BorderRadius.circular(4),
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
                                    borderRadius: BorderRadius.circular(4),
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
                            color: const Color(0xFF212121),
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
                              color: const Color(0xFF64748B),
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
                        borderRadius: BorderRadius.circular(4),
                        border: Border.all(color: const Color(0xFFE2E8F0)),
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
                        borderRadius: BorderRadius.circular(4),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            ClipRRect(
                              borderRadius: const BorderRadius.vertical(top: Radius.circular(4)),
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
                                      color: Color(0xFFEE4D2D),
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
          borderRadius: BorderRadius.circular(4),
          border: Border.all(color: const Color(0xFFE2E8F0)),
        ),
        child: const Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            SizedBox(
              width: 12,
              height: 12,
              child: CircularProgressIndicator(strokeWidth: 1.8, color: Color(0xFFEE4D2D)),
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
                  borderRadius: BorderRadius.circular(4),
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
            borderRadius: BorderRadius.circular(4),
            child: Container(
              height: 44,
              width: double.infinity,
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(4),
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
                  borderRadius: BorderRadius.circular(4),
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
                  child: CircularProgressIndicator(color: Color(0xFFEE4D2D)),
                )
              : pageSessions.isEmpty
                  ? Center(
                      child: Text(
                        _historySearchController.text.isNotEmpty
                            ? 'Không tìm thấy phiên phù hợp.'
                            : _historyError != null
                                ? errorMessage(_historyError!)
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
                              borderRadius: BorderRadius.circular(4),
                              border: Border.all(
                                color: isCurrent ? const Color(0xFFC2410C) : const Color(0xFFE2E8F0),
                                width: isCurrent ? 1.2 : 1,
                              ),
                            ),
                            child: InkWell(
                              onTap: () => _openHistorySession(session),
                              borderRadius: BorderRadius.circular(4),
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
                  borderRadius: BorderRadius.circular(4),
                  child: Container(
                    width: 32,
                    height: 32,
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(4),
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
                    borderRadius: BorderRadius.circular(4),
                    child: Container(
                      width: 32,
                      height: 32,
                      decoration: BoxDecoration(
                        color: p == currentPage ? const Color(0xFFF0907A) : Colors.white,
                        borderRadius: BorderRadius.circular(4),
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
                  borderRadius: BorderRadius.circular(4),
                  child: Container(
                    width: 32,
                    height: 32,
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(4),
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
    final hasText = _controller.text.trim().isNotEmpty;
    final hasAttachments = drafts.isNotEmpty;
    final hasUploading = drafts.any((d) => d.isUploading);
    final hasFailed = drafts.any((d) => d.isFailed);
    final aiMediaBlocked = hasAttachments &&
        (!_aiMediaEnabled ||
            !_aiMediaConsent ||
            (_aiDemoPasswordRequired && _demoPasswordController.text.trim().isEmpty));
    final canSend = (hasText || hasAttachments) &&
        !_isTyping &&
        !_isPollingAiTurn &&
        !hasUploading &&
        !hasFailed &&
        !aiMediaBlocked;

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
          if (_aiMediaError != null && _aiMediaError!.isNotEmpty)
            Container(
              width: double.infinity,
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
              decoration: BoxDecoration(
                color: const Color(0xFFFEF2F2),
                borderRadius: BorderRadius.circular(4),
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
              onRemove: removeDraft,
              onRetry: retryDraft,
            ),

          if (drafts.isNotEmpty) ...[
            if (!_aiMediaEnabled)
              Container(
                width: double.infinity,
                margin: const EdgeInsets.only(bottom: 8),
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: const Color(0xFFFFFBEB),
                  borderRadius: BorderRadius.circular(4),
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
                hasVideo: drafts.any((d) => d.kind == 'VIDEO'),
                consent: _aiMediaConsent,
                demoPasswordRequired: _aiDemoPasswordRequired,
                demoPasswordController: _demoPasswordController,
                locked: _isTyping || _isPollingAiTurn,
                onConsentChanged: (val) => setState(() => _aiMediaConsent = val),
              ),
          ],

          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              IconButton(
                tooltip: 'Gửi ảnh hoặc video',
                icon: const Icon(Icons.image_outlined, size: 22),
                onPressed: _isTyping || _isPollingAiTurn ? null : pickMedia,
              ),
              Expanded(
                child: TextField(
                  focusNode: _inputFocusNode,
                  controller: _controller,
                  minLines: 1,
                  maxLines: 4,
                  maxLength: 2000,
                  textInputAction: TextInputAction.send,
                  onSubmitted: canSend ? _handleSend : null,
                  style: const TextStyle(fontSize: 14),
                  decoration: const InputDecoration(
                    hintText: 'Bạn muốn tìm món gì?',
                    counterText: '',
                    filled: false,
                    isDense: true,
                    border: InputBorder.none,
                    enabledBorder: InputBorder.none,
                    focusedBorder: InputBorder.none,
                    contentPadding: EdgeInsets.symmetric(vertical: 14),
                  ),
                ),
              ),
              IconButton(
                tooltip: 'Gửi',
                icon: const Icon(Icons.send_rounded, size: 22),
                color: AppColors.primary,
                disabledColor: const Color(0xFFBFBFBF),
                onPressed: canSend ? () => _handleSend(_controller.text) : null,
              ),
            ],
          ),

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
