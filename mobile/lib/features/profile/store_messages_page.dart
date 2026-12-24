import 'package:flutter/material.dart';
import '../chat/store_chat_thread.dart';

class StoreMessagesPage extends StatelessWidget {
  const StoreMessagesPage({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Chat')),
        body: const SafeArea(child: StoreChatPanel()),
      );
}
