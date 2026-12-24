/// One wording for orders, parcels and after-sale records, the same as on the web.
library;

String formatVnd(num value) {
  final digits = value.toInt().abs().toString();
  final out = StringBuffer(value < 0 ? '-' : '');
  for (var i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 == 0) out.write('.');
    out.write(digits[i]);
  }
  return '$out đ';
}

/// Empty when the price is unknown: a made-up price must never be shown.
String priceLabel(num value) => value > 0 ? formatVnd(value) : '';

String _two(int value) => value.toString().padLeft(2, '0');

/// "17:16 18/12/2026" in Vietnam time, or an empty string when the value is not a date.
String formatDateTime(Object? iso) {
  final parsed = DateTime.tryParse(iso?.toString() ?? '');
  if (parsed == null) return '';
  final at = parsed.toUtc().add(const Duration(hours: 7));
  return '${_two(at.hour)}:${_two(at.minute)} ${_two(at.day)}/${_two(at.month)}/${at.year}';
}

String orderCode(String id) =>
    (id.length > 8 ? id.substring(id.length - 8) : id).toUpperCase();

String addressLine(Map address) => [
      for (final key in ['line1', 'ward', 'district', 'city'])
        if ((address[key]?.toString().trim() ?? '').isNotEmpty)
          address[key].toString().trim(),
    ].join(', ');

const _orderLabels = {
  'PREPARING': 'Đang tạo đơn',
  'AWAITING_PAYMENT': 'Chờ thanh toán',
  'PENDING': 'Chờ xác nhận',
  'CONFIRMED': 'Đã xác nhận',
  'PROCESSING': 'Đang chuẩn bị hàng',
  'SHIPPED': 'Đang giao hàng',
  'COMPLETED': 'Hoàn tất',
  'CANCELLED': 'Đã hủy',
  'EXPIRED': 'Hết hạn thanh toán',
  'RECOVERING': 'Đang đối soát',
};
String orderStatusLabel(String? status) =>
    _orderLabels[status?.toUpperCase()] ?? 'Đang cập nhật';

const _shipmentLabels = {
  'CREATING': 'Đang tạo vận đơn',
  'CREATE_UNKNOWN': 'Đang xác minh vận đơn',
  'CREATE_FAILED': 'Chưa tạo được vận đơn',
  'READY_FOR_PICKUP': 'Chờ lấy hàng',
  'PICKED_UP': 'Đã lấy hàng',
  'IN_TRANSIT': 'Đang vận chuyển',
  'OUT_FOR_DELIVERY': 'Đang giao',
  'DELIVERY_ATTEMPT_FAILED': 'Giao chưa thành công',
  'DELIVERED': 'Đã giao',
  'RETURN_PENDING': 'Chờ quyết định giao lại',
  'RETURNING': 'Đang chuyển hoàn',
  'RETURN_ATTEMPT_FAILED': 'Chưa giao được hàng hoàn',
  'RETURNED': 'Đã giao trả về kho',
  'CANCELLED': 'Đã hủy vận đơn',
  'EXCEPTION': 'Cần hỗ trợ',
  'MANUAL_IN_TRANSIT': 'Khách đã gửi trả',
  'MANUAL_RECEIVED': 'Đã nhận hàng trả',
};
String shipmentStatusLabel(String? leg, String? status) {
  if (leg == 'CUSTOMER_RETURN') {
    if (status == 'RETURNED') return 'Đã trả lại bạn';
    if (status == 'RETURNING') return 'Đang trả lại bạn';
    if (status == 'RETURN_ATTEMPT_FAILED') return 'Chưa trả lại được cho bạn';
  }
  return _shipmentLabels[status] ?? 'Đang cập nhật';
}

String shipmentLegLabel(String? leg) =>
    const {
      'OUTBOUND': 'Giao hàng',
      'EXCHANGE_OUTBOUND': 'Gửi hàng đổi',
      'CUSTOMER_RETURN': 'Gửi trả hàng',
    }[leg] ??
    'Vận chuyển';

String shipmentCarrier(String? provider) =>
    const {'PLATFORM': 'PBL6 Delivery', 'GHN': 'GHN'}[provider] ??
    'Hãng do bạn tự gửi';

const _returnStates = {
  'REQUESTED': 'Chờ xét duyệt',
  'APPROVED': 'Đã chấp thuận',
  'REJECTED': 'Đã từ chối',
  'RECEIVED': 'Đã nhận hàng trả',
  'EXCHANGE_SENT': 'Đã gửi hàng đổi',
  'COMPLETED': 'Đã hoàn tất',
  'OPEN': 'Chờ hàng hoàn về',
  'SETTLING': 'Đang đối chiếu',
  'CLOSED': 'Đã đóng',
};
String returnStatusLabel(String? status) =>
    _returnStates[status?.toUpperCase()] ?? 'Đang cập nhật';

