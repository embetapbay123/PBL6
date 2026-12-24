import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import '../../core/app_theme.dart';
import '../../core/chat_media_utils.dart';
import '../../main.dart';
import '../store/store_model.dart';
import '../store/store_page.dart';
import '../store/store_provider.dart';
import '../store/widgets/storefront_sections_view.dart';

const int kStorefrontBannerMaxBytes = 2 * 1024 * 1024; // 2 MB matching Web

String _stableEncode(Object? value) {
  Object? normalize(Object? v) {
    if (v is Map) {
      final sortedKeys = v.keys.map((k) => k.toString()).toList()..sort();
      return {for (final k in sortedKeys) k: normalize(v[k])};
    }
    if (v is List) return v.map(normalize).toList();
    return v;
  }

  return jsonEncode(normalize(value));
}

class _PendingStorefrontIntent {
  const _PendingStorefrontIntent({
    required this.kind,
    required this.version,
    required this.content,
  });

  final String kind; // 'save' | 'publish'
  final int version;
  final StorefrontContent content;
}

/// Seller Storefront CMS matching Web's `frontend/src/features/seller/StorefrontPage.tsx`.
class StorefrontCmsPage extends ConsumerStatefulWidget {
  const StorefrontCmsPage({super.key});

  @override
  ConsumerState<StorefrontCmsPage> createState() => _StorefrontCmsPageState();
}

class _StorefrontCmsPageState extends ConsumerState<StorefrontCmsPage> {
  OwnStorefrontDraft? _saved;
  StorefrontContent _content = const StorefrontContent();
  bool _loading = true;
  bool _busy = false;
  bool _isForbidden = false;
  String? _error;
  String? _notice;

  _PendingStorefrontIntent? _pending;
  bool _canReplay = false;

  // Preview state
  PublicStorefrontData? _preview;
  Uint8List? _bannerBytes;
  String? _loadedBannerAssetId;

  // Banner upload state
  bool _uploadingBanner = false;
  double _uploadProgress = 0;
  ({Uint8List bytes, String key, String sha256, String? assetId})?
      _failedBannerUpload;

  // Auxiliary data for pickers & vouchers
  final Map<String, String> _productTitleCache = {};
  List<Map<String, dynamic>> _storeVouchers = [];
  bool _loadingVouchers = false;

  // Controlled text inputs synced with _content
  final TextEditingController _bannerTitleCtrl = TextEditingController();
  final TextEditingController _bannerSubtitleCtrl = TextEditingController();
  final TextEditingController _campaignTitleCtrl = TextEditingController();

  bool get _isDirty =>
      _saved != null &&
      _stableEncode(_content.toJson()) !=
          _stableEncode(_saved!.content.toJson());

  bool get _blocked => _busy || _uploadingBanner || _pending != null;

  @override
  void initState() {
    super.initState();
    _loadInitial();
  }

  @override
  void dispose() {
    _bannerTitleCtrl.dispose();
    _bannerSubtitleCtrl.dispose();
    _campaignTitleCtrl.dispose();
    super.dispose();
  }

  void _syncControllersFromContent() {
    final bTitle = _content.banner?.title ?? '';
    if (_bannerTitleCtrl.text != bTitle) _bannerTitleCtrl.text = bTitle;
    final bSub = _content.banner?.subtitle ?? '';
    if (_bannerSubtitleCtrl.text != bSub) _bannerSubtitleCtrl.text = bSub;
    final cTitle = _content.campaign?.title ?? '';
    if (_campaignTitleCtrl.text != cTitle) _campaignTitleCtrl.text = cTitle;
  }

  Future<void> _loadInitial() async {
    setState(() {
      _loading = true;
      _error = null;
      _isForbidden = false;
    });
    final client = ref.read(apiProvider);
    if (!client.isAuthenticated) {
      setState(() {
        _loading = false;
        _isForbidden = true;
        _error = 'Vui lòng đăng nhập tài khoản chủ gian hàng để chỉnh sửa.';
      });
      return;
    }

    try {
      final res = await client.getOwnStorefront();
      if (!mounted) return;
      final draft = OwnStorefrontDraft.fromJson(res);
      _acceptDraft(draft);
      setState(() => _loading = false);
      unawaited(_hydrateMetadata());
    } catch (e) {
      if (!mounted) return;
      final msg = errorMessage(e);
      setState(() {
        _loading = false;
        _isForbidden = msg.toLowerCase().contains('chủ gian hàng') ||
            msg.contains('403') ||
            msg.toUpperCase().contains('FORBIDDEN') ||
            msg.contains('OWNER_REQUIRED');
        _error = msg;
      });
    }
  }

  void _acceptDraft(OwnStorefrontDraft draft) {
    setState(() {
      _saved = draft;
      _content = draft.content;
      _preview = null;
      _pending = null;
      _canReplay = false;
      _error = null;
      _syncControllersFromContent();
    });
    unawaited(_ensureBannerBytes());
  }

  Future<void> _hydrateMetadata() async {
    final client = ref.read(apiProvider);
    final ids = <String>{
      for (final g in _content.groups) ...g.productIds,
      if (_content.banner?.productId != null &&
          _content.banner!.productId!.isNotEmpty)
        _content.banner!.productId!,
    };
    if (ids.isNotEmpty) {
      try {
        final res = await client.getProducts(
          ids: ids.join(','),
          page: 1,
          size: ids.length,
        );
        final items = res['items'] as List? ?? [];
        if (mounted) {
          setState(() {
            for (final raw in items) {
              if (raw is Map && raw['id'] != null) {
                _productTitleCache[raw['id'].toString()] =
                    raw['title']?.toString() ?? 'Sản phẩm';
              }
            }
          });
        }
      } catch (_) {}
    }

    if (_content.campaign != null) {
      await _loadStoreVouchers();
    }
  }

