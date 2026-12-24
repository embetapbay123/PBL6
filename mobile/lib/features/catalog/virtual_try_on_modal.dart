import 'dart:async';
import 'dart:math';
import 'dart:typed_data';
import 'dart:ui' as ui;
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import '../../core/app_theme.dart';
import '../../main.dart';

const int kMaxTryOnPhotoBytes = 8 * 1024 * 1024;
const int kMinTryOnDimension = 256;
const int kMaxTryOnPixels = 24000000;

bool isTryOnPendingStatus(String? status) =>
    status == 'QUEUED' || status == 'PROCESSING' || status == 'UNKNOWN';

/// Validates photo format, byte size (<= 8 MB), and dimensions (>= 256px & <= 24 MP).
Future<String?> validateTryOnPhotoBytes(
  Uint8List bytes,
  String filename,
) async {
  if (bytes.isEmpty) {
    return 'Không đọc được ảnh này. Hãy chọn ảnh khác.';
  }
  if (bytes.length > kMaxTryOnPhotoBytes) {
    return 'Ảnh vượt quá 8 MB. Hãy chọn ảnh nhỏ hơn.';
  }

  final isPng = bytes.length >= 4 &&
      bytes[0] == 0x89 &&
      bytes[1] == 0x50 &&
      bytes[2] == 0x4E &&
      bytes[3] == 0x47;
  final isJpg = bytes.length >= 3 &&
      bytes[0] == 0xFF &&
      bytes[1] == 0xD8 &&
      bytes[2] == 0xFF;
  final isWebp = bytes.length >= 12 &&
      bytes[0] == 0x52 &&
      bytes[1] == 0x49 &&
      bytes[2] == 0x46 &&
      bytes[3] == 0x46 &&
      bytes[8] == 0x57 &&
      bytes[9] == 0x45 &&
      bytes[10] == 0x42 &&
      bytes[11] == 0x50;
  final lower = filename.toLowerCase();
  final hasKnownExt = lower.endsWith('.jpg') ||
      lower.endsWith('.jpeg') ||
      lower.endsWith('.png') ||
      lower.endsWith('.webp') ||
      lower.isEmpty;

  if (!isPng && !isJpg && !isWebp && !hasKnownExt) {
    return 'Chọn ảnh JPG, PNG hoặc WebP.';
  }

  try {
    final codec = await ui.instantiateImageCodec(bytes);
    final frame = await codec.getNextFrame();
    final width = frame.image.width;
    final height = frame.image.height;
    frame.image.dispose();
    codec.dispose();
    if (width < kMinTryOnDimension ||
        height < kMinTryOnDimension ||
        width * height > kMaxTryOnPixels) {
      return 'Chọn ảnh từ 256 px mỗi chiều và không quá 24 megapixel.';
    }
  } catch (_) {
    return 'Không đọc được ảnh này. Hãy chọn ảnh khác.';
  }
  return null;
}

class VirtualTryOnModal extends ConsumerStatefulWidget {
  final Map<String, dynamic> product;
  final Map<String, dynamic>? selectedVariant;
  final VoidCallback? onAddToCart;
  final bool canAddToCart;

  const VirtualTryOnModal({
    super.key,
    required this.product,
    this.selectedVariant,
    this.onAddToCart,
    this.canAddToCart = true,
  });

  static Future<void> show(
    BuildContext context, {
    required Map<String, dynamic> product,
    Map<String, dynamic>? selectedVariant,
    VoidCallback? onAddToCart,
    bool canAddToCart = true,
  }) {
    return showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => VirtualTryOnModal(
        product: product,
        selectedVariant: selectedVariant,
        onAddToCart: onAddToCart,
        canAddToCart: canAddToCart,
      ),
    );
  }

  @override
  ConsumerState<VirtualTryOnModal> createState() => _VirtualTryOnModalState();
}

class _VirtualTryOnModalState extends ConsumerState<VirtualTryOnModal> {
  final ImagePicker _picker = ImagePicker();
  final TextEditingController _demoPasswordCtrl = TextEditingController();

  Uint8List? _uploadedImageBytes;
  String? _uploadedFilename;
  bool _decodingPhoto = false;
  String? _photoError;

  // View switch: 'original' or 'result'
  String _activeView = 'original';

  // Capabilities & session state
  bool _loadingCaps = true;
  bool _checking = false;
  String? _capabilitiesError;
  String? _readError;
  bool _enabled = false;
  String? _capabilityMessage;
  bool _demoPasswordRequired = false;
  int? _quotaRemaining;
  int? _quotaLimit;
  String? _resetAtStr;
  String _providerLabel = 'OpenAI';
  int _retentionHours = 24;
  String _consentVersion = '';
  bool _capsReady = false;

  // Form & job lifecycle state matching Web useTryOnSession
  String _phase = 'idle'; // 'idle' | 'uploading' | 'submitting' | 'deleting'
  bool _consent = false;
  bool _passwordError = false;
  bool _uncertainSubmission = false;
  String? _errorMessage;
  String? _pendingIdempotencyKey;
  String? _freshDraftPreviousJobId;
  Map<String, dynamic>? _currentJob;
  bool _resultLoadFailed = false;
  int _resultLoadAttempt = 0;

  Timer? _pollTimer;
  Timer? _expiryTimer;
  int _photoSelectionNonce = 0;

  @override
  void initState() {
    super.initState();
    _demoPasswordCtrl.addListener(() {
      if (mounted) setState(() {});
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _fetchCapabilitiesAndJobs(initial: true);
    });
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    _expiryTimer?.cancel();
    _demoPasswordCtrl.dispose();
    super.dispose();
  }

  String get _productId => widget.product['id']?.toString() ?? '';
  String get _variantId => widget.selectedVariant?['id']?.toString() ?? '';

  bool get _isWaiting {
    final status = _currentJob?['status']?.toString();
    return isTryOnPendingStatus(status) || _uncertainSubmission;
  }

  bool get _isBlocked =>
      _uncertainSubmission ||
      isTryOnPendingStatus(_currentJob?['status']?.toString()) ||
      _phase != 'idle';

  bool get _noQuota => _quotaRemaining != null && _quotaRemaining == 0;

