import 'dart:async';
import 'package:flutter/material.dart';
import 'package:golink_app/services/api_service.dart';
import 'package:golink_app/utils/app_dialog.dart';

enum _Mode { none, deposit, withdraw }

class _PayMethod {
  final String id;
  final String label;
  final String subtitle;
  final IconData icon;
  final Color color;
  final bool needsPhone;
  const _PayMethod(this.id, this.label, this.subtitle, this.icon, this.color, {this.needsPhone = true});
}

const _methods = [
  _PayMethod('MPESA',    'M-Pesa',   'Safaricom mobile money',  Icons.phone_android,           Color(0xFF4CAF50), needsPhone: true),
  _PayMethod('ECOCASH',  'EcoCash',  'Econet EcoCash wallet',   Icons.account_balance_wallet,  Color(0xFFE53935), needsPhone: true),
  _PayMethod('CPAY',     'CPay',     'CPay digital payments',   Icons.credit_card,             Color(0xFF1E88E5), needsPhone: false),
  _PayMethod('MYWALLET', 'MyWallet', 'MyWallet account',        Icons.wallet,                  Color(0xFF8E24AA), needsPhone: false),
];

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

  // EcoCash live-payment polling
  String? _pendingRequestId;
  String? _ecoStatus; // PENDING | COMPLETED | FAILED | TIMEOUT
  Timer? _pollTimer;

  @override
  void dispose() {
    _amountCtrl.dispose();
    _phoneCtrl.dispose();
    _pollTimer?.cancel();
    super.dispose();
  }

  // ─── Deposit ──────────────────────────────────────────────────────────────

  Future<void> _submitDeposit() async {
    final amount = double.tryParse(_amountCtrl.text.trim());
    if (amount == null || amount <= 0) {
      AppDialog.warning(context, title: 'Invalid Amount', message: 'Enter an amount greater than 0.');
      return;
    }
    if (_selectedMethod!.needsPhone && _phoneCtrl.text.trim().isEmpty) {
      AppDialog.warning(context, title: 'Phone Required', message: 'Enter your ${_selectedMethod!.label} number.');
      return;
    }

    setState(() { _loading = true; _ecoStatus = null; _pendingRequestId = null; });
    try {
      final res = await ApiService.deposit(
        amount,
        msisdn: _phoneCtrl.text.trim().isEmpty ? null : _phoneCtrl.text.trim(),
        provider: _selectedMethod!.id,
      );

      if (res['status'] == 'COMPLETED') {
        if (mounted) {
          Navigator.pop(context, true);
          AppDialog.success(context, title: 'Deposit Successful!', message: 'M ${amount.toStringAsFixed(2)} added to your wallet.');
        }
      } else {
        // Live EcoCash — needs polling
        final requestId = res['requestId'] as String;
        setState(() { _loading = false; _pendingRequestId = requestId; _ecoStatus = 'PENDING'; });
        _startPolling(requestId, amount);
      }
    } catch (e) {
      if (mounted) {
        setState(() => _loading = false);
        AppDialog.error(context, title: 'Deposit Failed', message: e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  void _startPolling(String requestId, double amount) {
    _pollTimer?.cancel();
    int attempts = 0;
    _pollTimer = Timer.periodic(const Duration(seconds: 4), (timer) async {
      attempts++;
      if (attempts > 20) {
        timer.cancel();
        if (mounted) setState(() => _ecoStatus = 'TIMEOUT');
        return;
      }
      try {
        final res = await ApiService.confirmDeposit(requestId);
        final status = res['status'] as String;
        if (status == 'COMPLETED') {
          timer.cancel();
          if (mounted) {
            Navigator.pop(context, true);
            AppDialog.success(context, title: 'Deposit Confirmed!', message: 'M ${amount.toStringAsFixed(2)} added to your wallet.');
          }
        } else if (status == 'FAILED') {
          timer.cancel();
          if (mounted) setState(() => _ecoStatus = 'FAILED');
        }
      } catch (_) {}
    });
  }

  // ─── Withdraw ─────────────────────────────────────────────────────────────

  Future<void> _submitWithdraw() async {
    final amount = double.tryParse(_amountCtrl.text.trim());
    if (amount == null || amount <= 0) {
      AppDialog.warning(context, title: 'Invalid Amount', message: 'Enter an amount greater than 0.');
      return;
    }
    final confirmed = await AppDialog.confirm(
      context,
      title: 'Confirm Withdrawal',
      message: 'Withdraw M ${amount.toStringAsFixed(2)} from your wallet?',
      confirmLabel: 'Withdraw',
    );
    if (!confirmed || !mounted) return;

    setState(() => _loading = true);
    try {
      await ApiService.withdraw(amount);
      if (mounted) {
        Navigator.pop(context, true);
        AppDialog.success(context, title: 'Withdrawal Successful!', message: 'M ${amount.toStringAsFixed(2)} withdrawn.');
      }
    } catch (e) {
      if (mounted) {
        setState(() => _loading = false);
        AppDialog.error(context, title: 'Withdrawal Failed', message: e.toString().replaceFirst('Exception: ', ''));
      }
    }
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
            } else if (_mode == _Mode.deposit && _selectedMethod != null) {
              setState(() { _selectedMethod = null; _amountCtrl.clear(); _phoneCtrl.clear(); _ecoStatus = null; });
            } else {
              setState(() { _mode = _Mode.none; _selectedMethod = null; _amountCtrl.clear(); _phoneCtrl.clear(); _ecoStatus = null; });
            }
          },
        ),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: _mode == _Mode.none
            ? _buildModeSelector(cs)
            : _mode == _Mode.deposit
                ? (_selectedMethod == null ? _buildMethodPicker(cs) : _buildDepositForm(cs))
                : _buildWithdrawForm(cs),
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
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      const Text('Select Payment Method', style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
      const SizedBox(height: 8),
      const Text('Choose how you want to deposit funds', style: TextStyle(color: Colors.black38, fontSize: 13)),
      const SizedBox(height: 24),
      ..._methods.map((m) => _methodCard(m, cs)),
    ]);
  }

  Widget _methodCard(_PayMethod m, ColorScheme cs) {
    return GestureDetector(
      onTap: () => setState(() { _selectedMethod = m; _amountCtrl.clear(); _phoneCtrl.clear(); }),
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

  // ─── Deposit form ─────────────────────────────────────────────────────────

  Widget _buildDepositForm(ColorScheme cs) {
    final m = _selectedMethod!;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      // Method header
      Row(children: [
        Container(
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(shape: BoxShape.circle, color: m.color.withOpacity(0.15)),
          child: Icon(m.icon, color: m.color, size: 22),
        ),
        const SizedBox(width: 14),
        Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(m.label, style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18, color: m.color)),
          Text(m.subtitle, style: const TextStyle(color: Colors.black38, fontSize: 12)),
        ]),
      ]),
      const SizedBox(height: 28),

      // Phone number (if needed)
      if (m.needsPhone) ...[
        Text('${m.label} Number', style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14, color: Colors.black54)),
        const SizedBox(height: 10),
        TextField(
          controller: _phoneCtrl,
          keyboardType: TextInputType.phone,
          decoration: InputDecoration(
            hintText: 'e.g. 58000000',
            prefixIcon: Icon(Icons.phone, color: m.color),
            filled: true,
            fillColor: cs.surface.withOpacity(0.5),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
            enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: m.color.withOpacity(0.4))),
            focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: m.color)),
          ),
        ),
        const SizedBox(height: 20),
      ],

      // Amount
      const Text('Amount (M)', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14, color: Colors.black54)),
      const SizedBox(height: 10),
      TextField(
        controller: _amountCtrl,
        keyboardType: const TextInputType.numberWithOptions(decimal: true),
        decoration: InputDecoration(
          hintText: '0.00',
          prefixText: 'M  ',
          prefixStyle: TextStyle(color: m.color, fontWeight: FontWeight.bold),
          filled: true,
          fillColor: cs.surface.withOpacity(0.5),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
          enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: m.color.withOpacity(0.4))),
          focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: m.color)),
        ),
      ),
      const SizedBox(height: 12),

      // Quick amount chips
      Wrap(spacing: 8, children: [20, 50, 100, 200, 500].map((v) => ActionChip(
        label: Text('M $v', style: TextStyle(color: m.color, fontWeight: FontWeight.w600, fontSize: 12)),
        backgroundColor: m.color.withOpacity(0.1),
        side: BorderSide(color: m.color.withOpacity(0.3)),
        onPressed: () => setState(() => _amountCtrl.text = v.toString()),
      )).toList()),
      const SizedBox(height: 28),

      // EcoCash pending status
      if (_ecoStatus == 'PENDING') ...[
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: Colors.orange.withOpacity(0.12), borderRadius: BorderRadius.circular(14), border: Border.all(color: Colors.orange.withOpacity(0.3))),
          child: const Row(children: [
            SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.orange)),
            SizedBox(width: 14),
            Expanded(child: Text('USSD prompt sent — approve the payment on your phone', style: TextStyle(color: Colors.orange, fontSize: 13))),
          ]),
        ),
        const SizedBox(height: 20),
      ] else if (_ecoStatus == 'FAILED' || _ecoStatus == 'TIMEOUT') ...[
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: Colors.red.withOpacity(0.12), borderRadius: BorderRadius.circular(14), border: Border.all(color: Colors.red.withOpacity(0.3))),
          child: Row(children: [
            const Icon(Icons.error_outline, color: Colors.red, size: 20),
            const SizedBox(width: 12),
            Text(_ecoStatus == 'TIMEOUT' ? 'Payment timed out — please try again' : 'Payment failed — please try again', style: const TextStyle(color: Colors.red, fontSize: 13)),
          ]),
        ),
        const SizedBox(height: 20),
      ],

      SizedBox(
        width: double.infinity,
        child: ElevatedButton(
          onPressed: (_loading || _ecoStatus == 'PENDING') ? null : _submitDeposit,
          style: ElevatedButton.styleFrom(
            backgroundColor: m.color,
            foregroundColor: Colors.white,
            padding: const EdgeInsets.symmetric(vertical: 16),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
          child: _loading
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
              : Text('Deposit via ${m.label}', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
        ),
      ),
    ]);
  }

  // ─── Withdraw form ────────────────────────────────────────────────────────

  Widget _buildWithdrawForm(ColorScheme cs) {
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        Container(
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.orange.withOpacity(0.15)),
          child: const Icon(Icons.arrow_upward_rounded, color: Colors.orange, size: 22),
        ),
        const SizedBox(width: 14),
        const Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Withdraw Funds', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18, color: Colors.orange)),
          Text('Cash out your winnings', style: TextStyle(color: Colors.black38, fontSize: 12)),
        ]),
      ]),
      const SizedBox(height: 28),

      const Text('Amount (M)', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14, color: Colors.black54)),
      const SizedBox(height: 10),
      TextField(
        controller: _amountCtrl,
        keyboardType: const TextInputType.numberWithOptions(decimal: true),
        decoration: InputDecoration(
          hintText: '0.00',
          prefixText: 'M  ',
          prefixStyle: const TextStyle(color: Colors.orange, fontWeight: FontWeight.bold),
          filled: true,
          fillColor: cs.surface.withOpacity(0.5),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
          enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: Colors.orange.withOpacity(0.4))),
          focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: Colors.orange)),
        ),
      ),
      const SizedBox(height: 12),

      Wrap(spacing: 8, children: [20, 50, 100, 200].map((v) => ActionChip(
        label: Text('M $v', style: const TextStyle(color: Colors.orange, fontWeight: FontWeight.w600, fontSize: 12)),
        backgroundColor: Colors.orange.withOpacity(0.1),
        side: BorderSide(color: Colors.orange.withOpacity(0.3)),
        onPressed: () => setState(() => _amountCtrl.text = v.toString()),
      )).toList()),
      const SizedBox(height: 28),

      SizedBox(
        width: double.infinity,
        child: ElevatedButton(
          onPressed: _loading ? null : _submitWithdraw,
          style: ElevatedButton.styleFrom(
            backgroundColor: Colors.orange,
            foregroundColor: Colors.white,
            padding: const EdgeInsets.symmetric(vertical: 16),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
          child: _loading
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
              : const Text('Confirm Withdrawal', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
        ),
      ),
    ]);
  }
}
