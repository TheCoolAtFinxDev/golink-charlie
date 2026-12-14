import 'dart:async';
import 'package:flutter/material.dart';
import 'package:golink_app/services/api_service.dart';
import 'package:golink_app/utils/app_dialog.dart';
import 'package:golink_app/utils/dob_picker.dart';
import 'package:golink_app/screens/verification_screen.dart';

enum _Mode { none, deposit, withdraw }

class _PayMethod {
  final String id; // rail sent to the API
  final String label;
  final String subtitle;
  final IconData icon;
  final Color color;
  const _PayMethod(this.id, this.label, this.subtitle, this.icon, this.color);
}

// Rails supported by Golink Transact. Deposits: USSD push to the phone.
// Withdrawals: paid out to the wallet (EcoCash payouts are routed via C-Pay by the backend).
const _methods = [
  _PayMethod('MPESA',   'M-Pesa',  'Vodacom M-Pesa Lesotho', Icons.phone_android,          Color(0xFF4CAF50)),
  _PayMethod('ECOCASH', 'EcoCash', 'Econet EcoCash wallet',  Icons.account_balance_wallet, Color(0xFFE53935)),
  _PayMethod('CPAY',    'C-Pay',   'C-Pay wallet',           Icons.credit_card,            Color(0xFF1E88E5)),
];

const _pollEvery = Duration(seconds: 4);
const _maxPolls = 30; // ~2 minutes; after that the server keeps reconciling on its own

class TransactScreen extends StatefulWidget {
  const TransactScreen({super.key});

  @override
  State<TransactScreen> createState() => _TransactScreenState();
}

class _TransactScreenState extends State<TransactScreen> {
  _Mode _mode = _Mode.none;
  _PayMethod? _selectedMethod;

  final _amountCtrl = TextEditingController();
  final _phoneCtrl  = TextEditingController();

  bool _loading = false;

  // Async payment tracking
  String? _requestId;      // client idempotency key for the current attempt
  String? _payStatus;      // PROCESSING | FAILED | TIMEOUT
  String? _payError;
  Timer? _pollTimer;

  @override
  void dispose() {
    _amountCtrl.dispose();
    _phoneCtrl.dispose();
    _pollTimer?.cancel();
    super.dispose();
  }

  void _resetPayment() {
    _pollTimer?.cancel();
    _requestId = null;
    _payStatus = null;
    _payError = null;
  }

  String _err(Object e) => e.toString().replaceFirst('Exception: ', '');

  double? _validAmount() {
    final amount = double.tryParse(_amountCtrl.text.trim());
    if (amount == null || amount <= 0 || (amount * 100).roundToDouble() != amount * 100) {
      AppDialog.warning(context, title: 'Invalid Amount', message: 'Enter an amount greater than 0 with at most 2 decimals.');
      return null;
    }
    return amount;
  }

  bool _validPhone() {
    final digits = _phoneCtrl.text.replaceAll(RegExp(r'\D'), '');
    final ok = digits.length == 8 || (digits.length == 11 && digits.startsWith('266'));
    if (!ok) {
      AppDialog.warning(context, title: 'Phone Number', message: 'Enter your 8-digit Lesotho mobile number.');
    }
    return ok;
  }

  // ─── Deposit ──────────────────────────────────────────────────────────────

