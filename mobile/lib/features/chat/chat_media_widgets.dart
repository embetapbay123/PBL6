import 'dart:typed_data';
import 'package:flutter/material.dart';
import '../../core/api_client.dart';
import '../../core/chat_media_utils.dart';

class ChatDraftAttachment {
  ChatDraftAttachment({
    required this.clientUploadId,
    required this.filename,
    required this.bytes,
    required this.kind,
    this.stage = 'UPLOADING',
    this.progress = 0.0,
    this.asset,
    this.errorMessage,
  });

  final String clientUploadId;
  final String filename;
  final Uint8List bytes;
  final String kind; // 'IMAGE' | 'VIDEO'
  String stage; // 'UPLOADING' | 'PROCESSING' | 'READY' | 'ERROR'
  double progress;
  Map<String, dynamic>? asset;
  String? errorMessage;

  String? get assetId => asset?['id']?.toString();
  bool get isUploading => stage == 'UPLOADING' || stage == 'PROCESSING';
  bool get isFailed => stage == 'FAILED' || stage == 'ERROR';
  bool get isReady => stage == 'READY';
}

/// Authenticated private media viewer matching Web `ChatAttachmentView`.
class ChatPrivateAttachmentView extends StatefulWidget {
  const ChatPrivateAttachmentView({
    super.key,
    required this.apiClient,
    required this.scope,
    required this.targetId,
    required this.attachment,
    this.isUserBubble = false,
  });

  final ApiClient apiClient;
  final ChatMediaScope scope;
  final String targetId;
  final Map<String, dynamic> attachment;
  final bool isUserBubble;

  @override
  State<ChatPrivateAttachmentView> createState() =>
      _ChatPrivateAttachmentViewState();
}

class _ChatPrivateAttachmentViewState extends State<ChatPrivateAttachmentView> {
  static final Map<String, Uint8List> _memoryCache = {};

  Uint8List? _bytes;
  String? _error;
  bool _loading = false;

  String get _assetId => widget.attachment['id']?.toString() ?? '';
  String get _kind => widget.attachment['kind']?.toString() ?? 'IMAGE';
  String get _status => widget.attachment['status']?.toString() ?? 'READY';
  String get _cacheKey =>
      '${widget.scope.name}:${widget.targetId}:$_assetId:${_kind == 'VIDEO' ? 'preview' : 'full'}';

  @override
  void initState() {
    super.initState();
    _loadMedia();
  }