  String? get _resolvedResultUrl {
    if (_currentJob?['status']?.toString() != 'SUCCEEDED') return null;
    final api = ref.read(apiProvider);
    return api.resolveTryOnResultUrl(
      _currentJob?['result_url']?.toString(),
      _currentJob?['expires_at']?.toString(),
    );
  }

  bool get _canGenerate {
    final api = ref.read(apiProvider);
    if (!api.isAuthenticated || !_capsReady || !_enabled) return false;
    if ((_quotaRemaining ?? 0) < 1) return false;
    if (_isBlocked || _decodingPhoto) return false;
    if (_uploadedImageBytes == null) return false;
    if (!_consent) return false;
    if (_demoPasswordRequired && _demoPasswordCtrl.text.trim().isEmpty) {
      return false;
    }
    return true;
  }

  void _scheduleTimersForJob(Map<String, dynamic>? job) {
    _pollTimer?.cancel();
    _expiryTimer?.cancel();
    if (!mounted || job == null) return;

    final status = job['status']?.toString();
    if (status == 'QUEUED' || status == 'PROCESSING' || _uncertainSubmission) {
      _pollTimer = Timer.periodic(const Duration(seconds: 3), (_) {
        _refreshJobState();
      });
    } else if (status == 'SUCCEEDED' && job['expires_at'] != null) {
      final exp = DateTime.tryParse(job['expires_at'].toString());
      if (exp != null) {
        final diff = exp.difference(DateTime.now()) + const Duration(milliseconds: 50);
        if (diff.inMilliseconds > 0 && diff.inHours < 48) {
          _expiryTimer = Timer(diff, () {
            if (mounted) setState(() {});
          });
        }
      }
    }
  }

  bool _isValidCapabilityPayload(Map<String, dynamic> caps) {
    if (caps['enabled'] is! bool) return false;
    final quota = caps['quota'];
    if (quota is! Map) return false;
    final rem = quota['remaining'];
    final lim = quota['limit'];
    final resetAt = quota['reset_at']?.toString() ?? '';
    if (rem is! int || lim is! int || rem < 0 || lim < rem) return false;
    if (DateTime.tryParse(resetAt) == null) return false;
    final consentVer = caps['consent_version']?.toString() ?? '';
    if (consentVer.isEmpty) return false;
    final priv = caps['privacy'];
    if (priv is! Map) return false;
    final label = priv['provider_label']?.toString() ?? '';
    final ret = priv['retention_hours'];
    if (label.isEmpty || ret is! num || ret <= 0) return false;
    return true;
  }

  Future<void> _fetchCapabilitiesAndJobs({bool initial = false}) async {
    final api = ref.read(apiProvider);
    if (!api.isAuthenticated) {
      await api.ensureAuthenticated();
    }
    if (!api.isAuthenticated) {
      if (mounted) {
        setState(() {
          _loadingCaps = false;
          _checking = false;
          _capsReady = false;
          _enabled = false;
          _capabilitiesError = null;
        });
      }
      return;
    }

    setState(() {
      if (initial) {
        _loadingCaps = true;
      } else {
        _checking = true;
      }
      _capabilitiesError = null;
      _readError = null;
    });

    try {
      final caps = await api.getTryOnCapabilities(_productId, _variantId);
      if (!mounted) return;
      if (!_isValidCapabilityPayload(caps)) {
        setState(() {
          _loadingCaps = false;
          _checking = false;
          _capsReady = false;
          _enabled = false;
          _capabilitiesError =
              'Tạo ảnh thử đồ chưa sẵn sàng. Bạn vẫn có thể xem trước ảnh đã chọn.';
        });
        return;
      }

      final quota = Map<String, dynamic>.from(caps['quota'] as Map);
      final priv = Map<String, dynamic>.from(caps['privacy'] as Map);
      String? resetFormatted;
      final dt = DateTime.tryParse(quota['reset_at'].toString())?.toLocal();
      if (dt != null) {
        resetFormatted =
            '${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')} ${dt.day.toString().padLeft(2, '0')}/${dt.month.toString().padLeft(2, '0')}';
      }

      setState(() {
        _capsReady = true;
        _enabled = caps['enabled'] == true;
        _capabilityMessage = caps['message']?.toString();
        _demoPasswordRequired = caps['demo_password_required'] == true;
        _quotaRemaining = (quota['remaining'] as num).toInt();
        _quotaLimit = (quota['limit'] as num).toInt();
        _resetAtStr = resetFormatted;
        _providerLabel = priv['provider_label'].toString();
        _retentionHours = (priv['retention_hours'] as num).toInt();
        _consentVersion = caps['consent_version'].toString();
        _loadingCaps = false;
      });

