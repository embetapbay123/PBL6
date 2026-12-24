import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/app_theme.dart';
import '../../main.dart';
import 'chat_mention.dart';
import 'store_chat_cards.dart';

/// Pin, mute and delete for one conversation. Returns true when something changed.
Future<bool> showConversationMenu(
  BuildContext context,
  WidgetRef ref,
  Map<String, dynamic> thread, {
  VoidCallback? onOpenStore,
  VoidCallback? onDeleted,
}) async {
  final client = ref.read(apiProvider);
  final id = thread['id'].toString();
  final name = thread['store_name']?.toString() ?? 'Shop';
  // An older server sends no pin or mute state.
  final canPrefer = thread['pinned'] != null;
  final pinned = thread['pinned'] == true, muted = thread['muted'] == true;
  final choice = await showModalBottomSheet<String>(
    context: context,
    builder: (sheet) => SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 10),
            child: Text(
              name,
              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w500),
            ),
          ),
          const Divider(height: 1),
          if (canPrefer) ...[
            SwitchListTile(
              value: pinned,
              title: const Text('Ghim hội thoại'),
              onChanged: (_) => Navigator.pop(sheet, 'pin'),
            ),
            SwitchListTile(
              value: muted,
              title: const Text('Tắt thông báo'),
              onChanged: (_) => Navigator.pop(sheet, 'mute'),
            ),
          ],
          if (onOpenStore != null)
            ListTile(
              title: const Text('Xem Shop'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => Navigator.pop(sheet, 'store'),
            ),
          ListTile(
            title: const Text(
              'Xóa hội thoại',
              style: TextStyle(color: Color(0xFFDC2626)),
            ),
            onTap: () => Navigator.pop(sheet, 'delete'),
          ),
        ],
      ),
    ),
  );
  if (choice == null || !context.mounted) return false;
  if (choice == 'store') {
    onOpenStore!();
    return false;
  }
  if (choice == 'delete') {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: const Text('Xóa hội thoại?'),
        content: Text(
          'Tin nhắn với $name sẽ bị xóa khỏi lịch sử của bạn. Tin nhắn mới sẽ mở lại hội thoại.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog, false),
            child: const Text('Hủy'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: const Color(0xFFDC2626),
            ),
            onPressed: () => Navigator.pop(dialog, true),
            child: const Text('Xóa hội thoại'),
          ),
        ],
      ),
    );
    if (confirmed != true) return false;
  }
  try {
    switch (choice) {
      case 'pin':
        thread.addAll(
          await client.updateConversationPreferences(id, pinned: !pinned),
        );
      case 'mute':
        thread.addAll(
          await client.updateConversationPreferences(id, muted: !muted),
        );
      default:
        await client.deleteOwnConversation(id);
        onDeleted?.call();
    }
    if (context.mounted) ref.invalidate(storeUnreadMessagesCountProvider);
    return true;
  } catch (error) {
    if (context.mounted) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(errorMessage(error))));
    }
    return false;
  }
}

class StoreChatList extends ConsumerStatefulWidget {
  const StoreChatList({super.key, required this.onOpen});
  final void Function(Map<String, dynamic> thread) onOpen;

  @override
  ConsumerState<StoreChatList> createState() => _StoreChatListState();
}

class _StoreChatListState extends ConsumerState<StoreChatList> {
  static const _size = 20;
  final _search = TextEditingController();
  Timer? _poll, _typing;
  List<Map<String, dynamic>>? _threads;
  int _pages = 1, _total = 0, _request = 0;
  bool _unread = false, _preferences = false, _loadingMore = false;
  Object? _error;

  @override
  void initState() {
    super.initState();
    _load();
    _poll = Timer.periodic(const Duration(seconds: 10), (_) => _load());
  }

  @override
  void dispose() {
    _poll?.cancel();
    _typing?.cancel();
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final client = ref.read(apiProvider);
    if (!client.isAuthenticated) return;
    final request = ++_request;
    try {
      final rows = <String, Map<String, dynamic>>{};
      var total = 0;
      for (var page = 1; page <= _pages; page++) {
        final result = await client.listOwnConversations(
          page: page,
          size: _size,
          q: _search.text,
          unread: _unread,
        );
        if (!mounted || request != _request) return;
        total = (result['total'] as num?)?.toInt() ?? 0;
        for (final row in (result['items'] as List? ?? const [])) {
          if (row is Map) {
            rows[row['id'].toString()] = Map<String, dynamic>.from(row);
          }
        }
      }
      setState(() {
        _threads = rows.values.toList();
        _total = total;
        _error = null;
        _loadingMore = false;
        _preferences |= rows.values.any((row) => row['pinned'] != null);
      });
      ref.invalidate(storeUnreadMessagesCountProvider);
    } catch (error) {
      if (!mounted || request != _request) return;
      setState(() {
        _error = error;
        _loadingMore = false;
      });
    }
  }

  void _restart() {
    setState(() {
      _pages = 1;
      _threads = null;
      _error = null;
    });
    _load();
  }

