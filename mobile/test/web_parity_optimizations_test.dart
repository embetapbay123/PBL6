import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pbl6_mobile/core/api_client.dart';
import 'package:pbl6_mobile/core/product_utils.dart';
import 'package:pbl6_mobile/features/address/address_form_page.dart';
import 'package:pbl6_mobile/features/auth/login_page.dart';
import 'package:pbl6_mobile/features/auth/register_page.dart';
import 'package:pbl6_mobile/features/cart/cart_page.dart';
import 'package:pbl6_mobile/features/cart/cart_variant_modal.dart';
import 'package:pbl6_mobile/features/catalog/catalog_page.dart';
import 'package:pbl6_mobile/features/catalog/product_detail_page.dart';
import 'package:pbl6_mobile/features/catalog/recently_viewed_provider.dart';
import 'package:pbl6_mobile/features/catalog/search_history_provider.dart';
import 'package:pbl6_mobile/features/catalog/virtual_try_on_modal.dart';
import 'package:pbl6_mobile/features/checkout/checkout_page.dart';
import 'package:pbl6_mobile/features/checkout/order_success_page.dart';
import 'package:pbl6_mobile/features/checkout/voucher_selection_page.dart';
import 'package:pbl6_mobile/features/chat/chat_ai_modal.dart';
import 'package:pbl6_mobile/features/customer/customer_settings_page.dart';
import 'package:pbl6_mobile/features/customer/favorites_page.dart';
import 'package:pbl6_mobile/features/customer/own_reviews_page.dart';
import 'package:pbl6_mobile/features/customer/recently_viewed_page.dart';
import 'package:pbl6_mobile/features/customer/store_application_page.dart';
import 'package:pbl6_mobile/features/customer/wallet_page.dart';
import 'package:pbl6_mobile/features/customer/wallet_provider.dart';
import 'package:pbl6_mobile/features/notifications/notifications_page.dart';
import 'package:pbl6_mobile/features/orders/order_detail_page.dart';
import 'package:pbl6_mobile/features/orders/order_list_page.dart';
import 'package:pbl6_mobile/features/orders/order_refund_page.dart';
import 'package:pbl6_mobile/features/orders/returns_page.dart';
import 'package:pbl6_mobile/features/profile/edit_profile_page.dart';
import 'package:pbl6_mobile/features/profile/profile_model.dart';
import 'package:pbl6_mobile/features/profile/profile_page.dart';
import 'package:pbl6_mobile/features/profile/profile_provider.dart';
import 'package:pbl6_mobile/features/profile/store_messages_page.dart';
import 'package:pbl6_mobile/features/shared/app_bottom_nav.dart';
import 'package:pbl6_mobile/features/shared/recommendations_section.dart';
import 'package:pbl6_mobile/features/store/store_page.dart';
import 'package:pbl6_mobile/features/store/store_provider.dart';
import 'package:pbl6_mobile/main.dart';

class _WebParityFakeApiClient extends ApiClient {
  _WebParityFakeApiClient() {
    setAccessTokenForTesting('fake-token');
  }

  bool addToCartCalled = false;
  String? lastQuoteSource;
  Map<String, dynamic>? lastQuoteBuyNow;
  String? lastPolledPaymentId;
  int paymentPollCount = 0;
  bool confirmedExchange = false;
  String? lastResolutionAction;
  String? lastUpdatedReviewBody;
  String? lastCreatedReviewBody;
  bool markAllNotificationsCalled = false;

  @override
  Future<Map<String, dynamic>> getProfile() async => {
    'id': 'u-cust-1',
    'full_name': 'Nguyễn Minh An',
    'email': 'customer.a@pbl6.test',
    'roles': ['CUSTOMER'],
  };

  @override
  Future<Map<String, dynamic>> getProduct(String id) async => {
    'id': id,
    'store_id': 'store-1',
    'store_name': 'An Nhiên Studio',
    'title': 'Áo khoác Denim Unisex',
    'description': 'Mô tả sản phẩm test BUY_NOW',
    'status': 'ACTIVE',
    'moderation_status': 'VISIBLE',
    'price_vnd': 320000,
    'variants': [
      {
        'id': 'var-bn-1',
        'sku': 'DNM-M',
        'price_vnd': 320000,
        'available_quantity': 12,
        'variant_values': {'Size': 'M'},
        'status': 'ACTIVE',
      },
    ],
    'images': [],
  };

  @override
  Future<List<Map<String, dynamic>>> getProductReviews(
    String productId, {
    int page = 1,
    int size = 20,
  }) async => [];

  Future<Map<String, dynamic>> getCart() async => {'items': []};

  @override
  Future<Map<String, dynamic>> addToCart({
    required String variantId,
    String? productId,
    int quantity = 1,
  }) async {
    addToCartCalled = true;
    return {'status': 'added'};
  }

  @override
  Future<List<Map<String, dynamic>>> getAddresses() async => [
    {
      'id': 'addr-1',
      'recipient_name': 'Nguyễn Minh An',
      'phone': '0900000001',
      'city': 'Thành phố Đà Nẵng',
      'district': 'Quận Hải Châu',
      'ward': 'Phường Thạch Thang',
      'line1': '54 Nguyễn Lương Bằng',
      'is_default': true,
    },
  ];

  @override
  Future<Map<String, dynamic>> getWalletBalance() async => {
    'balance_vnd': 0,
  };

  @override
  Future<Map<String, dynamic>> suggestVouchers({
    List<String> cartItemIds = const [],
    String source = 'CART',
    Map<String, dynamic>? buyNow,
    required String addressId,
    required Map<String, String> paymentMethods,
    String? platformVoucherCode,
    Map<String, String>? storeVouchers,
    List<String>? storeIds,
  }) async => {'items': []};

  @override
  Future<Map<String, dynamic>> quoteCheckout({
    List<String> cartItemIds = const [],
    String source = 'CART',
    Map<String, dynamic>? buyNow,
    required String addressId,
    Map<String, String>? paymentMethods,
    Map<String, String>? storeVouchers,
    String? platformVoucherCode,
  }) async {
    lastQuoteSource = source;
    lastQuoteBuyNow = buyNow == null ? null : Map<String, dynamic>.from(buyNow);
    return {
      'quote_id': 'q-bn-1',
      'expires_at': DateTime.now()
          .add(const Duration(minutes: 10))
          .toUtc()
          .toIso8601String(),
      'payable_total_vnd': 340000,
      'stores': [
        {
          'store_id': 'store-1',
          'store_name': 'An Nhiên Studio',
          'amounts': {
            'goods_vnd': 320000,
            'shipping_vnd': 20000,
            'store_discount_vnd': 0,
            'platform_discount_vnd': 0,
            'payable_vnd': 340000,
          },
          'items': [
            {
              'product_id': 'prod-bn-1',
              'variant_id': 'var-bn-1',
              'product_title': 'Áo khoác Denim Unisex',
              'sku': 'DNM-M',
              'unit_price_vnd': 320000,
              'quantity': 1,
            },
          ],
        },
      ],
    };
  }

  @override
  Future<Map<String, dynamic>> getOwnOrder(String id) async => {
    'id': id,
    'version': 1,
    'status': 'AWAITING_PAYMENT',
    'payment_method': 'SANDBOX',
    'payment_status': 'PENDING',
    'amounts': {
      'goods_vnd': 200000,
      'shipping_vnd': 20000,
      'store_discount_vnd': 0,
      'platform_discount_vnd': 0,
      'payable_vnd': 220000,
    },
    'items': [
      {
        'id': 'oi-1',
        'product_id': 'prod-1',
        'title': 'Sách Lập Trình',
        'quantity': 1,
        'unit_price_vnd': 200000,
      },
    ],
  };

  @override
  Future<Map<String, dynamic>> createPaymentAttempt(
    String orderId, {
    required int expectedOrderVersion,
  }) async => {
    'payment_id': 'pay-poll-99',
    'payment_code': 'PBL6TEST99',
    'qr_url': '',
    'expires_at': DateTime.now()
        .add(const Duration(minutes: 10))
        .toUtc()
        .toIso8601String(),
  };

  @override
  Future<Map<String, dynamic>> getPaymentStatus(String paymentId) async {
    lastPolledPaymentId = paymentId;
    paymentPollCount += 1;
    return {
      'id': paymentId,
      'status': paymentPollCount == 1 ? 'PENDING' : 'SUCCEEDED',
    };
  }

  @override
  Future<Map<String, dynamic>> listOwnReturnRequests({
    int page = 1,
    int size = 20,
    String? orderId,
  }) async => {
    'items': [
      {
        'id': 'ret-1',
        'order_id': 'ord-return-11112222',
        'type': 'EXCHANGE',
        'status': 'EXCHANGE_SENT',
        'version': 2,
        'reason': 'Đổi sang size L',
        'amount_vnd': 320000,
        'conversion_status': 'PROPOSED',
        'conversion_note': 'Hết size L, shop đề xuất hoàn tiền 100%.',
        'items': [
          {
            'order_item_id': 'oi-1',
            'quantity': 1,
            'product_snapshot': {'title': 'Áo khoác Denim Unisex'},
          },
        ],
      },
    ],
    'total': 1,
  };

  @override
  Future<Map<String, dynamic>> confirmExchangeReceived({
    required String returnId,
    required int expectedVersion,
  }) async {
    confirmedExchange = true;
    return {'id': returnId, 'status': 'COMPLETED'};
  }

  @override
  Future<Map<String, dynamic>> respondReturnResolution({
    required String returnId,
    required String action,
    required String note,
    required int expectedVersion,
    String? operationId,
  }) async {
    lastResolutionAction = action;
    return {'id': returnId, 'conversion_status': 'ACCEPTED'};
  }

  @override
  Future<Map<String, dynamic>> listOwnReviews({
    int page = 1,
    int size = 20,
    String? productId,
    String? orderItemId,
  }) async => {
    'items': [
      {
        'id': 'rev-1',
        'product_id': 'prod-1',
        'order_item_id': 'oi-reviewed',
        'product_title': 'Balo Laptop Vải Bố',
        'rating': 4,
        'body': 'Chất vải dày dặn',
        'status': 'VISIBLE',
        'version': 1,
      },
    ],
    'total': 1,
  };

  @override
  Future<Map<String, dynamic>> listOwnOrders({
    int page = 1,
    int size = 20,
    String? status,
  }) async => {
    'items': [
      {
        'id': 'ord-comp-1',
        'status': 'COMPLETED',
        'items': [
          {
            'id': 'oi-pending-1',
            'product_id': 'prod-2',
            'title': 'Cốc gốm thủ công',
            'sku_snapshot': 'CG-01',
          },
        ],
      },
    ],
    'total': 1,
  };

  @override
  Future<Map<String, dynamic>> updateReview({
    required String reviewId,
    required int expectedVersion,
    int? rating,
    String? body,
  }) async {
    lastUpdatedReviewBody = body;
    return {'id': reviewId, 'rating': rating, 'body': body};
  }

