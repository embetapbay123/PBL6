import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/app_theme.dart';
import '../../core/chat_media_utils.dart';
import '../../core/labels.dart';
import '../../main.dart';
import '../store/store_page.dart';
import 'chat_media_widgets.dart';
import 'chat_mention.dart';
import 'chat_uploads.dart';
import 'store_chat_cards.dart';
import 'store_chat_list.dart';

/// The list of Shops the buyer has written to, and the conversation opened from it.
class StoreChatPanel extends StatefulWidget {
  const StoreChatPanel({
    super.key,
    this.conversationId,
    this.storeId,
    this.storeName,
    this.orderId,
    this.product,
  });
  final String? conversationId;
  final String? storeId;
  final String? storeName;
  final String? orderId;
  final Map<String, dynamic>? product;

  @override
  State<StoreChatPanel> createState() => _StoreChatPanelState();
}

class _StoreChatPanelState extends State<StoreChatPanel> {
  Map<String, dynamic>? _thread;
  late bool _direct = (widget.conversationId ?? widget.storeId ?? '').isNotEmpty;

  @override
  Widget build(BuildContext context) {
    final thread = _thread;
    if (thread == null && !_direct) {
      return StoreChatList(onOpen: (row) => setState(() => _thread = row));
    }
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _back();
      },
      child: thread != null
          ? StoreChatThread(
              key: ValueKey(thread['id']),
              thread: thread,
              conversationId: thread['id'].toString(),
              onBack: _back,
            )
          : StoreChatThread(
              conversationId: widget.conversationId,
              storeId: widget.storeId,
              storeName: widget.storeName,
              orderId: widget.orderId,
              product: widget.product,
              onBack: _back,
            ),
    );
  }

  void _back() => setState(() {
        _thread = null;
        _direct = false;
      });
}

/// A message on its way to the server. A retry keeps the same id so it is stored once.
class _Outgoing {
  _Outgoing({
    required this.content,
    required this.orderId,
    required this.files,
  });
  final String clientId = generateUuidV4();
  final String content;
  final String? orderId;
  final List<ChatDraftAttachment> files;
  final String at = DateTime.now().toUtc().toIso8601String();
  String? error;
}

class StoreChatThread extends ConsumerStatefulWidget {
  const StoreChatThread({
    super.key,
    this.conversationId,
    this.storeId,
    this.storeName,
    this.orderId,
    this.product,
    this.thread,
    required this.onBack,
  });
  final String? conversationId;
  final String? storeId;
  final String? storeName;
  final String? orderId;
  final Map<String, dynamic>? product;
  final Map<String, dynamic>? thread;
  final VoidCallback onBack;

  @override
  ConsumerState<StoreChatThread> createState() => _StoreChatThreadState();
}

