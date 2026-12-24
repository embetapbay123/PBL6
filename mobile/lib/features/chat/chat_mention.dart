/// The same message format and dates as the website (`frontend/src/chat/chat-mention.ts`).
library;

final _mention = RegExp(
  r'^Sản phẩm: ([^\n]{1,300})\n(?:https?://[^\s/]+)?/products/([A-Za-z0-9_-]{1,80})[^\S\n]*(?:\n+([\s\S]*))?$',
);
final _cutMention = RegExp(r'^Sản phẩm: ([^\n]{1,300})');

typedef ProductMention = ({String title, String id, String text});

ProductMention? productMention(String content) {
  final match = _mention.firstMatch(content);
  return match == null
      ? null
      : (
          title: match[1]!,
          id: match[2]!,
          text: (match[3] ?? '').trim(),
        );
}

/// One line for the conversation list.
String previewText(String? content) {
  if (content == null) return 'Bắt đầu cuộc trò chuyện';
  if (content.trim().isEmpty) return '[Ảnh/Video]';
  final product = productMention(content);
  if (product != null) {
    return product.text.isEmpty ? '[Sản phẩm] ${product.title}' : product.text;
  }
  // The server may cut a long product link, so the name alone is still shown.
  final cut = _cutMention.firstMatch(content);
  return cut == null ? content : '[Sản phẩm] ${cut[1]}';
}

DateTime? _vietnam(Object? iso) => DateTime.tryParse(iso?.toString() ?? '')
    ?.toUtc()
    .add(const Duration(hours: 7));
String _two(int value) => value.toString().padLeft(2, '0');

String clock(Object? iso) {
  final at = _vietnam(iso);
  return at == null ? '' : '${_two(at.hour)}:${_two(at.minute)}';
}

/// "Hôm nay", "Hôm qua", the weekday within the last week, then the date.
String dayLabel(Object? iso, [DateTime? today]) {
  final at = _vietnam(iso);
  if (at == null) return '';
  final now = _vietnam((today ?? DateTime.now()).toUtc().toIso8601String())!;
  final days = DateTime.utc(now.year, now.month, now.day)
      .difference(DateTime.utc(at.year, at.month, at.day))
      .inDays;
  if (days <= 0) return 'Hôm nay';
  if (days == 1) return 'Hôm qua';
  if (days < 7) {
    return const [
      'Thứ 2',
      'Thứ 3',
      'Thứ 4',
      'Thứ 5',
      'Thứ 6',
      'Thứ 7',
      'Chủ Nhật',
    ][at.weekday - 1];
  }
  return '${at.day} Thg ${at.month}${at.year == now.year ? '' : ', ${at.year}'}';
}

/// Conversation list: the time for today, otherwise the day.
String listDate(Object? iso, [DateTime? today]) {
  final day = dayLabel(iso, today);
  if (day == 'Hôm nay') return clock(iso);
  if (!day.contains('Thg')) return day;
  final at = _vietnam(iso)!;
  return '${_two(at.day)}/${_two(at.month)}';
}