  @override
  Future<Map<String, dynamic>> createReview({
    required String productId,
    required String orderItemId,
    required int rating,
    String? comment,
  }) async {
    lastCreatedReviewBody = comment;
    return {'id': 'rev-new', 'rating': rating, 'body': comment};
  }

  @override
  Future<Map<String, dynamic>> listNotifications({
    int page = 1,
    int size = 20,
  }) async => {
    'items': [
      {
        'id': 'RETURN_STATUS:evt-1',
        'kind': 'RETURN_STATUS',
        'order_id': 'ord-ret-88889999',
        'event_status': 'APPROVED',
        'read': false,
        'created_at': '2026-12-01T10:00:00Z',
      },
    ],
    'total': 1,
    'unread': 1,
  };

  @override
  Future<Map<String, dynamic>> markAllNotificationsRead() async {
    markAllNotificationsCalled = true;
    return {'ok': true};
  }

  @override
  Future<Map<String, dynamic>> getProducts({
    String? q,
    String? categoryId,
    String? productTypeId,
    int? minPriceVnd,
    int? maxPriceVnd,
    String? ids,
    String? sort,
    int page = 1,
    int size = 20,
    String? storeId,
  }) async => {'items': [], 'total': 0, 'page': page, 'size': size};

  @override
  Future<List<Map<String, dynamic>>> getCategories({
    int page = 1,
    int size = 50,
  }) async => [];

  @override
  Future<Map<String, dynamic>> getRecommendations() async => {'product_ids': []};

  @override
  Future<Map<String, dynamic>> listOwnStoreApplications({
    int page = 1,
    int size = 20,
  }) async => {'items': []};
}