      await _refreshJobState();
    } catch (e) {
      if (!mounted) return;
      final code = apiErrorCode(e);
      final status = e is DioException ? e.response?.statusCode : null;
      final msg = (code == 'TRY_ON_UNAVAILABLE' || status == 404 || status == 405 || status == 501)
          ? 'Tạo ảnh thử đồ chưa sẵn sàng. Bạn vẫn có thể xem trước ảnh đã chọn.'
          : apiFriendlyMessage(
              e,
              fallback: 'Tạo ảnh thử đồ chưa sẵn sàng. Bạn vẫn có thể xem trước ảnh đã chọn.',
            );
      setState(() {
        _loadingCaps = false;
        _checking = false;
        _capsReady = false;
        _enabled = false;
        _capabilitiesError = msg;
      });
    }
  }

  Future<void> _refreshJobState() async {
    final api = ref.read(apiProvider);
    if (!api.isAuthenticated || !_capsReady) return;
    if (mounted) setState(() => _checking = true);

    try {
      final jobs = await api.listTryOnJobs(_productId, _variantId);
      if (!mounted) return;

      Map<String, dynamic>? chosen;
      if (_pendingIdempotencyKey != null) {
        for (final j in jobs) {
          if (j['idempotency_key']?.toString() == _pendingIdempotencyKey) {
            chosen = j;
            break;
          }
        }
      }
      chosen ??= () {
        if (_currentJob != null) {
          final curId = _currentJob!['id']?.toString();
          for (final j in jobs) {
            if (j['id']?.toString() == curId) return j;
          }
        }
        for (final j in jobs) {
          final id = j['id']?.toString();
          if (id != _freshDraftPreviousJobId &&
              isTryOnPendingStatus(j['status']?.toString())) {
            return j;
          }
        }
        if (_freshDraftPreviousJobId == null && jobs.isNotEmpty) {
          return jobs.first;
        }
        return null;
      }();

      if (chosen != null && chosen['id'] != null) {
        final detail = await api.getTryOnJob(chosen['id'].toString());
        if (!mounted) return;
        chosen = detail;
      }

      final wasSucceeded = chosen?['status']?.toString() == 'SUCCEEDED';
      setState(() {
        _checking = false;
        _readError = null;
        if (chosen != null) {
          _currentJob = chosen;
          if (_pendingIdempotencyKey != null &&
              chosen['idempotency_key']?.toString() == _pendingIdempotencyKey) {
            _pendingIdempotencyKey = null;
            _uncertainSubmission = false;
          }
          if (!isTryOnPendingStatus(chosen['status']?.toString())) {
            _uncertainSubmission = false;
          }
          if (wasSucceeded) {
            _activeView = 'result';
            _resultLoadFailed = false;
          }
        }
      });
      _scheduleTimersForJob(chosen);

      if (chosen != null && !isTryOnPendingStatus(chosen['status']?.toString())) {
        try {
          final caps = await api.getTryOnCapabilities(_productId, _variantId);
          if (mounted && _isValidCapabilityPayload(caps)) {
            final quota = caps['quota'] as Map;
            setState(() {
              _quotaRemaining = (quota['remaining'] as num).toInt();
              _quotaLimit = (quota['limit'] as num).toInt();
            });
          }
        } catch (_) {}
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _checking = false;
        _readError = apiFriendlyMessage(
          e,
          fallback: 'Không thể kiểm tra trạng thái thử đồ.',
        );
      });
    }
  }

  Future<void> _pickImage(ImageSource source) async {
    if (_isBlocked || _decodingPhoto) return;
    final nonce = ++_photoSelectionNonce;
    try {
      final XFile? file = await _picker.pickImage(
        source: source,
        maxWidth: 2400,
        maxHeight: 2400,
        imageQuality: 92,
      );
      if (file == null || !mounted || nonce != _photoSelectionNonce) return;
      setState(() {
        _decodingPhoto = true;
        _photoError = null;
      });
      final bytes = await file.readAsBytes();
      final validationError = await validateTryOnPhotoBytes(bytes, file.name);
      if (!mounted || nonce != _photoSelectionNonce) return;
      if (validationError != null) {
        setState(() {
          _decodingPhoto = false;
          _photoError = validationError;
        });
        return;
      }

      setState(() {
        _decodingPhoto = false;
        _photoError = null;
        _uploadedImageBytes = bytes;
        _uploadedFilename = file.name.isNotEmpty ? file.name : 'photo.jpg';
        _consent = false;
        _demoPasswordCtrl.clear();
        _passwordError = false;
        _errorMessage = null;
        _freshDraftPreviousJobId =
            _currentJob?['id']?.toString() ?? _freshDraftPreviousJobId;
        _currentJob = null;
        _resultLoadFailed = false;
        _activeView = 'original';
      });
    } catch (_) {
      if (mounted && nonce == _photoSelectionNonce) {
        setState(() {
          _decodingPhoto = false;
          _photoError = 'Không thể truy cập ảnh trên thiết bị.';
        });
      }
    }
  }

  String _generateUuidV4() {
    final rng = Random.secure();
    final bytes = List<int>.generate(16, (_) => rng.nextInt(256));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    String hex(int b) => b.toRadixString(16).padLeft(2, '0');
    return '${bytes.sublist(0, 4).map(hex).join()}-'
        '${bytes.sublist(4, 6).map(hex).join()}-'
        '${bytes.sublist(6, 8).map(hex).join()}-'
        '${bytes.sublist(8, 10).map(hex).join()}-'
        '${bytes.sublist(10, 16).map(hex).join()}';
  }

  Future<void> _createTryOn() async {
    if (!_canGenerate) return;
    final api = ref.read(apiProvider);
    final demoPass = _demoPasswordCtrl.text.trim();
    final pId = _productId;
    final vId = _variantId;

    setState(() {
      _phase = 'uploading';
      _errorMessage = null;
      _passwordError = false;
    });

    var submitted = false;
    try {
      final uploadRes = await api.uploadTryOnPhoto(
        _uploadedImageBytes!,
        _uploadedFilename ?? 'photo.jpg',
        demoPassword: _demoPasswordRequired ? demoPass : null,
      );
      if (!mounted) return;
      final photoId = uploadRes['id']?.toString() ?? '';
      if (photoId.isEmpty) {
        throw StateError('Không nhận được mã ảnh từ máy chủ.');
      }

      final idempotencyKey = _generateUuidV4();
      setState(() {
        _phase = 'submitting';
        _pendingIdempotencyKey = idempotencyKey;
      });
      submitted = true;

      final jobRes = await api.createTryOnJob(
        photoId: photoId,
        productId: pId,
        variantId: vId,
        consentVersion: _consentVersion,
        idempotencyKey: idempotencyKey,
        demoPassword: _demoPasswordRequired ? demoPass : null,
      );
      if (!mounted) return;
      if (jobRes['id'] == null ||
          jobRes['product_id']?.toString() != pId ||
          jobRes['variant_id']?.toString() != vId) {
        throw StateError('Phản hồi công việc thử đồ không hợp lệ.');
      }

      setState(() {
        _phase = 'idle';
        _pendingIdempotencyKey = null;
        _freshDraftPreviousJobId = null;
        _currentJob = jobRes;
        _uncertainSubmission = false;
        _resultLoadFailed = false;
        if (jobRes['status']?.toString() == 'SUCCEEDED') {
          _activeView = 'result';
        }
      });
      _scheduleTimersForJob(jobRes);
      unawaited(_refreshJobState());
    } catch (e) {
      if (!mounted) return;
      final code = apiErrorCode(e) ?? '';
      if (submitted && isUncertainApiError(e)) {
        setState(() {
          _phase = 'idle';
          _uncertainSubmission = true;
          _errorMessage =
              'Chưa xác định yêu cầu đã được nhận hay chưa. Hãy kiểm tra kết quả trước khi tạo lại.';
        });
        _scheduleTimersForJob(_currentJob);
        unawaited(_refreshJobState());
      } else {
        setState(() {
          _phase = 'idle';
          _pendingIdempotencyKey = null;
          _uncertainSubmission = false;
          _passwordError = code.startsWith('DEMO_PASSWORD_');
          _errorMessage = apiFriendlyMessage(
            e,
            fallback: 'Không gửi được ảnh. Vui lòng thử lại.',
          );
        });
      }
      unawaited(_fetchCapabilitiesAndJobs());
    }
  }

  Future<void> _deleteResult() async {
    final jobId = _currentJob?['id']?.toString();
    if (jobId == null || jobId.isEmpty || _isBlocked) return;
    final api = ref.read(apiProvider);
    setState(() {
      _phase = 'deleting';
      _errorMessage = null;
    });

    try {
      await api.deleteTryOnJob(jobId);
      if (!mounted) return;
      setState(() {
        _phase = 'idle';
        _freshDraftPreviousJobId = jobId;
        _currentJob = null;
        _resultLoadFailed = false;
        _activeView = 'original';
      });
      _pollTimer?.cancel();
      _expiryTimer?.cancel();
      await _fetchCapabilitiesAndJobs();
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _phase = 'idle';
        _errorMessage = 'Chưa xác nhận ảnh đã được xóa. Hãy kiểm tra lại.';
      });
    }
  }

  String _getProductImageUrl() {
    final images = widget.product['images'] as List?;
    if (images != null && images.isNotEmpty) {
      final vId = widget.selectedVariant?['id']?.toString();
      if (vId != null) {
        for (final img in images) {
          if (img is Map &&
              img['variant_id']?.toString() == vId &&
              img['image_url'] != null) {
            return img['image_url'].toString();
          }
        }
      }
      for (final img in images) {
        if (img is Map && img['variant_id'] == null && img['image_url'] != null) {
          return img['image_url'].toString();
        }
      }
      final first = images.first;
      if (first is Map && first['image_url'] != null) {
        return first['image_url'].toString();
      }
    }
    return '';
  }

  String _formatVnd(dynamic price) {
    if (price == null) return '0 đ';
    final numVal = num.tryParse(price.toString()) ?? 0;
    final s = numVal.toInt().toString();
    final buffer = StringBuffer();
    int count = 0;
    for (int i = s.length - 1; i >= 0; i--) {
      buffer.write(s[i]);
      count++;
      if (count % 3 == 0 && i != 0) {
        buffer.write('.');
      }
    }
    return '${buffer.toString().split('').reversed.join()} đ';
  }

  String _getVariantLabel() {
    final v = widget.selectedVariant;
    if (v == null) return '';
    final values = v['variant_values'];
    if (values is List && values.isNotEmpty) {
      return values
          .map((val) => val['value_name'] ?? val['value'] ?? '')
          .where((e) => e.toString().isNotEmpty)
          .join(' - ');
    }
    if (values is Map && values.isNotEmpty) {
      return values.values
          .map((e) => e.toString())
          .where((e) => e.isNotEmpty)
          .join(' - ');
    }
    if (v['sku'] != null && v['sku'].toString().isNotEmpty) {
      return v['sku'].toString();
    }
    return 'Phân loại mặc định';
  }

  @override
  Widget build(BuildContext context) {
    final api = ref.read(apiProvider);
    final isAuthenticated = api.isAuthenticated;
    final mediaQuery = MediaQuery.of(context);
    final maxHeight = mediaQuery.size.height * 0.92;
    final productImgUrl = _getProductImageUrl();
    final resultUrl = _resolvedResultUrl;
    final hasResult = resultUrl != null && resultUrl.isNotEmpty;
    final hasPhoto = _uploadedImageBytes != null;
    final jobStatus = _currentJob?['status']?.toString();

    String? statusNotice;
    if (!isAuthenticated) {
      statusNotice = 'Đăng nhập để thử sản phẩm với ảnh của bạn.';
    } else if (_capabilitiesError != null) {
      statusNotice = _capabilitiesError;
    } else if (_capsReady && !_enabled) {
      statusNotice = _capabilityMessage?.isNotEmpty == true
          ? _capabilityMessage
          : 'Sản phẩm hoặc phân loại này chưa hỗ trợ thử đồ.';
    } else if (_readError != null) {
      statusNotice = _readError;
    } else if (_noQuota && !_isWaiting) {
      statusNotice = 'Bạn đã dùng hết lượt thử đồ hôm nay.';
    }

    return Container(
      constraints: BoxConstraints(maxHeight: maxHeight),
      decoration: const BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.vertical(top: Radius.circular(4)),
      ),
      child: Column(
        children: [
          _buildHeader(),
          const Divider(height: 1, color: Color(0xFFE8E7DF)),
          Expanded(
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _buildWorkspaceBar(hasResult),
                  const SizedBox(height: 10),
                  _buildCanvas(resultUrl, hasPhoto),
                  if (_photoError != null) ...[
                    const SizedBox(height: 8),
                    _buildAlertBanner(_photoError!),
                  ],
                  const SizedBox(height: 14),
                  if (statusNotice != null) ...[
                    _buildNoticeBanner(
                      statusNotice,
                      showRetry: isAuthenticated && !_loadingCaps,
                      showLogin: !isAuthenticated,
                    ),
                    const SizedBox(height: 10),
                  ],
                  if (_errorMessage != null) ...[
                    _buildAlertBanner(_errorMessage!),
                    const SizedBox(height: 10),
                  ],
                  if (jobStatus == 'FAILED') ...[
                    _buildAlertBanner(
                      _currentJob?['message']?.toString() ??
                          'Chưa tạo được ảnh thử đồ. Hãy chọn ảnh rõ hơn và kiểm tra lượt còn lại.',
                    ),
                    const SizedBox(height: 10),
                  ],
                  if (jobStatus == 'SUCCEEDED' && !hasResult) ...[
                    _buildNoticeBanner(
                      'Ảnh kết quả đã hết hạn hoặc chưa sẵn sàng để xem.',
                      showRetry: false,
                    ),
                    const SizedBox(height: 10),
                  ],
                  _buildSection01(productImgUrl),
                  const SizedBox(height: 16),
                  const Divider(height: 1, color: Color(0xFFE8E7DF)),
                  const SizedBox(height: 16),
                  _buildSection02(),
                  const SizedBox(height: 16),
                  _buildQuotaCard(
                    isAuthenticated: isAuthenticated,
                    hasResult: hasResult,
                  ),
                  if (isAuthenticated &&
                      _capsReady &&
                      _enabled &&
                      _demoPasswordRequired &&
                      !_isWaiting &&
                      !_noQuota) ...[
                    const SizedBox(height: 14),
                    _buildDemoPasswordSection(),
                  ],
                  if (isAuthenticated && _capsReady && _enabled && !_isWaiting) ...[
                    const SizedBox(height: 14),
                    _buildConsentCheckbox(),
                  ],
                  const SizedBox(height: 12),
                ],
              ),
            ),
          ),
          const Divider(height: 1, color: Color(0xFFE8E7DF)),
          _buildFooter(
            isAuthenticated: isAuthenticated,
            hasResult: hasResult,
          ),
        ],
      ),
    );
  }

  Widget _buildNoticeBanner(
    String message, {
    required bool showRetry,
    bool showLogin = false,
  }) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
      decoration: BoxDecoration(
        color: const Color(0xFFFFFBEB),
        border: Border.all(color: const Color(0xFFFDE68A)),
        borderRadius: BorderRadius.circular(4),
      ),
      child: Row(
        children: [
          const Icon(Icons.info_outline, color: Color(0xFFB45309), size: 17),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              message,
              style: const TextStyle(fontSize: 12, color: Color(0xFF92400E)),
            ),
          ),
          if (showLogin)
            TextButton(
              onPressed: () {
                Navigator.pushNamed(context, '/login').then((_) {
                  if (mounted) _fetchCapabilitiesAndJobs(initial: true);
                });
              },
              style: TextButton.styleFrom(
                padding: const EdgeInsets.symmetric(horizontal: 8),
                minimumSize: Size.zero,
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              ),
              child: const Text('Đăng nhập', style: TextStyle(fontSize: 12)),
            ),
          if (showRetry)
            TextButton(
              onPressed: _checking ? null : () => _fetchCapabilitiesAndJobs(),
              style: TextButton.styleFrom(
                padding: const EdgeInsets.symmetric(horizontal: 8),
                minimumSize: Size.zero,
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              ),
              child: const Text('Kiểm tra lại', style: TextStyle(fontSize: 12)),
            ),
        ],
      ),
    );
  }

  Widget _buildAlertBanner(String message) {
    return Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: const Color(0xFFFEF2F2),
        border: Border.all(color: const Color(0xFFFCA5A5)),
        borderRadius: BorderRadius.circular(4),
      ),
      child: Row(
        children: [
          const Icon(Icons.error_outline, color: Color(0xFFDC2626), size: 18),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              message,
              style: const TextStyle(fontSize: 12, color: Color(0xFFB91C1C)),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildHeader() {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 12),
      child: Row(
        children: [
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(
              color: const Color(0xFFF3EEE5),
              borderRadius: BorderRadius.circular(4),
            ),
            child: const Icon(
              Icons.checkroom,
              color: Color(0xFF8C4E36),
              size: 22,
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Text(
                      'GÓC PHỐI ĐỒ',
                      style: TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 1.2,
                        color: Color(0xFF75766D),
                      ),
                    ),
                    const SizedBox(width: 6),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1.5),
                      decoration: BoxDecoration(
                        border: Border.all(color: const Color(0xFFDDD9CD)),
                        borderRadius: BorderRadius.circular(4),
                      ),
                      child: const Text(
                        'AI',
                        style: TextStyle(
                          fontSize: 9,
                          fontWeight: FontWeight.bold,
                          color: Color(0xFF727568),
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 1),
                const Text(
                  'Phòng thử đồ',
                  style: TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.w700,
                    color: Color(0xFF2D302B),
                  ),
                ),
              ],
            ),
          ),
          IconButton(
            icon: const Icon(Icons.close, color: Color(0xFF6C7066), size: 22),
            onPressed: () => Navigator.pop(context),
            padding: EdgeInsets.zero,
            constraints: const BoxConstraints(),
          ),
        ],
      ),
    );
  }

  Widget _buildWorkspaceBar(bool hasResult) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          hasResult && _activeView == 'result' ? 'ẢNH THỬ ĐỒ' : 'ẢNH CỦA BẠN',
          style: const TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w700,
            letterSpacing: 0.8,
            color: Color(0xFF72756A),
          ),
        ),
        if (hasResult)
          Container(
            padding: const EdgeInsets.all(2),
            decoration: BoxDecoration(
              color: const Color(0xFFECEEE6),
              borderRadius: BorderRadius.circular(4),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                _buildSwitchOption('Ảnh gốc', _activeView == 'original', () {
                  setState(() => _activeView = 'original');
                }),
                _buildSwitchOption('Kết quả', _activeView == 'result', () {
                  setState(() => _activeView = 'result');
                }),
              ],
            ),
          )
        else
          const Text(
            '01 / ẢNH',
            style: TextStyle(
              fontSize: 10,
              fontWeight: FontWeight.w600,
              color: Color(0xFF9A9C91),
            ),
          ),
      ],
    );
  }

  Widget _buildSwitchOption(String title, bool active, VoidCallback onTap) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(
          color: active ? Colors.white : Colors.transparent,
          borderRadius: BorderRadius.circular(4),
          boxShadow: active
              ? [
                  BoxShadow(
                    color: Colors.black.withValues(alpha: 0.06),
                    blurRadius: 3,
                    offset: const Offset(0, 1),
                  ),
                ]
              : null,
        ),
        child: Text(
          title,
          style: TextStyle(
            fontSize: 11,
            fontWeight: active ? FontWeight.w700 : FontWeight.w500,
            color: active ? const Color(0xFF30372A) : const Color(0xFF666B5C),
          ),
        ),
      ),
    );
  }

  Widget _buildCanvas(String? resultUrl, bool hasPhoto) {
    final showResult = resultUrl != null && resultUrl.isNotEmpty && _activeView == 'result';

    return Container(
      height: 360,
      width: double.infinity,
      decoration: BoxDecoration(
        color: const Color(0xFFF0F2E9),
        border: Border.all(
          color: const Color(0xFFCBD0BF),
          width: 1.2,
        ),
        borderRadius: BorderRadius.circular(4),
      ),
      child: Stack(
        fit: StackFit.expand,
        children: [
          if (showResult) ...[
            ClipRRect(
              borderRadius: BorderRadius.circular(4),
              child: _resultLoadFailed
                  ? _buildResultLoadError()
                  : Image.network(
                      resultUrl,
                      key: ValueKey('$resultUrl#$_resultLoadAttempt'),
                      fit: BoxFit.contain,
                      errorBuilder: (_, _, _) => _buildResultLoadError(),
                    ),
            ),
            Positioned(
              top: 12,
              left: 12,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                decoration: BoxDecoration(
                  color: const Color(0xFFFAF8F5).withValues(alpha: 0.92),
                  borderRadius: BorderRadius.circular(4),
                  border: Border.all(color: const Color(0xFFD6DACC)),
                ),
                child: const Text(
                  '+ Try-On',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: Color(0xFF38382F),
                  ),
                ),
              ),
            ),
            Positioned(
              bottom: 8,
              left: 0,
              right: 0,
              child: Center(
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: Colors.white.withValues(alpha: 0.88),
                    borderRadius: BorderRadius.circular(4),
                  ),
                  child: const Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.check_circle_outline, size: 12, color: Color(0xFF72756A)),
                      SizedBox(width: 4),
                      Text(
                        'Ảnh AI để tham khảo, không xác nhận vừa kích cỡ.',
                        style: TextStyle(
                          fontSize: 10,
                          color: Color(0xFF6D7066),
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ] else if (hasPhoto) ...[
            ClipRRect(
              borderRadius: BorderRadius.circular(4),
              child: Image.memory(_uploadedImageBytes!, fit: BoxFit.contain),
            ),
            if (!_isBlocked)
              Positioned(
                top: 10,
                right: 10,
                child: Row(
                  children: [
                    ElevatedButton.icon(
                      onPressed: () => _pickImage(ImageSource.gallery),
                      icon: const Icon(Icons.refresh, size: 14, color: Color(0xFF38382F)),
                      label: const Text(
                        'Đổi ảnh',
                        style: TextStyle(fontSize: 11, color: Color(0xFF38382F)),
                      ),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: Colors.white,
                        elevation: 1,
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                      ),
                    ),
                    const SizedBox(width: 6),
                    IconButton(
                      onPressed: () {
                        setState(() {
                          _uploadedImageBytes = null;
                          _uploadedFilename = null;
                          _consent = false;
                          _photoError = null;
                        });
                      },
                      icon: const Icon(Icons.delete_outline, size: 18, color: Color(0xFFB91C1C)),
                      style: IconButton.styleFrom(backgroundColor: Colors.white),
                    ),
                  ],
                ),
              ),
          ] else ...[
            _buildEmptyUploadPlaceholder(),
          ],

          if (_loadingCaps || _decodingPhoto || _phase == 'uploading' || _phase == 'submitting' || _isWaiting)
            Container(
              decoration: BoxDecoration(
                color: Colors.white.withValues(alpha: 0.88),
                borderRadius: BorderRadius.circular(4),
              ),
              child: Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const CircularProgressIndicator(strokeWidth: 2.5, color: AppColors.primary),
                    const SizedBox(height: 12),
                    Text(
                      _decodingPhoto
                          ? 'Đang kiểm tra ảnh…'
                          : _phase == 'uploading'
                              ? 'Đang tải ảnh lên…'
                              : _phase == 'submitting'
                                  ? 'Đang tạo yêu cầu phối đồ…'
                                  : _isWaiting
                                      ? 'Đang phối đồ cho bạn…'
                                      : 'Đang kiểm tra khả năng thử đồ…',
                      style: const TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.bold,
                        color: Color(0xFF2D302B),
                      ),
                    ),
                    const SizedBox(height: 4),
                    const Text(
                      'Vui lòng chờ trong giây lát',
                      style: TextStyle(fontSize: 11, color: Color(0xFF6D7066)),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildResultLoadError() {
    return Container(
      color: const Color(0xFFF8F9F4),
      padding: const EdgeInsets.all(20),
      child: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.broken_image_outlined, size: 42, color: Color(0xFF72756A)),
            const SizedBox(height: 8),
            const Text(
              'Chưa tải được ảnh kết quả.',
              style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Color(0xFF2D302B)),
            ),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: () {
                setState(() {
                  _resultLoadFailed = false;
                  _resultLoadAttempt++;
                });
              },
              icon: const Icon(Icons.refresh, size: 15),
              label: const Text('Thử lại'),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildEmptyUploadPlaceholder() {
    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 24),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Transform.rotate(
              angle: -0.08,
              child: Container(
                width: 84,
                height: 106,
                decoration: BoxDecoration(
                  color: const Color(0xFFFAFBF6),
                  borderRadius: BorderRadius.circular(4),
                  border: Border.all(color: const Color(0xFFD0D6C5)),
                ),
                child: const Stack(
                  alignment: Alignment.center,
                  children: [
                    Icon(Icons.person_outline, size: 50, color: Color(0xFF8F9B81)),
                    Positioned(
                      right: 6,
                      bottom: 6,
                      child: Icon(Icons.add_photo_alternate, size: 18, color: Color(0xFF8C4E36)),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 14),
            const Text(
              'Bắt đầu với ảnh của bạn',
              style: TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w700,
                color: Color(0xFF2D302B),
              ),
            ),
            const SizedBox(height: 4),
            const Text(
              'Chọn ảnh rõ một người, thấy phần cần thử đồ.',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 11, color: Color(0xFF6D7066)),
            ),
            const SizedBox(height: 14),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              alignment: WrapAlignment.center,
              children: [
                OutlinedButton.icon(
                  onPressed: (_isBlocked || _decodingPhoto)
                      ? null
                      : () => _pickImage(ImageSource.gallery),
                  icon: const Icon(Icons.upload, size: 16, color: Color(0xFF38382F)),
                  label: const Text(
                    'Chọn ảnh từ máy',
                    style: TextStyle(color: Color(0xFF38382F), fontWeight: FontWeight.w600),
                  ),
                  style: OutlinedButton.styleFrom(
                    side: const BorderSide(color: Color(0xFFCBD0BF)),
                    backgroundColor: Colors.white,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
                  ),
                ),
                OutlinedButton.icon(
                  onPressed: (_isBlocked || _decodingPhoto)
                      ? null
                      : () => _pickImage(ImageSource.camera),
                  icon: const Icon(Icons.photo_camera_outlined, size: 16, color: Color(0xFF38382F)),
                  label: const Text(
                    'Chụp ảnh',
                    style: TextStyle(color: Color(0xFF38382F), fontWeight: FontWeight.w600),
                  ),
                  style: OutlinedButton.styleFrom(
                    side: const BorderSide(color: Color(0xFFCBD0BF)),
                    backgroundColor: Colors.white,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            const Text(
              'JPG, PNG hoặc WebP · từ 256 px · tối đa 8 MB',
              style: TextStyle(fontSize: 10, color: Color(0xFF9A9C91)),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildSection01(String productImgUrl) {
    final title = widget.product['title']?.toString() ?? 'Sản phẩm thử đồ';
    final variantLabel = _getVariantLabel();
    final price = widget.selectedVariant?['price_vnd'] ?? widget.product['price_vnd'];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Row(
          children: [
            Text(
              '01',
              style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: Color(0xFF75766D)),
            ),
            SizedBox(width: 8),
            Text(
              'Món đồ đang thử',
              style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: Color(0xFF2D302B)),
            ),
          ],
        ),
        const SizedBox(height: 10),
        Container(
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: const Color(0xFFF9F9F5),
            borderRadius: BorderRadius.circular(4),
            border: Border.all(color: const Color(0xFFE8E7DF)),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Stack(
                children: [
                  Container(
                    width: 68,
                    height: 68,
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(4),
                      border: Border.all(color: const Color(0xFFE8E7DF)),
                    ),
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(4),
                      child: productImgUrl.isNotEmpty
                          ? Image.network(
                              productImgUrl,
                              fit: BoxFit.cover,
                              errorBuilder: (_, _, _) => const Icon(Icons.checkroom, color: Colors.grey),
                            )
                          : const Icon(Icons.checkroom, color: Colors.grey),
                    ),
                  ),
                  Positioned(
                    bottom: 2,
                    left: 2,
                    right: 2,
                    child: Container(
                      padding: const EdgeInsets.symmetric(vertical: 1),
                      decoration: BoxDecoration(
                        color: Colors.black.withValues(alpha: 0.65),
                        borderRadius: BorderRadius.circular(3),
                      ),
                      child: const Center(
                        child: Text(
                          'Đã chọn',
                          style: TextStyle(fontSize: 8, color: Colors.white, fontWeight: FontWeight.w600),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: Color(0xFF2D302B),
                      ),
                    ),
                    if (variantLabel.isNotEmpty) ...[
                      const SizedBox(height: 2),
                      Text(
                        variantLabel,
                        style: const TextStyle(fontSize: 11, color: Color(0xFF716E67)),
                      ),
                    ],
                    const SizedBox(height: 4),
                    Text(
                      _formatVnd(price),
                      style: const TextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.bold,
                        color: AppColors.primary,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        if (productImgUrl.isEmpty) ...[
          const SizedBox(height: 6),
          const Text(
            'Chưa có ảnh phù hợp với phân loại này.',
            style: TextStyle(fontSize: 11.5, color: Color(0xFFB91C1C)),
          ),
        ],
      ],
    );
  }

  Widget _buildSection02() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Row(
          children: [
            Text(
              '02',
              style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: Color(0xFF75766D)),
            ),
            SizedBox(width: 8),
            Text(
              'Một bức ảnh rõ nét',
              style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: Color(0xFF2D302B)),
            ),
          ],
        ),
        const SizedBox(height: 8),
        _buildTipItem('Chỉ có bạn trong khung hình'),
        _buildTipItem('Thấy rõ phần cơ thể cần thử đồ'),
        _buildTipItem('Đủ sáng, không bị che khuất'),
      ],
    );
  }

  Widget _buildTipItem(String text) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 5),
      child: Row(
        children: [
          const Icon(Icons.check, size: 14, color: Color(0xFF16A34A)),
          const SizedBox(width: 6),
          Text(
            text,
            style: const TextStyle(fontSize: 11.5, color: Color(0xFF6D7066)),
          ),
        ],
      ),
    );
  }

  Widget _buildQuotaCard({
    required bool isAuthenticated,
    required bool hasResult,
  }) {
    final noQuota = isAuthenticated && _capsReady && _noQuota;
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: noQuota ? const Color(0xFFFEF2F2) : const Color(0xFFF9F9F5),
        borderRadius: BorderRadius.circular(4),
        border: Border.all(
          color: noQuota ? const Color(0xFFFECACA) : const Color(0xFFE8E7DF),
        ),
      ),
      child: Column(
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text(
                'Lượt thử hôm nay',
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(0xFF2D302B)),
              ),
              if (isAuthenticated && _capsReady && _quotaRemaining != null)
                RichText(
                  text: TextSpan(
                    children: [
                      TextSpan(
                        text: '$_quotaRemaining',
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.bold,
                          color: noQuota ? const Color(0xFFB91C1C) : const Color(0xFF2D302B),
                        ),
                      ),
                      TextSpan(
                        text: ' / ${_quotaLimit ?? 0}',
                        style: const TextStyle(fontSize: 12, color: Color(0xFF75766D)),
                      ),
                    ],
                  ),
                )
              else
                const Icon(Icons.lock_outline, size: 17, color: Color(0xFF75766D)),
            ],
          ),
          const SizedBox(height: 4),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Text(
                  !isAuthenticated
                      ? 'Đăng nhập để xem lượt còn lại'
                      : (_capsReady && _resetAtStr != null
                          ? 'Làm mới lúc $_resetAtStr'
                          : 'Chưa có thông tin hạn mức'),
                  style: const TextStyle(fontSize: 10.5, color: Color(0xFF75766D)),
                ),
              ),
              if (hasResult)
                InkWell(
                  onTap: _isBlocked ? null : _deleteResult,
                  child: Row(
                    children: [
                      const Icon(Icons.delete_outline, size: 13, color: Color(0xFF757B6B)),
                      const SizedBox(width: 3),
                      Text(
                        _phase == 'deleting' ? 'Đang xóa…' : 'Xóa ảnh kết quả',
                        style: const TextStyle(fontSize: 10.5, color: Color(0xFF757B6B)),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildDemoPasswordSection() {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: _passwordError ? const Color(0xFFFEF2F2) : const Color(0xFFF9F9F5),
        borderRadius: BorderRadius.circular(4),
        border: Border.all(
          color: _passwordError ? const Color(0xFFEF4444) : const Color(0xFFE8E7DF),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Row(
            children: [
              Icon(Icons.lock_outline, size: 14, color: Color(0xFF545B4A)),
              SizedBox(width: 6),
              Text(
                'Mật khẩu dùng thử',
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(0xFF545B4A)),
              ),
            ],
          ),
          const SizedBox(height: 2),
          const Text(
            'Nhập lại mỗi lần tạo ảnh.',
            style: TextStyle(fontSize: 10.5, color: Color(0xFF777E6C)),
          ),
          const SizedBox(height: 8),
          TextField(
            controller: _demoPasswordCtrl,
            enabled: !_isBlocked,
            obscureText: true,
            onSubmitted: (_) => _createTryOn(),
            decoration: InputDecoration(
              isDense: true,
              hintText: 'Nhập mật khẩu dùng thử...',
              hintStyle: const TextStyle(fontSize: 12, color: Color(0xFF9CA3AF)),
              contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(4),
                borderSide: BorderSide(
                  color: _passwordError ? const Color(0xFFEF4444) : const Color(0xFFCBD0C1),
                ),
              ),
              focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(4),
                borderSide: BorderSide(
                  color: _passwordError ? const Color(0xFFEF4444) : AppColors.primary,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildConsentCheckbox() {
    return InkWell(
      onTap: _isBlocked ? null : () => setState(() => _consent = !_consent),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 20,
            height: 20,
            child: Checkbox(
              value: _consent,
              activeColor: AppColors.primary,
              onChanged: _isBlocked ? null : (val) => setState(() => _consent = val ?? false),
              materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              'Tôi đồng ý gửi ảnh tới $_providerLabel để tạo ảnh thử đồ. Ảnh trên sàn được lưu tối đa $_retentionHours giờ.',
              style: const TextStyle(fontSize: 11, color: Color(0xFF38382F), height: 1.35),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildFooter({
    required bool isAuthenticated,
    required bool hasResult,
  }) {
    final busySubmitting = _phase == 'uploading' || _phase == 'submitting';
    return SafeArea(
      top: false,
      child: Container(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 16),
        child: Column(
          children: [
            if (_uploadedImageBytes != null || !hasResult)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    const Icon(Icons.lock_outline, size: 13, color: Color(0xFF818676)),
                    const SizedBox(width: 6),
                    Text(
                      _uploadedImageBytes != null
                          ? 'Ảnh chỉ được gửi khi bạn bấm tạo.'
                          : 'Chọn ảnh để xem trước.',
                      style: const TextStyle(fontSize: 10.5, color: Color(0xFF818676)),
                    ),
                  ],
                ),
              ),
            if (_isWaiting)
              SizedBox(
                width: double.infinity,
                child: OutlinedButton.icon(
                  onPressed: _checking ? null : _refreshJobState,
                  icon: const Icon(Icons.refresh, size: 16),
                  label: Text(
                    _checking ? 'Đang kiểm tra…' : 'Kiểm tra kết quả',
                    style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                  ),
                ),
              )
            else if (!isAuthenticated)
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  onPressed: () {
                    Navigator.pop(context);
                    Navigator.pushNamed(context, '/login');
                  },
                  icon: const Icon(Icons.arrow_forward, size: 16),
                  label: const Text(
                    'Đăng nhập để thử',
                    style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold),
                  ),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AppColors.primary,
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
                    padding: const EdgeInsets.symmetric(vertical: 13),
                  ),
                ),
              )
            else if (hasResult && widget.onAddToCart != null)
              Row(
                children: [
                  if (_uploadedImageBytes != null) ...[
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: _canGenerate ? _createTryOn : null,
                        icon: const Icon(Icons.refresh, size: 16),
                        label: const Text('Tạo ảnh khác · 1 lượt', style: TextStyle(fontSize: 12)),
                        style: OutlinedButton.styleFrom(
                          foregroundColor: const Color(0xFF38382F),
                          side: const BorderSide(color: Color(0xFFCBD0BF)),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
                          padding: const EdgeInsets.symmetric(vertical: 12),
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                  ],
                  Expanded(
                    child: ElevatedButton.icon(
                      onPressed: widget.canAddToCart
                          ? () {
                              Navigator.pop(context);
                              widget.onAddToCart?.call();
                            }
                          : null,
                      icon: const Icon(Icons.shopping_bag_outlined, size: 16),
                      label: const Text(
                        'Thêm vào giỏ',
                        style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold),
                      ),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: AppColors.primary,
                        foregroundColor: Colors.white,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
                        padding: const EdgeInsets.symmetric(vertical: 12),
                      ),
                    ),
                  ),
                ],
              )
            else
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  onPressed: _canGenerate ? _createTryOn : null,
                  icon: busySubmitting
                      ? const SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                        )
                      : const Icon(Icons.check, size: 16),
                  label: const Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Text(
                        'Tạo ảnh thử đồ',
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold),
                      ),
                      SizedBox(width: 6),
                      Text(
                        '· 1 lượt',
                        style: TextStyle(fontSize: 11, fontWeight: FontWeight.normal),
                      ),
                    ],
                  ),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AppColors.primary,
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
                    padding: const EdgeInsets.symmetric(vertical: 13),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