  Future<void> _submitDeposit() async {
    final amount = _validAmount();
    if (amount == null || !_validPhone()) return;

    setState(() { _loading = true; _payStatus = null; _payError = null; _requestId ??= ApiService.newRequestId(); });
    try {
      final res = await ApiService.deposit(amount, phone: _phoneCtrl.text.trim(), rail: _selectedMethod!.id, requestId: _requestId);
      _handlePayment(res, amount, deposit: true);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _loading = false);
      if (e.code == 'DOB_REQUIRED') {
        await _askDateOfBirthThenRetry();
      } else {
        _resetPayment();
        AppDialog.error(context, title: 'Deposit Failed', message: e.message);
      }
    } catch (e) {
      // Network error: keep the same requestId so a retry cannot create a second payment.
      if (mounted) {
        setState(() => _loading = false);
        AppDialog.error(context, title: 'Deposit Failed', message: _err(e));
      }
    }
  }

  Future<void> _askDateOfBirthThenRetry() async {
    final ok = await AppDialog.confirm(
      context,
      title: 'Date of Birth Required',
      message: 'GoLink is for adults (18+). Add your date of birth to continue.',
      confirmLabel: 'Add date of birth',
    );
    if (!ok || !mounted) return;
    final dob = await pickDateOfBirth(context);
    if (dob == null || !mounted) return;
    try {
      await ApiService.setDateOfBirth(dob);
      if (mounted) await _submitDeposit();
    } catch (e) {
      if (mounted) AppDialog.error(context, title: 'Could not save', message: _err(e));
    }
  }

  // ─── Withdraw ─────────────────────────────────────────────────────────────

  Future<void> _submitWithdraw() async {
    final amount = _validAmount();
    if (amount == null || !_validPhone()) return;
    final confirmed = await AppDialog.confirm(
      context,
      title: 'Confirm Withdrawal',
      message: 'Send M ${amount.toStringAsFixed(2)} to ${_selectedMethod!.label} ${_phoneCtrl.text.trim()}?',
      confirmLabel: 'Withdraw',
    );
    if (!confirmed || !mounted) return;

    setState(() { _loading = true; _payStatus = null; _payError = null; _requestId ??= ApiService.newRequestId(); });
    try {
      final res = await ApiService.withdraw(amount, phone: _phoneCtrl.text.trim(), rail: _selectedMethod!.id, requestId: _requestId);
      _handlePayment(res, amount, deposit: false);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _loading = false);
      _resetPayment();
      if (e.statusCode == 403) {
        final go = await AppDialog.confirm(
          context,
          title: 'Verify Your Identity',
          message: 'Withdrawals need an approved ID check. It only takes a few minutes.',
          confirmLabel: 'Verify now',
        );
        if (go && mounted) {
          Navigator.push(context, MaterialPageRoute(builder: (_) => const VerificationScreen()));
        }
      } else {
        AppDialog.error(context, title: 'Withdrawal Failed', message: e.message);
      }
    } catch (e) {
      if (mounted) {
        setState(() => _loading = false);
        AppDialog.error(context, title: 'Withdrawal Failed', message: _err(e));
      }
    }
  }

  // ─── Shared payment status handling ───────────────────────────────────────

  void _handlePayment(Map<String, dynamic> p, double amount, {required bool deposit}) {
    if (!mounted) return;
    final status = p['status'] as String?;
    if (status == 'SUCCEEDED') {
      _done(amount, deposit: deposit);
    } else if (status == 'FAILED' || status == 'CANCELLED') {
      setState(() { _loading = false; _payStatus = 'FAILED'; _payError = p['failureReason'] as String?; _requestId = null; });
    } else {
      setState(() { _loading = false; _payStatus = 'PROCESSING'; });
      _startPolling(p['id'] as String, amount, deposit: deposit);
    }
  }

  void _startPolling(String paymentId, double amount, {required bool deposit}) {
    _pollTimer?.cancel();
    int attempts = 0;
    _pollTimer = Timer.periodic(_pollEvery, (timer) async {
      if (++attempts > _maxPolls) {
        timer.cancel();
        if (mounted) setState(() => _payStatus = 'TIMEOUT');
        return;
      }
      try {
        final p = await ApiService.getPayment(paymentId);
        final status = p['status'] as String?;
        if (status == 'SUCCEEDED') {
          timer.cancel();
          _done(amount, deposit: deposit);
        } else if (status == 'FAILED' || status == 'CANCELLED') {
          timer.cancel();
          if (mounted) setState(() { _payStatus = 'FAILED'; _payError = p['failureReason'] as String?; _requestId = null; });
        }
      } catch (_) {/* keep polling */}
    });
  }

  void _done(double amount, {required bool deposit}) {
    if (!mounted) return;
    _resetPayment();
    Navigator.pop(context, true);
    AppDialog.success(
      context,
      title: deposit ? 'Deposit Received!' : 'Withdrawal Sent!',
      message: deposit ? 'M ${amount.toStringAsFixed(2)} added to your wallet.' : 'M ${amount.toStringAsFixed(2)} sent to your wallet.',
    );
  }

  // ─── Build ────────────────────────────────────────────────────────────────

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(
        title: Text(_mode == _Mode.deposit ? 'Deposit'
                  : _mode == _Mode.withdraw ? 'Withdraw'
                  : 'Transact'),
        leading: IconButton(
          icon: Icon(_mode == _Mode.none ? Icons.close : Icons.arrow_back),
          onPressed: () {
            if (_mode == _Mode.none) {
              Navigator.pop(context);
            } else if (_selectedMethod != null) {
              setState(() { _selectedMethod = null; _amountCtrl.clear(); _resetPayment(); });
            } else {
              setState(() { _mode = _Mode.none; _amountCtrl.clear(); _phoneCtrl.clear(); _resetPayment(); });
            }
          },
        ),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: _mode == _Mode.none
            ? _buildModeSelector(cs)
            : (_selectedMethod == null ? _buildMethodPicker(cs) : _buildForm(cs)),
      ),
    );
  }

  // ─── Mode selector ────────────────────────────────────────────────────────

  Widget _buildModeSelector(ColorScheme cs) {
    return Column(children: [
      const SizedBox(height: 20),
      const Text('What would you like to do?', style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold), textAlign: TextAlign.center),
      const SizedBox(height: 32),
      Row(children: [
        _modeCard(cs, Icons.arrow_downward_rounded, 'Deposit', 'Add funds to your wallet', Colors.green, () => setState(() => _mode = _Mode.deposit)),
        const SizedBox(width: 16),
        _modeCard(cs, Icons.arrow_upward_rounded, 'Withdraw', 'Cash out your winnings', Colors.orange, () => setState(() => _mode = _Mode.withdraw)),
      ]),
    ]);
  }

  Widget _modeCard(ColorScheme cs, IconData icon, String title, String subtitle, Color color, VoidCallback onTap) {
    return Expanded(child: GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.all(24),
        decoration: BoxDecoration(
          color: color.withOpacity(0.1),
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: color.withOpacity(0.4), width: 1.5),
        ),
        child: Column(children: [
          Container(
            width: 56, height: 56,
            decoration: BoxDecoration(shape: BoxShape.circle, color: color.withOpacity(0.2)),
            child: Icon(icon, color: color, size: 28),
          ),
          const SizedBox(height: 14),
          Text(title, style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18, color: color)),
          const SizedBox(height: 6),
          Text(subtitle, style: const TextStyle(color: Colors.black38, fontSize: 12), textAlign: TextAlign.center),
        ]),
      ),
    ));
  }

  // ─── Payment method picker ────────────────────────────────────────────────

  Widget _buildMethodPicker(ColorScheme cs) {
    final deposit = _mode == _Mode.deposit;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(deposit ? 'Pay From' : 'Send To', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
      const SizedBox(height: 8),
      Text(deposit ? 'Choose the wallet you will pay from' : 'Choose the wallet to receive your winnings',
          style: const TextStyle(color: Colors.black38, fontSize: 13)),
      const SizedBox(height: 24),
      ..._methods.map((m) => _methodCard(m, cs)),
    ]);
  }

  Widget _methodCard(_PayMethod m, ColorScheme cs) {
    return GestureDetector(
      onTap: () => setState(() { _selectedMethod = m; _amountCtrl.clear(); _resetPayment(); }),
      child: Container(
        margin: const EdgeInsets.only(bottom: 14),
        padding: const EdgeInsets.all(18),
        decoration: BoxDecoration(
          color: m.color.withOpacity(0.08),
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: m.color.withOpacity(0.35), width: 1.5),
        ),
        child: Row(children: [
          Container(
            width: 48, height: 48,
            decoration: BoxDecoration(shape: BoxShape.circle, color: m.color.withOpacity(0.18)),
            child: Icon(m.icon, color: m.color, size: 24),
          ),
          const SizedBox(width: 16),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(m.label, style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16, color: m.color)),
            const SizedBox(height: 3),
            Text(m.subtitle, style: const TextStyle(color: Colors.black38, fontSize: 12)),
          ])),
          Icon(Icons.arrow_forward_ios, color: m.color.withOpacity(0.5), size: 16),
        ]),
      ),
    );
  }

  // ─── Deposit / withdraw form ──────────────────────────────────────────────

  InputDecoration _inputDeco(ColorScheme cs, Color color, {String? hint, String? prefixText, IconData? icon}) => InputDecoration(
    hintText: hint,
    prefixText: prefixText,
    prefixStyle: TextStyle(color: color, fontWeight: FontWeight.bold),
    prefixIcon: icon == null ? null : Icon(icon, color: color),
    filled: true,
    fillColor: cs.surface.withOpacity(0.5),
    border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
    enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: color.withOpacity(0.4))),
    focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: color)),
  );

  Widget _buildForm(ColorScheme cs) {
    final m = _selectedMethod!;
    final deposit = _mode == _Mode.deposit;
    final busy = _loading || _payStatus == 'PROCESSING';
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        Container(
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(shape: BoxShape.circle, color: m.color.withOpacity(0.15)),
          child: Icon(m.icon, color: m.color, size: 22),
        ),
        const SizedBox(width: 14),
        Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(deposit ? 'Deposit via ${m.label}' : 'Withdraw to ${m.label}', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18, color: m.color)),
          Text(m.subtitle, style: const TextStyle(color: Colors.black38, fontSize: 12)),
        ]),
      ]),
      const SizedBox(height: 28),

      Text('${m.label} Number', style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14, color: Colors.black54)),
      const SizedBox(height: 10),
      TextField(
        controller: _phoneCtrl,
        enabled: !busy,
        keyboardType: TextInputType.phone,
        decoration: _inputDeco(cs, m.color, hint: 'e.g. 5012 3456', icon: Icons.phone),
      ),
      const SizedBox(height: 20),

      const Text('Amount (M)', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14, color: Colors.black54)),
      const SizedBox(height: 10),
      TextField(
        controller: _amountCtrl,
        enabled: !busy,
        keyboardType: const TextInputType.numberWithOptions(decimal: true),
        onChanged: (_) => _requestId = null, // a different amount is a different payment
        decoration: _inputDeco(cs, m.color, hint: '0.00', prefixText: 'M  '),
      ),
      const SizedBox(height: 12),
      Wrap(spacing: 8, children: (deposit ? [20, 50, 100, 200, 500] : [20, 50, 100, 200]).map((v) => ActionChip(
        label: Text('M $v', style: TextStyle(color: m.color, fontWeight: FontWeight.w600, fontSize: 12)),
        backgroundColor: m.color.withOpacity(0.1),
        side: BorderSide(color: m.color.withOpacity(0.3)),
        onPressed: busy ? null : () => setState(() { _amountCtrl.text = v.toString(); _requestId = null; }),
      )).toList()),
      const SizedBox(height: 28),

      if (_payStatus == 'PROCESSING') ...[
        _statusBox(Colors.orange, spinner: true,
            text: deposit ? 'Approve the payment prompt on your phone…' : 'Sending your withdrawal…'),
        const SizedBox(height: 20),
      ] else if (_payStatus == 'TIMEOUT') ...[
        _statusBox(Colors.orange, icon: Icons.schedule,
            text: deposit
                ? 'Still waiting for confirmation. Your wallet updates automatically once the payment completes.'
                : 'Your withdrawal is still processing. If it fails, the money is returned to your wallet automatically.'),
        const SizedBox(height: 20),
      ] else if (_payStatus == 'FAILED') ...[
        _statusBox(Colors.red, icon: Icons.error_outline,
            text: '${deposit ? 'Payment' : 'Withdrawal'} failed${_payError != null ? ': $_payError' : ''}${deposit ? '' : ' — the money is back in your wallet'}.'),
        const SizedBox(height: 20),
      ],

      SizedBox(
        width: double.infinity,
        child: ElevatedButton(
          onPressed: busy ? null : (deposit ? _submitDeposit : _submitWithdraw),
          style: ElevatedButton.styleFrom(
            backgroundColor: deposit ? m.color : Colors.orange,
            foregroundColor: Colors.white,
            padding: const EdgeInsets.symmetric(vertical: 16),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
          child: _loading
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
              : Text(deposit ? 'Deposit via ${m.label}' : 'Confirm Withdrawal', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
        ),
      ),
      if (!deposit) ...[
        const SizedBox(height: 14),
        const Text('Withdrawals require a verified ID. Minimum M 5.00.', style: TextStyle(color: Colors.black38, fontSize: 12)),
      ],
    ]);
  }

  Widget _statusBox(Color color, {required String text, bool spinner = false, IconData? icon}) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: color.withOpacity(0.12), borderRadius: BorderRadius.circular(14), border: Border.all(color: color.withOpacity(0.3))),
      child: Row(children: [
        if (spinner) SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: color))
        else Icon(icon, color: color, size: 20),
        const SizedBox(width: 14),
        Expanded(child: Text(text, style: TextStyle(color: color, fontSize: 13))),
      ]),
    );
  }
}