  @override
  void didUpdateWidget(covariant ChatPrivateAttachmentView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.attachment['id'] != widget.attachment['id'] ||
        oldWidget.targetId != widget.targetId ||
        oldWidget.attachment['status'] != widget.attachment['status']) {
      _bytes = null;
      _error = null;
      _loadMedia();
    }
  }

  Future<void> _loadMedia() async {
    if (_status != 'READY' || _assetId.isEmpty || widget.targetId.isEmpty) {
      return;
    }
    final cached = _memoryCache[_cacheKey];
    if (cached != null) {
      if (mounted) setState(() => _bytes = cached);
      return;
    }

    if (mounted) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }

    try {
      final data = await widget.apiClient.readChatAttachmentBytes(
        widget.scope,
        widget.targetId,
        _assetId,
        preview: _kind == 'VIDEO',
      );
      if (_memoryCache.length >= 60) {
        _memoryCache.remove(_memoryCache.keys.first);
      }
      _memoryCache[_cacheKey] = data;
      if (mounted) {
        setState(() {
          _bytes = data;
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = _kind == 'VIDEO' ? null : 'Không tải được ảnh';
          _loading = false;
        });
      }
    }
  }

  void _openFullImage() {
    if (_bytes == null) return;
    showDialog<void>(
      context: context,
      builder: (ctx) => Dialog(
        backgroundColor: Colors.black,
        insetPadding: const EdgeInsets.all(12),
        child: Stack(
          children: [
            InteractiveViewer(
              minScale: 0.8,
              maxScale: 4.0,
              child: Center(
                child: Image.memory(_bytes!, fit: BoxFit.contain),
              ),
            ),
            Positioned(
              top: 8,
              right: 8,
              child: IconButton(
                style: IconButton.styleFrom(backgroundColor: Colors.black54),
                icon: const Icon(Icons.close, color: Colors.white),
                onPressed: () => Navigator.pop(ctx),
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (_status != 'READY') {
      return Text(
        'Tệp không còn sẵn sàng.',
        style: TextStyle(
          fontSize: 11.5,
          color: widget.isUserBubble ? Colors.white70 : const Color(0xFF64748B),
        ),
      );
    }

    if (_kind == 'VIDEO') {
      final rawBytes =
          (widget.attachment['stored_bytes'] as num?)?.toInt() ??
              (widget.attachment['expected_bytes'] as num?)?.toInt() ??
              0;
      final mb = (rawBytes / (1024 * 1024)).clamp(0.1, 999.0);
      return Container(
        width: 170,
        padding: const EdgeInsets.all(8),
        decoration: BoxDecoration(
          color: widget.isUserBubble
              ? Colors.white.withValues(alpha: 0.16)
              : const Color(0xFFF8FAFC),
          borderRadius: BorderRadius.circular(4),
          border: Border.all(
            color: widget.isUserBubble
                ? Colors.white30
                : const Color(0xFFE2E8F0),
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (_bytes != null)
              ClipRRect(
                borderRadius: BorderRadius.circular(4),
                child: Image.memory(
                  _bytes!,
                  width: 154,
                  height: 86,
                  fit: BoxFit.cover,
                ),
              ),
            if (_bytes != null) const SizedBox(height: 6),
            Row(
              children: [
                Icon(
                  Icons.videocam_rounded,
                  size: 16,
                  color: widget.isUserBubble
                      ? Colors.white
                      : const Color(0xFFEE4D2D),
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    'Video MP4 · ${mb.toStringAsFixed(1)} MB',
                    style: TextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w600,
                      color: widget.isUserBubble
                          ? Colors.white
                          : const Color(0xFF1E293B),
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ],
            ),
          ],
        ),
      );
    }

    if (_loading) {
      return Container(
        width: 84,
        height: 84,
        decoration: BoxDecoration(
          color: widget.isUserBubble ? Colors.white12 : const Color(0xFFF1F5F9),
          borderRadius: BorderRadius.circular(4),
        ),
        child: const Center(
          child: SizedBox(
            width: 18,
            height: 18,
            child: CircularProgressIndicator(strokeWidth: 2),
          ),
        ),
      );
    }

    if (_error != null) {
      return InkWell(
        onTap: _loadMedia,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(
            color: Colors.black12,
            borderRadius: BorderRadius.circular(4),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.refresh_rounded, size: 14, color: Colors.white),
              const SizedBox(width: 4),
              Text(
                _error!,
                style: TextStyle(
                  fontSize: 11,
                  color: widget.isUserBubble
                      ? Colors.white
                      : const Color(0xFFDC2626),
                ),
              ),
            ],
          ),
        ),
      );
    }

    if (_bytes == null) return const SizedBox.shrink();

    return GestureDetector(
      onTap: _openFullImage,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(4),
        child: Image.memory(
          _bytes!,
          width: 92,
          height: 92,
          fit: BoxFit.cover,
        ),
      ),
    );
  }
}

/// Draft attachment upload tray matching Web `ChatUploadTray`.
class ChatDraftAttachmentTray extends StatelessWidget {
  const ChatDraftAttachmentTray({
    super.key,
    required this.items,
    required this.locked,
    required this.onRemove,
    required this.onRetry,
  });

  final List<ChatDraftAttachment> items;
  final bool locked;
  final void Function(ChatDraftAttachment item) onRemove;
  final void Function(ChatDraftAttachment item) onRetry;

  @override
  Widget build(BuildContext context) {
    if (items.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Column(
        children: items.map((item) {
          final statusText = item.stage == 'UPLOADING'
              ? 'Đang tải ${(item.progress * 100).round()}%'
              : item.stage == 'PROCESSING'
                  ? 'Đang xử lý...'
                  : item.stage == 'READY'
                      ? 'Sẵn sàng gửi'
                      : (item.errorMessage ?? 'Chưa tải được');
          final isError = item.stage == 'ERROR';

          return Container(
            margin: const EdgeInsets.only(bottom: 6),
            padding: const EdgeInsets.all(6),
            decoration: BoxDecoration(
              color: const Color(0xFFF8FAFC),
              borderRadius: BorderRadius.circular(4),
              border: Border.all(
                color: isError
                    ? const Color(0xFFFCA5A5)
                    : const Color(0xFFE2E8F0),
              ),
            ),
            child: Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(4),
                  child: Container(
                    width: 44,
                    height: 44,
                    color: const Color(0xFFE2E8F0),
                    child: item.kind == 'IMAGE'
                        ? Image.memory(item.bytes, fit: BoxFit.cover)
                        : const Center(
                            child: Icon(
                              Icons.videocam_rounded,
                              size: 22,
                              color: Color(0xFFEE4D2D),
                            ),
                          ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        item.filename,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: Color(0xFF1E293B),
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        statusText,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 11,
                          color: isError
                              ? const Color(0xFFDC2626)
                              : (item.stage == 'READY'
                                  ? const Color(0xFF059669)
                                  : const Color(0xFF64748B)),
                        ),
                      ),
                      if (item.stage == 'UPLOADING') ...[
                        const SizedBox(height: 4),
                        LinearProgressIndicator(
                          value: item.progress > 0 ? item.progress : null,
                          minHeight: 3,
                          color: const Color(0xFFEE4D2D),
                          backgroundColor: const Color(0xFFE2E8F0),
                        ),
                      ],
                    ],
                  ),
                ),
                if (isError && !locked)
                  TextButton(
                    onPressed: () => onRetry(item),
                    style: TextButton.styleFrom(
                      padding: const EdgeInsets.symmetric(horizontal: 8),
                      minimumSize: Size.zero,
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    ),
                    child: const Text(
                      'Thử lại',
                      style: TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w600,
                        color: Color(0xFFEE4D2D),
                      ),
                    ),
                  ),
                if (!locked)
                  IconButton(
                    icon: const Icon(Icons.close, size: 16, color: Color(0xFF64748B)),
                    padding: EdgeInsets.zero,
                    constraints: const BoxConstraints(minWidth: 28, minHeight: 28),
                    onPressed: () => onRemove(item),
                  ),
              ],
            ),
          );
        }).toList(),
      ),
    );
  }
}

