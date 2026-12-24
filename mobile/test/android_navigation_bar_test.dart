import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pbl6_mobile/main.dart';

void main() {
  testWidgets('Bảng trượt nằm trên thanh điều hướng của Android', (tester) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 1.2;
    tester.view.padding = const FakeViewPadding(top: 74, bottom: 126);
    tester.view.viewPadding = const FakeViewPadding(top: 74, bottom: 126);
    addTearDown(tester.view.reset);

    await tester.pumpWidget(const ProviderScope(child: BootstrapApp()));
    await tester.pump();
    showModalBottomSheet<void>(
      context: tester.element(find.byType(Scaffold).first),
      builder: (_) => const SizedBox(
        height: 200,
        child: Align(alignment: Alignment.bottomCenter, child: Text('Gửi thử')),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(
      tester.getBottomLeft(find.text('Gửi thử')).dy,
      lessThanOrEqualTo((2400 - 126) / 1.2),
    );
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 30));
  });
}
