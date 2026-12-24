import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import '../../core/chat_media_utils.dart';
import '../../main.dart';
import 'chat_media_widgets.dart';

/// Picks photos or a video, uploads them, and keeps them until the message is sent.
mixin ChatUploads<T extends ConsumerStatefulWidget> on ConsumerState<T> {
  final List<ChatDraftAttachment> drafts = [];

  ChatMediaScope get uploadScope;

  /// The conversation or AI session the files belong to, created when needed.
  Future<String?> uploadTarget();

  void showChatNotice(String text) => ScaffoldMessenger.of(context)
      .showSnackBar(SnackBar(content: Text(text)));

  Future<void> pickMedia() async {
    final choice = await showModalBottomSheet<String>(
      context: context,
      builder: (sheet) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final (value, icon, title, note) in const [
              (
                'gallery',
                Icons.photo_library_outlined,
                'Chọn ảnh',
                'Tối đa 3 ảnh JPG, PNG, WebP, mỗi ảnh 5 MB',
              ),
              ('camera', Icons.camera_alt_outlined, 'Chụp ảnh', null),
              (
                'video',
                Icons.videocam_outlined,
                'Chọn video',
                'MP4, tối đa 20 MB và 30 giây',
              ),
            ])
              ListTile(
                leading: Icon(icon),
                title: Text(title),
                subtitle: note == null ? null : Text(note),
                onTap: () => Navigator.pop(sheet, value),
              ),
          ],
        ),
      ),
    );
    if (choice == null || !mounted) return;
    final picker = ImagePicker();
    var picked = <XFile>[];
    try {
      if (choice == 'gallery') {
        picked = await picker.pickMultiImage();
      } else if (choice == 'camera') {
        picked = [?await picker.pickImage(source: ImageSource.camera)];
      } else {
        picked = [
          ?await picker.pickVideo(
            source: ImageSource.gallery,
            maxDuration: const Duration(seconds: 30),
          ),
        ];
      }
    } catch (_) {
      if (mounted) {
        showChatNotice(
          'Không mở được ảnh hoặc camera. Kiểm tra quyền của ứng dụng.',
        );
      }
      return;
    }
    if (picked.isEmpty || !mounted) return;

    final added = <ChatDraftAttachment>[];
    for (final file in picked) {
      final kind = inferChatMediaKind(file.name);
      if (kind == null) {
        if (mounted) showChatNotice('Chọn ảnh JPG, PNG, WebP hoặc video MP4.');
        return;
      }
      added.add(
        ChatDraftAttachment(
          clientUploadId: generateUuidV4(),
          filename: file.name,
          bytes: await file.readAsBytes(),
          kind: kind,
        ),
      );
    }
    final problem = validateChatAttachmentSelection(
      newKinds: [for (final file in added) file.kind],
      newSizes: [for (final file in added) file.bytes.length],
      existingKinds: [for (final file in drafts) file.kind],
    );
    if (!mounted) return;
    if (problem != null) {
      showChatNotice(problem);
      return;
    }
    setState(() => drafts.addAll(added));
    for (final file in added) {
      unawaited(uploadDraft(file));
    }
  }

  Future<void> uploadDraft(ChatDraftAttachment file) async {
    void update(VoidCallback change) {
      if (mounted) setState(change);
    }

    update(() {
      file.stage = 'UPLOADING';
      file.progress = 0.05;
      file.errorMessage = null;
    });
    final client = ref.read(apiProvider);
    try {
      final target = await uploadTarget();
      if (target == null) throw StateError('Chưa mở được hội thoại.');
      final created = await client.createChatAttachment(
        uploadScope,
        target,
        clientUploadId: file.clientUploadId,
        kind: file.kind,
        sizeBytes: file.bytes.length,
        sha256: computeSha256Hex(file.bytes),
      );
      final id = created['id'].toString();
      update(() => file.asset = created);
      var asset = await client.uploadChatAttachmentContent(
        uploadScope,
        target,
        id,
        file.bytes,
        onProgress: (sent, total) {
          if (total > 0) {
            update(() => file.progress = (sent / total).clamp(0.05, 0.95));
          }
        },
      );
      for (var attempt = 0; attempt < 45; attempt++) {
        if (!mounted || !drafts.contains(file)) return;
        final status = asset['status']?.toString().toUpperCase();
        if (status == 'READY' || status == 'FAILED') {
          update(() {
            file.asset = asset;
            file.progress = 1;
            file.stage = status!;
            if (status == 'FAILED') {
              file.errorMessage = 'Tệp không dùng được. Chọn tệp khác.';
            }
          });
          return;
        }
        update(() {
          file.asset = asset;
          file.progress = 1;
          file.stage = 'PROCESSING';
        });
        await Future<void>.delayed(const Duration(seconds: 2));
        if (!mounted) return;
        asset = await client.getChatAttachment(uploadScope, target, id);
      }
      throw StateError('Xử lý tệp quá lâu. Hãy thử lại.');
    } catch (error) {
      update(() {
        file.stage = 'FAILED';
        file.errorMessage = errorMessage(error);
      });
    }
  }

  void retryDraft(ChatDraftAttachment file) => unawaited(uploadDraft(file));

  Future<void> removeDraft(ChatDraftAttachment file) async {
    setState(() => drafts.remove(file));
    final id = file.assetId;
    if (id == null) return;
    try {
      final target = await uploadTarget();
      if (target == null) return;
      await ref
          .read(apiProvider)
          .deleteChatAttachment(uploadScope, target, id);
    } catch (_) {
      // The server clears files that were never sent.
    }
  }
}
