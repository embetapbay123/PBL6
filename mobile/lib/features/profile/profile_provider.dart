import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../main.dart';
import 'profile_model.dart';

final userProfileProvider = FutureProvider<UserProfile>((ref) async {
  return UserProfile.fromJson(await ref.watch(profileProvider.future));
});
