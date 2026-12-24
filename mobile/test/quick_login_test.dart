import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pbl6_mobile/core/api_client.dart';
import 'package:pbl6_mobile/features/auth/login_page.dart';
import 'package:pbl6_mobile/main.dart';

class _Server implements HttpClientAdapter {
  _Server(this.loginStatus);
  final int loginStatus;
  final logins = <Object?>[];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final login = options.path.endsWith('/auth/demo-login');
    if (login) logins.add(options.data);
    return ResponseBody.fromString(
      jsonEncode(
        !login
            ? {'items': [], 'total': 0, 'page': 1, 'size': 20}
            : loginStatus == 200
            ? {'access_token': 'access', 'refresh_token': 'refresh'}
            : {'code': 'DEMO_LOGIN_UNAVAILABLE', 'message': 'Chưa bật.'},
      ),
      login ? loginStatus : 200,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  Future<_Server> open(WidgetTester tester, int status) async {
    FlutterSecureStorage.setMockInitialValues({});
    tester.view.physicalSize = const Size(360, 780);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final server = _Server(status);
    final dio = Dio(BaseOptions(baseUrl: 'http://example.invalid/api/v1'))
      ..httpClientAdapter = server;
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          apiProvider.overrideWithValue(ApiClient(customDio: dio)),
        ],
        child: MaterialApp(
          routes: {'/profile': (_) => const Text('Trang cá nhân')},
          home: const LoginPage(),
        ),
      ),
    );
    await tester.pumpAndSettle();
    return server;
  }

  testWidgets('Đăng nhập nhanh chỉ có hai người mua', (tester) async {
    final server = await open(tester, 200);
    expect(find.text('Đăng nhập nhanh'), findsOneWidget);
    expect(find.byType(OutlinedButton), findsNWidgets(2));

    final buyer = find.byKey(const Key('quick-login-customerB'));
    await tester.ensureVisible(buyer);
    await tester.tap(buyer);
    await tester.pumpAndSettle();

    expect(server.logins, [
      {'account': 'customerB', 'client_type': 'MOBILE'},
    ]);
    expect(find.text('Trang cá nhân'), findsOneWidget);
    expect(
      await const FlutterSecureStorage().read(key: 'refresh_token'),
      'refresh',
    );
  });

  testWidgets('Máy chủ chưa bật thì báo lỗi và ở lại trang', (tester) async {
    await open(tester, 404);
    final buyer = find.byKey(const Key('quick-login-customerA'));
    await tester.ensureVisible(buyer);
    await tester.tap(buyer);
    await tester.pumpAndSettle();
    expect(find.text('Chưa bật.'), findsOneWidget);
    expect(find.byType(LoginPage), findsOneWidget);
  });
}
