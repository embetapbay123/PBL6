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
        // The bottom bar keeps the total and the order button reachable.
        final submit = find.text('Đặt hàng');
        expect(submit.hitTestable(), findsOneWidget);
        expect(tester.getRect(submit).bottom, lessThanOrEqualTo(800));
        expect(tester.getRect(submit).right, lessThanOrEqualTo(width));
        expect(find.textContaining('180.000'), findsWidgets);
        // Scroll through the page so every section is laid out at this width.
        for (var i = 0; i < 6; i++) {
          await tester.drag(
            find.byType(Scrollable).first,
            const Offset(0, -500),
          );
          await tester.pumpAndSettle();
        }
        expect(find.text('Tổng tiền hàng (1 sản phẩm)'), findsOneWidget);
        expect(submit.hitTestable(), findsOneWidget);
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
      });
    }
  }
}
