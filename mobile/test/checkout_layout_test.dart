import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pbl6_mobile/features/checkout/checkout_page.dart';
import 'package:pbl6_mobile/main.dart';

import 'checkout_regression_test.dart' as checkout;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(() async {
    // Use the SDK's actual letter widths instead of the test font's square glyphs.
    final root = Platform.environment['FLUTTER_ROOT'];
    final artifacts = root != null
        ? Directory('$root/bin/cache/artifacts')
        : File(Platform.resolvedExecutable).parent.parent.parent;
    final font = FontLoader('Roboto');
    for (final name in ['Regular', 'Bold']) {
      final bytes = await File(
        '${artifacts.path}/material_fonts/Roboto-$name.ttf',
      ).readAsBytes();
      font.addFont(Future.value(ByteData.sublistView(bytes)));
    }
    await font.load();
  });

  for (final width in [360.0, 430.0]) {
    for (final scale in [1.0, 1.3]) {
      testWidgets('AND11 checkout, width $width, text $scale', (tester) async {
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = Size(width, 800);
        addTearDown(tester.view.reset);
        final client = checkout.ControlledCheckout();
        await tester.pumpWidget(
          ProviderScope(
            overrides: [apiProvider.overrideWithValue(client)],
            child: MaterialApp(
              theme: ThemeData(fontFamily: 'Roboto'),
              builder: (context, child) => MediaQuery(
                data: MediaQuery.of(context).copyWith(
                  textScaler: TextScaler.linear(scale),
                ),
                child: child!,
              ),
              home: const CheckoutPage(
                cartItemIds: ['item'],
                initialSelectedItems: [
                  {'id': 'item', 'store_id': 'store', 'quantity': 1},
                ],
              ),
            ),
          ),
        );
        await tester.pump();
        await tester.pump();
        client.requests.single.complete(checkout.quote(180000));
        await tester.pumpAndSettle();
        expect(find.text('Chi tiết báo giá'), findsOneWidget);
        expect(find.textContaining('Hết hạn sau'), findsOneWidget);
        final voucher = find.byType(TextField).last;
        final submit = find.widgetWithText(FilledButton, 'Đặt hàng');
        await tester.ensureVisible(voucher);
        await tester.pumpAndSettle();
        await tester.showKeyboard(voucher);
        tester.view.viewInsets = const FakeViewPadding(bottom: 280);
        await tester.pumpAndSettle();
        await tester.enterText(voucher, 'VOUCHER');
        await tester.pumpAndSettle();
        for (final control in [voucher, submit]) {
          expect(control.hitTestable(), findsOneWidget);
          expect(tester.getRect(control).bottom, lessThanOrEqualTo(520));
        }
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
      });
    }
  }
}