String refundStatusLabel(String? status) =>
    const {
      'REQUESTED': 'Đang chờ xử lý',
      'PROCESSING': 'Đang xử lý',
      'UNKNOWN': 'Đang đối soát',
      'SUCCEEDED': 'Đã hoàn tiền',
      'FAILED': 'Chưa hoàn được, đang xử lý lại',
    }[status?.toUpperCase()] ??
    'Đang cập nhật';

/// Reasons the server accepts for a return, in the order they are offered.
const returnReasons = {
  'MISSING_ITEMS': 'Thiếu hàng, thiếu phụ kiện',
  'WRONG_ITEM': 'Giao sai sản phẩm, sai phân loại',
  'DAMAGED': 'Hàng hỏng, vỡ, lỗi',
  'NOT_AS_DESCRIBED': 'Không đúng mô tả',
  'CHANGE_OF_MIND': 'Đổi ý, không vừa (không hoàn phí giao)',
};

const cancelReasons = [
  'Tôi muốn cập nhật địa chỉ hoặc số điện thoại nhận hàng',
  'Tôi muốn thêm hoặc thay đổi mã giảm giá',
  'Tôi muốn thay đổi sản phẩm (kích cỡ, màu sắc, số lượng…)',
  'Thủ tục thanh toán rắc rối',
  'Tôi tìm thấy chỗ mua khác tốt hơn',
  'Tôi không có nhu cầu mua nữa',
];

const _closureReasons = {
  'CUSTOMER_CANCELLED': 'Chưa ghi nhận lý do cụ thể.',
  'STORE_CANCELLED': 'Chưa ghi nhận lý do cụ thể.',
  'PAYMENT_EXPIRED': 'Đã quá thời hạn thanh toán.',
  'RESERVATION_EXPIRED': 'Thời gian giữ hàng đã hết.',
  'DELIVERY_RETURN_CLOSED': 'Đơn giao không thành công và đã xử lý hoàn hàng.',
  'DELIVERY_RETURN': 'Đơn giao không thành công và đã xử lý hoàn hàng.',
  'HANDOVER_TIMEOUT': 'Shop không bàn giao cho đơn vị giao hàng đúng hạn.',
  'CONFIRM_TIMEOUT': 'Shop không xác nhận đơn trong 48 giờ.',
  'CHECKOUT_ABORTED': 'Đặt hàng không hoàn tất.',
};
String closureReason(String? reason) {
  if (reason == null || reason.isEmpty) return 'Chưa ghi nhận lý do.';
  return _closureReasons[reason] ??
      (RegExp(r'^[A-Z][A-Z0-9_]+$').hasMatch(reason)
          ? 'Hệ thống đóng đơn.'
          : reason);
}

const _afterSaleActions = {
  'RETURN_DECISION': 'Quyết định trách nhiệm và phí',
  'RECEIPT_INSPECTED': 'Đã ghi biên bản kiểm hàng',
  'PROPOSE_REFUND': 'Shop đề nghị chuyển sang hoàn đủ tiền',
  'ACCEPT_REFUND': 'Bạn đồng ý chuyển sang hoàn tiền',
  'DECLINE_REFUND': 'Bạn từ chối đề nghị hoàn tiền',
  'DISPUTE': 'Bạn yêu cầu Admin xem xét',
  'RESOLVE': 'Admin đã kết luận tranh chấp',
  'DELIVERY_FAILED': 'Đã ghi nhận giao thất bại',
  'INSPECTION_RECORDED': 'Đã ghi biên bản hàng hoàn về',
  'CLOSED': 'Đã đóng hồ sơ hoàn về',
  'REFUND_REQUESTED': 'Đã tạo yêu cầu hoàn tiền, chưa phải đã hoàn',
  'REFUND_PROCESSING': 'Đang xử lý yêu cầu hoàn tiền',
  'REFUND_RECONCILING': 'Đang tra soát kết quả hoàn tiền',
  'REFUND_RESULT_UNKNOWN': 'Chưa rõ kết quả hoàn tiền, cần đối soát',
  'REFUND_FAILED': 'Chưa hoàn tiền, cần xử lý',
  'REFUND_CONFIRMED': 'Đã xác nhận hoàn tiền',
};
const _internalActions = {
  'RECEIVED_STOCK_CONFIRMED',
  'EXCHANGE_DISPATCH_REQUESTED',
  'EXCHANGE_NOT_DISPATCHED',
  'EXCHANGE_STOCK_CONFIRMED',
  'INSPECTED_STOCK_ACK',
  'SETTLEMENT_STARTED',
  'REFUND_RETRY',
  'REFUND_RETRY_REQUESTED',
};
const _notedActions = {
  'RETURN_DECISION',
  'PROPOSE_REFUND',
  'ACCEPT_REFUND',
  'DECLINE_REFUND',
  'DISPUTE',
  'RESOLVE',
};

