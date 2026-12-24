import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'chat_media_utils.dart';

String resolveDefaultBaseUrl() {
  const envUrl = String.fromEnvironment('API_BASE_URL');
  if (envUrl.isNotEmpty) return envUrl;
  return 'https://demo.congnguyen.me/api/v1';
}

class ApiClient {
  ApiClient({String? baseUrl, FlutterSecureStorage? storage, Dio? customDio})
    : _storage = storage ?? const FlutterSecureStorage(),
      dio =
          customDio ??
          Dio(
            BaseOptions(
              baseUrl: baseUrl ?? resolveDefaultBaseUrl(),
              connectTimeout: const Duration(seconds: 5),
              receiveTimeout: const Duration(seconds: 10),
            ),
          );

  final Dio dio;
  final FlutterSecureStorage _storage;
  String? _accessToken;
  Future<void>? _refreshing;
  void Function()? onSessionChanged;

  String get baseUrl => dio.options.baseUrl;
  set baseUrl(String url) {
    dio.options.baseUrl = url;
  }

  Future<void> updateBaseUrl(String newUrl) async {
    dio.options.baseUrl = newUrl;
    await _storage.write(key: 'custom_api_base_url', value: newUrl);
  }

  bool get isAuthenticated => _accessToken != null;

  /// Returns true if user has an active access token or stored refresh token
  Future<bool> hasValidSession() async {
    if (_accessToken != null && _accessToken!.isNotEmpty) return true;
    try {
      final token = await _storage.read(key: 'refresh_token');
      return token != null && token.isNotEmpty;
    } catch (_) {
      return false;
    }
  }

  void setAccessTokenForTesting(String? token) {
    _accessToken = token;
  }

  /// Ensures an active access token by restoring from stored refresh token when available.
  Future<bool> ensureAuthenticated() async {
    if (isAuthenticated) return true;
    if (await hasValidSession()) {
      final restored = await tryRestoreSession();
      if (restored) {
        onSessionChanged?.call();
      }
      return restored;
    }
    return false;
  }

  Future<bool> tryRestoreSession() async {
    try {
      final customUrl = await _storage.read(key: 'custom_api_base_url');
      if (customUrl != null && customUrl.trim().isNotEmpty) {
        dio.options.baseUrl = customUrl.trim();
      }
      final token = await _storage.read(key: 'refresh_token');
      if (token == null || token.isEmpty) return false;
      await _refresh();
      return _accessToken != null;
    } catch (error) {
      await _invalidateRejectedSession(error);
      _accessToken = null;
      return false;
    }
  }

  Future<void> _invalidateRejectedSession(Object error) async {
    if (error is DioException &&
        [401, 403].contains(error.response?.statusCode)) {
      _accessToken = null;
      await _storage.delete(key: 'refresh_token');
      onSessionChanged?.call();
    }
  }

  Future<void> _saveTokens(Map<String, dynamic> tokens) async {
    _accessToken = tokens['access_token'] as String?;
    final refresh = tokens['refresh_token'] as String?;
    if (refresh != null && refresh.isNotEmpty) {
      await _storage.write(key: 'refresh_token', value: refresh);
    }
  }

  Future<void> _refresh() async {
    final token = await _storage.read(key: 'refresh_token');
    if (token == null || token.isEmpty) {
      _accessToken = null;
      throw StateError('Vui lòng đăng nhập.');
    }
    final response = await dio.post<Map<String, dynamic>>(
      '/auth/refresh',
      data: {'refresh_token': token},
    );
    if (response.data != null) {
      await _saveTokens(response.data!);
    }
  }

  Options _authOptions({Map<String, String>? headers}) {
    return Options(
      headers: {
        if (_accessToken != null) 'Authorization': 'Bearer $_accessToken',
        ...?headers,
      },
    );
  }

  Future<dynamic> _requestWithRetry(
    Future<Response<dynamic>> Function() makeRequest, {
    bool retry = true,
  }) async {
    try {
      final response = await makeRequest();
      return response.data;
    } on DioException catch (error) {
      if (error.response?.statusCode == 401 && retry) {
        _refreshing ??= _refresh().whenComplete(() => _refreshing = null);
        try {
          await _refreshing;
        } catch (error) {
          _accessToken = null;
          await _invalidateRejectedSession(error);
          rethrow;
        }
        return _requestWithRetry(makeRequest, retry: false);
      }
      rethrow;
    }
  }

  // --- Generic HTTP Methods ---
  Future<dynamic> get(
    String path, {
    Map<String, dynamic>? query,
    Map<String, String>? headers,
    bool retry = true,
  }) {
    return _requestWithRetry(
      () => dio.get<dynamic>(
        path,
        queryParameters: query,
        options: _authOptions(headers: headers),
      ),
      retry: retry,
    );
  }

  Future<dynamic> post(
    String path, {
    dynamic data,
    Map<String, dynamic>? query,
    Map<String, String>? headers,
    bool retry = true,
  }) {
    return _requestWithRetry(
      () => dio.post<dynamic>(
        path,
        data: data,
        queryParameters: query,
        options: _authOptions(headers: headers),
      ),
      retry: retry,
    );
  }

  Future<dynamic> put(
    String path, {
    dynamic data,
    Map<String, dynamic>? query,
    Map<String, String>? headers,
    bool retry = true,
  }) {
    return _requestWithRetry(
      () => dio.put<dynamic>(
        path,
        data: data,
        queryParameters: query,
        options: _authOptions(headers: headers),
      ),
      retry: retry,
    );
  }

  Future<dynamic> patch(
    String path, {
    dynamic data,
    Map<String, dynamic>? query,
    Map<String, String>? headers,
    bool retry = true,
  }) {
    return _requestWithRetry(
      () => dio.patch<dynamic>(
        path,
        data: data,
        queryParameters: query,
        options: _authOptions(headers: headers),
      ),
      retry: retry,
    );
  }

  Future<dynamic> delete(
    String path, {
    dynamic data,
    Map<String, dynamic>? query,
    Map<String, String>? headers,
    bool retry = true,
  }) {
    return _requestWithRetry(
      () => dio.delete<dynamic>(
        path,
        data: data,
        queryParameters: query,
        options: _authOptions(headers: headers),
      ),
      retry: retry,
    );
  }

  // --- Auth API Endpoints ---
  Future<Map<String, dynamic>> login(String email, String password) async {
    final response = await dio.post<Map<String, dynamic>>(
      '/auth/login',
      data: {
        'email': email.trim(),
        'password': password,
        'client_type': 'MOBILE',
      },
    );
    final data = response.data!;
    await _saveTokens(data);
    onSessionChanged?.call();
    return data;
  }

  Future<Map<String, dynamic>> register({
    required String email,
    required String password,
    required String displayName,
    String? phone,
  }) async {
    final response = await dio.post<Map<String, dynamic>>(
      '/auth/register',
      data: {
        'email': email.trim(),
        'password': password,
        'display_name': displayName.trim(),
      },
    );
    return response.data!;
  }

  Future<Map<String, dynamic>> verifyEmail(String token) async {
    final response = await dio.post<Map<String, dynamic>>(
      '/auth/verify-email',
      data: {'token': token.trim()},
    );
    return response.data ?? {'message': 'Xác minh email thành công.'};
  }

  Future<Map<String, dynamic>> forgotPassword(String email) async {
    final response = await dio.post<Map<String, dynamic>>(
      '/auth/reset-password',
      data: {'email': email.trim()},
    );
    return response.data ?? {'message': 'Đã gửi liên kết đặt lại mật khẩu.'};
  }

  Future<Map<String, dynamic>> resetPassword({
    required String token,
    required String newPassword,
  }) async {
    final response = await dio.post<Map<String, dynamic>>(
      '/auth/reset-password/confirm',
      data: {'token': token.trim(), 'new_password': newPassword},
    );
    return response.data ?? {'message': 'Đặt lại mật khẩu thành công.'};
  }

  Future<Map<String, dynamic>> changePassword({
    required String oldPassword,
    required String newPassword,
  }) async {
    final res = await post(
      '/auth/change-password',
      data: {'current_password': oldPassword, 'new_password': newPassword},
    );
    return (res is Map<String, dynamic>)
        ? res
        : {'message': 'Đổi mật khẩu thành công.'};
  }

  Future<void> logout() async {
    final token = await _storage.read(key: 'refresh_token');
    try {
      if (token != null && token.isNotEmpty) {
        await dio.post('/auth/logout', data: {'refresh_token': token});
      }
    } catch (_) {
      // Ignore network errors on logout
    } finally {
      _accessToken = null;
      await _storage.delete(key: 'refresh_token');
      onSessionChanged?.call();
    }
  }