class _StoreChatThreadState extends ConsumerState<StoreChatThread>
    with ChatUploads {
  static const _size = 50;
  final _text = TextEditingController();
  final _scroll = ScrollController();
  final _outgoing = <_Outgoing>[];
  Timer? _poll;
  late String? _id = widget.conversationId;
  late Map<String, dynamic>? _thread = widget.thread;
  late String? _order = widget.orderId;
  late Map<String, dynamic>? _product = widget.product;
  final _messages = <String, Map<String, dynamic>>{};
  int _page = 1;
  bool _loaded = false, _more = false, _loadingMore = false, _reading = false;
  Object? _error;

  @override
  ChatMediaScope get uploadScope => ChatMediaScope.customer;
  @override
  Future<String?> uploadTarget() async => _id;

  String get _name =>
      _thread?['store_name']?.toString() ?? widget.storeName ?? 'Shop';
  String? get _storeId => _thread?['store_id']?.toString() ?? widget.storeId;

  @override
  void initState() {
    super.initState();
    _text.addListener(() => setState(() {}));
    _scroll.addListener(() {
      // The newest message is at offset 0, older ones are above it.
      if (_scroll.position.extentAfter < 200) _loadOlder();
    });
    _read();
    _poll = Timer.periodic(const Duration(seconds: 10), (_) => _read());
  }

  @override
  void dispose() {
    _poll?.cancel();
    _text.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _read() async {
    if (_reading) return;
    _reading = true;
    final client = ref.read(apiProvider);
    try {
      if (_id == null) {
        final started = await client.startStoreConversation(
          widget.storeId!,
          orderId: widget.orderId,
        );
        _id = started['id'].toString();
        if (!mounted) return;
      }
      final result =
          await client.listOwnConversationMessages(_id!, page: 1, size: _size);
      if (!mounted) return;
      setState(() {
        _merge(result);
        if (!_loaded) _more = _messages.length < _count(result);
        _loaded = true;
        _error = null;
      });
      // Reading the newest page clears the unread marker on the server.
      ref.invalidate(storeUnreadMessagesCountProvider);
    } catch (error) {
      if (mounted) setState(() => _error = error);
    } finally {
      _reading = false;
    }
  }

  int _count(Map result) => (result['total'] as num?)?.toInt() ?? 0;

  void _merge(Map result) {
    for (final item in (result['items'] as List? ?? const [])) {
      if (item is Map) {
        _messages[item['id'].toString()] = Map<String, dynamic>.from(item);
      }
    }
    final conversation = result['conversation'];
    if (conversation is Map) {
      _thread = {...?_thread, ...Map<String, dynamic>.from(conversation)};
    }
  }

  Future<void> _loadOlder() async {
    if (!_loaded || !_more || _loadingMore) return;
    setState(() => _loadingMore = true);
    try {
      final result = await ref
          .read(apiProvider)
          .listOwnConversationMessages(_id!, page: _page + 1, size: _size);
      if (!mounted) return;
      setState(() {
        _page++;
        _merge(result);
        _more = _page * _size < _count(result);
      });
    } catch (error) {
      if (mounted) showChatNotice(errorMessage(error));
    } finally {
      if (mounted) setState(() => _loadingMore = false);
    }
  }

  String _productMessage(Map product, String words) =>
      'Sản phẩm: ${product['title'].toString().replaceAll(RegExp(r'\s+'), ' ').trim()}\n'
      '${ref.read(apiProvider).webLink('/products/${product['id']}')}\n\n$words'
          .trim();

  bool get _canSend =>
      _loaded &&
      (_text.text.trim().isNotEmpty || drafts.isNotEmpty || _product != null) &&
      drafts.every((file) => file.stage == 'READY');

  void _submit() {
    if (!_canSend) return;
    final words = _text.text.trim();
    final content =
        _product == null ? words : _productMessage(_product!, words);
    if (content.length > 2000) {
      showChatNotice('Tin nhắn tối đa 2.000 ký tự.');
      return;
    }
    final message =
        _Outgoing(content: content, orderId: _order, files: [...drafts]);
    setState(() {
      _text.clear();
      drafts.clear();
      _order = null;
      _product = null;
    });
    _deliver(message);
  }

  Future<void> _deliver(_Outgoing message) async {
    setState(() {
      message.error = null;
      if (!_outgoing.contains(message)) _outgoing.insert(0, message);
    });
    if (_scroll.hasClients) _scroll.jumpTo(0);
    try {
      final saved = await ref.read(apiProvider).sendOwnConversationMessage(
            _id!,
            content: message.content,
            clientMessageId: message.clientId,
            orderId: message.orderId,
            attachmentIds: [for (final file in message.files) ?file.assetId],
          );
      if (!mounted) return;
      setState(() {
        _outgoing.remove(message);
        if (saved['id'] != null) _messages[saved['id'].toString()] = saved;
      });
    } catch (error) {
      if (mounted) setState(() => message.error = errorMessage(error));
    }
  }

  Future<void> _menu() async {
    final id = _id;
    if (id == null) return;
    final row = {...?_thread, 'id': id};
    if (row['pinned'] == null) {
      // Opened from an order or a product: the pin and mute state is only on the list.
      try {
        final found =
            await ref.read(apiProvider).listOwnConversations(size: 20, q: _name);
        for (final item in (found['items'] as List? ?? const [])) {
          if (item is Map && item['id'] == id) {
            row.addAll(Map<String, dynamic>.from(item));
          }
        }
      } catch (_) {
        // The menu still offers the Shop page and delete.
      }
      if (!mounted) return;
    }
    final storeId = _storeId;
    if (await showConversationMenu(
          context,
          ref,
          row,
          onOpenStore: storeId == null ? null : _openStore,
          onDeleted: widget.onBack,
        ) &&
        mounted) {
      setState(() => _thread = row);
    }
  }

  void _openStore() => Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => StorePage(shopId: _storeId!, shopName: _name),
        ),
      );

  List<Map<String, dynamic>> get _sorted => _messages.values.toList()
    ..sort((a, b) {
      final order =
          b['created_at'].toString().compareTo(a['created_at'].toString());
      return order != 0
          ? order
          : b['id'].toString().compareTo(a['id'].toString());
    });

  ChatTopic? _topic(List<Map<String, dynamic>> messages) {
    for (final message in messages) {
      if (message['order_id'] != null) {
        return (
          orderId: message['order_id'].toString(),
          productId: null,
          title: '',
        );
      }
      final product = message['sender_side'] == 'CUSTOMER'
          ? productMention(message['content']?.toString() ?? '')
          : null;
      if (product != null) {
        return (orderId: null, productId: product.id, title: product.title);
      }
    }
    final last = _thread?['last_order_id']?.toString();
    return last == null ? null : (orderId: last, productId: null, title: '');
  }

  @override
  Widget build(BuildContext context) {
    final messages = _sorted, topic = _topic(messages);
    return Column(
      children: [
        Container(
          height: 52,
          color: Colors.white,
          child: Row(
            children: [
              IconButton(
                tooltip: 'Quay lại danh sách',
                icon: const Icon(Icons.arrow_back, size: 22),
                onPressed: widget.onBack,
              ),
              ChatAvatar(name: _name, size: 32),
              const SizedBox(width: 10),
              Expanded(
                child: InkWell(
                  onTap: _storeId == null ? null : _openStore,
                  child: Text(
                    _name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ),
              ),
              if (_thread?['muted'] == true)
                const Icon(
                  Icons.notifications_off_outlined,
                  size: 16,
                  color: AppColors.textMuted,
                ),
              IconButton(
                tooltip: 'Tùy chọn hội thoại',
                icon: const Icon(Icons.more_vert, size: 22),
                onPressed: _loaded ? _menu : null,
              ),
            ],
          ),
        ),
        const Divider(height: 1),
        if (topic != null) ChatTopicBar(topic: topic),
        if (_error != null && _loaded)
          Container(
            width: double.infinity,
            color: const Color(0xFFFFFBEB),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            child: Text(
              'Chưa tải được tin mới. ${errorMessage(_error!)}',
              style: const TextStyle(fontSize: 12),
            ),
          ),
        Expanded(
          child: ColoredBox(
            color: const Color(0xFFF0F0F0),
            child: !_loaded
                ? Center(
                    child: _error == null
                        ? const CircularProgressIndicator()
                        : Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(errorMessage(_error!)),
                              const SizedBox(height: 8),
                              OutlinedButton(
                                onPressed: () {
                                  setState(() => _error = null);
                                  _read();
                                },
                                child: const Text('Thử lại'),
                              ),
                            ],
                          ),
                  )
                : messages.isEmpty && _outgoing.isEmpty
                    ? const Center(
                        child: Text(
                          'Gửi tin nhắn đầu tiên cho Shop.',
                          style: TextStyle(color: AppColors.textSecondary),
                        ),
                      )
                    : _log(messages),
          ),
        ),
        _composer(),
      ],
    );
  }

  Widget _log(List<Map<String, dynamic>> messages) {
    final count = _outgoing.length + messages.length;
    return ListView.builder(
      controller: _scroll,
      reverse: true,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
      itemCount: count + (_loadingMore ? 1 : 0),
      itemBuilder: (context, index) {
        if (index == count) {
          return const Padding(
            padding: EdgeInsets.all(12),
            child: Center(
              child: SizedBox.square(
                dimension: 20,
                child: CircularProgressIndicator(strokeWidth: 2),
              ),
            ),
          );
        }
        if (index < _outgoing.length) return _outgoingRow(_outgoing[index]);
        final position = index - _outgoing.length;
        final message = messages[position];
        final day = dayLabel(message['created_at']);
        final first = position == messages.length - 1 ||
            dayLabel(messages[position + 1]['created_at']) != day;
        return Column(
          children: [
            if (first)
              Container(
                margin: const EdgeInsets.only(bottom: 12, top: 4),
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                decoration: BoxDecoration(
                  color: const Color(0xFFFAFAFA),
                  borderRadius: BorderRadius.circular(4),
                ),
                child: Text(
                  day,
                  style: const TextStyle(
                    fontSize: 12,
                    color: AppColors.textSecondary,
                  ),
                ),
              ),
            _message(
              own: message['sender_side'] == 'CUSTOMER',
              content: message['content']?.toString() ?? '',
              orderId: message['order_id']?.toString(),
              at: message['created_at'],
              attachments: [
                for (final file in (message['attachments'] as List? ?? const []))
                  if (file is Map)
                    ChatPrivateAttachmentView(
                      apiClient: ref.read(apiProvider),
                      scope: ChatMediaScope.customer,
                      targetId: _id!,
                      attachment: Map<String, dynamic>.from(file),
                    ),
              ],
            ),
          ],
        );
      },
    );
  }

  Widget _outgoingRow(_Outgoing message) => Column(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          _message(
            own: true,
            content: message.content,
            orderId: message.orderId,
            at: message.at,
            attachments: [
              for (final file in message.files)
                if (file.kind == 'IMAGE')
                  Image.memory(file.bytes, width: 84, height: 84, fit: BoxFit.cover)
                else
                  const Icon(Icons.videocam_outlined, size: 40),
            ],
          ),
          if (message.error == null)
            const Padding(
              padding: EdgeInsets.only(bottom: 8),
              child: Text(
                'Đang gửi…',
                style: TextStyle(fontSize: 12, color: AppColors.textMuted),
              ),
            )
          else
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Wrap(
                alignment: WrapAlignment.end,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text(
                    'Chưa gửi được. ${message.error}',
                    textAlign: TextAlign.right,
                    style:
                        const TextStyle(fontSize: 12, color: Color(0xFFDC2626)),
                  ),
                  TextButton(
                    onPressed: () => _deliver(message),
                    child: const Text('Gửi lại'),
                  ),
                  TextButton(
                    onPressed: () => setState(() => _outgoing.remove(message)),
                    child: const Text('Bỏ tin này'),
                  ),
                ],
              ),
            ),
        ],
      );

  Widget _message({
    required bool own,
    required String content,
    required String? orderId,
    required Object? at,
    required List<Widget> attachments,
  }) {
    final product = productMention(content);
    final text = product == null ? content : product.text;
    final blocks = [
      if (orderId != null) ChatOrderCard(orderId: orderId),
      if (product != null)
        ChatProductCard(productId: product.id, title: product.title),
      if (text.trim().isNotEmpty || attachments.isNotEmpty)
        Container(
          constraints: BoxConstraints(
            maxWidth: (MediaQuery.sizeOf(context).width * 0.76).clamp(200, 420),
          ),
          padding: const EdgeInsets.fromLTRB(10, 8, 10, 6),
          decoration: BoxDecoration(
            color: own ? const Color(0xFFD7F7EF) : Colors.white,
            borderRadius: BorderRadius.circular(4),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              if (attachments.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(bottom: 4),
                  child: Wrap(spacing: 6, runSpacing: 6, children: attachments),
                ),
              if (text.trim().isNotEmpty)
                Text(
                  text,
                  style: const TextStyle(
                    fontSize: 14,
                    height: 1.35,
                    color: Color(0xFF212121),
                  ),
                ),
              Text(
                clock(at),
                style: const TextStyle(fontSize: 11, color: AppColors.textMuted),
              ),
            ],
          ),
        ),
    ];
    return Align(
      alignment: own ? Alignment.centerRight : Alignment.centerLeft,
      child: Column(
        crossAxisAlignment:
            own ? CrossAxisAlignment.end : CrossAxisAlignment.start,
        children: [
          for (final block in blocks)
            Padding(padding: const EdgeInsets.only(bottom: 8), child: block),
        ],
      ),
    );
  }

  Widget _attached(String label, VoidCallback onRemove) => Container(
        margin: const EdgeInsets.fromLTRB(12, 8, 12, 0),
        padding: const EdgeInsets.only(left: 10),
        color: const Color(0xFFF8F8F8),
        child: Row(
          children: [
            Expanded(
              child: Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontSize: 12,
                  color: AppColors.textSecondary,
                ),
              ),
            ),
            IconButton(
              tooltip: 'Bỏ $label',
              icon: const Icon(Icons.close, size: 16),
              visualDensity: VisualDensity.compact,
              onPressed: onRemove,
            ),
          ],
        ),
      );

  Widget _tool(IconData icon, String label, Future<void> Function() onTap) =>
      IconButton(
        tooltip: label,
        icon: Icon(icon, size: 22, color: const Color(0xFF666666)),
        onPressed: _loaded ? onTap : null,
      );

  Widget _composer() {
    final storeId = _storeId;
    return Container(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border(top: BorderSide(color: AppColors.border)),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (_order != null)
            _attached(
              'Đơn hàng ${orderCode(_order!)}',
              () => setState(() => _order = null),
            ),
          if (_product != null)
            _attached(
              'Sản phẩm: ${_product!['title'] ?? ''}',
              () => setState(() => _product = null),
            ),
          if (drafts.isNotEmpty)
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
              child: ChatDraftAttachmentTray(
                items: drafts,
                locked: false,
                onRemove: removeDraft,
                onRetry: retryDraft,
              ),
            ),
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 4, 12, 0),
            child: TextField(
              controller: _text,
              minLines: 1,
              maxLines: 4,
              maxLength: 2000,
              style: const TextStyle(fontSize: 14),
              decoration: const InputDecoration(
                hintText: 'Nhập nội dung tin nhắn',
                counterText: '',
                filled: false,
                border: InputBorder.none,
                enabledBorder: InputBorder.none,
                focusedBorder: InputBorder.none,
                contentPadding: EdgeInsets.symmetric(vertical: 8),
              ),
            ),
          ),
          Row(
            children: [
              _tool(Icons.image_outlined, 'Gửi ảnh hoặc video', pickMedia),
              if (storeId != null) ...[
                _tool(Icons.shopping_bag_outlined, 'Gửi sản phẩm', () async {
                  final product = await pickChatProduct(context, storeId);
                  if (product == null || !mounted) return;
                  await _deliver(
                    _Outgoing(
                      content: _productMessage(product, ''),
                      orderId: null,
                      files: const [],
                    ),
                  );
                }),
                _tool(Icons.receipt_long_outlined, 'Chọn đơn hàng', () async {
                  final order = await pickChatOrder(context, storeId);
                  if (order == null || !mounted) return;
                  setState(() => _order = order['id'].toString());
                }),
              ],
              const Spacer(),
              IconButton(
                tooltip: 'Gửi',
                icon: const Icon(Icons.send_rounded, size: 22),
                color: AppColors.primary,
                disabledColor: const Color(0xFFBFBFBF),
                onPressed: _canSend ? _submit : null,
              ),
              const SizedBox(width: 4),
            ],
          ),
        ],
      ),
    );
  }
}