void main() {
  testWidgets(
    'ProductDetailPage "Mua ngay" launches BUY_NOW checkout without adding to cart',
    (tester) async {
      final client = _WebParityFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: const MaterialApp(
            home: ProductDetailPage(productId: 'prod-bn-1'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('Mua ngay'));
      await tester.pumpAndSettle();

      expect(client.addToCartCalled, isFalse);
      expect(client.lastQuoteSource, equals('BUY_NOW'));
      expect(
        client.lastQuoteBuyNow,
        equals({'product_id': 'prod-bn-1', 'variant_id': 'var-bn-1', 'quantity': 1}),
      );
    },
  );

  testWidgets(
    'OrderDetailPage SePay QR sheet polls GET /payments/:id and settles on SUCCEEDED',
    (tester) async {
      final client = _WebParityFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: const MaterialApp(home: OrderDetailPage(orderId: 'ord-qr-1')),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('Thanh toán Sepay'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      expect(client.paymentPollCount, greaterThanOrEqualTo(1));
      expect(client.lastPolledPaymentId, equals('pay-poll-99'));
      expect(
        find.textContaining('Đang chờ chuyển khoản (tự động cập nhật)'),
        findsOneWidget,
      );

      // Advance 4 seconds for the periodic Web-parity status poll -> SUCCEEDED
      await tester.pump(const Duration(seconds: 4));
      await tester.pumpAndSettle();

      expect(client.paymentPollCount, greaterThanOrEqualTo(2));
      expect(find.text('Thanh toán SePay thành công!'), findsOneWidget);
    },
  );

  testWidgets(
    'ReturnsPage renders /me/returns cards and dispatches resolution & exchange confirmation',
    (tester) async {
      final client = _WebParityFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: const MaterialApp(home: ReturnsPage()),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Đổi hàng'), findsOneWidget);
      expect(find.text('Đã gửi hàng đổi'), findsOneWidget);

      await tester.tap(find.text('Đồng ý hoàn tiền'));
      await tester.pumpAndSettle();
      expect(client.lastResolutionAction, equals('ACCEPT_REFUND'));

      await tester.tap(find.text('Đã nhận hàng đổi'));
      await tester.pumpAndSettle();
      expect(client.confirmedExchange, isTrue);
    },
  );

  testWidgets(
    'OwnReviewsPage supports viewing/editing reviews and submitting pending reviews',
    (tester) async {
      final client = _WebParityFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: const MaterialApp(home: OwnReviewsPage()),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Balo Laptop Vải Bố'), findsOneWidget);
      await tester.tap(find.text('Chỉnh sửa'));
      await tester.pumpAndSettle();

      await tester.enterText(
        find.byType(TextField),
        'Cực kỳ bền đẹp',
      );
      await tester.tap(find.text('Lưu đánh giá'));
      await tester.pumpAndSettle();
      expect(client.lastUpdatedReviewBody, equals('Cực kỳ bền đẹp'));

      await tester.tap(find.text('Chờ đánh giá (1)'));
      await tester.pumpAndSettle();
      expect(find.text('Cốc gốm thủ công'), findsOneWidget);

      await tester.tap(find.text('Đánh giá'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'Đóng gói kỹ');
      await tester.tap(find.text('Lưu đánh giá'));
      await tester.pumpAndSettle();
      expect(client.lastCreatedReviewBody, equals('Đóng gói kỹ'));
    },
  );

  testWidgets(
    'AddressFormPage provides diacritic-insensitive Vietnam province suggestions without overwriting district',
    (tester) async {
      await tester.pumpWidget(
        const ProviderScope(child: MaterialApp(home: AddressFormPage())),
      );
      await tester.runAsync(() async {
        await Future<void>.delayed(const Duration(milliseconds: 100));
      });
      await tester.pumpAndSettle();

      final cityField = find.widgetWithText(TextFormField, 'Tỉnh/Thành phố *');
      await tester.enterText(cityField, 'da nang');
      await tester.pumpAndSettle();

      expect(find.text('Thành phố Đà Nẵng'), findsWidgets);
      await tester.tap(find.text('Thành phố Đà Nẵng').first);
      await tester.pumpAndSettle();

      expect(
        find.widgetWithText(TextFormField, 'Thành phố Đà Nẵng'),
        findsOneWidget,
      );
      expect(
        find.widgetWithText(TextFormField, 'Hải Châu'),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'NotificationsPage syncs with /me/notifications and marks all read on server',
    (tester) async {
      final client = _WebParityFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            apiProvider.overrideWithValue(client),
            customerOrdersProvider.overrideWith((ref) async => {'items': []}),
          ],
          child: const MaterialApp(home: NotificationsPage()),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('Yêu cầu đổi trả đã được chấp thuận'), findsOneWidget);

      await tester.tap(find.text('Đọc Tất Cả'));
      await tester.pumpAndSettle();
      expect(client.markAllNotificationsCalled, isTrue);
    },
  );

  testWidgets(
    'BootstrapApp handles /customer/store-application route cleanly',
    (tester) async {
      final client = _WebParityFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: const BootstrapApp(),
        ),
      );
      await tester.pump();
      final navigator = tester.state<NavigatorState>(find.byType(Navigator));
      navigator.pushNamed('/customer/store-application');
      await tester.pumpAndSettle();
      expect(find.byType(StoreApplicationPage), findsOneWidget);
    },
  );

  testWidgets(
    'OrderSuccessPage warns user instead of claiming paid when wallet_paid is false',
    (tester) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: OrderSuccessPage(
            orderBatch: {
              'purchase_group_id': 'pg-fail-wallet',
              'payable_total_vnd': 200000,
              'orders': [
                {
                  'id': 'ord-wfail-1',
                  'store_id': 's1',
                  'payment_method': 'WALLET',
                  'wallet_paid': false,
                  'wallet_pay_error': 'Số dư ví không đủ.',
                  'amounts': {'payable_vnd': 200000},
                },
              ],
            },
          ),
        ),
      );
      await tester.pump();

      expect(find.byKey(const Key('wallet_paid_section')), findsNothing);
      expect(find.byKey(const Key('wallet_pay_error_section')), findsOneWidget);
      expect(find.text('Số dư ví không đủ.'), findsOneWidget);
    },
  );

  testWidgets(
    'ProductDetailPage blocks out-of-stock selected variant even if sibling variant has stock',
    (tester) async {
      final client = _VariantStockFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: const MaterialApp(
            home: ProductDetailPage(productId: 'prod-mix-1'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('Mua ngay'));
      await tester.pumpAndSettle();

      expect(client.lastQuoteSource, isNull);
      expect(
        find.textContaining('Phiên bản này hiện đã hết hàng hoặc ngừng kinh doanh'),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'OrderDetailPage rating dialog persists review via createReview API',
    (tester) async {
      final client = _CompletedOrderReviewFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: const MaterialApp(home: OrderDetailPage(orderId: 'ord-rev-1')),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('Đánh giá'));
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextField), 'Sản phẩm rất tốt!');
      await tester.tap(find.text('Gửi đánh giá'));
      await tester.pumpAndSettle();

      expect(client.lastCreatedReviewBody, equals('Sản phẩm rất tốt!'));
      expect(find.text('Cảm ơn bạn đã gửi đánh giá!'), findsOneWidget);
    },
  );

  testWidgets(
    'BootstrapApp routes unauthenticated /notifications to LoginPage(embeddedInRouteGuard: true)',
    (tester) async {
      final client = _UnauthenticatedFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: const BootstrapApp(),
        ),
      );
      await tester.pump();
      final navigator = tester.state<NavigatorState>(find.byType(Navigator));
      navigator.pushNamed('/notifications');
      await tester.pumpAndSettle();

      final loginWidget = tester.widget<LoginPage>(find.byType(LoginPage));
      expect(loginWidget.embeddedInRouteGuard, isTrue);
    },
  );

  testWidgets(
    'ProductDetailPage redirects unauthenticated favorite tap immediately to LoginPage',
    (tester) async {
      final client = _UnauthenticatedFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: MaterialApp(
            routes: {'/login': (_) => const LoginPage()},
            home: const ProductDetailPage(productId: 'prod-bn-1'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byTooltip('Yêu thích'));
      await tester.pumpAndSettle();

      expect(find.byType(LoginPage), findsOneWidget);
    },
  );

  testWidgets(
    'CustomerSettingsPage supports logout in Security tab and hides fake decline on invitations',
    (tester) async {
      final client = _SettingsAndOrdersFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: MaterialApp(
            routes: {'/login': (_) => const LoginPage()},
            home: const CustomerSettingsPage(initialTab: SettingsTab.security),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Đăng xuất'), findsOneWidget);

      await tester.tap(find.text('Bán hàng'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Xem lời mời Store'));
      await tester.pumpAndSettle();

      expect(find.text('Chấp nhận'), findsOneWidget);
      expect(find.text('Từ chối'), findsNothing);
      await tester.tap(find.text('Đóng'));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Bảo mật'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Đăng xuất'));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(FilledButton, 'Đăng xuất'));
      await tester.pumpAndSettle();

      expect(client.logoutCalled, isTrue);
      expect(find.byType(LoginPage), findsOneWidget);
    },
  );

  testWidgets(
    'OrderListPage includes PREPARING in Đang xử lý and AWAITING_PAYMENT in Chờ xác nhận',
    (tester) async {
      final client = _SettingsAndOrdersFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: const MaterialApp(home: OrderListPage(initialIndex: 2)),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Sản phẩm PREPARING'), findsOneWidget);

      await tester.tap(find.text('Chờ xác nhận'));
      await tester.pumpAndSettle();

      expect(find.text('Sản phẩm AWAITING_PAYMENT'), findsOneWidget);
    },
  );

  testWidgets(
    'ProfilePage bottom nav displays real cartBadgeCountProvider count instead of hardcoded 0',
    (tester) async {
      final client = _SettingsAndOrdersFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            apiProvider.overrideWithValue(client),
            catalogProductsProvider.overrideWith(
              (ref, query) async => {'items': [], 'total': 0},
            ),
          ],
          child: const MaterialApp(home: ProfilePage()),
        ),
      );
      await tester.pumpAndSettle();

      expect(
        find.descendant(
          of: find.byType(AppBottomNav),
          matching: find.text('3'),
        ),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'CatalogPage redirects unauthenticated Chat tap immediately to LoginPage',
    (tester) async {
      final client = _UnauthenticatedFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            apiProvider.overrideWithValue(client),
            catalogProductsProvider.overrideWith(
              (ref, query) async => {'items': [], 'total': 0},
            ),
            categoriesProvider.overrideWith((ref) async => const []),
            recommendationProvider.overrideWith(
              (ref) async => const {'items': []},
            ),
          ],
          child: MaterialApp(
            routes: {'/login': (_) => const LoginPage()},
            home: const CatalogPage(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('Chat'));
      await tester.pumpAndSettle();

      expect(find.byType(LoginPage), findsOneWidget);
    },
  );

  testWidgets(
    'EditProfilePage without initialProfile syncs real profileProvider values instead of stale defaults',
    (tester) async {
      final client = _SettingsAndOrdersFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: const MaterialApp(home: EditProfilePage()),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Nguyễn Minh An'), findsOneWidget);
      expect(find.text('*********77'), findsOneWidget);
      expect(find.text('kophai?mincong'), findsNothing);
      expect(find.text('0901234582'), findsNothing);
    },
  );

  testWidgets(
    'CheckoutPage address selector includes Thêm địa chỉ mới action',
    (tester) async {
      final client = _SettingsAndOrdersFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: const MaterialApp(
            home: CheckoutPage(
              cartItemIds: ['c1'],
              initialSelectedItems: [
                {
                  'id': 'c1',
                  'store_id': 's1',
                  'store_name': 'An Nhiên Studio',
                  'product_id': 'p1',
                  'variant_id': 'v1',
                  'title': 'Áo thun',
                  'quantity': 1,
                  'unit_price_vnd': 150000,
                },
              ],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('Thay đổi'));
      await tester.pumpAndSettle();

      expect(find.text('Thêm mới'), findsOneWidget);
    },
  );

  testWidgets(
    'NotificationsPage labels AWAITING_PAYMENT, PREPARING, and WALLET payment method accurately',
    (tester) async {
      final client = _SettingsAndOrdersFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: const MaterialApp(home: NotificationsPage()),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('Đang chuẩn bị hàng'), findsWidgets);
      expect(find.textContaining('Chờ thanh toán'), findsWidgets);
      expect(find.textContaining('Ví số dư PBL6'), findsWidgets);
    },
  );

  test(
    'ApiClient requestOrderRefund fetches version when null and submitOrderDispute rethrows when authenticated',
    () async {
      final client = _RefundContractTestApiClient();
      final res = await client.requestOrderRefund(
        orderId: 'ord-v-missing',
        reason: 'Hàng lỗi',
        amountVnd: 100000,
      );
      expect(res['status'], equals('REQUESTED'));
      expect(client.lastPostedPath, equals('/me/orders/ord-v-missing/returns'));
      expect(client.lastPostedData?['expected_order_version'], equals(7));

      await expectLater(
        () => client.submitOrderDispute('ord-v-missing', 'Khiếu nại'),
        throwsStateError,
      );
    },
  );

  testWidgets(
    'RegisterPage pops back to existing LoginPage instead of stacking duplicate LoginPages',
    (tester) async {
      final client = _UnauthenticatedFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: MaterialApp(
            routes: {
              '/login': (_) => const LoginPage(),
              '/register': (_) => const RegisterPage(),
            },
            home: Builder(
              builder: (context) => Scaffold(
                body: TextButton(
                  onPressed: () => Navigator.pushNamed(context, '/login'),
                  child: const Text('GoLogin'),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('GoLogin'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Đăng ký ngay'));
      await tester.pumpAndSettle();
      expect(find.byType(RegisterPage), findsOneWidget);

      await tester.ensureVisible(find.text('Đăng nhập'));
      await tester.tap(find.text('Đăng nhập'));
      await tester.pumpAndSettle();

      expect(find.byType(LoginPage), findsOneWidget);
      final navigator = tester.state<NavigatorState>(find.byType(Navigator));
      navigator.pop();
      await tester.pumpAndSettle();
      expect(find.text('GoLogin'), findsOneWidget);
    },
  );

  testWidgets(
    'VirtualTryOnModal shows quick Đăng nhập button when unauthenticated',
    (tester) async {
      final client = _UnauthenticatedFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: MaterialApp(
            routes: {'/login': (_) => const LoginPage()},
            home: const Scaffold(
              body: VirtualTryOnModal(
                product: {'id': 'p1', 'title': 'Áo thun', 'price_vnd': 149000},
                selectedVariant: {'id': 'v1', 'price_vnd': 149000},
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Đăng nhập'), findsOneWidget);
      await tester.ensureVisible(find.text('Đăng nhập'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Đăng nhập'));
      await tester.pumpAndSettle();
      expect(find.byType(LoginPage), findsOneWidget);
    },
  );

  test(
    'WalletNotifier skips network getWallet when unauthenticated',
    () async {
      final client = _UnauthWalletSpyApiClient();
      final container = ProviderContainer(
        overrides: [apiProvider.overrideWithValue(client)],
      );
      addTearDown(container.dispose);

      await container.read(walletProvider.notifier).reload();
      expect(client.getWalletCalled, isFalse);
      expect(container.read(walletProvider).balanceVnd, equals(0));
    },
  );

  testWidgets(
    'ProductDetailPage Share button copies product link to clipboard',
    (tester) async {
      String? copiedText;
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        SystemChannels.platform,
        (call) async {
          if (call.method == 'Clipboard.setData') {
            copiedText = (call.arguments as Map?)?['text']?.toString();
          }
          return null;
        },
      );
      addTearDown(
        () => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
          SystemChannels.platform,
          null,
        ),
      );

      final client = _WebParityFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: const MaterialApp(
            home: ProductDetailPage(productId: 'prod-share-99'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byTooltip('Chia sẻ'));
      await tester.pumpAndSettle();

      expect(copiedText, endsWith('/products/prod-share-99'));
      expect(
        find.text('Đã sao chép liên kết sản phẩm vào bộ nhớ tạm!'),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'OrderSuccessPage Tiếp tục mua sắm navigates to Home (/) instead of /cart',
    (tester) async {
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(_WebParityFakeApiClient())],
          child: MaterialApp(
            routes: {
              '/': (_) => const Scaffold(body: Text('HOME_CATALOG_ROUTE')),
              '/cart': (_) => const Scaffold(body: Text('CART_ROUTE')),
            },
            initialRoute: '/success',
            onGenerateRoute: (settings) {
              if (settings.name == '/success') {
                return MaterialPageRoute(
                  builder: (_) => const OrderSuccessPage(
                    orderBatch: {
                      'batch_id': 'b-1',
                      'payable_total_vnd': 200000,
                      'orders': [
                        {
                          'id': 'ord-1',
                          'store_name': 'Shop A',
                          'status': 'PREPARING',
                          'payment_method': 'COD',
                          'payment_status': 'PENDING',
                          'payable_vnd': 200000,
                        },
                      ],
                    },
                  ),
                );
              }
              return null;
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      final button = find.text('Tiếp tục mua sắm');
      await tester.ensureVisible(button);
      await tester.tap(button);
      await tester.pumpAndSettle();

      expect(find.text('HOME_CATALOG_ROUTE'), findsOneWidget);
      expect(find.text('CART_ROUTE'), findsNothing);
    },
  );

  testWidgets(
    'CatalogFilterPage normalizes inverted or negative min/max price inputs',
    (tester) async {
      final rangeSwapped = normalizeCatalogPriceRange('500000', '100000');
      expect(rangeSwapped.minPrice, 100000);
      expect(rangeSwapped.maxPrice, 500000);

      final rangeNegative = normalizeCatalogPriceRange('-50', '200');
      expect(rangeNegative.minPrice, 0);
      expect(rangeNegative.maxPrice, 200);

      Map<String, dynamic>? result;
      await tester.pumpWidget(
        MaterialApp(
          home: Builder(
            builder: (context) => Scaffold(
              body: ElevatedButton(
                onPressed: () async {
                  result = await Navigator.push<Map<String, dynamic>>(
                    context,
                    MaterialPageRoute(
                      builder: (_) => const CatalogFilterPage(
                        initialCategoryId: null,
                        initialMinPrice: null,
                        initialMaxPrice: null,
                        categories: [],
                      ),
                    ),
                  );
                },
                child: const Text('Open Filter'),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Open Filter'));
      await tester.pumpAndSettle();

      final fields = find.byType(TextField);
      expect(fields, findsNWidgets(2));
      await tester.enterText(fields.at(0), '600000');
      await tester.enterText(fields.at(1), '150000');

      await tester.tap(find.text('Áp dụng'));
      await tester.pumpAndSettle();

      expect(result, isNotNull);
      expect(result!['min_price'], 150000);
      expect(result!['max_price'], 600000);
    },
  );

  testWidgets(
    'VoucherSelectionPage uses generic fallback Cửa hàng when store name is unmapped',
    (tester) async {
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(_WebParityFakeApiClient())],
          child: const MaterialApp(
            home: VoucherSelectionPage(
              suggestedVouchers: [],
              initialStoreVouchers: {'store-unmapped': 'SHOP10'},
              payableTotal: 200000,
              storeNames: {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Cửa hàng'), findsWidgets);
      expect(find.text('An Nhiên Studio'), findsNothing);
    },
  );

  testWidgets(
    'WalletPage topup Kiểm tra số dư closes QR sheet and shows success when balance increases',
    (tester) async {
      final client = _WalletTopupFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: const MaterialApp(
            home: WalletPage(openTopupOnStart: true, initialTopupAmount: 200000),
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 200));

      final createBtn = find.text('Tạo mã VietQR SePay');
      await tester.ensureVisible(createBtn);
      await tester.tap(createBtn);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 200));

      final checkBtn = find.text('Kiểm tra số dư');
      expect(checkBtn, findsOneWidget);
      client.balanceVnd = 300000;

      await tester.ensureVisible(checkBtn);
      await tester.tap(checkBtn);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.text('Kiểm tra số dư'), findsNothing);
      expect(
        find.text('Nạp tiền thành công! Số dư hiện tại: 300.000 đ'),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'FavoritesPage omits fake v-1 variantId and redirects unauthenticated add-to-cart to /login',
    (tester) async {
      tester.view.physicalSize = const Size(430, 932);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() {
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });

      final item = FavoriteProductItem.fromMap({
        'id': 'fav-no-var',
        'title': 'Bình gốm Bát Tràng',
        'price_vnd': 180000,
      });
      expect(item.variantId, isEmpty);

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            apiProvider.overrideWithValue(_UnauthenticatedFakeApiClient()),
            favoritesProvider.overrideWith(
              (ref) => FavoritesNotifier([item], ref),
            ),
          ],
          child: MaterialApp(
            routes: {
              '/login': (_) => const Scaffold(body: Text('LOGIN_ROUTE')),
            },
            home: const FavoritesPage(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final addBtn = find.text('Thêm vào giỏ');
      await tester.ensureVisible(addBtn);
      await tester.tap(addBtn);
      await tester.pumpAndSettle();

      expect(find.text('LOGIN_ROUTE'), findsOneWidget);
    },
  );

  testWidgets(
    'RecentlyViewedPage redirects unauthenticated add-to-cart to /login and never sends fake v-1',
    (tester) async {
      tester.view.physicalSize = const Size(430, 932);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() {
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });

      final unauthClient = _UnauthenticatedFakeApiClient();
      final unauthContainer = ProviderContainer(
        overrides: [apiProvider.overrideWithValue(unauthClient)],
      );
      unauthContainer.read(recentlyViewedProvider.notifier).addProduct({
        'id': 'rv-no-var',
        'title': 'Đèn bàn tối giản',
        'price_vnd': 240000,
      });

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: unauthContainer,
          child: MaterialApp(
            routes: {
              '/login': (_) => const Scaffold(body: Text('LOGIN_ROUTE')),
            },
            home: const RecentlyViewedPage(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final addBtn = find.text('Thêm vào giỏ');
      await tester.ensureVisible(addBtn);
      await tester.tap(addBtn);
      await tester.pumpAndSettle();
      expect(find.text('LOGIN_ROUTE'), findsOneWidget);
    },
  );

  testWidgets(
    'OrderDetailPage Mua lại isolates distinct variants and shows error instead of opening CartPage when all items fail',
    (tester) async {
      final spySuccess = _ReorderSpyApiClient(shouldFail: false);
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(spySuccess)],
          child: const MaterialApp(
            home: OrderDetailPage(orderId: 'ord-comp-1'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.ensureVisible(find.text('Mua lại'));
      await tester.tap(find.text('Mua lại'));
      await tester.pumpAndSettle();

      expect(spySuccess.updateCartCalled, isFalse);
      expect(spySuccess.addedVariantIds, ['var-s']);

      final spyFail = _ReorderSpyApiClient(shouldFail: true);
      await tester.pumpWidget(
        ProviderScope(
          key: const ValueKey('reorder-fail-scope'),
          overrides: [apiProvider.overrideWithValue(spyFail)],
          child: const MaterialApp(
            key: ValueKey('reorder-fail-app'),
            home: OrderDetailPage(orderId: 'ord-comp-2'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.ensureVisible(find.text('Mua lại'));
      await tester.tap(find.text('Mua lại'));
      await tester.pumpAndSettle();

      expect(find.textContaining('Sản phẩm đã hết hàng'), findsOneWidget);
      expect(find.text('Giỏ hàng'), findsNothing);
    },
  );

  testWidgets(
    'CheckoutPage insufficient wallet SnackBar Nạp tiền passes openTopupOnStart and shortage to /customer/wallet',
    (tester) async {
      Object? walletRouteArgs;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(_WebParityFakeApiClient())],
          child: MaterialApp(
            onGenerateRoute: (settings) {
              if (settings.name == '/customer/wallet') {
                walletRouteArgs = settings.arguments;
                return MaterialPageRoute(
                  builder: (_) => const Scaffold(body: Text('WALLET_ROUTE')),
                );
              }
              return null;
            },
            home: const CheckoutPage(
              cartItemIds: ['c1'],
              initialSelectedItems: [
                {
                  'id': 'c1',
                  'store_id': 'store-1',
                  'store_name': 'An Nhiên Studio',
                  'product_id': 'prod-bn-1',
                  'variant_id': 'var-bn-1',
                  'title': 'Áo khoác Denim Unisex',
                  'quantity': 1,
                  'unit_price_vnd': 320000,
                },
              ],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final dropdown = find.byKey(const Key('payment_method_dropdown'));
      await tester.ensureVisible(dropdown);
      await tester.tap(dropdown);
      await tester.pumpAndSettle();

      final walletOption = find.text('Ví số dư (0 đ)');
      await tester.tap(walletOption);
      await tester.pumpAndSettle();

      await tester.tap(find.text('Đặt hàng'));
      await tester.pumpAndSettle();

      expect(find.text('Nạp tiền'), findsOneWidget);
      await tester.tap(find.text('Nạp tiền'));
      await tester.pumpAndSettle();

      expect(find.text('WALLET_ROUTE'), findsOneWidget);
      expect(walletRouteArgs, isA<Map>());
      final args = walletRouteArgs as Map;
      expect(args['openTopupOnStart'], isTrue);
      expect(args['initialTopupAmount'], 340000);
    },
  );

  testWidgets(
    'CartPage blocks selecting out-of-stock item for purchase but allows selecting and deleting it in Sửa mode',
    (tester) async {
      final client = _CartEditOutOfStockApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: const MaterialApp(home: CartPage()),
        ),
      );
      await tester.pumpAndSettle();

      // Normal mode: only 1 in-stock item is selectable
      expect(find.text('Chọn tất cả (1)'), findsOneWidget);

      // Edit mode: both items (including out-of-stock) become selectable for removal
      await tester.tap(find.text('Sửa'));
      await tester.pumpAndSettle();

      expect(find.text('Chọn tất cả (2)'), findsOneWidget);
      await tester.tap(find.text('Chọn tất cả (2)'));
      await tester.pumpAndSettle();

      final deleteBtn = find.widgetWithText(OutlinedButton, 'Xóa');
      expect(deleteBtn, findsOneWidget);
      await tester.tap(deleteBtn);
      await tester.pumpAndSettle();

      await tester.tap(find.widgetWithText(FilledButton, 'Xóa'));
      await tester.pumpAndSettle();

      expect(client.removedIds, containsAll(['ci-ok', 'ci-oos']));
    },
  );

  testWidgets(
    'StorePage Xem tất cả clears both _selectedCategory and _selectedCategoryId',
    (tester) async {
      final client = _StoreCategoryResetApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: const MaterialApp(
            home: StorePage(shopId: 'store-reset-1', shopName: 'Shop Reset'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final catAo = find.text('Áo');
      await tester.ensureVisible(catAo);
      await tester.tap(catAo);
      await tester.pumpAndSettle();

      expect(client.requestedCategoryIds, contains('cat-ao'));
      expect(find.text('Quần tây'), findsNothing);

      // Return to Store home tab and tap Xem tất cả
      final listFinder = find.byType(ListView).first;
      await tester.drag(listFinder, const Offset(0, 500));
      await tester.pumpAndSettle();

      final homeTab = find.text('Trang chủ');
      await tester.ensureVisible(homeTab);
      await tester.tap(homeTab);
      await tester.pumpAndSettle();

      await tester.drag(find.byType(ListView).first, const Offset(0, -350));
      await tester.pumpAndSettle();

      final xemTatCa = find.text('Xem tất cả').first;
      await tester.ensureVisible(xemTatCa);
      await tester.drag(find.byType(ListView).first, const Offset(0, 180));
      await tester.pumpAndSettle();
      await tester.tap(xemTatCa);
      await tester.pumpAndSettle();

      expect(find.text('Quần tây'), findsWidgets);
      expect(find.text('Áo thun Linen'), findsWidgets);
    },
  );

  testWidgets(
    'ProductDetailPage clamps quantity on flat variant switch and invalidates cartItemsProvider on addToCart',
    (tester) async {
      final client = _FlatVariantClampApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: const MaterialApp(
            home: ProductDetailPage(productId: 'prod-clamp-1'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final plusBtn = find.byIcon(Icons.add).first;
      await tester.ensureVisible(plusBtn);
      await tester.tap(plusBtn);
      await tester.tap(plusBtn);
      await tester.pumpAndSettle();

      expect(client.lastCartFetchCount, 0);

      final varLoChip = find.textContaining('VAR-LO').first;
      await tester.ensureVisible(varLoChip);
      await tester.tap(varLoChip);
      await tester.pumpAndSettle();

      await tester.tap(find.text('Thêm vào giỏ'));
      await tester.pumpAndSettle();

      expect(client.addedQuantities, [2]);
    },
  );

  testWidgets(
    'OrderRefundPage handles failing productThumbnailProvider safely with valueOrNull',
    (tester) async {
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            apiProvider.overrideWithValue(_WebParityFakeApiClient()),
            productThumbnailProvider.overrideWith(
              (ref, productId) => Future<String?>.error(StateError('CDN error')),
            ),
          ],
          child: const MaterialApp(
            home: OrderRefundPage(
              order: {
                'id': 'ord-rf-1',
                'store_name': 'Shop A',
                'version': 1,
                'items': [
                  {
                    'id': 'oi-1',
                    'product_id': 'prod-err-thumb',
                    'title': 'Sản phẩm thử lỗi ảnh',
                    'quantity': 1,
                    'unit_price_vnd': 150000,
                  },
                ],
              },
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Sản phẩm thử lỗi ảnh'), findsOneWidget);
    },
  );

  testWidgets(
    'ProfilePage authenticated wallet quick-topup chip opens /customer/wallet with preset amount',
    (tester) async {
      Object? walletRouteArgs;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            apiProvider.overrideWithValue(_SettingsAndOrdersFakeApiClient()),
          ],
          child: MaterialApp(
            onGenerateRoute: (settings) {
              if (settings.name == '/customer/wallet') {
                walletRouteArgs = settings.arguments;
                return MaterialPageRoute(
                  builder: (_) => const Scaffold(body: Text('WALLET_ROUTE')),
                );
              }
              return null;
            },
            home: const ProfilePage(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final walletTile = find.text('Ví số dư');
      await tester.drag(find.byType(Scrollable).first, const Offset(0, -250));
      await tester.pumpAndSettle();
      await tester.tap(walletTile);
      await tester.pumpAndSettle();

      final topupChip = find.text('+100.000 đ');
      await tester.ensureVisible(topupChip);
      await tester.pumpAndSettle();
      await tester.tap(topupChip);
      await tester.pumpAndSettle();

      expect(find.text('WALLET_ROUTE'), findsOneWidget);
      expect(walletRouteArgs, isA<Map>());
      final args = walletRouteArgs as Map;
      expect(args['openTopupOnStart'], isTrue);
      expect(args['initialTopupAmount'], 100000);
    },
  );

  testWidgets(
    'StorePage quick Thêm vào giỏ redirects unauthenticated users to /login',
    (tester) async {
      final unauthClient = _UnauthenticatedFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            apiProvider.overrideWithValue(unauthClient),
            storeProductsListProvider.overrideWith(
              (ref, storeId) async => [
                {
                  'id': 'p-store-unauth',
                  'store_id': storeId,
                  'title': 'Áo Store Chưa Login',
                  'price_vnd': 199000,
                  'variants': [
                    {'id': 'v-1', 'price_vnd': 199000, 'available_quantity': 5},
                  ],
                },
              ],
            ),
          ],
          child: MaterialApp(
            routes: {
              '/login': (_) => const Scaffold(body: Text('LOGIN_ROUTE')),
            },
            home: const StorePage(shopId: 'shop-unauth', shopName: 'Shop U'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(
        find.descendant(
          of: find.byType(TabBar),
          matching: find.text('Sản phẩm'),
        ),
      );
      await tester.pumpAndSettle();

      final addBtn = find.text('Thêm vào giỏ').first;
      await tester.ensureVisible(addBtn);
      await tester.pumpAndSettle();
      await tester.tap(addBtn);
      await tester.pumpAndSettle();

      expect(find.text('LOGIN_ROUTE'), findsOneWidget);
      expect(unauthClient.addToCartCalled, isFalse);
    },
  );

  testWidgets(
    'RecommendationsSection Thêm vào giỏ redirects unauthenticated users to /login',
    (tester) async {
      final unauthClient = _UnauthenticatedFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            apiProvider.overrideWithValue(unauthClient),
            catalogProductsProvider.overrideWith(
              (ref, query) async => {
                'items': [
                  {
                    'id': 'p-rec-unauth',
                    'title': 'Đèn Gợi Ý Chưa Login',
                    'price_vnd': 149000,
                    'variants': [
                      {
                        'id': 'v-rec-1',
                        'price_vnd': 149000,
                        'available_quantity': 4,
                      },
                    ],
                  },
                ],
                'total': 1,
              },
            ),
          ],
          child: MaterialApp(
            routes: {
              '/login': (_) => const Scaffold(body: Text('LOGIN_ROUTE')),
            },
            home: const Scaffold(
              body: SingleChildScrollView(child: RecommendationsSection()),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final addBtn = find.text('Thêm vào giỏ').first;
      await tester.ensureVisible(addBtn);
      await tester.tap(addBtn);
      await tester.pumpAndSettle();

      expect(find.text('LOGIN_ROUTE'), findsOneWidget);
      expect(unauthClient.addToCartCalled, isFalse);
    },
  );

  testWidgets(
    'OrderListPage Mua lại uses shared performOrderReorder: isolates variants and shows error when all fail',
    (tester) async {
      final spy = _OrderListReorderSpyClient(shouldFail: false);
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(spy)],
          child: const MaterialApp(home: OrderListPage()),
        ),
      );
      await tester.pumpAndSettle();

      final btn = find.byKey(const ValueKey('reorder_button')).first;
      await tester.ensureVisible(btn);
      await tester.tap(btn);
      await tester.pumpAndSettle();

      expect(spy.updateCartCalled, isFalse);
      expect(spy.addedVariantIds, ['var-s']);

      final failSpy = _OrderListReorderSpyClient(shouldFail: true);
      await tester.pumpWidget(
        ProviderScope(
          key: const ValueKey('order-list-fail-scope'),
          overrides: [apiProvider.overrideWithValue(failSpy)],
          child: const MaterialApp(
            key: ValueKey('order-list-fail-app'),
            home: OrderListPage(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final failBtn = find.byKey(const ValueKey('reorder_button')).first;
      await tester.ensureVisible(failBtn);
      await tester.tap(failBtn);
      await tester.pumpAndSettle();

      expect(find.textContaining('Sản phẩm đã hết hàng'), findsOneWidget);
    },
  );

  testWidgets(
    'CartVariantModal blocks confirming INACTIVE variant even without explicit zero stock',
    (tester) async {
      bool confirmed = false;
      final client = _InactiveVariantFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: MaterialApp(
            home: Scaffold(
              body: CartVariantModal(
                cartItem: const {
                  'product_id': 'prod-inactive-1',
                  'variant_id': 'var-inact',
                  'quantity': 1,
                },
                onConfirm: (_, _) async {
                  confirmed = true;
                },
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Hết hàng'), findsWidgets);
      expect(find.text('Xác nhận'), findsNothing);
      final btn = tester.widget<ElevatedButton>(
        find.widgetWithText(ElevatedButton, 'Hết hàng'),
      );
      expect(btn.onPressed, isNull);
      expect(confirmed, isFalse);
    },
  );

  test(
    'RecentlyViewedItem.fromProduct defaults missing storeName to Cửa hàng instead of mock store',
    () {
      final item = RecentlyViewedItem.fromProduct({
        'id': 'p-default-store',
        'title': 'Sản phẩm kiểm thử',
        'variants': [
          {'id': 'v-real', 'price_vnd': 150000},
        ],
      });
      expect(item.storeName, 'Cửa hàng');
    },
  );

  testWidgets(
    'ProductDetailPage related product Thêm vào giỏ redirects unauthenticated users to /login without calling addToCart',
    (tester) async {
      final client = _UnauthRelatedProductsFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: MaterialApp(
            routes: {
              '/login': (_) => const Scaffold(body: Text('LOGIN_ROUTE')),
            },
            home: const ProductDetailPage(productId: 'prod-bn-1'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final addRelatedBtn = find.widgetWithText(OutlinedButton, 'Thêm vào giỏ').first;
      await tester.ensureVisible(addRelatedBtn);
      await tester.tap(addRelatedBtn);
      await tester.pumpAndSettle();

      expect(find.text('LOGIN_ROUTE'), findsOneWidget);
      expect(client.addToCartCalled, isFalse);
    },
  );

  testWidgets(
    'ProductDetailPage related product Thêm vào giỏ opens CartVariantModal instead of fabricating v-1 when variants are empty',
    (tester) async {
      final client = _EmptyVariantRelatedProductsFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: const MaterialApp(
            home: ProductDetailPage(productId: 'prod-bn-1'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final addRelatedBtn = find.widgetWithText(OutlinedButton, 'Thêm vào giỏ').first;
      await tester.ensureVisible(addRelatedBtn);
      await tester.tap(addRelatedBtn);
      await tester.pumpAndSettle();

      expect(client.addedVariantIds, isNot(contains('v-1')));
      expect(find.byType(CartVariantModal), findsOneWidget);
    },
  );

  testWidgets(
    'CheckoutPage waits for in-flight getWalletBalance before validating WALLET balance on Đặt hàng',
    (tester) async {
      final walletCompleter = Completer<Map<String, dynamic>>();
      final client = _SlowZeroWalletFakeApiClient(walletCompleter);
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: const MaterialApp(
            home: CheckoutPage(
              cartItemIds: ['c1'],
              initialSelectedItems: [
                {
                  'id': 'c1',
                  'store_id': 'store-1',
                  'store_name': 'Shop A',
                  'product_id': 'prod-bn-1',
                  'variant_id': 'var-bn-1',
                  'title': 'Áo khoác Denim Unisex',
                  'quantity': 1,
                  'unit_price_vnd': 320000,
                },
              ],
            ),
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      final dropdown = find.byKey(const Key('payment_method_dropdown'));
      await tester.ensureVisible(dropdown);
      await tester.tap(dropdown);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 250));

      await tester.tap(find.text('Ví số dư (500.000 đ)').last);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 250));

      await tester.tap(find.text('Đặt hàng'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));

      expect(client.confirmCheckoutCalled, isFalse);

      walletCompleter.complete({'balance_vnd': 0});
      await tester.pumpAndSettle();

      expect(client.confirmCheckoutCalled, isFalse);
      expect(find.text('Nạp tiền'), findsOneWidget);
    },
  );

  test(
    'userSocialStatsProvider skips network when unauthenticated and UserProfile defaults missing counts to 0',
    () async {
      final unauthSpy = _UnauthSocialStatsSpyClient();
      final container = ProviderContainer(
        overrides: [apiProvider.overrideWithValue(unauthSpy)],
      );
      addTearDown(container.dispose);

      final stats = await container.read(userSocialStatsProvider.future);
      expect(unauthSpy.statsCalled, isFalse);
      expect(stats['following_count'], 0);
      expect(stats['followers_count'], 0);

      final profile = UserProfile.fromJson({
        'user_id': 'u-real-1',
        'email': 'real@pbl6.test',
        'display_name': 'Real User',
      });
      expect(profile.followingCount, 0);
      expect(profile.followersCount, 0);
    },
  );

  testWidgets(
    'Authenticated ChatCenterView Gian hàng tab and StoreMessagesPage hide mock stores during loading or server error',
    (tester) async {
      final completer = Completer<Map<String, dynamic>>();
      final client = _AuthPendingConversationsClient(completer);

      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: MaterialApp(
            home: Scaffold(
              body: ChatCenterView(isPage: true, onClose: () {}),
            ),
          ),
        ),
      );
      await tester.pump();
      await tester.tap(find.text('Gian hàng'));
      await tester.pump();

      expect(find.text('An Nhiên Studio'), findsNothing);
      expect(find.text('TechZone Store'), findsNothing);

      completer.complete({'items': const []});
      await tester.pumpAndSettle();

      expect(find.text('An Nhiên Studio'), findsNothing);
      expect(find.text('Chưa có hội thoại với gian hàng nào.'), findsOneWidget);

      final failClient = _AuthFailingConversationsClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(failClient)],
          child: const MaterialApp(home: StoreMessagesPage()),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('An Nhiên Studio'), findsNothing);
      expect(find.text('Bạn chưa có hội thoại nào với gian hàng.'), findsOneWidget);
    },
  );

  testWidgets(
    'CheckoutPage manual voucher validation uses SANDBOX for WALLET and extracts real store discount instead of accepting 0-discount platform quote',
    (tester) async {
      final client = _ManualStoreVoucherFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(client)],
          child: const MaterialApp(
            home: CheckoutPage(
              cartItemIds: [],
              initialSelectedItems: [
                {
                  'id': 'c1',
                  'store_id': 'store-1',
                  'store_name': 'Shop A',
                  'product_id': 'prod-bn-1',
                  'variant_id': 'var-bn-1',
                  'title': 'Áo khoác Denim Unisex',
                  'quantity': 1,
                  'unit_price_vnd': 320000,
                },
              ],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final dropdown = find.byKey(const Key('payment_method_dropdown'));
      await tester.ensureVisible(dropdown);
      await tester.tap(dropdown);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Ví số dư (0 đ)').last);
      await tester.pumpAndSettle();

      final shopVoucherPill = find.text('Voucher của Shop').first;
      await tester.ensureVisible(shopVoucherPill);
      await tester.tap(shopVoucherPill);
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextField).first, 'SHOP15K');
      await tester.pump();
      await tester.tap(find.text('ÁP DỤNG'));
      await tester.pumpAndSettle();

      expect(client.recordedQuotePaymentMethods, isNotEmpty);
      expect(client.recordedQuotePaymentMethods.last['store-1'], 'SANDBOX');
      expect(find.text('Đã áp dụng mã SHOP15K'), findsOneWidget);
      await tester.pump(const Duration(seconds: 3));
      await tester.pumpAndSettle();

      expect(find.textContaining('15.000'), findsWidgets);
    },
  );

  test(
    'WalletNotifier reload microtask exits safely when ProviderContainer is disposed immediately',
    () async {
      final client = _WebParityFakeApiClient();
      final container = ProviderContainer(
        overrides: [apiProvider.overrideWithValue(client)],
      );

      container.read(walletProvider);
      container.dispose();
      await Future<void>.delayed(Duration.zero);
    },
  );

  test(
    'isProductOutOfStock marks INACTIVE or STOPPED variants as out of stock',
    () {
      expect(
        isProductOutOfStock({
          'status': 'ACTIVE',
          'variants': [
            {'id': 'v1', 'status': 'INACTIVE', 'available_quantity': 10},
          ],
        }),
        isTrue,
      );
      expect(
        isProductOutOfStock({
          'status': 'ACTIVE',
          'variants': [
            {'id': 'v1', 'status': 'INACTIVE', 'available_quantity': 10},
            {'id': 'v2', 'status': 'ACTIVE', 'available_quantity': 0},
          ],
        }),
        isTrue,
      );
      expect(
        isProductOutOfStock({
          'status': 'ACTIVE',
          'variants': [
            {'id': 'v1', 'status': 'INACTIVE', 'available_quantity': 10},
            {'id': 'v2', 'status': 'ACTIVE'},
          ],
        }),
        isFalse,
      );
    },
  );

  testWidgets(
    'CatalogPage multi-variant Thêm vào giỏ redirects unauthenticated users directly to /login without opening modal',
    (tester) async {
      tester.view.physicalSize = const Size(800, 1400);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final client = _UnauthenticatedFakeApiClient();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            apiProvider.overrideWithValue(client),
            catalogProductsProvider.overrideWith(
              (ref, query) async => {
                'items': [
                  {
                    'id': 'prod-mv-unauth',
                    'title': 'Áo khoác nhiều size',
                    'price_vnd': 290000,
                    'variants': [
                      {'id': 'v1', 'price_vnd': 290000, 'status': 'ACTIVE', 'stock': 5},
                      {'id': 'v2', 'price_vnd': 299000, 'status': 'ACTIVE', 'stock': 3},
                    ],
                  },
                ],
                'total': 1,
              },
            ),
            categoriesProvider.overrideWith((ref) async => const []),
            recommendationProvider.overrideWith((ref) async => {'product_ids': const []}),
          ],
          child: MaterialApp(
            routes: {
              '/login': (_) => const Scaffold(body: Text('LOGIN_ROUTE')),
            },
            home: const CatalogPage(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextField).first, 'áo');
      await tester.tap(find.text('Tìm kiếm'));
      await tester.pumpAndSettle();

      final addBtn = find.widgetWithText(OutlinedButton, 'Thêm vào giỏ').first;
      await tester.ensureVisible(addBtn);
      await tester.tap(addBtn);
      await tester.pumpAndSettle();

      expect(find.text('LOGIN_ROUTE'), findsOneWidget);
      expect(find.byType(CartVariantModal), findsNothing);
    },
  );

  testWidgets(
    'ChatCenterView history view exposes Xóa tất cả action and clears sessions on confirmation',
    (tester) async {
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            apiProvider.overrideWithValue(_UnauthenticatedFakeApiClient()),
          ],
          child: MaterialApp(
            home: Scaffold(
              body: ChatCenterView(isPage: true, onClose: () {}),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('Trợ lý AI'));
      await tester.pumpAndSettle();

      expect(find.text('Lịch sử của bạn'), findsOneWidget);
      expect(find.text('Xóa tất cả'), findsOneWidget);

      await tester.tap(find.text('Xóa tất cả'));
      await tester.pumpAndSettle();

      expect(find.text('Xóa toàn bộ lịch sử?'), findsOneWidget);
      await tester.tap(find.widgetWithText(FilledButton, 'Xóa tất cả'));
      await tester.pumpAndSettle();

      expect(find.text('Xóa tất cả'), findsNothing);
    },
  );

  test(
    'SearchHistoryNotifier preserves immediate addSearch over async storage load and handles dispose safely',
    () async {
      var readGate = Completer<void>();
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(
        const MethodChannel('plugins.it_nomads.com/flutter_secure_storage'),
        (call) async {
          if (call.method == 'read') {
            await readGate.future;
            return '["Cũ"]';
          }
          return null;
        },
      );
      addTearDown(() {
        if (!readGate.isCompleted) readGate.complete();
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
            .setMockMethodCallHandler(
          const MethodChannel('plugins.it_nomads.com/flutter_secure_storage'),
          null,
        );
      });

      final notifier = SearchHistoryNotifier();
      await notifier.addSearch('Áo thun');
      readGate.complete();
      await Future<void>.delayed(Duration.zero);
      await Future<void>.delayed(Duration.zero);
      expect(notifier.state, ['Áo thun']);

      readGate = Completer<void>();
      final disposedNotifier = SearchHistoryNotifier();
      disposedNotifier.dispose();
      readGate.complete();
      await Future<void>.delayed(Duration.zero);
      await Future<void>.delayed(Duration.zero);
    },
  );

  testWidgets(
    'OrderDetailPage and OrderRefundPage use generic Khách hàng fallback instead of demo name',
    (tester) async {
      final orderNoName = {
        'id': 'ord-fallback-1',
        'status': 'COMPLETED',
        'payment_method': 'COD',
        'store_name': 'Shop A',
        'amounts': {'payable_vnd': 120000, 'goods_vnd': 120000},
        'address': {'phone': '0911222333', 'line1': '12 Lê Lợi'},
        'items': [
          {
            'id': 'oi-fb-1',
            'product_id': 'p-1',
            'variant_id': 'v-1',
            'title': 'Sản phẩm A',
            'quantity': 1,
            'unit_price_vnd': 120000,
          },
        ],
      };

      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(_WebParityFakeApiClient())],
          child: MaterialApp(
            home: OrderDetailPage(orderId: 'ord-fallback-1', initialOrder: orderNoName),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('[DEMO] Nguyễn Minh An'), findsNothing);
      expect(find.textContaining('Khách hàng'), findsWidgets);

      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(_WebParityFakeApiClient())],
          child: MaterialApp(
            home: OrderRefundPage(order: orderNoName),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('[DEMO] Nguyễn Minh An'), findsNothing);
      expect(find.textContaining('Khách hàng'), findsWidgets);
    },
  );

  test(
    'RecentlyViewedNotifier and NotificationStateNotifier preserve immediate mutations over async storage load and handle dispose safely',
    () async {
      var readGate = Completer<void>();
      var badgesReadDone = Completer<void>();
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(
        const MethodChannel('plugins.it_nomads.com/flutter_secure_storage'),
        (call) async {
          if (call.method == 'read') {
            await readGate.future;
            final key = (call.arguments as Map?)?['key']?.toString();
            if (key == 'recently_viewed_products') {
              return '[{"id":"old-1","title":"Cũ","priceVnd":50000,"priceDisplay":"50.000","imageUrl":"","storeName":"Cửa hàng","rawProduct":{}}]';
            }
            if (key == 'notif_read_order_ids') return '["ord-old"]';
            if (key == 'notif_read_notif_ids') return '["notif-old"]';
            if (key == 'notif_category_badges') {
              if (!badgesReadDone.isCompleted) badgesReadDone.complete();
              return '{"0":2,"bad":1}';
            }
          }
          return null;
        },
      );
      addTearDown(() {
        if (!readGate.isCompleted) readGate.complete();
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
            .setMockMethodCallHandler(
          const MethodChannel('plugins.it_nomads.com/flutter_secure_storage'),
          null,
        );
      });

      final rvNotifier = RecentlyViewedNotifier();
      await rvNotifier.addProduct({'id': 'new-1', 'title': 'Mới', 'price_vnd': 99000});
      readGate.complete();
      await Future<void>.delayed(Duration.zero);
      await Future<void>.delayed(Duration.zero);
      expect(rvNotifier.state.map((e) => e.id).toList(), ['new-1']);

      readGate = Completer<void>();
      final disposedRv = RecentlyViewedNotifier();
      disposedRv.dispose();
      readGate.complete();
      await Future<void>.delayed(Duration.zero);
      await Future<void>.delayed(Duration.zero);

      readGate = Completer<void>();
      badgesReadDone = Completer<void>();
      final notifNotifier = NotificationStateNotifier();
      notifNotifier.markOrderAsRead('ord-new');
      notifNotifier.markCategoryRead(0);
      readGate.complete();
      await badgesReadDone.future;
      await Future<void>.delayed(Duration.zero);
      await Future<void>.delayed(Duration.zero);
      expect(notifNotifier.state.readOrderIds, containsAll(['ord-old', 'ord-new']));
      expect(notifNotifier.state.readNotificationIds, contains('notif-old'));
      expect(notifNotifier.state.categoryBadges[0], 0);

      readGate = Completer<void>();
      badgesReadDone = Completer<void>();
      final disposedNotif = NotificationStateNotifier();
      disposedNotif.dispose();
      readGate.complete();
      await badgesReadDone.future;
      await Future<void>.delayed(Duration.zero);
      await Future<void>.delayed(Duration.zero);
    },
  );

  testWidgets(
    'CartVariantModal clears selectedVariant and disables confirm when selecting an unavailable attribute combination',
    (tester) async {
      bool confirmed = false;
      final fakeClient = _ComboGapFakeApiClient();

      await tester.pumpWidget(
        ProviderScope(
          overrides: [apiProvider.overrideWithValue(fakeClient)],
          child: MaterialApp(
            home: Scaffold(
              body: CartVariantModal(
                cartItem: const {
                  'id': 'ci-combo-1',
                  'product_id': 'prod-combo-1',
                  'variant_id': 'var-red-l',
                  'quantity': 1,
                },
                onConfirm: (_, _) async {
                  confirmed = true;
                },
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Xác nhận'), findsOneWidget);

      // Select Xanh (no (Xanh, L) variant exists — only (Đỏ, L) and (Xanh, M))
      await tester.tap(find.text('Xanh'));
      await tester.pumpAndSettle();

      expect(find.text('Hết hàng'), findsWidgets);
      expect(find.text('Xác nhận'), findsNothing);

      // Switch Size to M so (Xanh, M) matches
      await tester.tap(find.text('M'));
      await tester.pumpAndSettle();

      expect(find.text('Xác nhận'), findsOneWidget);
      await tester.tap(find.text('Xác nhận'));
      await tester.pumpAndSettle();
      expect(confirmed, isTrue);
    },
  );
}

class _UnauthSocialStatsSpyClient extends _UnauthenticatedFakeApiClient {
  bool statsCalled = false;

  @override
  Future<Map<String, dynamic>> getUserSocialStats() async {
    statsCalled = true;
    return {'following_count': 99, 'followers_count': 88};
  }
}

class _AuthPendingConversationsClient extends _WebParityFakeApiClient {
  _AuthPendingConversationsClient(this._completer);
  final Completer<Map<String, dynamic>> _completer;

  @override
  Future<Map<String, dynamic>> listOwnConversations({
    int page = 1,
    int size = 20,
    String? q,
  }) => _completer.future;
}

class _AuthFailingConversationsClient extends _WebParityFakeApiClient {
  @override
  Future<Map<String, dynamic>> listOwnConversations({
    int page = 1,
    int size = 20,
    String? q,
  }) async {
    throw StateError('failed');
  }
}

class _ManualStoreVoucherFakeApiClient extends _WebParityFakeApiClient {
  final List<Map<String, String>> recordedQuotePaymentMethods = [];

  @override
  Future<Map<String, dynamic>> quoteCheckout({
    List<String> cartItemIds = const [],
    String source = 'CART',
    Map<String, dynamic>? buyNow,
    required String addressId,
    Map<String, String>? paymentMethods,
    Map<String, String>? storeVouchers,
    String? platformVoucherCode,
  }) async {
    if (paymentMethods != null) {
      recordedQuotePaymentMethods.add(Map<String, String>.from(paymentMethods));
    }
    final storeDisc = (storeVouchers?['store-1'] == 'SHOP15K') ? 15000 : 0;
    return {
      'quote_id': 'q-man-$storeDisc',
      'expires_at': DateTime.now()
          .add(const Duration(minutes: 10))
          .toUtc()
          .toIso8601String(),
      'payable_total_vnd': 340000 - storeDisc,
      'stores': [
        {
          'store_id': 'store-1',
          'store_name': 'Shop A',
          'amounts': {
            'goods_vnd': 320000,
            'shipping_vnd': 20000,
            'store_discount_vnd': storeDisc,
            'platform_discount_vnd': 0,
            'payable_vnd': 340000 - storeDisc,
          },
          'items': const [
            {
              'product_id': 'prod-bn-1',
              'variant_id': 'var-bn-1',
              'product_title': 'Áo khoác Denim Unisex',
              'sku': 'DNM-M',
              'unit_price_vnd': 320000,
              'quantity': 1,
            },
          ],
        },
      ],
    };
  }
}

class _UnauthRelatedProductsFakeApiClient
    extends _UnauthenticatedFakeApiClient {
  @override
  Future<List<Map<String, dynamic>>> getRelatedProducts(
    String productId, {
    int page = 1,
    int size = 10,
  }) async => [
    {
      'id': 'rel-1',
      'store_id': 'store-1',
      'store_name': 'Shop A',
      'title': 'Áo sơ mi liên quan',
      'price_vnd': 190000,
      'variants': [
        {'id': 'var-rel-1', 'price_vnd': 190000, 'status': 'ACTIVE'},
      ],
      'images': [],
    },
  ];
}

class _EmptyVariantRelatedProductsFakeApiClient extends _WebParityFakeApiClient {
  final List<String> addedVariantIds = [];

  @override
  Future<List<Map<String, dynamic>>> getRelatedProducts(
    String productId, {
    int page = 1,
    int size = 10,
  }) async => [
    {
      'id': 'rel-empty',
      'store_id': 'store-1',
      'store_name': 'Shop A',
      'title': 'Mũ len liên quan',
      'price_vnd': 120000,
      'variants': const [],
      'images': const [],
    },
  ];

  @override
  Future<Map<String, dynamic>> getProduct(String id) async {
    if (id == 'rel-empty') {
      return {
        'id': 'rel-empty',
        'store_id': 'store-1',
        'store_name': 'Shop A',
        'title': 'Mũ len liên quan',
        'status': 'ACTIVE',
        'moderation_status': 'VISIBLE',
        'price_vnd': 120000,
        'variants': [
          {
            'id': 'var-fetched-9',
            'sku': 'MU-1',
            'price_vnd': 120000,
            'status': 'ACTIVE',
            'available_quantity': 5,
          },
        ],
        'images': [],
      };
    }
    return super.getProduct(id);
  }

  @override
  Future<Map<String, dynamic>> addToCart({
    required String variantId,
    String? productId,
    int quantity = 1,
  }) async {
    addedVariantIds.add(variantId);
    return super.addToCart(
      variantId: variantId,
      productId: productId,
      quantity: quantity,
    );
  }
}

class _SlowZeroWalletFakeApiClient extends _WebParityFakeApiClient {
  _SlowZeroWalletFakeApiClient(this._walletCompleter);

  final Completer<Map<String, dynamic>> _walletCompleter;
  bool confirmCheckoutCalled = false;

  @override
  Future<Map<String, dynamic>> getWalletBalance() => _walletCompleter.future;

  @override
  Future<Map<String, dynamic>> confirmCheckout({
    List<String> cartItemIds = const [],
    String source = 'CART',
    Map<String, dynamic>? buyNow,
    required String addressId,
    required Map<String, String> paymentMethods,
    Map<String, String>? storeVouchers,
    String? platformVoucherCode,
    required String quoteId,
    required int expectedPayableTotalVnd,
    String? idempotencyKey,
  }) async {
    confirmCheckoutCalled = true;
    return {'order_ids': ['ord-race-1']};
  }
}

class _UnauthWalletSpyApiClient extends ApiClient {
  bool getWalletCalled = false;

  @override
  Future<Map<String, dynamic>> getWallet() async {
    getWalletCalled = true;
    return {'balance_vnd': 999999};
  }
}

class _RefundContractTestApiClient extends ApiClient {
  _RefundContractTestApiClient() {
    setAccessTokenForTesting('auth-token');
  }

  String? lastPostedPath;
  Map<String, dynamic>? lastPostedData;

  @override
  Future<Map<String, dynamic>> getOwnOrder(String id) async => {
    'id': id,
    'version': 7,
  };

  @override
  Future<dynamic> post(
    String path, {
    dynamic data,
    Map<String, dynamic>? query,
    Map<String, String>? headers,
    bool retry = true,
  }) async {
    if (path.endsWith('/dispute')) {
      throw StateError('Máy chủ lỗi 500');
    }
    lastPostedPath = path;
    lastPostedData = data is Map ? Map<String, dynamic>.from(data) : null;
    return {'id': 'ret-new', 'status': 'REQUESTED'};
  }
}

class _SettingsAndOrdersFakeApiClient extends _WebParityFakeApiClient {
  bool logoutCalled = false;

  @override
  Future<Map<String, dynamic>> getProfile() async => {
    'id': 'u-cust-1',
    'display_name': 'Nguyễn Minh An',
    'email': 'customer.a@pbl6.test',
    'phone': '0987654377',
    'roles': ['CUSTOMER'],
  };

  @override
  Future<void> logout() async {
    logoutCalled = true;
    setAccessTokenForTesting(null);
  }

  @override
  Future<Map<String, dynamic>> getPersonalizationConsent() async => {
    'status': 'GRANTED',
    'version': 1,
  };

  @override
  Future<Map<String, dynamic>> listOwnInvitations({
    int page = 1,
    int size = 20,
  }) async => {
    'items': [
      {
        'id': 'inv-1',
        'store_name': 'An Nhiên Studio',
        'status': 'PENDING',
        'permissions': ['order.store.read_status_cancel'],
      },
      {
        'id': 'inv-2',
        'store_name': 'Shop Cũ',
        'status': 'ACCEPTED',
        'permissions': [],
      },
    ],
    'total': 2,
    'page': 1,
    'size': 20,
  };

  @override
  Future<Map<String, dynamic>> getAuthContext() async => {
    'roles': ['CUSTOMER'],
  };

  @override
  Future<Map<String, dynamic>> getAllCartItems() async => {
    'items': [
      {'id': 'c1'},
      {'id': 'c2'},
      {'id': 'c3'},
    ],
  };

  @override
  Future<Map<String, dynamic>> listNotifications({
    int page = 1,
    int size = 50,
  }) async => {'items': [], 'unread': 0, 'total': 0};

  @override
  Future<Map<String, dynamic>> getWalletBalance() async => {
    'balance_vnd': 500000,
  };

  @override
  Future<Map<String, dynamic>> listOwnOrders({
    int page = 1,
    int size = 20,
    String? status,
  }) async => {
    'items': [
      {
        'id': 'ord-prep-1',
        'store_id': 's1',
        'store_name': 'An Nhiên Studio',
        'status': 'PREPARING',
        'payment_method': 'WALLET',
        'payment_status': 'SUCCEEDED',
        'version': 1,
        'amounts': {'payable_vnd': 150000},
        'items': [
          {
            'id': 'oi-1',
            'product_id': 'p1',
            'title': 'Sản phẩm PREPARING',
            'quantity': 1,
            'unit_price_vnd': 150000,
          },
        ],
      },
      {
        'id': 'ord-wait-1',
        'store_id': 's1',
        'store_name': 'An Nhiên Studio',
        'status': 'AWAITING_PAYMENT',
        'version': 1,
        'amounts': {'payable_vnd': 200000},
        'items': [
          {
            'id': 'oi-2',
            'product_id': 'p2',
            'title': 'Sản phẩm AWAITING_PAYMENT',
            'quantity': 1,
            'unit_price_vnd': 200000,
          },
        ],
      },
    ],
    'total': 2,
    'page': 1,
    'size': 20,
  };
}

class _UnauthenticatedFakeApiClient extends _WebParityFakeApiClient {
  _UnauthenticatedFakeApiClient() {
    setAccessTokenForTesting(null);
  }

  @override
  Future<bool> hasValidSession() async => false;

  @override
  Future<bool> ensureAuthenticated() async => false;
}

class _CompletedOrderReviewFakeApiClient extends _WebParityFakeApiClient {
  @override
  Future<Map<String, dynamic>> getOwnOrder(String id) async => {
    'id': id,
    'version': 2,
    'status': 'COMPLETED',
    'payment_method': 'COD',
    'payment_status': 'SUCCEEDED',
    'amounts': {'goods_vnd': 200000, 'shipping_vnd': 0, 'payable_vnd': 200000},
    'items': [
      {
        'id': 'oi-comp-1',
        'product_id': 'prod-comp-1',
        'title': 'Sách Lập Trình',
        'quantity': 1,
        'unit_price_vnd': 200000,
      },
    ],
  };
}

class _VariantStockFakeApiClient extends _WebParityFakeApiClient {
  @override
  Future<Map<String, dynamic>> getProduct(String id) async => {
    'id': id,
    'store_id': 'store-1',
    'store_name': 'An Nhiên Studio',
    'title': 'Áo sơ mi hai size',
    'status': 'ACTIVE',
    'moderation_status': 'VISIBLE',
    'price_vnd': 250000,
    'variants': [
      {
        'id': 'var-s-empty',
        'sku': 'SM-S',
        'price_vnd': 250000,
        'available_quantity': 0,
        'variant_values': {'Size': 'S'},
        'status': 'ACTIVE',
      },
      {
        'id': 'var-m-ok',
        'sku': 'SM-M',
        'price_vnd': 250000,
        'available_quantity': 5,
        'variant_values': {'Size': 'M'},
        'status': 'ACTIVE',
      },
    ],
    'images': [],
  };
}

class _WalletTopupFakeApiClient extends _WebParityFakeApiClient {
  int balanceVnd = 100000;

  @override
  Future<Map<String, dynamic>> getWallet() async => {
    'balance_vnd': balanceVnd,
    'status': 'ACTIVE',
    'bank_links': const [],
    'transactions': const [],
  };

  @override
  Future<Map<String, dynamic>> createWalletTopupQr(int amountVnd) async => {
    'reference_code': 'TOPUP-123',
    'amount_vnd': amountVnd,
    'qr_url': '',
    'bank_account': '12345678',
    'bank_name': 'MBBank',
    'expires_at': '2026-12-31T00:00:00Z',
    'instructions': 'Chuyển khoản đúng nội dung',
  };
}

class _ReorderSpyApiClient extends _CompletedOrderReviewFakeApiClient {
  _ReorderSpyApiClient({required this.shouldFail});

  final bool shouldFail;
  bool updateCartCalled = false;
  final List<String> addedVariantIds = [];

  @override
  Future<Map<String, dynamic>> getOwnOrder(String id) async => {
    'id': id,
    'version': 2,
    'status': 'COMPLETED',
    'payment_method': 'COD',
    'payment_status': 'SUCCEEDED',
    'amounts': {'goods_vnd': 200000, 'shipping_vnd': 0, 'payable_vnd': 200000},
    'items': [
      {
        'id': 'oi-comp-1',
        'product_id': 'prod-comp-1',
        'variant_id': 'var-s',
        'title': 'Sách Lập Trình',
        'quantity': 1,
        'unit_price_vnd': 200000,
      },
    ],
  };

  @override
  Future<Map<String, dynamic>> getAllCartItems() async => {
    'items': [
      {
        'id': 'ci-m',
        'product_id': 'prod-comp-1',
        'variant_id': 'var-m',
        'quantity': 2,
      },
    ],
  };

  @override
  Future<Map<String, dynamic>> updateCartItem(
    String id, {
    required int quantity,
  }) async {
    updateCartCalled = true;
    return {'id': id, 'quantity': quantity};
  }

  @override
  Future<Map<String, dynamic>> addToCart({
    required String variantId,
    String? productId,
    int quantity = 1,
  }) async {
    if (shouldFail) {
      throw StateError('Sản phẩm đã hết hàng');
    }
    addedVariantIds.add(variantId);
    return {'id': 'ci-new', 'variant_id': variantId, 'quantity': quantity};
  }
}

class _CartEditOutOfStockApiClient extends _WebParityFakeApiClient {
  final List<String> removedIds = [];

  @override
  Future<Map<String, dynamic>> getAllCartItems() async => {
    'items': [
      {
        'id': 'ci-ok',
        'store_id': 's1',
        'store_name': 'Shop A',
        'product_id': 'p1',
        'variant_id': 'v1',
        'title': 'Áo còn hàng',
        'quantity': 1,
        'unit_price_vnd': 100000,
        'available_quantity': 5,
        'catalog_available': true,
      },
      {
        'id': 'ci-oos',
        'store_id': 's1',
        'store_name': 'Shop A',
        'product_id': 'p2',
        'variant_id': 'v2',
        'title': 'Áo hết hàng',
        'quantity': 1,
        'unit_price_vnd': 100000,
        'available_quantity': 0,
        'catalog_available': true,
      },
    ],
  };

  @override
  Future<void> removeCartItem(String id) async {
    removedIds.add(id);
  }
}

class _StoreCategoryResetApiClient extends _WebParityFakeApiClient {
  final List<String?> requestedCategoryIds = [];
  String? lastCategoryId;

  final List<Map<String, dynamic>> _all = [
    {
      'id': 'p-ao-1',
      'store_id': 'store-reset-1',
      'store_name': 'Shop Reset',
      'title': 'Áo thun Linen',
      'category': 'Áo',
      'category_id': 'cat-ao',
      'price_vnd': 150000,
      'available_quantity': 10,
    },
    {
      'id': 'p-quan-1',
      'store_id': 'store-reset-1',
      'store_name': 'Shop Reset',
      'title': 'Quần tây',
      'category': 'Quần',
      'category_id': 'cat-quan',
      'price_vnd': 250000,
      'available_quantity': 8,
    },
  ];

  @override
  Future<Map<String, dynamic>> getStore(String storeId) async => {
    'id': storeId,
    'name': 'Shop Reset',
    'status': 'ACTIVE',
  };

  @override
  Future<Map<String, dynamic>> getPublicStorefront(String storeId) async => {
    'store': {'id': storeId, 'name': 'Shop Reset'},
    'content': {'enabled': false, 'groups': []},
    'products': {'curated': [], 'newest': [], 'bestsellers': []},
  };

  @override
  Future<List<Map<String, dynamic>>> getStoreVouchers(String storeId) async =>
      const [];

  @override
  Future<Map<String, dynamic>> getStoreProducts(
    String storeId, {
    String? q,
    String? categoryId,
    String? sort,
    int page = 1,
    int size = 20,
    bool includeCategories = false,
  }) async {
    if (!includeCategories) {
      requestedCategoryIds.add(categoryId);
      lastCategoryId = categoryId;
    }
    final filtered = (categoryId != null && categoryId.isNotEmpty)
        ? _all.where((p) => p['category_id'] == categoryId).toList()
        : _all;
    return {
      'items': filtered,
      'total': filtered.length,
      if (includeCategories)
        'categories': const [
          {'id': 'cat-ao', 'name': 'Áo', 'count': 1},
          {'id': 'cat-quan', 'name': 'Quần', 'count': 1},
        ],
    };
  }
}

class _FlatVariantClampApiClient extends _WebParityFakeApiClient {
  final List<int> addedQuantities = [];
  int lastCartFetchCount = 0;

  @override
  Future<Map<String, dynamic>> getProduct(String id) async => {
    'id': id,
    'store_id': 'store-1',
    'store_name': 'An Nhiên Studio',
    'title': 'Sản phẩm hai SKU',
    'status': 'ACTIVE',
    'moderation_status': 'VISIBLE',
    'price_vnd': 120000,
    'variants': [
      {
        'id': 'var-hi',
        'sku': 'VAR-HI',
        'price_vnd': 120000,
        'available_quantity': 5,
        'status': 'ACTIVE',
      },
      {
        'id': 'var-lo',
        'sku': 'VAR-LO',
        'price_vnd': 120000,
        'available_quantity': 2,
        'status': 'ACTIVE',
      },
    ],
    'images': [],
  };

  @override
  Future<Map<String, dynamic>> getAllCartItems() async {
    if (addedQuantities.isNotEmpty) {
      lastCartFetchCount++;
    }
    return {'items': const []};
  }

  @override
  Future<Map<String, dynamic>> addToCart({
    required String variantId,
    String? productId,
    int quantity = 1,
  }) async {
    addedQuantities.add(quantity);
    return {'status': 'added'};
  }
}

class _OrderListReorderSpyClient extends _ReorderSpyApiClient {
  _OrderListReorderSpyClient({required super.shouldFail});

  @override
  Future<Map<String, dynamic>> listOwnOrders({
    int page = 1,
    int size = 20,
    String? status,
  }) async => {
    'items': [
      {
        'id': 'ord-list-ro-1',
        'store_id': 's1',
        'store_name': 'Shop A',
        'status': 'COMPLETED',
        'payment_method': 'COD',
        'payment_status': 'SUCCEEDED',
        'version': 2,
        'amounts': {'payable_vnd': 200000},
        'items': [
          {
            'id': 'oi-1',
            'product_id': 'prod-comp-1',
            'variant_id': 'var-s',
            'title': 'Sách Lập Trình',
            'quantity': 1,
            'unit_price_vnd': 200000,
          },
        ],
      },
    ],
    'total': 1,
    'page': 1,
    'size': 20,
  };
}

class _InactiveVariantFakeApiClient extends _WebParityFakeApiClient {
  @override
  Future<Map<String, dynamic>> getProduct(String id) async => {
    'id': id,
    'store_id': 'store-1',
    'store_name': 'Shop A',
    'title': 'Sản phẩm biến thể ngừng bán',
    'status': 'ACTIVE',
    'moderation_status': 'VISIBLE',
    'price_vnd': 150000,
    'variants': [
      {
        'id': 'var-inact',
        'sku': 'INACT-1',
        'price_vnd': 150000,
        'status': 'INACTIVE',
        'available_quantity': 10,
      },
    ],
    'images': [],
  };
}

class _ComboGapFakeApiClient extends _WebParityFakeApiClient {
  @override
  Future<Map<String, dynamic>> getProduct(String id) async => {
    'id': id,
    'store_id': 'store-1',
    'store_name': 'Shop A',
    'title': 'Áo đa biến thể thiếu tổ hợp',
    'status': 'ACTIVE',
    'moderation_status': 'VISIBLE',
    'price_vnd': 180000,
    'variants': [
      {
        'id': 'var-red-l',
        'sku': 'RED-L',
        'price_vnd': 180000,
        'status': 'ACTIVE',
        'available_quantity': 4,
        'variant_values': {'Màu': 'Đỏ', 'Size': 'L'},
      },
      {
        'id': 'var-blue-m',
        'sku': 'BLUE-M',
        'price_vnd': 180000,
        'status': 'ACTIVE',
        'available_quantity': 6,
        'variant_values': {'Màu': 'Xanh', 'Size': 'M'},
      },
    ],
    'images': [],
  };
}
