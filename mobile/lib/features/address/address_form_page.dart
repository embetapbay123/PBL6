import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../main.dart';

class AddressFormPage extends ConsumerStatefulWidget {
  const AddressFormPage({super.key, this.initialAddress});
  final Map<String, dynamic>? initialAddress;

  @override
  ConsumerState<AddressFormPage> createState() => _AddressFormPageState();
}

class _AddressFormPageState extends ConsumerState<AddressFormPage> {
  final _formKey = GlobalKey<FormState>();

  late final TextEditingController _recipientController;
  late final TextEditingController _phoneController;
  late final TextEditingController _provinceController;
  late final TextEditingController _districtController;
  late final TextEditingController _wardController;
  late final TextEditingController _streetController;
  bool _isDefault = false;

  bool _busy = false;
  String? _errorMessage;
  List<Map<String, dynamic>> _vnProvinces = const [];
  bool _showProvinceSuggestions = false;
  bool _showWardSuggestions = false;

  bool get _isEditMode =>
      widget.initialAddress != null && widget.initialAddress!['id'] != null;

  static String _normalizeVn(String input) {
    const src =
        'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ';
    const dst =
        'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd';
    var s = input.trim().toLowerCase();
    final buf = StringBuffer();
    for (int i = 0; i < s.length; i++) {
      final ch = s[i];
      final idx = src.indexOf(ch);
      buf.write(idx >= 0 ? dst[idx] : ch);
    }
    return buf.toString();
  }

  Future<void> _loadAddressSuggestions() async {
    try {
      final raw = await rootBundle
          .loadString('assets/vietnam-address-suggestions.json');
      final decoded = jsonDecode(raw);
      if (decoded is Map && decoded['provinces'] is List && mounted) {
        final list = (decoded['provinces'] as List)
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
        setState(() => _vnProvinces = list);
      }
    } catch (_) {
      // Safe fallback when asset bundle is absent in isolated widget tests.
    }
  }

  List<String> _matchingProvinces() {
    if (_vnProvinces.isEmpty) return const [];
    final q = _normalizeVn(_provinceController.text);
    return _vnProvinces
        .map((p) => p['name']?.toString() ?? '')
        .where((name) => name.isNotEmpty && (q.isEmpty || _normalizeVn(name).contains(q)))
        .take(6)
        .toList();
  }

  List<String> _matchingWards() {
    if (_vnProvinces.isEmpty) return const [];
    final cityNorm = _normalizeVn(_provinceController.text);
    final wardQuery = _normalizeVn(_wardController.text);

    List<String> wardsForProvince = [];
    if (cityNorm.isNotEmpty) {
      for (final p in _vnProvinces) {
        final nameNorm = _normalizeVn(p['name']?.toString() ?? '');
        if (nameNorm == cityNorm || nameNorm.contains(cityNorm)) {
          wardsForProvince = ((p['wards'] as List?) ?? [])
              .map((w) => w.toString())
              .toList();
          break;
        }
      }
    }
    final pool = wardsForProvince.isNotEmpty
        ? wardsForProvince
        : _vnProvinces
            .expand((p) => ((p['wards'] as List?) ?? []).map((w) => w.toString()))
            .toList();

    return pool
        .where((w) => wardQuery.isEmpty || _normalizeVn(w).contains(wardQuery))
        .take(6)
        .toList();
  }

  @override
  void initState() {
    super.initState();
    final addr = widget.initialAddress;
    _recipientController = TextEditingController(
      text: addr?['recipient_name']?.toString() ?? '',
    );
    _phoneController = TextEditingController(
      text: addr?['phone']?.toString() ?? '',
    );
    _provinceController = TextEditingController(
      text: addr?['city']?.toString() ?? 'Đà Nẵng',
    );
    _districtController = TextEditingController(
      text: addr?['district']?.toString() ?? 'Hải Châu',
    );
    _wardController = TextEditingController(
      text: addr?['ward']?.toString() ?? 'Thạch Thang',
    );
    _streetController = TextEditingController(
      text: addr?['line1']?.toString() ?? '',
    );
    _isDefault = addr?['is_default'] == true;
    _loadAddressSuggestions();
  }

