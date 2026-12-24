import 'dart:math';
import 'dart:typed_data';
import 'package:crypto/crypto.dart';

enum ChatMediaScope { ai, customer }

const int kChatImageMaxBytes = 5 * 1024 * 1024; // 5 MB
const int kChatVideoMaxBytes = 20 * 1024 * 1024; // 20 MB
const int kChatMaxImagesPerMessage = 3;
const String kChatMediaConsentVersion = 'chat-media-openai-v1';

String computeSha256Hex(Uint8List bytes) => sha256.convert(bytes).toString();

String generateUuidV4() {
  final rng = Random.secure();
  final bytes = List<int>.generate(16, (_) => rng.nextInt(256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  final hex = bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
  return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20, 32)}';
}

/// Validates attachment kind & size against backend limits (3 static images <= 5MB or 1 MP4 <= 20MB).
String? inferChatMediaKind(String filename) {
  final lower = filename.toLowerCase();
  if (lower.endsWith('.mp4')) return 'VIDEO';
  if (lower.endsWith('.jpg') ||
      lower.endsWith('.jpeg') ||
      lower.endsWith('.png') ||
      lower.endsWith('.webp')) {
    return 'IMAGE';
  }
  return null;
}

String? validateChatAttachmentSelection({
  required List<String> newKinds,
  required List<int> newSizes,
  required List<String> existingKinds,
}) {
  if (newKinds.length != newSizes.length) return 'Tệp đính kèm không hợp lệ.';
  for (int i = 0; i < newKinds.length; i++) {
    final kind = newKinds[i];
    final size = newSizes[i];
    if (kind != 'IMAGE' && kind != 'VIDEO') {
      return 'Chọn ảnh JPG, PNG, WebP hoặc video MP4.';
    }
    if (size <= 0 ||
        (kind == 'IMAGE' && size > kChatImageMaxBytes) ||
        (kind == 'VIDEO' && size > kChatVideoMaxBytes)) {
      return 'Ảnh tối đa 5 MB; video MP4 tối đa 20 MB, 30 giây.';
    }
  }
  final combined = [...existingKinds, ...newKinds];
  if (combined.length > kChatMaxImagesPerMessage ||
      (combined.contains('VIDEO') && combined.length != 1)) {
    return 'Mỗi tin gửi tối đa 3 ảnh hoặc 1 video.';
  }
  return null;
}