/// Title of a step in the after-sale history; null for the Shop's internal steps.
String? afterSaleEventLabel(Map event) {
  final action = event['action']?.toString() ?? '';
  if (_internalActions.contains(action)) return null;
  final from = event['from_status'], to = event['to_status'];
  if (event['source'] == 'RETURN_STATUS') {
    if (from != null && from == to) {
      return event['note'] == null &&
              event['fault_party'] == null &&
              event['amount_vnd'] == null
          ? null
          : 'Đã ghi nhận cập nhật hồ sơ';
    }
    return _returnStates[to] ?? 'Đã cập nhật trạng thái';
  }
  if (action == 'REFUND_RESULT') {
    return const {
          'SUCCEEDED': 'Đối soát hoàn tiền thành công',
          'UNKNOWN': 'Chưa rõ kết quả hoàn tiền, cần đối soát',
          'FAILED': 'Hoàn tiền chưa thành công',
          'REQUESTED': 'Đang chờ xử lý khoản hoàn',
        }[to] ??
        'Đã cập nhật kết quả hoàn tiền';
  }
  return _afterSaleActions[action] ?? 'Đã ghi nhận cập nhật hồ sơ';
}

/// Notes written for the buyer; others are the Shop's own.
String? afterSaleEventNote(Map event) =>
    _notedActions.contains(event['action']) ? event['note']?.toString() : null;

// What the buyer may do with an order. The server checks the same rules again.

/// Before the Shop confirms, the buyer cancels at once.
bool canCancelOrder(Map order) =>
    ['AWAITING_PAYMENT', 'PENDING'].contains(order['status']) &&
    order['payment_status'] != 'UNKNOWN' &&
    !(order['payment_method'] == 'COD' &&
        order['payment_status'] == 'SUCCEEDED');

/// After the Shop confirms and before the parcel is handed over, the buyer asks the Shop.
bool canRequestOrderCancel(Map order) =>
    ['CONFIRMED', 'PROCESSING'].contains(order['status']) &&
    order['shipping_delivered_at'] == null &&
    !['REQUESTED', 'CANCELLING']
        .contains((order['cancel_request'] as Map?)?['status']);

DateTime? returnDeadline(Map order) {
  final since = ['GHN', 'PLATFORM'].contains(order['shipping_mode'])
      ? order['shipping_delivered_at']
      : order['completed_at'];
  final hours = (order['return_policy_snapshot'] as Map?)?['window_hours'];
  final start = DateTime.tryParse(since?.toString() ?? '');
  return start == null || hours is! num
      ? null
      : start.add(Duration(hours: hours.toInt()));
}

bool canRequestReturn(Map order, [DateTime? now]) {
  final open = order['status'] == 'COMPLETED' ||
      (order['status'] == 'SHIPPED' &&
          order['shipping_delivered_at'] != null &&
          ['GHN', 'PLATFORM'].contains(order['shipping_mode']));
  if (!open || order['refund_status'] == 'SUCCEEDED') return false;
  final deadline = returnDeadline(order);
  return deadline == null || !(now ?? DateTime.now()).isAfter(deadline);
}

/// The amount the server settles with: part of an order returns its share of the goods paid,
/// and a change of mind on the whole order keeps the original delivery fee.
int? expectedRefund(Map order, Map<String, int> quantities, String? reasonCode) {
  final amounts = order['amounts'] as Map? ?? const {};
  final payable = (amounts['payable_vnd'] as num?)?.toInt();
  final shipping = (amounts['shipping_vnd'] as num?)?.toInt() ?? 0;
  final goods = (amounts['goods_vnd'] as num?)?.toInt() ?? 0;
  if (payable == null) return null;
  var whole = true, returned = 0;
  for (final item in (order['items'] as List? ?? const []).whereType<Map>()) {
    final chosen = quantities[item['id']?.toString()] ?? 0;
    if (chosen != (item['quantity'] as num?)?.toInt()) whole = false;
    final price = (item['unit_price_vnd'] ?? item['price_vnd']) as num?;
    if (chosen > 0 && price == null) return null;
    returned += (price?.toInt() ?? 0) * chosen;
  }
  if (whole) {
    return reasonCode == 'CHANGE_OF_MIND' && payable > shipping
        ? payable - shipping
        : payable;
  }
  if (goods <= 0) return null;
  final paidGoods = payable > shipping ? payable - shipping : 0;
  return paidGoods * returned ~/ goods;
}

/// Empty until something was sold: "Đã bán 0" only puts buyers off.
String soldLabel(String count) =>
    count.isEmpty || count == '0' ? '' : 'Đã bán $count';