  @override
  void dispose() {
    _recipientController.dispose();
    _phoneController.dispose();
    _provinceController.dispose();
    _districtController.dispose();
    _wardController.dispose();
    _streetController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _errorMessage = null;
    });

    final payload = {
      'recipient_name': _recipientController.text.trim(),
      'phone': _phoneController.text.trim(),
      'city': _provinceController.text.trim(),
      'district': _districtController.text.trim(),
      'ward': _wardController.text.trim(),
      'line1': _streetController.text.trim(),
      'is_default': _isDefault,
    };

    try {
      final client = ref.read(apiProvider);
      if (_isEditMode) {
        final id = widget.initialAddress!['id'].toString();
        await client.updateAddress(id, payload);
      } else {
        await client.createAddress(payload);
      }

      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              _isEditMode
                  ? 'Cập nhật địa chỉ thành công!'
                  : 'Thêm địa chỉ mới thành công!',
            ),
            backgroundColor: const Color(0xFF4B5563),
          ),
        );
        Navigator.pop(context, true);
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _errorMessage = errorMessage(e);
        });
      }
    } finally {
      if (mounted) {
        setState(() {
          _busy = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(_isEditMode ? 'Chỉnh sửa địa chỉ' : 'Thêm địa chỉ mới'),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(24.0),
        child: Form(
          key: _formKey,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              TextFormField(
                controller: _recipientController,
                decoration: const InputDecoration(
                  labelText: 'Tên người nhận *',
                  prefixIcon: Icon(Icons.person_outline),
                  border: OutlineInputBorder(),
                ),
                validator: (value) {
                  if (value == null || value.trim().isEmpty) {
                    return 'Vui lòng nhập tên người nhận.';
                  }
                  return null;
                },
              ),
              const SizedBox(height: 16),
              TextFormField(
                controller: _phoneController,
                keyboardType: TextInputType.phone,
                inputFormatters: [
                  FilteringTextInputFormatter.digitsOnly,
                  LengthLimitingTextInputFormatter(10),
                ],
                autovalidateMode: AutovalidateMode.disabled,
                decoration: const InputDecoration(
                  labelText: 'Số điện thoại *',
                  prefixIcon: Icon(Icons.phone_outlined),
                  border: OutlineInputBorder(),
                ),
                validator: (value) {
                  final text = value?.trim() ?? '';
                  if (text.isEmpty) {
                    return 'Vui lòng nhập số điện thoại.';
                  }
                  final phoneRegex = RegExp(r'^[0-9]{10}$');
                  if (!phoneRegex.hasMatch(text)) {
                    return 'Vui lòng nhập số điện thoại đúng định dạng';
                  }
                  return null;
                },
              ),
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: TextFormField(
                      controller: _provinceController,
                      onChanged: (_) => setState(() => _showProvinceSuggestions = true),
                      onTap: () => setState(() => _showProvinceSuggestions = true),
                      decoration: InputDecoration(
                        labelText: 'Tỉnh/Thành phố *',
                        border: const OutlineInputBorder(),
                        suffixIcon: _vnProvinces.isEmpty
                            ? null
                            : IconButton(
                                icon: Icon(
                                  _showProvinceSuggestions
                                      ? Icons.expand_less
                                      : Icons.expand_more,
                                  size: 20,
                                ),
                                onPressed: () => setState(
                                  () => _showProvinceSuggestions = !_showProvinceSuggestions,
                                ),
                              ),
                      ),
                      validator: (value) =>
                          (value == null || value.trim().isEmpty)
                          ? 'Bắt buộc'
                          : null,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: TextFormField(
                      controller: _districtController,
                      decoration: const InputDecoration(
                        labelText: 'Quận/Huyện *',
                        border: OutlineInputBorder(),
                      ),
                      validator: (value) =>
                          (value == null || value.trim().isEmpty)
                          ? 'Bắt buộc'
                          : null,
                    ),
                  ),
                ],
              ),
              if (_showProvinceSuggestions && _matchingProvinces().isNotEmpty) ...[
                const SizedBox(height: 8),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: _matchingProvinces().map((city) {
                    return ActionChip(
                      label: Text(city, style: const TextStyle(fontSize: 12)),
                      onPressed: () {
                        setState(() {
                          _provinceController.text = city;
                          _showProvinceSuggestions = false;
                        });
                      },
                    );
                  }).toList(),
                ),
              ],
              const SizedBox(height: 16),
              TextFormField(
                controller: _wardController,
                onChanged: (_) => setState(() => _showWardSuggestions = true),
                onTap: () => setState(() => _showWardSuggestions = true),
                decoration: InputDecoration(
                  labelText: 'Phường/Xã *',
                  border: const OutlineInputBorder(),
                  suffixIcon: _vnProvinces.isEmpty
                      ? null
                      : IconButton(
                          icon: Icon(
                            _showWardSuggestions
                                ? Icons.expand_less
                                : Icons.expand_more,
                            size: 20,
                          ),
                          onPressed: () => setState(
                            () => _showWardSuggestions = !_showWardSuggestions,
                          ),
                        ),
                ),
                validator: (value) => (value == null || value.trim().isEmpty)
                    ? 'Vui lòng nhập phường/xã.'
                    : null,
              ),
              if (_showWardSuggestions && _matchingWards().isNotEmpty) ...[
                const SizedBox(height: 8),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: _matchingWards().map((ward) {
                    return ActionChip(
                      label: Text(ward, style: const TextStyle(fontSize: 12)),
                      onPressed: () {
                        setState(() {
                          _wardController.text = ward;
                          _showWardSuggestions = false;
                        });
                      },
                    );
                  }).toList(),
                ),
              ],
              const SizedBox(height: 16),
              TextFormField(
                controller: _streetController,
                decoration: const InputDecoration(
                  labelText: 'Địa chỉ cụ thể (Số nhà, đường) *',
                  prefixIcon: Icon(Icons.home_outlined),
                  border: OutlineInputBorder(),
                  hintText: 'Ví dụ: 123 Lê Duẩn',
                ),
                validator: (value) {
                  if (value == null || value.trim().isEmpty) {
                    return 'Vui lòng nhập địa chỉ cụ thể.';
                  }
                  return null;
                },
              ),
              const SizedBox(height: 16),
              CheckboxListTile(
                value: _isDefault,
                onChanged: (val) {
                  setState(() {
                    _isDefault = val ?? false;
                  });
                },
                title: const Text('Đặt làm địa chỉ giao hàng mặc định'),
                controlAffinity: ListTileControlAffinity.leading,
                contentPadding: EdgeInsets.zero,
              ),
              const SizedBox(height: 20),
              if (_errorMessage != null) ...[
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: Colors.red.shade50,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: Colors.red.shade200),
                  ),
                  child: Text(
                    _errorMessage!,
                    style: TextStyle(color: Colors.red.shade900),
                  ),
                ),
                const SizedBox(height: 16),
              ],
              FilledButton(
                onPressed: _busy ? null : _submit,
                style: FilledButton.styleFrom(
                  padding: const EdgeInsets.symmetric(vertical: 14),
                ),
                child: _busy
                    ? const SizedBox(
                        height: 20,
                        width: 20,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      )
                    : Text(
                        _isEditMode ? 'Lưu cập nhật' : 'Tạo địa chỉ',
                        style: const TextStyle(fontSize: 16),
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
