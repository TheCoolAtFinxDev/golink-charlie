import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:golink_app/services/api_service.dart';
import 'package:golink_app/utils/app_dialog.dart';

class VerificationScreen extends StatefulWidget {
  final Map<String, dynamic> scoreData;
  const VerificationScreen({super.key, required this.scoreData});

  @override
  State<VerificationScreen> createState() => _VerificationScreenState();
}

class _VerificationScreenState extends State<VerificationScreen> {
  final _fullNameCtrl = TextEditingController();
  final _dobCtrl      = TextEditingController();
  final _idNumCtrl    = TextEditingController();

  String? _frontBase64;
  String? _backBase64;
  bool _submitting = false;

  @override
  void dispose() {
    _fullNameCtrl.dispose();
    _dobCtrl.dispose();
    _idNumCtrl.dispose();
    super.dispose();
  }

  Future<void> _pickImage(bool isFront) async {
    final picker = ImagePicker();
    final file = await picker.pickImage(source: ImageSource.gallery, imageQuality: 70, maxWidth: 1024);
    if (file == null) return;
    final bytes = await file.readAsBytes();
    final b64 = 'data:image/jpeg;base64,${base64Encode(bytes)}';
    setState(() { isFront ? _frontBase64 = b64 : _backBase64 = b64; });
  }

  Future<void> _submit() async {
    if (_fullNameCtrl.text.trim().isEmpty || _dobCtrl.text.trim().isEmpty || _idNumCtrl.text.trim().isEmpty) {
      AppDialog.warning(context, title: 'Missing Fields', message: 'Please fill in all required fields.'); return;
    }
    if (_frontBase64 == null) {
      AppDialog.warning(context, title: 'ID Required', message: 'Please upload the front of your national ID.'); return;
    }

    setState(() => _submitting = true);
    try {
      await ApiService.applyForVerification(
        fullName: _fullNameCtrl.text.trim(),
        dateOfBirth: _dobCtrl.text.trim(),
        nationalIdNumber: _idNumCtrl.text.trim(),
        idFrontBase64: _frontBase64,
        idBackBase64: _backBase64,
      );
      if (mounted) {
        Navigator.pop(context, true);
        AppDialog.success(context, title: 'Application Submitted!', message: 'We will review your ID and notify you within 48 hours.');
      }
    } catch (e) {
      if (mounted) AppDialog.error(context, title: 'Submission Failed', message: e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final score     = (widget.scoreData['score'] as num).toDouble();
    final threshold = (widget.scoreData['threshold'] as num).toDouble();

    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(title: const Text('Apply for Verification')),
      body: ListView(padding: const EdgeInsets.all(20), children: [

        // Score banner
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: Colors.blue.withOpacity(0.1),
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: Colors.blue.withOpacity(0.3)),
          ),
          child: Row(children: [
            const Icon(Icons.verified, color: Colors.blue, size: 28),
            const SizedBox(width: 14),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Verification Unlocked', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: Colors.blue)),
              Text('Your activity score of ${score.toStringAsFixed(0)} pts has unlocked verification.', style: const TextStyle(color: Colors.black54, fontSize: 12)),
            ])),
          ]),
        ),
        const SizedBox(height: 24),

        const Text('Personal Information', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
        const SizedBox(height: 4),
        const Text('Must match your national ID exactly', style: TextStyle(color: Colors.black38, fontSize: 12)),
        const SizedBox(height: 14),

        _field(_fullNameCtrl, 'Full Name', Icons.person_outline),
        const SizedBox(height: 12),
        _field(_dobCtrl, 'Date of Birth (YYYY-MM-DD)', Icons.cake_outlined, hint: '1990-01-15'),
        const SizedBox(height: 12),
        _field(_idNumCtrl, 'National ID Number', Icons.badge_outlined),
        const SizedBox(height: 24),

        const Text('Upload ID Photos', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
        const SizedBox(height: 4),
        const Text('Clear photos of your national ID card', style: TextStyle(color: Colors.black38, fontSize: 12)),
        const SizedBox(height: 14),

        Row(children: [
          Expanded(child: _photoCard('Front of ID *', _frontBase64 != null, () => _pickImage(true), cs)),
          const SizedBox(width: 12),
          Expanded(child: _photoCard('Back of ID', _backBase64 != null, () => _pickImage(false), cs)),
        ]),
        const SizedBox(height: 12),
        const Text('Your ID is used for identity verification only and is stored securely.', style: TextStyle(color: Colors.black26, fontSize: 11), textAlign: TextAlign.center),
        const SizedBox(height: 28),

        SizedBox(
          width: double.infinity,
          child: ElevatedButton(
            onPressed: _submitting ? null : _submit,
            style: ElevatedButton.styleFrom(
              backgroundColor: Colors.blue,
              foregroundColor: Colors.white,
              padding: const EdgeInsets.symmetric(vertical: 16),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            ),
            child: _submitting
                ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                : const Text('Submit for Review', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
          ),
        ),
      ]),
    );
  }

  Widget _field(TextEditingController ctrl, String label, IconData icon, {String? hint}) => TextField(
    controller: ctrl,
    decoration: InputDecoration(
      labelText: label,
      hintText: hint,
      prefixIcon: Icon(icon, size: 20),
      filled: true,
      fillColor: Theme.of(context).colorScheme.surface.withOpacity(0.5),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: Colors.black12)),
      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: Colors.blue)),
    ),
  );

  Widget _photoCard(String label, bool uploaded, VoidCallback onTap, ColorScheme cs) => GestureDetector(
    onTap: onTap,
    child: Container(
      height: 110,
      decoration: BoxDecoration(
        color: uploaded ? Colors.green.withOpacity(0.1) : cs.surface.withOpacity(0.4),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: uploaded ? Colors.green.withOpacity(0.5) : Colors.black12, width: 1.5),
      ),
      child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
        Icon(uploaded ? Icons.check_circle_outline : Icons.add_photo_alternate_outlined,
            color: uploaded ? Colors.green : Colors.black38, size: 32),
        const SizedBox(height: 8),
        Text(label, style: TextStyle(color: uploaded ? Colors.green : Colors.black38, fontSize: 12, fontWeight: FontWeight.w600), textAlign: TextAlign.center),
        if (uploaded) const Text('Uploaded ✓', style: TextStyle(color: Colors.green, fontSize: 10)),
      ]),
    ),
  );
}