  Future<void> _loadStoreVouchers() async {
    if (_loadingVouchers) return;
    setState(() => _loadingVouchers = true);
    try {
      final res = await ref.read(apiProvider).listOwnStoreVouchers(size: 100);
      final items = (res['items'] as List? ?? [])
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
      if (!mounted) return;
      setState(() {
        _storeVouchers = items;
        _loadingVouchers = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loadingVouchers = false);
    }
  }

  Future<void> _ensureBannerBytes() async {
    final assetId = _content.banner?.assetId;
    if (assetId == null || assetId.isEmpty) {
      if (mounted) {
        setState(() {
          _bannerBytes = null;
          _loadedBannerAssetId = null;
        });
      }
      return;
    }
    if (_loadedBannerAssetId == assetId && _bannerBytes != null) return;
    try {
      final bytes =
          await ref.read(apiProvider).readOwnStorefrontBannerBytes(assetId);
      if (!mounted) return;
      setState(() {
        _bannerBytes = bytes;
        _loadedBannerAssetId = assetId;
      });
    } catch (_) {}
  }

  void _updateContent(StorefrontContent next) {
    setState(() {
      _content = next;
      _notice = null;
      _preview = null;
    });
  }

  Future<void> _readSaved({bool skipConfirm = false}) async {
    if (!skipConfirm && _isDirty) {
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Đọc lại bản đã lưu?'),
          content: const Text('Thay nội dung đang sửa bằng bản đã lưu?'),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Hủy'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Đồng ý'),
            ),
          ],
        ),
      );
      if (ok != true || !mounted) return;
    }

    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = await ref.read(apiProvider).getOwnStorefront();
      if (!mounted) return;
      final value = OwnStorefrontDraft.fromJson(res);
      if (_pending != null) {
        final matches = _pending!.kind == 'save'
            ? _stableEncode(value.content.toJson()) ==
                _stableEncode(_pending!.content.toJson())
            : value.publishedVersion == _pending!.version + 1 &&
                _stableEncode(value.content.toJson()) ==
                    _stableEncode(_pending!.content.toJson());
        if (value.version == _pending!.version + 1 && matches) {
          _acceptDraft(value);
          setState(() {
            _notice = _pending?.kind == 'save'
                ? 'Bản nháp đã được lưu.'
                : 'Trang gian hàng đã được xuất bản.';
          });
        } else if (value.version == _pending!.version) {
          setState(() {
            _canReplay = true;
            _notice = 'Chưa thấy thay đổi. Bạn có thể thử lại cùng nội dung.';
          });
        } else {
          setState(() {
            _canReplay = false;
            _error =
                'Bản đã lưu vừa thay đổi. Nội dung bạn đang sửa vẫn được giữ; đọc lại để thay bằng bản đã lưu.';
          });
        }
      } else {
        _acceptDraft(value);
        setState(() => _notice = 'Đã đọc lại bản đã lưu.');
        unawaited(_hydrateMetadata());
      }
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = errorMessage(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _executeCommand(String kind, {bool replay = false}) async {
    if (_busy || _uploadingBanner) return;
    if (!replay && _pending != null) return;

    if (!replay && kind == 'save') {
      final problem = validateStorefrontContent(_content);
      if (problem != null) {
        setState(() => _error = problem);
        return;
      }
    }

    final intent = replay
        ? _pending!
        : _PendingStorefrontIntent(
            kind: kind,
            version: _saved?.version ?? 0,
            content: StorefrontContent.fromJson(_content.toJson()),
          );

    setState(() {
      _busy = true;
      _error = null;
      _notice = null;
      _canReplay = false;
    });

    final client = ref.read(apiProvider);
    try {
      final res = intent.kind == 'save'
          ? await client.updateOwnStorefront(
              expectedVersion: intent.version,
              content: intent.content.toJson(),
            )
          : await client.publishOwnStorefront(expectedVersion: intent.version);
      if (!mounted) return;
      final value = OwnStorefrontDraft.fromJson(res);
      _acceptDraft(value);
      setState(() {
        _notice = intent.kind == 'save'
            ? 'Đã lưu nháp. Trang công khai giữ bản đã xuất bản.'
            : 'Đã xuất bản trang gian hàng.';
      });
      if (_saved != null) {
        ref.invalidate(publicStorefrontProvider(_saved!.storeId));
      }
    } catch (e) {
      if (!mounted) return;
      final msg = errorMessage(e);
      setState(() {
        _error = msg;
        if (msg.contains('409') ||
            msg.contains('VERSION_CONFLICT') ||
            msg.contains('500') ||
            msg.contains('kết nối')) {
          _pending = intent;
          _notice = 'Chưa xác nhận thay đổi. Đọc lại trước khi tiếp tục.';
        }
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _pickAndUploadBanner({bool retryLast = false}) async {
    if (_uploadingBanner || _blocked) return;

    ({Uint8List bytes, String key, String sha256, String? assetId})? job;
    if (retryLast && _failedBannerUpload != null) {
      job = _failedBannerUpload;
    } else {
      final picker = ImagePicker();
      final XFile? file;
      try {
        file = await picker.pickImage(source: ImageSource.gallery);
      } catch (_) {
        return;
      }
      if (file == null || !mounted) return;
      final kind = inferChatMediaKind(file.name);
      if (kind != 'IMAGE') {
        setState(() => _error = 'Chọn ảnh JPG, PNG hoặc WebP tĩnh, tối đa 2 MB.');
        return;
      }
      final bytes = await file.readAsBytes();
      if (bytes.isEmpty || bytes.length > kStorefrontBannerMaxBytes) {
        setState(() => _error = 'Chọn ảnh JPG, PNG hoặc WebP tĩnh, tối đa 2 MB.');
        return;
      }
      job = (
        bytes: bytes,
        key: generateUuidV4(),
        sha256: computeSha256Hex(bytes),
        assetId: null,
      );
    }

    if (job == null) return;
    var activeJob = job;

    setState(() {
      _uploadingBanner = true;
      _uploadProgress = 0.05;
      _error = null;
      _failedBannerUpload = activeJob;
    });

    final client = ref.read(apiProvider);
    try {
      String? assetId = activeJob.assetId;
      if (assetId == null) {
        final created = await client.createStorefrontBanner(
          clientUploadId: activeJob.key,
          sizeBytes: activeJob.bytes.length,
          sha256: activeJob.sha256,
        );
        assetId = created['id']?.toString();
        if (assetId == null || assetId.isEmpty) {
          throw Exception('Không nhận được mã banner từ máy chủ.');
        }
        activeJob = (
          bytes: activeJob.bytes,
          key: activeJob.key,
          sha256: activeJob.sha256,
          assetId: assetId,
        );
        _failedBannerUpload = activeJob;
      }

      final uploaded = await client.uploadStorefrontBannerContent(
        assetId,
        activeJob.bytes,
        onProgress: (sent, total) {
          if (!mounted || total <= 0) return;
          setState(() => _uploadProgress = (sent / total).clamp(0.1, 0.99));
        },
      );
      if (!mounted) return;
      if ((uploaded['status'] ?? '').toString().toUpperCase() != 'READY') {
        throw Exception('Banner chưa sẵn sàng. Thử tải lại tệp này.');
      }

      final nextBanner = _content.banner != null
          ? _content.banner!.copyWith(assetId: assetId)
          : StorefrontBanner(
              assetId: assetId,
              title: 'Khám phá bộ sưu tập của gian hàng',
              linkType: 'ALL_PRODUCTS',
            );

      setState(() {
        _bannerBytes = activeJob.bytes;
        _loadedBannerAssetId = assetId;
        _failedBannerUpload = null;
        _uploadingBanner = false;
        _content = _content.copyWith(banner: nextBanner);
        _syncControllersFromContent();
        _notice = 'Banner đã sẵn sàng. Lưu nháp để giữ thay đổi.';
        _preview = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _uploadingBanner = false;
        _error = errorMessage(e);
      });
    }
  }

  Future<void> _showPreview() async {
    if (_blocked || _isDirty) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = await ref.read(apiProvider).previewOwnStorefront();
      if (!mounted) return;
      setState(() {
        _preview = PublicStorefrontData.fromJson(res);
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = errorMessage(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        surfaceTintColor: Colors.transparent,
        title: const Text(
          'Trang gian hàng (CMS)',
          style: TextStyle(
            fontSize: 17,
            fontWeight: FontWeight.w700,
            color: Color(0xFF0F172A),
          ),
        ),
        actions: [
          if (_saved != null)
            TextButton(
              onPressed: () {
                Navigator.push(
                  context,
                  MaterialPageRoute(
                    builder: (_) => StorePage(shopId: _saved!.storeId),
                  ),
                );
              },
              child: const Text(
                'Trang công khai',
                style: TextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w700,
                  color: AppColors.primary,
                ),
              ),
            ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _isForbidden && _saved == null
              ? _buildForbiddenState()
              : _saved == null
                  ? _buildLoadErrorState()
                  : _buildEditorBody(),
    );
  }

  Widget _buildForbiddenState() {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Container(
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: const Color(0xFFE2E8F0)),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.lock_outline_rounded,
                  size: 44, color: AppColors.primary),
              const SizedBox(height: 12),
              Text(
                _error ?? 'Chỉ chủ gian hàng được sửa trang gian hàng.',
                textAlign: TextAlign.center,
                style: const TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w600,
                  color: Color(0xFF0F172A),
                ),
              ),
              const SizedBox(height: 16),
              FilledButton(
                onPressed: () =>
                    Navigator.pushNamed(context, '/customer/store-application'),
                style: FilledButton.styleFrom(backgroundColor: AppColors.primary),
                child: const Text('Xem hồ sơ mở Store'),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildLoadErrorState() {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(_error ?? 'Không tải được cấu hình gian hàng.',
                textAlign: TextAlign.center),
            const SizedBox(height: 12),
            FilledButton(onPressed: _loadInitial, child: const Text('Thử lại')),
          ],
        ),
      ),
    );
  }

  Widget _buildEditorBody() {
    final saved = _saved!;
    final pubText = saved.publishedAt != null
        ? () {
            final dt = DateTime.tryParse(saved.publishedAt!)?.toLocal();
            return dt != null
                ? 'Xuất bản lúc ${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')} ${dt.day.toString().padLeft(2, '0')}/${dt.month.toString().padLeft(2, '0')}/${dt.year}'
                : 'Đã xuất bản';
          }()
        : 'Chưa xuất bản';

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        // 1. Header status & Draft / Publish Controls
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: const Color(0xFFE2E8F0)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          '$pubText${_isDirty ? ' · Có thay đổi chưa lưu' : ''}',
                          style: TextStyle(
                            fontSize: 12.5,
                            fontWeight:
                                _isDirty ? FontWeight.w700 : FontWeight.w500,
                            color: _isDirty
                                ? const Color(0xFFB45309)
                                : const Color(0xFF475569),
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          'Phiên bản nháp: v${saved.version}',
                          style: const TextStyle(
                              fontSize: 11.5, color: Color(0xFF94A3B8)),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: _blocked ? null : () => _readSaved(),
                      child: const Text('Đọc lại',
                          style: TextStyle(fontSize: 12.5)),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton(
                      onPressed: (_blocked || !_isDirty)
                          ? null
                          : () => _executeCommand('save'),
                      child: const Text('Lưu nháp',
                          style: TextStyle(fontSize: 12.5)),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: FilledButton(
                      onPressed: (_blocked || _isDirty || saved.version == 0)
                          ? null
                          : () => _executeCommand('publish'),
                      style: FilledButton.styleFrom(
                        backgroundColor: AppColors.primary,
                      ),
                      child: const Text('Xuất bản',
                          style: TextStyle(
                              fontSize: 12.5, fontWeight: FontWeight.w700)),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),

        if (_error != null) ...[
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xFFFEF2F2),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: const Color(0xFFFECACA)),
            ),
            child: Text(
              _error!,
              style: const TextStyle(fontSize: 12.5, color: Color(0xFFB91C1C)),
            ),
          ),
        ],

        if (_notice != null) ...[
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: _pending != null
                  ? const Color(0xFFFFFBEB)
                  : const Color(0xFFECFDF5),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(
                color: _pending != null
                    ? const Color(0xFFFDE68A)
                    : const Color(0xFFA7F3D0),
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  _notice!,
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w600,
                    color: _pending != null
                        ? const Color(0xFF92400E)
                        : const Color(0xFF047857),
                  ),
                ),
                if (_pending != null) ...[
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: [
                      FilledButton.tonal(
                        onPressed:
                            _busy ? null : () => _readSaved(skipConfirm: true),
                        child: const Text('Đọc trạng thái'),
                      ),
                      if (_canReplay)
                        OutlinedButton(
                          onPressed: _busy
                              ? null
                              : () => _executeCommand(_pending!.kind,
                                  replay: true),
                          child: const Text('Thử lại cùng nội dung'),
                        ),
                      TextButton(
                        onPressed:
                            _busy ? null : () => _readSaved(skipConfirm: true),
                        child: const Text('Dùng bản đã lưu'),
                      ),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ],

        const SizedBox(height: 12),

        // 2. Visibility Switch
        Material(
          color: Colors.white,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
            side: const BorderSide(color: Color(0xFFE2E8F0)),
          ),
          clipBehavior: Clip.antiAlias,
          child: SwitchListTile(
            value: _content.enabled,
            activeThumbColor: AppColors.primary,
            onChanged: _blocked
                ? null
                : (val) => _updateContent(_content.copyWith(enabled: val)),
            title: const Text(
              'Hiển thị nội dung trên trang gian hàng',
              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
            ),
            subtitle: const Text(
              'Bật để khách xem banner, ưu đãi và nhóm sản phẩm khi bạn xuất bản.',
              style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
            ),
          ),
        ),
        const SizedBox(height: 12),

        // 3. Banner Card
        _buildBannerEditorCard(),
        const SizedBox(height: 12),

        // 4. Scheduled Campaign Card
        _buildCampaignEditorCard(),
        const SizedBox(height: 12),

        // 5. Product Groups Card (max 4)
        _buildGroupsEditorCard(),
        const SizedBox(height: 14),

        // 6. Preview Saved Draft Button & Render
        Row(
          children: [
            Expanded(
              child: OutlinedButton.icon(
                onPressed: (_blocked || _isDirty) ? null : _showPreview,
                icon: const Icon(Icons.visibility_outlined, size: 18),
                label: const Text('Xem trước bản đã lưu'),
              ),
            ),
          ],
        ),
        if (_preview != null) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.symmetric(vertical: 14),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: const Color(0xFFCBD5E1)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Padding(
                  padding: EdgeInsets.fromLTRB(16, 0, 16, 10),
                  child: Text(
                    'Xem trước trang gian hàng',
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w800,
                      color: Color(0xFF0F172A),
                    ),
                  ),
                ),
                if (!_preview!.content.enabled)
                  const Padding(
                    padding: EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                    child: Text('Nội dung đang tắt.',
                        style: TextStyle(color: Color(0xFF64748B))),
                  )
                else if (!_preview!.hasVisibleContent)
                  const Padding(
                    padding: EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                    child: Text(
                      'Chưa có nội dung đang hiển thị. Kiểm tra banner, lịch ưu đãi và nhóm sản phẩm.',
                      style: TextStyle(color: Color(0xFF64748B)),
                    ),
                  )
                else
                  StorefrontSectionsView(
                    data: _preview!,
                    previewBannerBytes: _bannerBytes,
                    preview: true,
                  ),
              ],
            ),
          ),
        ],
        const SizedBox(height: 28),
      ],
    );
  }

  Widget _buildBannerEditorCard() {
    final banner = _content.banner;
    return Material(
      color: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: const BorderSide(color: Color(0xFFE2E8F0)),
      ),
      clipBehavior: Clip.antiAlias,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
          Row(
            children: [
              const Icon(Icons.panorama_outlined,
                  size: 18, color: AppColors.primary),
              const SizedBox(width: 6),
              const Expanded(
                child: Text(
                  'Banner trang gian hàng',
                  style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700),
                ),
              ),
              if (banner != null)
                TextButton(
                  onPressed: _blocked
                      ? null
                      : () {
                          _updateContent(_content.copyWith(clearBanner: true));
                          setState(() {
                            _bannerBytes = null;
                            _loadedBannerAssetId = null;
                            _bannerTitleCtrl.clear();
                            _bannerSubtitleCtrl.clear();
                          });
                        },
                  child: const Text('Bỏ banner',
                      style: TextStyle(color: Color(0xFFDC2626), fontSize: 12)),
                ),
            ],
          ),
          const Text(
            'JPG, PNG hoặc WebP tĩnh, tối đa 2 MB. Ảnh ngang giúp bố cục gọn hơn.',
            style: TextStyle(fontSize: 11.5, color: Color(0xFF64748B)),
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            children: [
              OutlinedButton.icon(
                onPressed: _blocked ? null : () => _pickAndUploadBanner(),
                icon: const Icon(Icons.upload_rounded, size: 17),
                label: Text(banner == null ? 'Chọn ảnh banner' : 'Đổi ảnh banner'),
              ),
              if (!_uploadingBanner && _failedBannerUpload != null)
                OutlinedButton(
                  onPressed:
                      _blocked ? null : () => _pickAndUploadBanner(retryLast: true),
                  child: const Text('Tải lại banner'),
                ),
            ],
          ),
          if (_uploadingBanner) ...[
            const SizedBox(height: 8),
            LinearProgressIndicator(value: _uploadProgress),
            const SizedBox(height: 4),
            Text(
              'Đang tải banner: ${(_uploadProgress * 100).round()}%',
              style: const TextStyle(fontSize: 11.5, color: Color(0xFF64748B)),
            ),
          ],
          if (banner != null) ...[
            const SizedBox(height: 10),
            if (_bannerBytes != null)
              ClipRRect(
                borderRadius: BorderRadius.circular(10),
                child: AspectRatio(
                  aspectRatio: 16 / 6,
                  child: Image.memory(_bannerBytes!, fit: BoxFit.cover),
                ),
              ),
            const SizedBox(height: 10),
            TextField(
              controller: _bannerTitleCtrl,
              enabled: !_blocked,
              maxLength: 90,
              decoration: const InputDecoration(
                labelText: 'Tiêu đề banner',
                border: OutlineInputBorder(),
                isDense: true,
              ),
              onChanged: (val) => _updateContent(
                _content.copyWith(banner: banner.copyWith(title: val)),
              ),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _bannerSubtitleCtrl,
              enabled: !_blocked,
              maxLength: 160,
              decoration: const InputDecoration(
                labelText: 'Mô tả ngắn',
                border: OutlineInputBorder(),
                isDense: true,
              ),
              onChanged: (val) => _updateContent(
                _content.copyWith(
                  banner: banner.copyWith(
                    subtitle: val,
                    clearSubtitle: val.isEmpty,
                  ),
                ),
              ),
            ),
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
              initialValue: banner.linkType,
              decoration: const InputDecoration(
                labelText: 'Đích khi bấm banner',
                border: OutlineInputBorder(),
                isDense: true,
              ),
              items: const [
                DropdownMenuItem(
                  value: 'ALL_PRODUCTS',
                  child: Text('Danh sách sản phẩm của gian hàng',
                      style: TextStyle(fontSize: 13)),
                ),
                DropdownMenuItem(
                  value: 'PRODUCT',
                  child: Text('Một sản phẩm', style: TextStyle(fontSize: 13)),
                ),
              ],
              onChanged: _blocked
                  ? null
                  : (val) {
                      if (val == null) return;
                      _updateContent(
                        _content.copyWith(
                          banner: banner.copyWith(
                            linkType: val,
                            clearProductId: val != 'PRODUCT',
                          ),
                        ),
                      );
                    },
            ),
            if (banner.linkType == 'PRODUCT') ...[
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: Text(
                      banner.productId != null && banner.productId!.isNotEmpty
                          ? (_productTitleCache[banner.productId!] ??
                              banner.productId!)
                          : 'Chưa chọn sản phẩm đích',
                      style: const TextStyle(fontSize: 12.5),
                    ),
                  ),
                  OutlinedButton(
                    onPressed: _blocked ? null : () => _openProductPicker(null),
                    child: const Text('Chọn sản phẩm đích'),
                  ),
                ],
              ),
            ],
          ],
        ],
        ),
      ),
    );
  }

  Widget _buildCampaignEditorCard() {
    final campaign = _content.campaign;
    final activeVouchers = _storeVouchers
        .where((v) => (v['status'] ?? '').toString().toUpperCase() == 'ACTIVE')
        .toList();

    return Material(
      color: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: const BorderSide(color: Color(0xFFE2E8F0)),
      ),
      clipBehavior: Clip.antiAlias,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
          CheckboxListTile(
            contentPadding: EdgeInsets.zero,
            value: campaign != null,
            activeColor: AppColors.primary,
            controlAffinity: ListTileControlAffinity.leading,
            title: const Text(
              'Ưu đãi theo lịch (Thêm ưu đãi)',
              style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700),
            ),
            onChanged: _blocked
                ? null
                : (checked) {
                    if (checked == true) {
                      final now = DateTime.now().toUtc();
                      _updateContent(
                        _content.copyWith(
                          campaign: StorefrontCampaign(
                            title: 'Ưu đãi dành cho bạn',
                            voucherId: '',
                            startsAt: now.toIso8601String(),
                            endsAt: now
                                .add(const Duration(days: 1))
                                .toIso8601String(),
                          ),
                        ),
                      );
                      _campaignTitleCtrl.text = 'Ưu đãi dành cho bạn';
                      _loadStoreVouchers();
                    } else {
                      _updateContent(_content.copyWith(clearCampaign: true));
                      _campaignTitleCtrl.clear();
                    }
                  },
          ),
          if (campaign != null) ...[
            const SizedBox(height: 8),
            TextField(
              controller: _campaignTitleCtrl,
              enabled: !_blocked,
              maxLength: 90,
              decoration: const InputDecoration(
                labelText: 'Tên chương trình',
                border: OutlineInputBorder(),
                isDense: true,
              ),
              onChanged: (val) => _updateContent(
                _content.copyWith(campaign: campaign.copyWith(title: val)),
              ),
            ),
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
              initialValue: activeVouchers
                      .any((v) => v['id']?.toString() == campaign.voucherId)
                  ? campaign.voucherId
                  : null,
              decoration: InputDecoration(
                labelText: 'Mã ưu đãi của gian hàng',
                hintText: _loadingVouchers
                    ? 'Đang tải danh sách mã...'
                    : 'Chọn mã đang hoạt động',
                border: const OutlineInputBorder(),
                isDense: true,
              ),
              items: activeVouchers
                  .map((v) => DropdownMenuItem<String>(
                        value: v['id']?.toString() ?? '',
                        child: Text(
                          '${v['code'] ?? 'VOUCHER'} (${v['discount_type'] == 'PERCENT' ? '${v['discount_value']}%' : '${v['discount_value']} đ'})',
                          style: const TextStyle(fontSize: 13),
                        ),
                      ))
                  .toList(),
              onChanged: _blocked
                  ? null
                  : (val) {
                      if (val == null || val.isEmpty) return;
                      final match = activeVouchers.firstWhere(
                        (v) => v['id']?.toString() == val,
                        orElse: () => const {},
                      );
                      _updateContent(
                        _content.copyWith(
                          campaign: campaign.copyWith(
                            voucherId: val,
                            startsAt: match['starts_at']?.toString() ??
                                campaign.startsAt,
                            endsAt:
                                match['ends_at']?.toString() ?? campaign.endsAt,
                          ),
                        ),
                      );
                    },
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: _buildDateTimeButton(
                    label: 'Bắt đầu',
                    iso: campaign.startsAt,
                    onPick: (pickedIso) => _updateContent(
                      _content.copyWith(
                        campaign: campaign.copyWith(startsAt: pickedIso),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: _buildDateTimeButton(
                    label: 'Kết thúc',
                    iso: campaign.endsAt,
                    onPick: (pickedIso) => _updateContent(
                      _content.copyWith(
                        campaign: campaign.copyWith(endsAt: pickedIso),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ],
        ],
        ),
      ),
    );
  }

  Widget _buildDateTimeButton({
    required String label,
    required String iso,
    required ValueChanged<String> onPick,
  }) {
    final dt = DateTime.tryParse(iso)?.toLocal() ?? DateTime.now();
    final formatted =
        '${dt.day.toString().padLeft(2, '0')}/${dt.month.toString().padLeft(2, '0')} ${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')}';

    return OutlinedButton(
      onPressed: _blocked
          ? null
          : () async {
              final date = await showDatePicker(
                context: context,
                initialDate: dt,
                firstDate: DateTime(2024),
                lastDate: DateTime(2032),
              );
              if (date == null || !mounted) return;
              final time = await showTimePicker(
                context: context,
                initialTime: TimeOfDay.fromDateTime(dt),
              );
              if (!mounted) return;
              final combined = DateTime(
                date.year,
                date.month,
                date.day,
                time?.hour ?? dt.hour,
                time?.minute ?? dt.minute,
              );
              onPick(combined.toUtc().toIso8601String());
            },
      style: OutlinedButton.styleFrom(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
        alignment: Alignment.centerLeft,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label,
              style: const TextStyle(fontSize: 10.5, color: Color(0xFF64748B))),
          const SizedBox(height: 2),
          Text(
            formatted,
            style: const TextStyle(
              fontSize: 12.5,
              fontWeight: FontWeight.w700,
              color: Color(0xFF0F172A),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildGroupsEditorCard() {
    final groups = _content.groups;

    void replaceGroup(int index, StorefrontGroup next) {
      final list = List<StorefrontGroup>.from(groups);
      list[index] = next;
      _updateContent(_content.copyWith(groups: list));
    }

    void moveGroup(int index, int delta) {
      final target = index + delta;
      if (target < 0 || target >= groups.length) return;
      final list = List<StorefrontGroup>.from(groups);
      final tmp = list[index];
      list[index] = list[target];
      list[target] = tmp;
      _updateContent(_content.copyWith(groups: list));
    }

    return Material(
      color: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: const BorderSide(color: Color(0xFFE2E8F0)),
      ),
      clipBehavior: Clip.antiAlias,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
          Row(
            children: [
              const Icon(Icons.view_list_outlined,
                  size: 18, color: AppColors.primary),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  'Nhóm sản phẩm (${groups.length}/4)',
                  style: const TextStyle(
                      fontSize: 14.5, fontWeight: FontWeight.w700),
                ),
              ),
              OutlinedButton.icon(
                onPressed: (_blocked || groups.length >= 4)
                    ? null
                    : () {
                        final list = List<StorefrontGroup>.from(groups)
                          ..add(
                            StorefrontGroup(
                              id: generateUuidV4(),
                              kind: 'CURATED',
                              title: 'Gian hàng gợi ý',
                              productIds: const [],
                            ),
                          );
                        _updateContent(_content.copyWith(groups: list));
                      },
                icon: const Icon(Icons.add, size: 16),
                label: const Text('Thêm nhóm', style: TextStyle(fontSize: 12)),
              ),
            ],
          ),
          const SizedBox(height: 8),
          if (groups.isEmpty)
            const Text(
              'Chưa có nhóm sản phẩm tùy chỉnh. Tối đa 4 nhóm, 12 sản phẩm mỗi nhóm.',
              style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
            )
          else
            for (var i = 0; i < groups.length; i++) ...[
              _buildSingleGroupEditor(
                index: i,
                total: groups.length,
                group: groups[i],
                onMoveUp: () => moveGroup(i, -1),
                onMoveDown: () => moveGroup(i, 1),
                onRemove: () {
                  final list = List<StorefrontGroup>.from(groups)..removeAt(i);
                  _updateContent(_content.copyWith(groups: list));
                },
                onChanged: (next) => replaceGroup(i, next),
              ),
            ],
        ],
        ),
      ),
    );
  }

  Widget _buildSingleGroupEditor({
    required int index,
    required int total,
    required StorefrontGroup group,
    required VoidCallback onMoveUp,
    required VoidCallback onMoveDown,
    required VoidCallback onRemove,
    required ValueChanged<StorefrontGroup> onChanged,
  }) {
    return Container(
      margin: const EdgeInsets.only(top: 10),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: const Color(0xFFF8FAFC),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Text(
                'Nhóm ${index + 1}',
                style: const TextStyle(
                    fontSize: 13, fontWeight: FontWeight.w800),
              ),
              const Spacer(),
              IconButton(
                onPressed: (_blocked || index == 0) ? null : onMoveUp,
                icon: const Icon(Icons.arrow_upward_rounded, size: 17),
                visualDensity: VisualDensity.compact,
                tooltip: 'Lên',
              ),
              IconButton(
                onPressed: (_blocked || index == total - 1) ? null : onMoveDown,
                icon: const Icon(Icons.arrow_downward_rounded, size: 17),
                visualDensity: VisualDensity.compact,
                tooltip: 'Xuống',
              ),
              TextButton(
                onPressed: _blocked ? null : onRemove,
                child: const Text('Bỏ nhóm',
                    style: TextStyle(fontSize: 12, color: Color(0xFFDC2626))),
              ),
            ],
          ),
          const SizedBox(height: 6),
          TextFormField(
            key: ValueKey('group-title-${group.id}-${group.kind}'),
            initialValue: group.title,
            enabled: !_blocked && group.kind == 'CURATED',
            maxLength: 60,
            decoration: const InputDecoration(
              labelText: 'Tên nhóm',
              border: OutlineInputBorder(),
              isDense: true,
            ),
            onChanged: (val) => onChanged(group.copyWith(title: val)),
          ),
          const SizedBox(height: 8),
          DropdownButtonFormField<String>(
            initialValue: group.kind,
            decoration: const InputDecoration(
              labelText: 'Nguồn sản phẩm',
              border: OutlineInputBorder(),
              isDense: true,
            ),
            items: const [
              DropdownMenuItem(
                value: 'CURATED',
                child: Text('Gian hàng chọn tay', style: TextStyle(fontSize: 13)),
              ),
              DropdownMenuItem(
                value: 'NEW',
                child: Text('Mới lên kệ', style: TextStyle(fontSize: 13)),
              ),
              DropdownMenuItem(
                value: 'BEST_SELLING',
                child: Text('Bán chạy 30 ngày', style: TextStyle(fontSize: 13)),
              ),
            ],
            onChanged: _blocked
                ? null
                : (val) {
                    if (val == null || val == group.kind) return;
                    onChanged(
                      group.copyWith(
                        kind: val,
                        productIds: const [],
                        title: val == 'NEW'
                            ? 'Mới lên kệ'
                            : (val == 'BEST_SELLING'
                                ? 'Bán chạy 30 ngày'
                                : 'Gian hàng gợi ý'),
                      ),
                    );
                  },
          ),
          const SizedBox(height: 8),
          if (group.kind == 'CURATED') ...[
            for (var pi = 0; pi < group.productIds.length; pi++) ...[
              Container(
                margin: const EdgeInsets.only(bottom: 4),
                padding:
                    const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: const Color(0xFFE2E8F0)),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        _productTitleCache[group.productIds[pi]] ??
                            group.productIds[pi],
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 12),
                      ),
                    ),
                    IconButton(
                      onPressed: (_blocked || pi == 0)
                          ? null
                          : () {
                              final ids = List<String>.from(group.productIds);
                              final tmp = ids[pi];
                              ids[pi] = ids[pi - 1];
                              ids[pi - 1] = tmp;
                              onChanged(group.copyWith(productIds: ids));
                            },
                      icon: const Icon(Icons.arrow_upward, size: 15),
                      visualDensity: VisualDensity.compact,
                    ),
                    IconButton(
                      onPressed:
                          (_blocked || pi == group.productIds.length - 1)
                              ? null
                              : () {
                                  final ids =
                                      List<String>.from(group.productIds);
                                  final tmp = ids[pi];
                                  ids[pi] = ids[pi + 1];
                                  ids[pi + 1] = tmp;
                                  onChanged(group.copyWith(productIds: ids));
                                },
                      icon: const Icon(Icons.arrow_downward, size: 15),
                      visualDensity: VisualDensity.compact,
                    ),
                    IconButton(
                      onPressed: _blocked
                          ? null
                          : () {
                              final ids = List<String>.from(group.productIds)
                                ..removeAt(pi);
                              onChanged(group.copyWith(productIds: ids));
                            },
                      icon: const Icon(Icons.close,
                          size: 15, color: Color(0xFFDC2626)),
                      visualDensity: VisualDensity.compact,
                    ),
                  ],
                ),
              ),
            ],
            OutlinedButton.icon(
              onPressed: _blocked ? null : () => _openProductPicker(group.id),
              icon: const Icon(Icons.add_box_outlined, size: 16),
              label: Text('Chọn sản phẩm (${group.productIds.length}/12)'),
            ),
          ] else
            Text(
              group.kind == 'NEW'
                  ? 'Chỉ hiện sản phẩm có ngày xuất bản được ghi nhận.'
                  : 'Theo số lượng đơn hoàn tất trong 30 ngày, trừ hàng trả đã nhận.',
              style: const TextStyle(fontSize: 11.5, color: Color(0xFF64748B)),
            ),
        ],
      ),
    );
  }

  void _openProductPicker(String? targetGroupId) {
    final searchCtrl = TextEditingController();
    var loading = true;
    String? pickerErr;
    var items = <Map<String, dynamic>>[];

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheetState) {
          Future<void> load([String? q]) async {
            setSheetState(() {
              loading = true;
              pickerErr = null;
            });
            try {
              final res = await ref
                  .read(apiProvider)
                  .listOwnStoreProducts(page: 1, size: 30, q: q);
              final list = (res['items'] as List? ?? [])
                  .whereType<Map>()
                  .map((e) => Map<String, dynamic>.from(e))
                  .toList();
              for (final p in list) {
                if (p['id'] != null) {
                  _productTitleCache[p['id'].toString()] =
                      p['title']?.toString() ?? 'Sản phẩm';
                }
              }
              if (!ctx.mounted) return;
              setSheetState(() {
                items = list;
                loading = false;
              });
            } catch (e) {
              if (!ctx.mounted) return;
              setSheetState(() {
                loading = false;
                pickerErr = errorMessage(e);
              });
            }
          }

          if (loading && items.isEmpty && pickerErr == null) {
            Future.microtask(() => load());
          }

          final currentGroup = targetGroupId == null
              ? null
              : _content.groups.cast<StorefrontGroup?>().firstWhere(
                    (g) => g?.id == targetGroupId,
                    orElse: () => null,
                  );

          return DraggableScrollableSheet(
            initialChildSize: 0.78,
            maxChildSize: 0.92,
            minChildSize: 0.5,
            expand: false,
            builder: (_, scrollCtrl) => Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 20),
              child: Column(
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          targetGroupId == null
                              ? 'Chọn đích banner'
                              : 'Chọn sản phẩm cho nhóm',
                          style: const TextStyle(
                              fontSize: 16, fontWeight: FontWeight.w800),
                        ),
                      ),
                      TextButton(
                        onPressed: () => Navigator.pop(ctx),
                        child: const Text('Xong'),
                      ),
                    ],
                  ),
                  TextField(
                    controller: searchCtrl,
                    decoration: InputDecoration(
                      hintText: 'Tìm sản phẩm trong gian hàng...',
                      prefixIcon: const Icon(Icons.search),
                      border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(10)),
                      isDense: true,
                    ),
                    onSubmitted: (q) => load(q.trim()),
                  ),
                  const SizedBox(height: 10),
                  Expanded(
                    child: loading
                        ? const Center(child: CircularProgressIndicator())
                        : pickerErr != null
                            ? Center(child: Text(pickerErr!))
                            : items.isEmpty
                                ? const Center(
                                    child: Text('Không tìm thấy sản phẩm.'))
                                : ListView.builder(
                                    controller: scrollCtrl,
                                    itemCount: items.length,
                                    itemBuilder: (_, idx) {
                                      final p = items[idx];
                                      final pid = p['id']?.toString() ?? '';
                                      final title =
                                          p['title']?.toString() ?? 'Sản phẩm';
                                      final isPublic = p['status'] == 'ACTIVE' &&
                                          p['moderation_status'] == 'VISIBLE';
                                      final chosen = targetGroupId == null
                                          ? _content.banner?.productId == pid
                                          : (currentGroup?.productIds
                                                  .contains(pid) ??
                                              false);

                                      return ListTile(
                                        title: Text(title,
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style:
                                                const TextStyle(fontSize: 13.5)),
                                        subtitle: Text(
                                          isPublic
                                              ? (chosen
                                                  ? 'Đã chọn'
                                                  : 'Đang hiển thị công khai')
                                              : 'Chưa công khai',
                                          style: TextStyle(
                                            fontSize: 11.5,
                                            color: chosen
                                                ? const Color(0xFF059669)
                                                : const Color(0xFF64748B),
                                          ),
                                        ),
                                        trailing: Icon(
                                          chosen
                                              ? Icons.check_circle
                                              : Icons.add_circle_outline,
                                          color: chosen
                                              ? const Color(0xFF059669)
                                              : (isPublic
                                                  ? AppColors.primary
                                                  : Colors.grey),
                                        ),
                                        enabled: isPublic &&
                                            (chosen ||
                                                targetGroupId == null ||
                                                (currentGroup
                                                        ?.productIds.length ??
                                                    0) <
                                                    12),
                                        onTap: () {
                                          if (targetGroupId == null &&
                                              _content.banner != null) {
                                            _updateContent(
                                              _content.copyWith(
                                                banner: _content.banner!
                                                    .copyWith(productId: pid),
                                              ),
                                            );
                                            Navigator.pop(ctx);
                                          } else if (currentGroup != null) {
                                            final nextIds = List<String>.from(
                                                currentGroup.productIds);
                                            if (chosen) {
                                              nextIds.remove(pid);
                                            } else {
                                              nextIds.add(pid);
                                            }
                                            final nextGroups = _content.groups
                                                .map((g) => g.id ==
                                                        currentGroup.id
                                                    ? g.copyWith(
                                                        productIds: nextIds)
                                                    : g)
                                                .toList();
                                            _updateContent(_content.copyWith(
                                                groups: nextGroups));
                                            setSheetState(() {});
                                          }
                                        },
                                      );
                                    },
                                  ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}