  Widget _filterButton(String label, bool unread) {
    final on = _unread == unread;
    return Semantics(
      button: true,
      selected: on,
      child: InkWell(
        onTap: on
            ? null
            : () {
                _unread = unread;
                _restart();
              },
        child: Container(
          height: 40,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            border: Border(
              bottom: BorderSide(
                color: on ? AppColors.primary : Colors.transparent,
                width: 2,
              ),
            ),
          ),
          child: Text(
            label,
            style: TextStyle(
              fontSize: 14,
              color: on ? AppColors.primary : AppColors.textPrimary,
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final threads = _threads;
    return ColoredBox(
      color: Colors.white,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 10, 12, 8),
            child: SizedBox(
              height: 36,
              child: TextField(
                controller: _search,
                maxLength: 200,
                style: const TextStyle(fontSize: 14),
                textInputAction: TextInputAction.search,
                onSubmitted: (_) {
                  _typing?.cancel();
                  _restart();
                },
                onChanged: (_) {
                  _typing?.cancel();
                  _typing = Timer(
                    const Duration(milliseconds: 300),
                    _restart,
                  );
                },
                decoration: InputDecoration(
                  counterText: '',
                  hintText: 'Tìm theo tên Shop, tin nhắn',
                  prefixIcon: const Icon(Icons.search, size: 18),
                  contentPadding: EdgeInsets.zero,
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(4),
                    borderSide: const BorderSide(color: AppColors.border),
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(4),
                    borderSide: const BorderSide(color: AppColors.border),
                  ),
                ),
              ),
            ),
          ),
          if (_preferences)
            Row(
              children: [
                Expanded(child: _filterButton('Tất cả', false)),
                Expanded(child: _filterButton('Chưa đọc', true)),
              ],
            ),
          const Divider(height: 1),
          if (_error != null && threads != null)
            Container(
              width: double.infinity,
              color: const Color(0xFFFFFBEB),
              padding: const EdgeInsets.all(8),
              child: Text(
                errorMessage(_error!),
                style: const TextStyle(fontSize: 12),
              ),
            ),
          Expanded(
            child: threads == null
                ? Center(
                    child: _error == null
                        ? const CircularProgressIndicator()
                        : Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(errorMessage(_error!)),
                              const SizedBox(height: 8),
                              OutlinedButton(
                                onPressed: _restart,
                                child: const Text('Thử lại'),
                              ),
                            ],
                          ),
                  )
                : threads.isEmpty
                    ? _empty()
                    : RefreshIndicator(
                        onRefresh: _load,
                        child: ListView.separated(
                          itemCount: threads.length +
                              (threads.length < _total ? 1 : 0),
                          separatorBuilder: (_, _) =>
                              const Divider(height: 1, indent: 64),
                          itemBuilder: (context, index) =>
                              index == threads.length
                                  ? TextButton(
                                      onPressed: _loadingMore
                                          ? null
                                          : () {
                                              setState(() {
                                                _pages++;
                                                _loadingMore = true;
                                              });
                                              _load();
                                            },
                                      child: Text(
                                        _loadingMore ? 'Đang tải…' : 'Xem thêm',
                                      ),
                                    )
                                  : _row(threads[index]),
                        ),
                      ),
          ),
        ],
      ),
    );
  }

  Widget _empty() => Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(
                Icons.chat_bubble_outline,
                size: 40,
                color: AppColors.textMuted,
              ),
              const SizedBox(height: 12),
              Text(
                _search.text.trim().isNotEmpty
                    ? 'Không tìm thấy hội thoại phù hợp.'
                    : _unread
                        ? 'Bạn đã đọc hết tin nhắn.'
                        : 'Chưa có hội thoại. Mở một sản phẩm và bấm Chat ngay để hỏi Shop.',
                textAlign: TextAlign.center,
                style: const TextStyle(color: AppColors.textSecondary),
              ),
            ],
          ),
        ),
      );

  Widget _row(Map<String, dynamic> thread) {
    final name = thread['store_name']?.toString() ?? 'Shop';
    final unread = (thread['unread_count'] as num?)?.toInt() ?? 0;
    final muted = thread['muted'] == true;
    return InkWell(
      onTap: () => widget.onOpen(thread),
      onLongPress: () async {
        if (await showConversationMenu(context, ref, thread) && mounted) {
          _load();
        }
      },
      child: ColoredBox(
        color: thread['pinned'] == true
            ? const Color(0xFFFAFAFA)
            : Colors.transparent,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          child: Row(
            children: [
              ChatAvatar(name: name),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 14,
                              fontWeight:
                                  unread > 0 ? FontWeight.w700 : FontWeight.w400,
                            ),
                          ),
                        ),
                        if (thread['pinned'] == true)
                          const Icon(
                            Icons.push_pin,
                            size: 14,
                            color: AppColors.textMuted,
                            semanticLabel: 'Đã ghim',
                          ),
                        const SizedBox(width: 4),
                        Text(
                          listDate(thread['updated_at']),
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.textMuted,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 3),
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            previewText(thread['last_message']?.toString())
                                .replaceAll('\n', ' '),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 13,
                              color: AppColors.textSecondary,
                            ),
                          ),
                        ),
                        if (muted)
                          const Icon(
                            Icons.notifications_off_outlined,
                            size: 14,
                            color: AppColors.textMuted,
                            semanticLabel: 'Đã tắt thông báo',
                          ),
                        if (unread > 0)
                          Container(
                            margin: const EdgeInsets.only(left: 6),
                            constraints: const BoxConstraints(minWidth: 18),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 5,
                              vertical: 1,
                            ),
                            decoration: BoxDecoration(
                              color: muted
                                  ? const Color(0xFFB4B4B4)
                                  : AppColors.primary,
                              borderRadius: BorderRadius.circular(4),
                            ),
                            child: Text(
                              unread > 99 ? '99+' : '$unread',
                              semanticsLabel: '$unread tin chưa đọc',
                              textAlign: TextAlign.center,
                              style: const TextStyle(
                                fontSize: 11,
                                color: Colors.white,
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
  }
}