/// Consent + Demo Password card for AI Vision Search & Media turns.
class AiMediaConsentCard extends StatelessWidget {
  const AiMediaConsentCard({
    super.key,
    required this.remaining,
    required this.limit,
    required this.hasVideo,
    required this.consent,
    required this.demoPasswordRequired,
    required this.demoPasswordController,
    required this.locked,
    required this.onConsentChanged,
  });

  final int remaining;
  final int limit;
  final bool hasVideo;
  final bool consent;
  final bool demoPasswordRequired;
  final TextEditingController demoPasswordController;
  final bool locked;
  final ValueChanged<bool> onConsentChanged;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: const Color(0xFFFFF7ED),
        borderRadius: BorderRadius.circular(4),
        border: Border.all(color: const Color(0xFFFED7AA)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Còn $remaining/$limit lượt phân tích hôm nay. Ảnh được gửi tới OpenAI; lịch sử và tệp lưu tối đa 30 ngày.',
            style: const TextStyle(
              fontSize: 11.5,
              color: Color(0xFF7C2D12),
              height: 1.35,
            ),
          ),
          if (hasVideo) ...[
            const SizedBox(height: 3),
            const Text(
              'Video được đọc qua tối đa 8 khung hình, không phân tích âm thanh.',
              style: TextStyle(fontSize: 11, color: Color(0xFF9A3412)),
            ),
          ],
          const SizedBox(height: 6),
          InkWell(
            onTap: locked ? null : () => onConsentChanged(!consent),
            child: Row(
              children: [
                SizedBox(
                  width: 20,
                  height: 20,
                  child: Checkbox(
                    value: consent,
                    activeColor: const Color(0xFFEE4D2D),
                    onChanged: locked
                        ? null
                        : (val) => onConsentChanged(val ?? false),
                  ),
                ),
                const SizedBox(width: 8),
                const Expanded(
                  child: Text(
                    'Tôi đồng ý gửi ảnh để phân tích.',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: Color(0xFF1E293B),
                    ),
                  ),
                ),
              ],
            ),
          ),
          if (demoPasswordRequired) ...[
            const SizedBox(height: 8),
            TextField(
              controller: demoPasswordController,
              obscureText: true,
              enabled: !locked,
              style: const TextStyle(fontSize: 12.5),
              decoration: InputDecoration(
                labelText: 'Mật khẩu dùng thử',
                labelStyle: const TextStyle(fontSize: 12),
                isDense: true,
                contentPadding:
                    const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                filled: true,
                fillColor: Colors.white,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(4),
                  borderSide: const BorderSide(color: Color(0xFFCBD5E1)),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