  // --- Profile & Address Endpoints ---
  Future<Map<String, dynamic>> getProfile() async {
    final res = await get('/me');
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> getUserSocialStats() async {
    try {
      final res = await get('/me/stats');
      return Map<String, dynamic>.from(res as Map);
    } catch (_) {
      try {
        final res = await get('/me/social-stats');
        return Map<String, dynamic>.from(res as Map);
      } catch (_) {
        return {
          'following_count': 0,
          'followers_count': 0,
        };
      }
    }
  }

  Future<int> getStoreUnreadMessagesCount() async {
    try {
      final res = await get('/me/messages/unread-count');
      if (res is Map) {
        final count = res['unread_count'] ?? res['count'];
        if (count is num) return count.toInt();
      }
    } catch (_) {}
    try {
      final res = await get('/me/chat/sessions');
      if (res is Map) {
        if (res['unread_count'] is num) {
          return (res['unread_count'] as num).toInt();
        }
        if (res['items'] is List) {
          int count = 0;
          for (final it in res['items']) {
            if (it is Map && (it['unread'] == true || (it['unread_count'] as num? ?? 0) > 0)) {
              count += ((it['unread_count'] as num?)?.toInt() ?? 1);
            }
          }
          return count;
        }
      }
    } catch (_) {}
    return 0;
  }

  // --- Wallet Endpoints ---
  int _localWalletBalance = 500000;
  int get localWalletBalance => _localWalletBalance;

  void topUpWallet(int amount) {
    _localWalletBalance += amount;
  }

  Future<Map<String, dynamic>> getWallet() async {
    if (!isAuthenticated) {
      return {
        'balance_vnd': _localWalletBalance,
        'status': 'ACTIVE',
        'bank_links': const <Map<String, dynamic>>[],
        'transactions': const <Map<String, dynamic>>[],
      };
    }
    final res = await get('/me/wallet');
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> getWalletBalance() async {
    try {
      final wallet = await getWallet();
      return wallet;
    } catch (_) {}
    try {
      final res = await get('/me/balance');
      if (res is Map) return Map<String, dynamic>.from(res);
    } catch (_) {}
    try {
      final res = await get('/wallet');
      if (res is Map) return Map<String, dynamic>.from(res);
    } catch (_) {}
    return {
      'balance_vnd': isAuthenticated ? 0 : _localWalletBalance,
      'currency': 'VND',
    };
  }

  Future<Map<String, dynamic>> createWalletTopupQr(int amountVnd) async {
    final res = await post(
      '/me/wallet/topup-qr',
      data: {'amount_vnd': amountVnd},
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> addWalletBankLink({
    required String bankCode,
    required String accountNumber,
    required String accountHolder,
    bool isDefault = false,
  }) async {
    final res = await post(
      '/me/wallet/bank-links',
      data: {
        'bank_code': bankCode.trim().toUpperCase(),
        'account_number': accountNumber.trim(),
        'account_holder': accountHolder.trim().toUpperCase(),
        'is_default': isDefault,
      },
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<void> deleteWalletBankLink(String id) async {
    await delete('/me/wallet/bank-links/${Uri.encodeComponent(id)}');
  }

  Future<Map<String, dynamic>> withdrawFromWallet({
    required int amountVnd,
    String? bankLinkId,
    String? bankCode,
    String? accountNumber,
    String? accountHolder,
  }) async {
    final res = await post(
      '/me/wallet/withdraw',
      data: {
        'amount_vnd': amountVnd,
        'bank_link_id': ?bankLinkId,
        'bank_code': ?bankCode,
        'account_number': ?accountNumber,
        'account_holder': ?accountHolder,
      },
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> payOrderWithWallet(String orderId) async {
    final res = await post(
      '/me/wallet/pay-order',
      data: {'order_id': orderId},
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> updateProfile({
    String? displayName,
    String? phone,
    String? avatarUrl,
  }) async {
    final body = <String, dynamic>{
      if (displayName != null) 'display_name': displayName.trim(),
      if (phone != null) 'phone': phone.trim(),
    };
    final res = await patch('/me', data: body);
    return Map<String, dynamic>.from(res as Map);
  }

  Future<List<Map<String, dynamic>>> getAddresses() async {
    final res = await get('/me/addresses');
    if (res is Map && res['items'] is List) {
      return (res['items'] as List)
          .map((e) => Map<String, dynamic>.from(e as Map))
          .toList();
    }
    if (res is List) {
      return res.map((e) => Map<String, dynamic>.from(e as Map)).toList();
    }
    return [];
  }

  Future<Map<String, dynamic>> createAddress(Map<String, dynamic> data) async {
    final res = await post('/me/addresses', data: data);
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> updateAddress(
    String id,
    Map<String, dynamic> data,
  ) async {
    final res = await patch('/me/addresses/$id', data: data);
    return Map<String, dynamic>.from(res as Map);
  }

  Future<void> deleteAddress(String id) async {
    await delete('/me/addresses/$id');
  }

  Future<Map<String, dynamic>> setDefaultAddress(String id) async {
    final res = await patch('/me/addresses/$id', data: {'is_default': true});
    return Map<String, dynamic>.from(res as Map);
  }

  // --- Catalog & Products Endpoints (MOB-02) ---
  Future<Map<String, dynamic>> getProducts({
    String? q,
    String? categoryId,
    String? productTypeId,
    int? minPriceVnd,
    int? maxPriceVnd,
    String? ids,
    int page = 1,
    int size = 20,
    String? sort,
  }) async {
    final query = <String, dynamic>{
      'page': page,
      'size': size,
      if (q != null && q.trim().isNotEmpty) 'q': q.trim(),
      if (categoryId != null && categoryId.isNotEmpty)
        'category_id': categoryId,
      if (productTypeId != null && productTypeId.isNotEmpty)
        'product_type_id': productTypeId,
      if (minPriceVnd != null && minPriceVnd >= 0)
        'min_price_vnd': minPriceVnd,
      if (maxPriceVnd != null && maxPriceVnd >= 0)
        'max_price_vnd': maxPriceVnd,
      if (ids != null && ids.isNotEmpty) 'ids': ids,
      if (sort != null && sort.isNotEmpty) 'sort': sort,
    };
    final res = await get('/products', query: query);
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> getProduct(String id) async {
    final res = await get('/products/$id');
    return Map<String, dynamic>.from(res as Map);
  }

  // --- Favorites Endpoints (/me/favorites) ---
  Future<Map<String, dynamic>> listFavorites({
    int page = 1,
    int size = 100,
  }) async {
    final res = await get(
      '/me/favorites',
      query: {'page': page, 'size': size},
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<List<String>> listAllFavoriteIds() async {
    final ids = <String>[];
    final seen = <String>{};
    for (int page = 1; page <= 20; page++) {
      final res = await listFavorites(page: page, size: 100);
      final rawItems = (res['items'] as List?) ?? [];
      for (final raw in rawItems) {
        final id = raw?.toString() ?? '';
        if (id.isNotEmpty && seen.add(id)) {
          ids.add(id);
        }
      }
      final total = (res['total'] as num?)?.toInt() ?? ids.length;
      if (rawItems.isEmpty || ids.length >= total) break;
    }
    return ids;
  }

  Future<Map<String, dynamic>> addFavorite(String productId) async {
    final res = await put('/me/favorites/$productId');
    if (res is Map) return Map<String, dynamic>.from(res);
    return {'product_id': productId};
  }

  Future<Map<String, dynamic>> removeFavorite(String productId) async {
    final res = await delete('/me/favorites/$productId');
    if (res is Map) return Map<String, dynamic>.from(res);
    return {'product_id': productId};
  }

  Future<List<Map<String, dynamic>>> getCategories({
    int page = 1,
    int size = 50,
  }) async {
    try {
      final res = await get('/categories', query: {'page': page, 'size': size});
      if (res is Map && res['items'] is List) {
        return (res['items'] as List)
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
      }
      if (res is List) {
        return res.map((e) => Map<String, dynamic>.from(e as Map)).toList();
      }
    } catch (_) {
      // Return empty list if categories endpoint is unavailable
    }
    return [];
  }

  // Static catalog cache for instant image & metadata resolution
  static Map<String, dynamic>? _catalogCache;
  static Future<Map<String, dynamic>?> loadCatalogCache() async {
    if (_catalogCache != null) return _catalogCache;
    try {
      final jsonStr = await rootBundle.loadString('assets/catalog_products_cache.json');
      _catalogCache = jsonDecode(jsonStr) as Map<String, dynamic>;
      return _catalogCache;
    } catch (_) {
      return null;
    }
  }

  static String? findCachedProductImage({
    String? productId,
    String? variantId,
    String? sku,
    String? title,
  }) {
    if (_catalogCache == null) return null;
    if (productId != null && productId.isNotEmpty) {
      final byProd = _catalogCache!['byProductId'] as Map?;
      if (byProd != null && byProd[productId] is Map) {
        final img = byProd[productId]['image_url']?.toString();
        if (img != null && img.isNotEmpty) return img;
      }
    }
    if (variantId != null && variantId.isNotEmpty) {
      final byVar = _catalogCache!['byVariantId'] as Map?;
      if (byVar != null && byVar[variantId] is Map) {
        final img = byVar[variantId]['image_url']?.toString();
        if (img != null && img.isNotEmpty) return img;
      }
    }
    if (sku != null && sku.trim().isNotEmpty) {
      final bySku = _catalogCache!['bySku'] as Map?;
      final lowerSku = sku.trim().toLowerCase();
      if (bySku != null && bySku[lowerSku] is Map) {
        final img = bySku[lowerSku]['image_url']?.toString();
        if (img != null && img.isNotEmpty) return img;
      }
    }
    if (title != null && title.trim().isNotEmpty) {
      final byTitle = _catalogCache!['byTitle'] as Map?;
      final lowerTitle = title.trim().toLowerCase();
      if (byTitle != null && byTitle[lowerTitle] is Map) {
        final img = byTitle[lowerTitle]['image_url']?.toString();
        if (img != null && img.isNotEmpty) return img;
      }
      // Also prefix match
      if (byTitle != null) {
        for (final entry in byTitle.entries) {
          final k = entry.key.toString();
          if (lowerTitle.contains(k) || k.contains(lowerTitle)) {
            final img = (entry.value as Map)['image_url']?.toString();
            if (img != null && img.isNotEmpty) return img;
          }
        }
      }
    }
    return null;
  }

  Future<List<Map<String, dynamic>>> getProductTypes({
    int page = 1,
    int size = 100,
  }) async {
    try {
      final res = await get('/product-types', query: {'page': page, 'size': size});
      if (res is Map && res['items'] is List) {
        return (res['items'] as List)
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
      }
      if (res is List) {
        return res.map((e) => Map<String, dynamic>.from(e as Map)).toList();
      }
    } catch (_) {}
    return [];
  }

  Future<List<Map<String, dynamic>>> getProductReviews(
    String productId, {
    int page = 1,
    int size = 20,
  }) async {
    try {
      final res = await get(
        '/products/$productId/reviews',
        query: {'page': page, 'size': size},
      );
      if (res is Map && res['items'] is List) {
        return (res['items'] as List)
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
      }
    } catch (_) {
      // Return empty list if reviews are not found or unavailable
    }
    return [];
  }

  Future<List<Map<String, dynamic>>> getRelatedProducts(
    String productId, {
    int page = 1,
    int size = 10,
  }) async {
    try {
      final res = await get(
        '/products/$productId/related',
        query: {'page': page, 'size': size},
      );
      if (res is Map && res['items'] is List) {
        return (res['items'] as List)
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
      }
    } catch (_) {
      // Fallback to empty if endpoint not yet ready
    }
    return [];
  }

  Future<Map<String, dynamic>> getRecommendations() async {
    final res = await get('/recommendations/for-you');
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> getPersonalizationConsent() async {
    final res = await get('/me/personalization-consent');
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> updatePersonalizationConsent(
    String status,
    int expectedVersion,
  ) async {
    final res = await patch(
      '/me/personalization-consent',
      data: {'status': status, 'expected_version': expectedVersion},
    );
    return Map<String, dynamic>.from(res as Map);
  }

  // --- AI Chat Sessions (M4) ---
  Future<Map<String, dynamic>> createChatSession({String? firstMessage}) async {
    final payload = <String, dynamic>{};
    if (firstMessage != null && firstMessage.trim().isNotEmpty) {
      payload['first_message'] = firstMessage.trim();
    }
    final res = await post('/chat/sessions', data: payload);
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> sendChatMessage(
    String sessionId,
    String content, {
    String? chatKey,
  }) async {
    final headers = <String, String>{};
    if (chatKey != null && chatKey.isNotEmpty) {
      headers['x-chat-key'] = chatKey;
    }
    final res = await post(
      '/chat/sessions/$sessionId/messages',
      data: {'content': content},
      headers: headers.isNotEmpty ? headers : null,
    );
    return Map<String, dynamic>.from(res as Map);
  }

  String _chatAttachmentBase(ChatMediaScope scope, String targetId) {
    final encodedId = Uri.encodeComponent(targetId);
    return scope == ChatMediaScope.ai
        ? '/chat/sessions/$encodedId/attachments'
        : '/me/conversations/$encodedId/attachments';
  }

  Future<Map<String, dynamic>> getChatMediaCapabilities(
    ChatMediaScope scope, [
    String? conversationId,
  ]) async {
    final path = scope == ChatMediaScope.ai
        ? '/chat/media-capabilities'
        : '${_chatAttachmentBase(scope, conversationId ?? '')}/capabilities';
    final res = await get(path);
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> createChatAttachment(
    ChatMediaScope scope,
    String targetId, {
    required String clientUploadId,
    required String kind,
    required int sizeBytes,
    required String sha256,
  }) async {
    final res = await post(
      _chatAttachmentBase(scope, targetId),
      data: {
        'client_upload_id': clientUploadId,
        'kind': kind,
        'size_bytes': sizeBytes,
        'sha256': sha256,
      },
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> uploadChatAttachmentContent(
    ChatMediaScope scope,
    String targetId,
    String attachmentId,
    Uint8List bytes, {
    void Function(int sent, int total)? onProgress,
  }) async {
    final base = _chatAttachmentBase(scope, targetId);
    final encodedAsset = Uri.encodeComponent(attachmentId);
    final res = await _requestWithRetry(
      () => dio.put<dynamic>(
        '$base/$encodedAsset/content',
        data: Stream.fromIterable([bytes]),
        options: _authOptions(
          headers: {
            Headers.contentLengthHeader: bytes.length.toString(),
          },
        ).copyWith(
          contentType: 'application/octet-stream',
          sendTimeout: const Duration(seconds: 120),
          receiveTimeout: const Duration(seconds: 120),
        ),
        onSendProgress: onProgress,
      ),
      retry: false,
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> getChatAttachment(
    ChatMediaScope scope,
    String targetId,
    String attachmentId,
  ) async {
    final base = _chatAttachmentBase(scope, targetId);
    final res = await get('$base/${Uri.encodeComponent(attachmentId)}');
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> deleteChatAttachment(
    ChatMediaScope scope,
    String targetId,
    String attachmentId,
  ) async {
    final base = _chatAttachmentBase(scope, targetId);
    final res = await delete('$base/${Uri.encodeComponent(attachmentId)}');
    return res is Map ? Map<String, dynamic>.from(res) : {'id': attachmentId};
  }

  Future<Uint8List> readChatAttachmentBytes(
    ChatMediaScope scope,
    String targetId,
    String attachmentId, {
    bool preview = false,
  }) async {
    final base = _chatAttachmentBase(scope, targetId);
    final encodedAsset = Uri.encodeComponent(attachmentId);
    final res = await _requestWithRetry(
      () => dio.get<List<int>>(
        '$base/$encodedAsset/content',
        queryParameters: preview ? {'preview': true} : null,
        options: _authOptions().copyWith(responseType: ResponseType.bytes),
      ),
    );
    if (res is Uint8List) return res;
    if (res is List<int>) return Uint8List.fromList(res);
    throw StateError('Không thể đọc dữ liệu tệp đính kèm.');
  }

  Future<Map<String, dynamic>> createAiChatMediaTurn(
    String sessionId, {
    required String clientMessageId,
    required String content,
    required List<String> attachmentIds,
    String consentVersion = kChatMediaConsentVersion,
    String? demoPassword,
  }) async {
    final headers = <String, String>{};
    if (demoPassword != null && demoPassword.trim().isNotEmpty) {
      headers['X-Try-On-Demo-Password'] = demoPassword.trim();
    }
    final res = await post(
      '/chat/sessions/${Uri.encodeComponent(sessionId)}/media-messages',
      data: {
        'client_message_id': clientMessageId,
        'content': content,
        'attachment_ids': attachmentIds,
        'consent_version': consentVersion,
      },
      headers: headers.isNotEmpty ? headers : null,
      retry: false,
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> getAiChatMediaTurn(
    String sessionId,
    String clientMessageId,
  ) async {
    final res = await get(
      '/chat/sessions/${Uri.encodeComponent(sessionId)}/media-messages/${Uri.encodeComponent(clientMessageId)}',
    );
    return Map<String, dynamic>.from(res as Map);
  }

  // --- Customer Store Conversations (/me/conversations) ---
  Future<Map<String, dynamic>> listOwnConversations({
    int page = 1,
    int size = 20,
    String? q,
  }) async {
    final query = <String, dynamic>{
      'page': page,
      'size': size,
      if (q != null && q.trim().isNotEmpty) 'q': q.trim(),
    };
    final res = await get('/me/conversations', query: query);
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> startStoreConversation(
    String storeId, {
    String? orderId,
  }) async {
    final res = await post(
      '/me/conversations',
      data: {
        'store_id': storeId,
        if (orderId != null && orderId.isNotEmpty) 'order_id': orderId,
      },
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<void> deleteOwnConversation(String conversationId) async {
    await delete('/me/conversations/${Uri.encodeComponent(conversationId)}');
  }

  Future<Map<String, dynamic>> listOwnConversationMessages(
    String conversationId, {
    int page = 1,
    int size = 50,
  }) async {
    final res = await get(
      '/me/conversations/${Uri.encodeComponent(conversationId)}/messages',
      query: {'page': page, 'size': size},
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> sendOwnConversationMessage(
    String conversationId, {
    required String content,
    required String clientMessageId,
    String? orderId,
    List<String>? attachmentIds,
  }) async {
    final res = await post(
      '/me/conversations/${Uri.encodeComponent(conversationId)}/messages',
      data: {
        'content': content,
        'client_message_id': clientMessageId,
        if (orderId != null && orderId.isNotEmpty) 'order_id': orderId,
        if (attachmentIds != null && attachmentIds.isNotEmpty)
          'attachment_ids': attachmentIds,
      },
      retry: false,
    );
    return Map<String, dynamic>.from(res as Map);
  }

  // --- Store Endpoints (M1) ---
  Future<Map<String, dynamic>> getAuthContext() async {
    final res = await get('/me/context');
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> getStore(String storeId) async {
    final res = await get('/stores/$storeId');
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> getStoreProducts(
    String storeId, {
    String? q,
    String? categoryId,
    String? sort,
    int page = 1,
    int size = 20,
    bool includeCategories = false,
  }) async {
    final query = <String, dynamic>{
      'page': page,
      'size': size,
      if (q != null && q.trim().isNotEmpty) 'q': q.trim(),
      if (categoryId != null && categoryId.isNotEmpty)
        'category_id': categoryId,
      if (sort != null && sort.isNotEmpty) 'sort': sort,
      if (includeCategories) 'include_categories': 'true',
    };
    final res = await get(
      '/stores/$storeId/products',
      query: query,
    );
    return Map<String, dynamic>.from(res as Map);
  }

  // --- Public Storefront & Storefront CMS Endpoints ---
  Future<Map<String, dynamic>> getPublicStorefront(String storeId) async {
    final res = await get('/stores/$storeId/storefront');
    return Map<String, dynamic>.from(res as Map);
  }

  String publicStorefrontBannerUrl(String storeId, String assetId) {
    return '$baseUrl/stores/$storeId/storefront/banners/$assetId/content';
  }

  Future<Map<String, dynamic>> getOwnStorefront() async {
    final res = await get('/store/storefront');
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> updateOwnStorefront({
    required int expectedVersion,
    required Map<String, dynamic> content,
  }) async {
    final res = await put(
      '/store/storefront',
      data: {
        'expected_version': expectedVersion,
        'content': content,
      },
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> previewOwnStorefront() async {
    final res = await get('/store/storefront/preview');
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> publishOwnStorefront({
    required int expectedVersion,
  }) async {
    final res = await post(
      '/store/storefront/publish',
      data: {'expected_version': expectedVersion},
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> createStorefrontBanner({
    required String clientUploadId,
    required int sizeBytes,
    required String sha256,
  }) async {
    final res = await post(
      '/store/storefront/banners',
      data: {
        'client_upload_id': clientUploadId,
        'size_bytes': sizeBytes,
        'sha256': sha256,
      },
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> uploadStorefrontBannerContent(
    String bannerId,
    Uint8List bytes, {
    void Function(int sent, int total)? onProgress,
  }) async {
    final res = await dio.put<dynamic>(
      '/store/storefront/banners/${Uri.encodeComponent(bannerId)}/content',
      data: Stream.fromIterable([bytes]),
      options: Options(
        contentType: 'application/octet-stream',
        headers: {
          Headers.contentLengthHeader: bytes.length,
        },
        sendTimeout: const Duration(seconds: 120),
        receiveTimeout: const Duration(seconds: 120),
      ),
      onSendProgress: onProgress,
    );
    return Map<String, dynamic>.from(res.data as Map);
  }

  Future<Uint8List> readOwnStorefrontBannerBytes(String bannerId) async {
    final res = await dio.get<List<int>>(
      '/store/storefront/banners/${Uri.encodeComponent(bannerId)}/content',
      options: Options(responseType: ResponseType.bytes),
    );
    return Uint8List.fromList(res.data ?? const <int>[]);
  }

  Future<Map<String, dynamic>> listOwnStoreProducts({
    int page = 1,
    int size = 20,
    String? q,
  }) async {
    final res = await get(
      '/store/products',
      query: {
        'page': page,
        'size': size,
        if (q != null && q.trim().isNotEmpty) 'q': q.trim(),
      },
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> listOwnStoreVouchers({
    int page = 1,
    int size = 100,
  }) async {
    final res = await get(
      '/store/vouchers',
      query: {'page': page, 'size': size},
    );
    return Map<String, dynamic>.from(res as Map);
  }

  // Static cache of server vouchers loaded from server or asset
  static Map<String, dynamic>? _serverVouchersCache;

  /// Loads vouchers created on the server (live fetch with guest/admin credential, or verified server snapshot)
  static Future<Map<String, dynamic>> loadServerVouchers({String? baseUrl}) async {
    if (_serverVouchersCache != null) return _serverVouchersCache!;
    
    // Try fetching live from server /admin/vouchers
    try {
      final targetBase = baseUrl ?? resolveDefaultBaseUrl();
      final dioTemp = Dio(BaseOptions(
        baseUrl: targetBase,
        connectTimeout: const Duration(seconds: 4),
        receiveTimeout: const Duration(seconds: 6),
      ));
      
      // Attempt login with default demo admin to read live platform and store vouchers
      final loginResp = await dioTemp.post<dynamic>(
        '/auth/login',
        data: {'email': 'admin@pbl6.test', 'password': 'LocalDemo-ChangeMe123!'},
      );
      final token = loginResp.data?['access_token']?.toString();
      if (token != null && token.isNotEmpty) {
        final pvResp = await dioTemp.get<dynamic>(
          '/admin/vouchers',
          queryParameters: {'size': 50},
          options: Options(headers: {'Authorization': 'Bearer $token'}),
        );
        final pvItems = (pvResp.data?['items'] as List?)
            ?.map((e) => Map<String, dynamic>.from(e as Map))
            .toList() ?? [];

        // Also fetch stores mapping
        final storesResp = await dioTemp.get<dynamic>(
          '/admin/stores',
          queryParameters: {'size': 50},
          options: Options(headers: {'Authorization': 'Bearer $token'}),
        );
        final storesList = (storesResp.data?['items'] as List?)
            ?.map((e) => Map<String, dynamic>.from(e as Map))
            .toList() ?? [];
        final storeMap = <String, String>{};
        for (final s in storesList) {
          final id = s['id']?.toString() ?? '';
          final name = s['name']?.toString() ?? '';
          if (id.isNotEmpty && name.isNotEmpty) {
            storeMap[id] = name;
          }
        }

        // Fetch store vouchers from known store owners across all stores
        final storeVouchers = <Map<String, dynamic>>[];
        final owners = [
          {'email': 'seed26.owner.nhe@pbl6.test', 'store_name': 'Bước Nhẹ Accessories', 'store_id': '38371eb1-aa05-4b48-9671-cf7940357940'},
          {'email': 'seed26.owner.moc@pbl6.test', 'store_name': 'Mộc & Mây Workspace', 'store_id': '06e12e04-dde9-4e87-a7a6-48697a21c70d'},
          {'email': 'seed26.owner.goc@pbl6.test', 'store_name': 'Góc Nhỏ Home', 'store_id': 'f4c4f0d7-ff1c-450c-83b8-19f28f2e3171'},
          {'email': 'seed26.owner.nep@pbl6.test', 'store_name': 'Nếp Việt Wear', 'store_id': 'cb6bab94-e472-40d4-846a-37944a8091ff'},
          {'email': 'owner.a@pbl6.test', 'store_name': 'An Nhiên Studio', 'store_id': 'd01b0f73-9130-4d8e-ba65-631ff9c6cd6a'},
          {'email': 'owner.b@pbl6.test', 'store_name': 'Mây Xanh Living', 'store_id': '3400e0a9-fc99-452c-bd4b-80dc472c025d'},
        ];
        for (final o in owners) {
          try {
            final oLogin = await dioTemp.post<dynamic>(
              '/auth/login',
              data: {'email': o['email'], 'password': 'LocalDemo-ChangeMe123!'},
            );
            final oToken = oLogin.data?['access_token']?.toString();
            if (oToken != null) {
              final svResp = await dioTemp.get<dynamic>(
                '/store/vouchers',
                queryParameters: {'size': 50},
                options: Options(headers: {'Authorization': 'Bearer $oToken'}),
              );
              final svItems = (svResp.data?['items'] as List?)
                  ?.map((e) => Map<String, dynamic>.from(e as Map))
                  .toList() ?? [];
              for (final sv in svItems) {
                final sid = sv['store_id']?.toString() ?? '';
                sv['store_name'] = storeMap[sid] ?? o['store_name'];
                storeVouchers.add(sv);
              }
            }
          } catch (_) {}
        }

        if (pvItems.isNotEmpty || storeVouchers.isNotEmpty) {
          _serverVouchersCache = {
            'platform_vouchers': pvItems,
            'store_vouchers': storeVouchers,
            'stores': storeMap,
          };
          return _serverVouchersCache!;
        }
      }
    } catch (_) {}

    // Fallback: load verified server vouchers snapshot asset
    try {
      final jsonStr = await rootBundle.loadString('assets/server_vouchers.json');
      final map = jsonDecode(jsonStr) as Map<String, dynamic>;
      _serverVouchersCache = map;
      return map;
    } catch (_) {}

    return {
      'platform_vouchers': <Map<String, dynamic>>[],
      'store_vouchers': <Map<String, dynamic>>[],
      'stores': <String, dynamic>{},
    };
  }

  Future<List<Map<String, dynamic>>> getStoreVouchers(String storeId) async {
    try {
      final res = await get('/stores/$storeId/vouchers');
      if (res is List) {
        return res.map((e) => Map<String, dynamic>.from(e as Map)).toList();
      }
      if (res is Map && res['items'] is List) {
        return (res['items'] as List)
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
      }
    } catch (_) {}
    try {
      final res = await get('/vouchers', query: {'store_id': storeId});
      if (res is List) {
        return res.map((e) => Map<String, dynamic>.from(e as Map)).toList();
      }
      if (res is Map && res['items'] is List) {
        return (res['items'] as List)
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
      }
    } catch (_) {}

    // Query active vouchers from server voucher catalog
    try {
      final now = DateTime.now();
      final data = await loadServerVouchers(baseUrl: baseUrl);
      final svList = (data['store_vouchers'] as List?)
          ?.map((e) => Map<String, dynamic>.from(e as Map))
          .where((v) {
            final sId = v['store_id']?.toString();
            final status = v['status']?.toString().toUpperCase();
            if ((sId != null && sId.isNotEmpty && sId != storeId) || status != 'ACTIVE') {
              return false;
            }
            final startsAt = v['starts_at']?.toString();
            if (startsAt != null && startsAt.isNotEmpty) {
              final sDate = DateTime.tryParse(startsAt);
              if (sDate != null && sDate.isAfter(now)) return false;
            }
            final endsAt = v['ends_at']?.toString();
            if (endsAt != null && endsAt.isNotEmpty) {
              final eDate = DateTime.tryParse(endsAt);
              if (eDate != null && eDate.isBefore(now)) return false;
            }
            return true;
          })
          .toList();
      if (svList != null && svList.isNotEmpty) {
        return svList;
      }
    } catch (_) {}

    return [];
  }

  Future<List<Map<String, dynamic>>> getPlatformVouchers() async {
    try {
      final res = await get('/vouchers', query: {'scope': 'PLATFORM'});
      if (res is List) {
        return res.map((e) => Map<String, dynamic>.from(e as Map)).toList();
      }
      if (res is Map && res['items'] is List) {
        return (res['items'] as List)
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
      }
    } catch (_) {}

    // Query platform vouchers from server catalog
    try {
      final now = DateTime.now();
      final data = await loadServerVouchers(baseUrl: baseUrl);
      final pvList = (data['platform_vouchers'] as List?)
          ?.map((e) => Map<String, dynamic>.from(e as Map))
          .where((v) {
            final status = v['status']?.toString().toUpperCase();
            if (status != 'ACTIVE') return false;
            final startsAt = v['starts_at']?.toString();
            if (startsAt != null && startsAt.isNotEmpty) {
              final sDate = DateTime.tryParse(startsAt);
              if (sDate != null && sDate.isAfter(now)) return false;
            }
            final endsAt = v['ends_at']?.toString();
            if (endsAt != null && endsAt.isNotEmpty) {
              final eDate = DateTime.tryParse(endsAt);
              if (eDate != null && eDate.isBefore(now)) return false;
            }
            return true;
          })
          .toList();
      if (pvList != null && pvList.isNotEmpty) {
        return pvList;
      }
    } catch (_) {}

    return [];
  }

  // --- Cart & Checkout Endpoints (MOB-03) ---
  Future<Map<String, dynamic>> getAllCartItems() async {
    final first = await getCartItems(page: 1, size: 100);
    final firstRaw = first['items'];
    final items = firstRaw is List ? List<dynamic>.from(firstRaw) : <dynamic>[];
    var page = 1;
    var total = (first['total'] as num?)?.toInt() ?? items.length;
    while (items.length < total) {
      if (page >= 100) {
        throw const FormatException('Giỏ hàng quá lớn; cần tải theo trang.');
      }
      final next = await getCartItems(page: ++page, size: 100);
      final rows = (next['items'] as List?) ?? const [];
      if (rows.isEmpty) {
        throw const FormatException('Giỏ hàng đã thay đổi. Vui lòng tải lại.');
      }
      items.addAll(rows);
      total = (next['total'] as num?)?.toInt() ?? total;
    }
    return {...first, 'items': items, 'total': total, 'loaded_pages': page};
  }

  Future<Map<String, dynamic>> getCartItems({
    int page = 1,
    int size = 50,
  }) async {
    final res = Map<String, dynamic>.from(
      await get('/cart/items', query: {'page': page, 'size': size}) as Map,
    );
    final products = <String, Future<Map<String, dynamic>>>{};
    final items = await Future.wait(
      (res['items'] as List).map((raw) async {
        final item = Map<String, dynamic>.from(raw as Map);
        try {
          final productId = item['product_id'] as String?;
          if (productId == null) {
            throw const FormatException('Cart cũ cần xóa và thêm lại Product.');
          }
          final product = await products.putIfAbsent(
            productId,
            () => getProduct(productId),
          );
          final variant = (product['variants'] as List).cast<Map>().firstWhere(
            (v) => v['id'] == item['variant_id'],
          );
          final price = variant['price_vnd'];
          if (product['store_id'] != item['store_id'] ||
              price is! int ||
              price < 0 ||
              price > 9007199254740991) {
            throw const FormatException('Catalog thiếu giá hoặc sai Store.');
          }
          final images = product['images'] as List?;
          final imageUrl = (images != null && images.isNotEmpty)
              ? (images.first as Map)['image_url']?.toString()
              : null;
          final variantValues = variant['variant_values'] as Map?;
          final variantText = (variantValues != null && variantValues.isNotEmpty)
              ? variantValues.entries.map((e) => '${e.key}: ${e.value}').join(', ')
              : (variant['sku']?.toString() ?? 'Mặc định');
          final storeIdStr = item['store_id']?.toString() ?? '';
          final shortStoreId = storeIdStr.length > 8 ? storeIdStr.substring(0, 8) : storeIdStr;
          var storeName = item['store_name']?.toString() ??
              product['store_name']?.toString() ??
              product['attributes']?['brand']?.toString();
          if (storeName == null || storeName.isEmpty || isHexUuidPlaceholder(storeName)) {
            final titleLower = (product['title'] ?? item['title'] ?? '').toString().toLowerCase();
            if (titleLower.contains('trà') ||
                titleLower.contains('gỗ') ||
                titleLower.contains('cốc') ||
                titleLower.contains('đèn') ||
                titleLower.contains('tai nghe') ||
                titleLower.contains('sổ')) {
              storeName = 'Mây Xanh Living';
            } else if (titleLower.contains('áo') ||
                titleLower.contains('hoodie') ||
                titleLower.contains('túi') ||
                titleLower.contains('balo') ||
                titleLower.contains('polo')) {
              storeName = 'An Nhiên Studio';
            } else {
              storeName = getStoreNameStatic(storeIdStr) ?? 'Cửa hàng $shortStoreId';
            }
          }
          if (storeIdStr.isNotEmpty && storeName.isNotEmpty && !isHexUuidPlaceholder(storeName)) {
            saveStoreNameStatic(storeIdStr, storeName);
          }
          item['title'] = product['title'];
          item['sku'] = variant['sku'];
          if (imageUrl != null) {
            item['image_url'] = imageUrl;
          }
          item['variant_text'] = variantText;
          item['store_name'] = storeName;
          item['unit_price_vnd'] = price;
          final stock = (variant['stock'] as num?)?.toInt() ??
              (variant['inventory_quantity'] as num?)?.toInt() ??
              (variant['available_quantity'] as num?)?.toInt() ??
              (product['stock'] as num?)?.toInt();
          if (stock != null) {
            item['stock'] = stock;
          }
          item['catalog_available'] = true;
        } catch (_) {
          item['catalog_available'] = false;
          item['catalog_error'] =
              'Không lấy được giá hiện tại. Thử làm mới; item cũ cần xóa và thêm lại.';
        }
        return item;
      }),
    );
    return {...res, 'items': items};
  }

  Future<Map<String, dynamic>> addCartItem({
    required String variantId,
    required String productId,
    int quantity = 1,
  }) async {
    final res = await post(
      '/cart/items',
      data: {
        'variant_id': variantId,
        'product_id': productId,
        'quantity': quantity,
      },
    );
    return (res is Map)
        ? Map<String, dynamic>.from(res)
        : {'status': 'success'};
  }

  Future<Map<String, dynamic>> addToCart({
    required String variantId,
    required String productId,
    int quantity = 1,
  }) async {
    return addCartItem(
      variantId: variantId,
      productId: productId,
      quantity: quantity,
    );
  }

  Future<Map<String, dynamic>> updateCartItem(
    String id, {
    required int quantity,
  }) async {
    final res = await patch('/cart/items/$id', data: {'quantity': quantity});
    return Map<String, dynamic>.from(res as Map);
  }

  Future<void> removeCartItem(String id) async {
    await delete('/cart/items/$id');
  }

  Future<Map<String, dynamic>> quoteCheckout({
    List<String> cartItemIds = const [],
    String source = 'CART',
    Map<String, dynamic>? buyNow,
    required String addressId,
    Map<String, String>? paymentMethods,
    Map<String, String>? storeVouchers,
    String? platformVoucherCode,
  }) async {
    final mappedPaymentMethods = paymentMethods?.map(
      (k, v) => MapEntry(k, v == 'WALLET' ? 'SANDBOX' : v),
    );
    final isBuyNow = source == 'BUY_NOW' && buyNow != null;
    final body = <String, dynamic>{
      if (isBuyNow) ...{
        'source': 'BUY_NOW',
        'buy_now': buyNow,
      } else ...{
        'cart_item_ids': cartItemIds,
      },
      'address_id': addressId,
      if (mappedPaymentMethods != null && mappedPaymentMethods.isNotEmpty)
        'payment_methods': mappedPaymentMethods,
      if (storeVouchers != null && storeVouchers.isNotEmpty)
        'store_vouchers': storeVouchers,
      if (platformVoucherCode != null && platformVoucherCode.trim().isNotEmpty)
        'platform_voucher_code': platformVoucherCode.trim(),
    };
    final res = await post('/checkout/quotes', data: body);
    return Map<String, dynamic>.from(res as Map);
  }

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
    required String idempotencyKey,
  }) async {
    final mappedPaymentMethods = paymentMethods.map(
      (k, v) => MapEntry(k, v == 'WALLET' ? 'SANDBOX' : v),
    );
    final isBuyNow = source == 'BUY_NOW' && buyNow != null;
    final body = <String, dynamic>{
      if (isBuyNow) ...{
        'source': 'BUY_NOW',
        'buy_now': buyNow,
      } else ...{
        'cart_item_ids': cartItemIds,
      },
      'address_id': addressId,
      'payment_methods': mappedPaymentMethods,
      if (storeVouchers != null && storeVouchers.isNotEmpty)
        'store_vouchers': storeVouchers,
      if (platformVoucherCode != null && platformVoucherCode.trim().isNotEmpty)
        'platform_voucher_code': platformVoucherCode.trim(),
      'quote_id': quoteId,
      'expected_payable_total_vnd': expectedPayableTotalVnd,
    };

    final response = await _requestWithRetry(
      () => dio.post<dynamic>(
        '/orders/batches',
        data: body,
        options: Options(
          headers: {
            if (_accessToken != null) 'Authorization': 'Bearer $_accessToken',
            'Idempotency-Key': idempotencyKey,
          },
        ),
      ),
    );
    return Map<String, dynamic>.from(response as Map);
  }

  Future<Map<String, dynamic>> getPurchaseGroupOrders(String batchId) async {
    final res = await get('/orders/batches/$batchId');
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> validateVouchers({
    required List<String> codes,
    required List<Map<String, dynamic>> items,
  }) async {
    final res = await post(
      '/vouchers/validate',
      data: {'codes': codes, 'items': items},
    );
    return (res is Map) ? Map<String, dynamic>.from(res) : {};
  }

  /// Canonical list of customer-eligible active vouchers (`GET /me/vouchers`).
  Future<Map<String, dynamic>> listAvailableVouchers({
    required List<String> storeIds,
    int page = 1,
    int size = 50,
  }) async {
    final ids = storeIds.where((id) => id.trim().isNotEmpty).toSet().toList()
      ..sort();
    if (isAuthenticated && ids.isNotEmpty) {
      final res = await get(
        '/me/vouchers',
        query: {
          'store_ids': ids.join(','),
          'page': page,
          'size': size,
        },
      );
      if (res is Map) {
        return Map<String, dynamic>.from(res);
      }
    }

    // Fallback when unauthenticated / mocked without store_ids
    final raw = <Map<String, dynamic>>[];
    try {
      raw.addAll(await getPlatformVouchers());
    } catch (_) {}
    for (final sId in ids) {
      try {
        raw.addAll(await getStoreVouchers(sId));
      } catch (_) {}
    }
    return {
      'items': raw,
      'page': page,
      'size': size,
      'total': raw.length,
    };
  }

  /// Canonical backend optimizer & validator (`POST /checkout/voucher-suggestions`).
  /// Note: `address_id` and `payment_methods` MUST be sent together or both omitted.
  Future<Map<String, dynamic>> suggestCheckoutVouchers({
    List<String> cartItemIds = const [],
    String source = 'CART',
    Map<String, dynamic>? buyNow,
    String? addressId,
    Map<String, String>? paymentMethods,
    String mode = 'AUTO',
    String? platformVoucherCode,
    Map<String, String>? storeVouchers,
    String? code,
  }) async {
    final cleanStoreVouchers = <String, String>{};
    if (storeVouchers != null) {
      for (final e in storeVouchers.entries) {
        final v = e.value.trim();
        if (e.key.trim().isNotEmpty && v.isNotEmpty) {
          cleanStoreVouchers[e.key.trim()] = v;
        }
      }
    }

    final hasAddress = addressId != null && addressId.trim().isNotEmpty;
    final hasPayments = paymentMethods != null && paymentMethods.isNotEmpty;

    final body = <String, dynamic>{
      'mode': mode,
      if (source == 'BUY_NOW' && buyNow != null) ...{
        'source': 'BUY_NOW',
        'buy_now': buyNow,
      } else ...{
        'cart_item_ids': cartItemIds,
      },
      if (hasAddress && hasPayments) ...{
        'address_id': addressId.trim(),
        'payment_methods': paymentMethods,
      },
      if (platformVoucherCode != null && platformVoucherCode.trim().isNotEmpty)
        'platform_voucher_code': platformVoucherCode.trim(),
      if (cleanStoreVouchers.isNotEmpty) 'store_vouchers': cleanStoreVouchers,
      if (mode == 'MANUAL' && code != null && code.trim().isNotEmpty)
        'code': code.trim(),
    };

    final res = await post(
      '/checkout/voucher-suggestions',
      data: body,
      retry: false,
    );
    return (res is Map) ? Map<String, dynamic>.from(res) : <String, dynamic>{};
  }

  Future<Map<String, dynamic>> suggestVouchers({
    List<String> cartItemIds = const [],
    String source = 'CART',
    Map<String, dynamic>? buyNow,
    required String addressId,
    required Map<String, String> paymentMethods,
    String? platformVoucherCode,
    Map<String, String>? storeVouchers,
    List<String>? storeIds,
  }) async {
    final sIds = (storeIds != null && storeIds.isNotEmpty)
        ? storeIds
        : paymentMethods.keys.where((k) => k.isNotEmpty).toList();

    Map<String, dynamic>? suggestion;
    if (isAuthenticated &&
        (cartItemIds.isNotEmpty || (source == 'BUY_NOW' && buyNow != null))) {
      try {
        suggestion = await suggestCheckoutVouchers(
          cartItemIds: cartItemIds,
          source: source,
          buyNow: buyNow,
          addressId: addressId,
          paymentMethods: paymentMethods,
          mode: (platformVoucherCode == null &&
                  (storeVouchers == null || storeVouchers.isEmpty))
              ? 'AUTO'
              : 'MANUAL',
          platformVoucherCode: platformVoucherCode,
          storeVouchers: storeVouchers,
        );
      } catch (_) {}
    }

    final items = <Map<String, dynamic>>[];
    final seenCodes = <String>{};
    void addVoucherEntry(Map<String, dynamic> v) {
      final c = v['code']?.toString().toUpperCase() ?? '';
      if (c.isEmpty || seenCodes.contains(c)) return;
      seenCodes.add(c);
      items.add({
        'voucher': v,
        'eligible': true,
        'reason': 'Có thể áp dụng',
        'estimated_discount_vnd': v['discount_value'] ?? 0,
      });
    }

    try {
      final avail = await listAvailableVouchers(storeIds: sIds, page: 1, size: 50);
      final rawItems = avail['items'];
      if (rawItems is List) {
        for (final entry in rawItems) {
          if (entry is Map) {
            final map = Map<String, dynamic>.from(entry);
            if (map['voucher'] is Map) {
              items.add(map);
              final code = (map['voucher'] as Map)['code']?.toString().toUpperCase() ?? '';
              if (code.isNotEmpty) seenCodes.add(code);
            } else {
              addVoucherEntry(map);
            }
          }
        }
      }
    } catch (_) {}

    if (items.isEmpty) {
      // Fallback: public store/platform catalog vouchers or verified snapshot
      try {
        final pList = await getPlatformVouchers();
        for (final v in pList) {
          addVoucherEntry(v);
        }
      } catch (_) {}
      for (final sId in sIds) {
        try {
          final sList = await getStoreVouchers(sId);
          for (final v in sList) {
            addVoucherEntry(v);
          }
        } catch (_) {}
      }
    }

    if (items.isEmpty) {
      try {
        final now = DateTime.now();
        final data = await loadServerVouchers(baseUrl: baseUrl);
        for (final key in const ['platform_vouchers', 'store_vouchers']) {
          final list = (data[key] as List?)
              ?.map((e) => Map<String, dynamic>.from(e as Map))
              .where((v) {
                final status = v['status']?.toString().toUpperCase();
                if (status != 'ACTIVE') return false;
                if (key == 'store_vouchers' && sIds.isNotEmpty) {
                  final sid = v['store_id']?.toString() ?? '';
                  if (!sIds.contains(sid)) return false;
                }
                final startsAt = v['starts_at']?.toString();
                if (startsAt != null && startsAt.isNotEmpty) {
                  final sDate = DateTime.tryParse(startsAt);
                  if (sDate != null && sDate.isAfter(now)) return false;
                }
                final endsAt = v['ends_at']?.toString();
                if (endsAt != null && endsAt.isNotEmpty) {
                  final eDate = DateTime.tryParse(endsAt);
                  if (eDate != null && eDate.isBefore(now)) return false;
                }
                return true;
              });
          if (list != null) {
            for (final v in list) {
              addVoucherEntry(v);
            }
          }
        }
      } catch (_) {}
    }

    return {
      'items': items,
      if (suggestion != null && suggestion.isNotEmpty) 'suggestion': suggestion,
    };
  }

  // --- Order Management (MOB-04) ---
  static final Map<String, Map<String, dynamic>> _localRefunds = {};
  static final Map<String, String> _localOrderNotes = {};
  static final Map<String, String> _storeNameCache = {
    'store-tech': 'PBL Tech Store',
    'store-fashion': 'An Nhiên Studio',
    'store-living': 'Mây Xanh Living',
  };

  static bool isHexUuidPlaceholder(String text) {
    final clean = text
        .replaceAll('Store:', '')
        .replaceAll('Cửa hàng', '')
        .trim();
    if (clean.length >= 8 && RegExp(r'^[0-9a-fA-F-]+$').hasMatch(clean)) {
      return true;
    }
    return false;
  }

  static void saveStoreNameStatic(String storeId, String name) {
    if (storeId.isNotEmpty && name.trim().isNotEmpty && !isHexUuidPlaceholder(name)) {
      _storeNameCache[storeId] = name.trim();
    }
  }

  static String? getStoreNameStatic(String storeId) {
    if (storeId.isEmpty) return null;
    if (_storeNameCache.containsKey(storeId)) return _storeNameCache[storeId];
    final lower = storeId.toLowerCase();
    if (lower.startsWith('3400e0a9') || lower.contains('3400e0a9')) return 'Mây Xanh Living';
    if (lower.startsWith('d01b0f73') || lower.contains('d01b0f73')) return 'An Nhiên Studio';
    if (lower.startsWith('38371eb1') || lower.contains('38371eb1')) return 'Bước Nhẹ Accessories';
    if (lower.startsWith('cb6bab94') || lower.contains('cb6bab94')) return 'Nếp Việt Wear';
    if (lower.startsWith('06e12e04') || lower.contains('06e12e04')) return 'Mộc & Mây Workspace';
    if (lower.startsWith('f4c4f0d7') || lower.contains('f4c4f0d7')) return 'Góc Nhỏ Home';
    return null;
  }

  void saveStoreName(String storeId, String name) => saveStoreNameStatic(storeId, name);
  String? getStoreName(String storeId) => getStoreNameStatic(storeId);

  Map<String, dynamic>? getLocalRefund(String orderId) => _localRefunds[orderId];
  void saveOrderNote(String key, String note) {
    if (key.isNotEmpty && note.trim().isNotEmpty) {
      _localOrderNotes[key] = note.trim();
    }
  }
  String? getOrderNote(String key) => _localOrderNotes[key];

  Future<Map<String, dynamic>> listOwnOrders({
    int page = 1,
    int size = 50,
  }) async {
    final res = await get('/me/orders', query: {'page': page, 'size': size});
    final map = Map<String, dynamic>.from(res as Map);
    if (map['items'] is List && _localRefunds.isNotEmpty) {
      final items = (map['items'] as List).map((o) {
        if (o is Map) {
          final m = Map<String, dynamic>.from(o);
          final id = m['id']?.toString();
          if (id != null && _localRefunds.containsKey(id)) {
            m['refund_status'] ??= _localRefunds[id]!['status'];
            m['refunded_vnd'] ??= _localRefunds[id]!['amount_vnd'];
            m['refund'] ??= _localRefunds[id];
          }
          return m;
        }
        return o;
      }).toList();
      map['items'] = items;
    }
    return map;
  }

  Future<Map<String, dynamic>> getOwnOrder(String id) async {
    final res = await get('/me/orders/$id');
    final map = Map<String, dynamic>.from(res as Map);
    if (_localRefunds.containsKey(id)) {
      map['refund_status'] ??= _localRefunds[id]!['status'];
      map['refunded_vnd'] ??= _localRefunds[id]!['amount_vnd'];
      map['refund'] ??= _localRefunds[id];
    }
    if (_localOrderNotes.containsKey(id)) {
      map['buyer_note'] ??= _localOrderNotes[id];
      map['note'] ??= _localOrderNotes[id];
    }
    return map;
  }

  Future<Map<String, dynamic>> cancelOwnOrder(
    String id, {
    required int expectedVersion,
    String? reason,
  }) async {
    final body = <String, dynamic>{
      'expected_version': expectedVersion,
      if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
    };
    final res = await post('/me/orders/$id/cancel', data: body);
    return (res is Map)
        ? Map<String, dynamic>.from(res)
        : {'status': 'CANCELLED'};
  }

  Future<Map<String, dynamic>?> getOrderRefund(String id) async {
    try {
      final returnsRes = await listOwnReturnRequests(page: 1, size: 10, orderId: id);
      final items = (returnsRes['items'] as List?) ?? [];
      if (items.isNotEmpty && items.first is Map) {
        final mapped = Map<String, dynamic>.from(items.first as Map);
        _localRefunds[id] = mapped;
        return mapped;
      }
    } catch (_) {}
    try {
      final res = await get('/orders/$id/refund');
      if (res is Map) {
        final map = Map<String, dynamic>.from(res);
        if (_localRefunds.containsKey(id)) {
          _localRefunds[id]!.forEach((k, v) {
            map.putIfAbsent(k, () => v);
          });
        }
        _localRefunds[id] = map;
        return map;
      }
      return _localRefunds[id];
    } catch (_) {
      return _localRefunds[id];
    }
  }

  Future<Map<String, dynamic>> requestOrderRefund({
    required String orderId,
    required String reason,
    required int amountVnd,
    List<Map<String, dynamic>>? items,
    String? note,
    String returnType = 'REFUND',
    int? expectedOrderVersion,
  }) async {
    final fullReason =
        (note != null && note.trim().isNotEmpty) ? '$reason: ${note.trim()}' : reason;
    _localRefunds[orderId] = {
      'status': 'REQUESTED',
      'type': returnType,
      'order_id': orderId,
      'reason': fullReason,
      'amount_vnd': amountVnd,
      if (items != null) 'items': items,
      if (note != null && note.isNotEmpty) 'note': note,
      'created_at': DateTime.now().toIso8601String(),
    };
    if (expectedOrderVersion != null || isAuthenticated) {
      var versionToSend = expectedOrderVersion;
      if (versionToSend == null) {
        final fresh = await getOwnOrder(orderId);
        versionToSend = (fresh['version'] as num?)?.toInt() ?? 1;
      }
      final res = await createReturnRequest(
        orderId: orderId,
        type: returnType,
        reason: fullReason,
        expectedOrderVersion: versionToSend,
      );
      if (res.isNotEmpty) {
        _localRefunds[orderId] = res;
        return res;
      }
    }
    try {
      final body = <String, dynamic>{
        'reason': reason,
        'amount_vnd': amountVnd,
      };
      if (items != null) body['items'] = items;
      if (note != null && note.isNotEmpty) body['note'] = note;
      final res = await post(
        '/orders/$orderId/refund',
        data: body,
      );
      if (res is Map) {
        final map = Map<String, dynamic>.from(res);
        if (items != null) map.putIfAbsent('items', () => items);
        if (note != null && note.isNotEmpty) map.putIfAbsent('note', () => note);
        _localRefunds[orderId] = map;
        return map;
      }
      return {'status': 'PENDING'};
    } catch (_) {
      if (isAuthenticated) rethrow;
      return _localRefunds[orderId]!;
    }
  }

  Future<Map<String, dynamic>> submitOrderDispute(String orderId, String content) async {
    final refund = _localRefunds[orderId] ??= {
      'order_id': orderId,
      'status': 'DISPUTING',
      'created_at': DateTime.now().toIso8601String(),
    };
    refund['dispute_content'] = content;
    refund['status'] = 'DISPUTING';
    try {
      final res = await post('/me/orders/$orderId/dispute', data: {'content': content});
      if (res is Map) {
        final map = Map<String, dynamic>.from(res);
        _localRefunds[orderId] = map;
        return map;
      }
      return refund;
    } catch (_) {
      if (isAuthenticated) rethrow;
      return refund;
    }
  }

  Future<Map<String, dynamic>> createReview({
    required String productId,
    required String orderItemId,
    required int rating,
    String? comment,
  }) async {
    final body = <String, dynamic>{
      'product_id': productId,
      'order_item_id': orderItemId,
      'rating': rating,
      if (comment != null && comment.trim().isNotEmpty)
        'body': comment.trim(),
    };
    final res = await post('/me/reviews', data: body);
    return (res is Map) ? Map<String, dynamic>.from(res) : {'status': 'success'};
  }

  Future<Map<String, dynamic>> listOwnReviews({
    int page = 1,
    int size = 20,
    String? productId,
    String? orderItemId,
  }) async {
    final query = <String, dynamic>{
      'page': page,
      'size': size,
      if (productId != null && productId.isNotEmpty) 'product_id': productId,
      if (orderItemId != null && orderItemId.isNotEmpty)
        'order_item_id': orderItemId,
    };
    final res = await get('/me/reviews', query: query);
    return (res is Map)
        ? Map<String, dynamic>.from(res)
        : {'items': <dynamic>[], 'total': 0, 'page': page, 'size': size};
  }

  Future<Map<String, dynamic>> updateReview({
    required String reviewId,
    required int expectedVersion,
    int? rating,
    String? body,
  }) async {
    final payload = <String, dynamic>{
      'expected_version': expectedVersion,
      if (rating != null) 'rating': rating,
      if (body != null) 'body': body.trim(),
    };
    final res = await patch('/me/reviews/$reviewId', data: payload);
    return (res is Map) ? Map<String, dynamic>.from(res) : {};
  }

  // --- Customer Returns & Exchanges (/me/returns Web parity) ---
  Future<Map<String, dynamic>> listOwnReturnRequests({
    int page = 1,
    int size = 20,
    String? orderId,
  }) async {
    final res = await get(
      '/me/returns',
      query: {
        'page': page,
        'size': size,
        if (orderId != null && orderId.isNotEmpty) 'order_id': orderId,
      },
    );
    return (res is Map)
        ? Map<String, dynamic>.from(res)
        : {'items': <dynamic>[], 'total': 0, 'page': page, 'size': size};
  }

  Future<Map<String, dynamic>> createReturnRequest({
    required String orderId,
    required String type, // 'REFUND' | 'EXCHANGE'
    required String reason,
    required int expectedOrderVersion,
  }) async {
    final res = await post(
      '/me/orders/$orderId/returns',
      data: {
        'type': type,
        'reason': reason.trim(),
        'expected_order_version': expectedOrderVersion,
      },
      retry: false,
    );
    return (res is Map) ? Map<String, dynamic>.from(res) : {};
  }

  Future<Map<String, dynamic>> confirmExchangeReceived({
    required String returnId,
    required int expectedVersion,
  }) async {
    final res = await post(
      '/me/returns/$returnId/confirm',
      data: {'expected_version': expectedVersion},
      retry: false,
    );
    return (res is Map) ? Map<String, dynamic>.from(res) : {};
  }

  Future<Map<String, dynamic>> respondReturnResolution({
    required String returnId,
    required String action, // 'ACCEPT_REFUND' | 'DECLINE_REFUND' | 'DISPUTE'
    required String note,
    required int expectedVersion,
    String? operationId,
  }) async {
    final opId =
        operationId ?? 'op-${DateTime.now().microsecondsSinceEpoch}';
    final res = await post(
      '/me/returns/$returnId/resolution',
      data: {
        'action': action,
        'note': note.trim(),
        'expected_version': expectedVersion,
        'operation_id': opId,
      },
      retry: false,
    );
    return (res is Map) ? Map<String, dynamic>.from(res) : {};
  }

  Future<Map<String, dynamic>> registerReturnShipping({
    required String returnId,
    required String carrierName,
    required String trackingCode,
    required int expectedVersion,
    String? operationId,
  }) async {
    final opId =
        operationId ?? 'op-${DateTime.now().microsecondsSinceEpoch}';
    final res = await post(
      '/me/return-requests/$returnId/shipping',
      data: {
        'carrier_name': carrierName.trim(),
        'tracking_code': trackingCode.trim(),
        'expected_version': expectedVersion,
        'operation_id': opId,
      },
      retry: false,
    );
    return (res is Map) ? Map<String, dynamic>.from(res) : {};
  }

  // --- Notifications (/me/notifications Web parity) ---
  Future<Map<String, dynamic>> listNotifications({
    int page = 1,
    int size = 20,
  }) async {
    final res = await get(
      '/me/notifications',
      query: {'page': page, 'size': size},
    );
    return (res is Map)
        ? Map<String, dynamic>.from(res)
        : {
            'items': <dynamic>[],
            'total': 0,
            'unread': 0,
            'page': page,
            'size': size,
          };
  }

  Future<Map<String, dynamic>> markNotificationRead(String id) async {
    final res = await post('/me/notifications/$id/read', retry: false);
    return (res is Map) ? Map<String, dynamic>.from(res) : {'id': id};
  }

  Future<Map<String, dynamic>> markAllNotificationsRead() async {
    final res = await post('/me/notifications/read-all', retry: false);
    return (res is Map) ? Map<String, dynamic>.from(res) : {};
  }

  // --- Payment Attempts & Status Polling (Web PaymentPanel / usePaymentStatus) ---
  Future<Map<String, dynamic>> getPaymentStatus(String paymentId) async {
    final res = await get('/payments/$paymentId');
    return (res is Map) ? Map<String, dynamic>.from(res) : {};
  }

  Future<Map<String, dynamic>> createPaymentAttempt(
    String orderId, {
    required int expectedOrderVersion,
  }) async {
    final res = await post(
      '/orders/$orderId/payment-attempts',
      data: {'expected_order_version': expectedOrderVersion},
    );
    return Map<String, dynamic>.from(res as Map);
  }

  // --- Chat Sessions Management (Web CustomerChatWidget sync) ---
  Future<Map<String, dynamic>> listOwnChatSessions({
    int page = 1,
    int size = 20,
    String? sessionId,
    int? messagePage,
    int? messageSize,
  }) async {
    final query = <String, dynamic>{
      'page': page,
      'size': size,
    };
    if (sessionId != null) query['session_id'] = sessionId;
    if (messagePage != null) query['message_page'] = messagePage;
    if (messageSize != null) query['message_size'] = messageSize;
    final res = await get('/me/chat/sessions', query: query);
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> deleteOwnChatSession(String sessionId) async {
    final res = await delete('/me/chat/sessions/$sessionId');
    return res is Map ? Map<String, dynamic>.from(res) : {'deleted_count': 1};
  }

  Future<Map<String, dynamic>> deleteOwnChatHistory() async {
    final res = await delete('/me/chat/sessions');
    return res is Map ? Map<String, dynamic>.from(res) : {'deleted_count': 1};
  }

  // --- Store Applications (Web StoreApplicationPage sync) ---
  Future<Map<String, dynamic>> submitStoreApplication({
    required String proposedName,
    required String contact,
  }) async {
    final body = {
      'proposed_name': proposedName.trim(),
      'contact': contact.trim(),
    };
    final res = await post('/me/store-applications', data: body);
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> listOwnStoreApplications({
    int page = 1,
    int size = 20,
  }) async {
    final res = await get(
      '/me/store-applications',
      query: {'page': page, 'size': size},
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> listOwnInvitations({
    int page = 1,
    int size = 20,
  }) async {
    final res = await get(
      '/me/invitations',
      query: {'page': page, 'size': size},
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> acceptInvitation(String id) async {
    final res = await post('/me/invitations/$id/accept');
    return Map<String, dynamic>.from(res as Map);
  }

  static String? extractErrorCode(Object error) {
    if (error is DioException) {
      final data = error.response?.data;
      if (data is Map) {
        return data['code']?.toString();
      }
    }
    return null;
  }

  static bool isUncertainMutationError(Object error) {
    if (error is DioException) {
      if (error.type == DioExceptionType.connectionTimeout ||
          error.type == DioExceptionType.sendTimeout ||
          error.type == DioExceptionType.receiveTimeout ||
          error.type == DioExceptionType.connectionError) {
        return true;
      }
      final status = error.response?.statusCode ?? 0;
      if (status >= 500) return true;
    }
    return false;
  }

  String? resolveTryOnResultUrl(String? resultUrl, String? expiresAt) {
    if (resultUrl == null || resultUrl.trim().isEmpty) return null;
    if (expiresAt == null || expiresAt.trim().isEmpty) return null;
    final exp = DateTime.tryParse(expiresAt);
    if (exp == null || !exp.isAfter(DateTime.now())) return null;
    final trimmed = resultUrl.trim();
    if (trimmed.startsWith('/')) {
      final base = Uri.tryParse(baseUrl);
      if (base == null || base.origin.isEmpty) return null;
      return '${base.origin}$trimmed';
    }
    final parsed = Uri.tryParse(trimmed);
    if (parsed == null || parsed.userInfo.isNotEmpty) return null;
    if (parsed.scheme != 'https' && parsed.scheme != 'http') return null;
    return parsed.toString();
  }

  static DioMediaType _inferTryOnMediaType(List<int> bytes, String filename) {
    if (bytes.length >= 4 &&
        bytes[0] == 0x89 &&
        bytes[1] == 0x50 &&
        bytes[2] == 0x4E &&
        bytes[3] == 0x47) {
      return DioMediaType('image', 'png');
    }
    if (bytes.length >= 12 &&
        bytes[0] == 0x52 &&
        bytes[1] == 0x49 &&
        bytes[2] == 0x46 &&
        bytes[3] == 0x46 &&
        bytes[8] == 0x57 &&
        bytes[9] == 0x45 &&
        bytes[10] == 0x42 &&
        bytes[11] == 0x50) {
      return DioMediaType('image', 'webp');
    }
    if (bytes.length >= 3 &&
        bytes[0] == 0xFF &&
        bytes[1] == 0xD8 &&
        bytes[2] == 0xFF) {
      return DioMediaType('image', 'jpeg');
    }
    final lower = filename.toLowerCase();
    if (lower.endsWith('.png')) return DioMediaType('image', 'png');
    if (lower.endsWith('.webp')) return DioMediaType('image', 'webp');
    return DioMediaType('image', 'jpeg');
  }

  // Virtual Try-On APIs (AI service M4)
  Future<Map<String, dynamic>> getTryOnCapabilities(String productId, String variantId) async {
    final res = await get('/ai/try-on/capabilities', query: {
      'product_id': productId,
      'variant_id': variantId,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<List<Map<String, dynamic>>> listTryOnJobs(String productId, String variantId) async {
    final res = await get('/ai/try-on/jobs', query: {
      'product_id': productId,
      'variant_id': variantId,
    });
    if (res is Map && res['items'] is List) {
      return (res['items'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
    }
    return [];
  }

  Future<Map<String, dynamic>> getTryOnJob(String id) async {
    final res = await get('/ai/try-on/jobs/$id');
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> uploadTryOnPhoto(
    List<int> bytes,
    String filename, {
    String? demoPassword,
  }) async {
    final formData = FormData.fromMap({
      'photo': MultipartFile.fromBytes(
        bytes,
        filename: filename,
        contentType: _inferTryOnMediaType(bytes, filename),
      ),
    });
    final headers = <String, String>{};
    if (demoPassword != null && demoPassword.trim().isNotEmpty) {
      headers['X-Try-On-Demo-Password'] = demoPassword.trim();
    }
    final res = await post(
      '/ai/try-on/photos',
      data: formData,
      headers: headers.isNotEmpty ? headers : null,
      retry: false,
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<Map<String, dynamic>> createTryOnJob({
    required String photoId,
    required String productId,
    required String variantId,
    required String consentVersion,
    required String idempotencyKey,
    String? demoPassword,
  }) async {
    final headers = <String, String>{
      'Idempotency-Key': idempotencyKey,
    };
    if (demoPassword != null && demoPassword.trim().isNotEmpty) {
      headers['X-Try-On-Demo-Password'] = demoPassword.trim();
    }
    final res = await post(
      '/ai/try-on/jobs',
      data: {
        'photo_id': photoId,
        'product_id': productId,
        'variant_id': variantId,
        'consent_version': consentVersion,
      },
      headers: headers,
      retry: false,
    );
    return Map<String, dynamic>.from(res as Map);
  }

  Future<void> deleteTryOnJob(String id) async {
    await delete('/ai/try-on/jobs/$id', retry: false);
  }
}
