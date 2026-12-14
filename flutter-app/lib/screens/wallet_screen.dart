import 'package:flutter/material.dart';
import 'package:golink_app/services/api_service.dart';
import 'package:golink_app/screens/transaction_detail_screen.dart';
import 'package:golink_app/screens/transact_screen.dart';

class WalletScreen extends StatefulWidget {
  const WalletScreen({super.key});
  @override
  State<WalletScreen> createState() => _WalletScreenState();
}

class _WalletScreenState extends State<WalletScreen> {
  List<dynamic> _transactions = [];
  Map<String, dynamic>? _user;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() { _error = null; });
    try {
      final results = await Future.wait([ApiService.getMe(), ApiService.getTransactions()]);
      if (mounted) setState(() {
        _user = results[0] as Map<String, dynamic>;
        _transactions = results[1] as List<dynamic>;
        _loading = false;
      });
    } catch (e) {
      if (mounted) setState(() { _loading = false; _error = e.toString().replaceFirst('Exception: ', ''); });
    }
  }

  Future<void> _openTransact() async {
    final changed = await Navigator.push<bool>(
      context,
      MaterialPageRoute(builder: (_) => const TransactScreen(), fullscreenDialog: true),
    );
    if (changed == true) _load();
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) return Center(child: Text(_error!, style: const TextStyle(color: Colors.redAccent)));

    final balance = _user != null ? (_user!['winningsBalance'] as num).toStringAsFixed(2) : '0.00';

    return Stack(children: [
      RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 20, 20, 100),
          children: [
            // Balance card
            Container(
              padding: const EdgeInsets.all(24),
              decoration: BoxDecoration(
                gradient: LinearGradient(colors: [cs.primary, cs.tertiary], begin: Alignment.topLeft, end: Alignment.bottomRight),
                borderRadius: BorderRadius.circular(20),
                boxShadow: [BoxShadow(color: cs.primary.withOpacity(0.4), blurRadius: 20, offset: const Offset(0, 8))],
              ),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  const Icon(Icons.account_balance_wallet, color: Colors.white70, size: 18),
                  const SizedBox(width: 6),
                  Text('Available Balance', style: TextStyle(color: Colors.white.withOpacity(0.8), fontSize: 13)),
                ]),
                const SizedBox(height: 8),
                Text('M $balance', style: const TextStyle(color: Colors.white, fontSize: 36, fontWeight: FontWeight.bold)),
                const SizedBox(height: 4),
                const Text('Lesotho Maloti', style: TextStyle(color: Colors.white70, fontSize: 12)),
                const SizedBox(height: 16),
                // Quick action buttons on the card
                Row(children: [
                  _cardBtn(Icons.arrow_downward_rounded, 'Deposit', Colors.white, () => _openTransact()),
                  const SizedBox(width: 12),
                  _cardBtn(Icons.arrow_upward_rounded, 'Withdraw', Colors.white70, () => _openTransact()),
                ]),
              ]),
            ),
            const SizedBox(height: 24),

            // Stats row
            Row(children: [
              _statCard(cs, Icons.emoji_events_outlined, 'Total Won',
                  _sumType({'WINNING', 'REFUND'}), Colors.green),
              const SizedBox(width: 12),
              _statCard(cs, Icons.lock_outline, 'Staked',
                  _sumType({'STAKE_LOCK'}), Colors.orange),
            ]),
            const SizedBox(height: 24),

            // Transaction history
            Row(children: [
              const Text('Transaction History', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
              const Spacer(),
              Text('${_transactions.length}', style: TextStyle(color: cs.primary, fontWeight: FontWeight.bold)),
            ]),
            const SizedBox(height: 12),
            if (_transactions.isEmpty)
              Center(child: Padding(
                padding: const EdgeInsets.all(32),
                child: Column(children: [
                  Icon(Icons.receipt_long_outlined, size: 48, color: cs.onSurface.withOpacity(0.25)),
                  const SizedBox(height: 12),
                  Text('No transactions yet', style: TextStyle(color: cs.onSurface.withOpacity(0.4))),
                ]),
              ))
            else
              ..._transactions.map((t) => _txTile(t as Map<String, dynamic>, cs)),
          ],
        ),
      ),

      // Transact FAB
      Positioned(
        right: 20, bottom: 20,
        child: FloatingActionButton.extended(
          heroTag: 'transact',
          onPressed: _openTransact,
          backgroundColor: cs.primary,
          icon: const Icon(Icons.swap_horiz_rounded, color: Colors.white),
          label: const Text('Transact', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
        ),
      ),
    ]);
  }

  String _sumType(Set<String> types) {
    final total = _transactions
        .where((t) => types.contains((t as Map)['type']))
        .fold(0.0, (sum, t) => sum + ((t as Map)['amount'] as num).toDouble().abs());
    return 'M ${total.toStringAsFixed(2)}';
  }

  Widget _cardBtn(IconData icon, String label, Color color, VoidCallback onTap) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 8),
        decoration: BoxDecoration(
          color: Colors.white.withOpacity(0.15),
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: Colors.white24),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(icon, color: color, size: 16),
          const SizedBox(width: 6),
          Text(label, style: TextStyle(color: color, fontWeight: FontWeight.w600, fontSize: 13)),
        ]),
      ),
    );
  }

  Widget _statCard(ColorScheme cs, IconData icon, String label, String value, Color color) {
    return Expanded(child: Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: color.withOpacity(0.08),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: color.withOpacity(0.25)),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Icon(icon, color: color, size: 20),
        const SizedBox(height: 8),
        Text(label, style: const TextStyle(color: Colors.white38, fontSize: 11)),
        const SizedBox(height: 4),
        Text(value, style: TextStyle(color: color, fontWeight: FontWeight.bold, fontSize: 16)),
      ]),
    ));
  }

  Widget _txTile(Map<String, dynamic> tx, ColorScheme cs) {
    final type = tx['type'] as String;
    final amount = (tx['amount'] as num).toDouble();
    final status = tx['status'] as String? ?? 'COMPLETED';
    const creditTypes = {'DEPOSIT', 'WINNING', 'REFUND'};
    final isCredit = creditTypes.contains(type);
    final isPending = status == 'PENDING';
    final color = isPending ? Colors.orange : (isCredit ? Colors.green : Colors.red);

    return GestureDetector(
      onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => TransactionDetailScreen(transactionId: tx['id'] as String))),
      child: Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        decoration: BoxDecoration(
          color: cs.surface.withOpacity(0.5),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: color.withOpacity(0.2)),
        ),
        child: Row(children: [
          Container(
            width: 40, height: 40,
            decoration: BoxDecoration(shape: BoxShape.circle, color: color.withOpacity(0.15)),
            child: Icon(_txIcon(type), color: color, size: 20),
          ),
          const SizedBox(width: 14),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(_txLabel(type), style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
            if (isPending)
              const Text('Awaiting confirmation...', style: TextStyle(fontSize: 11, color: Colors.orange))
            else if (tx['description'] != null && !(tx['description'] as String).startsWith('ecocash:'))
              Text(tx['description'] as String, style: TextStyle(fontSize: 11, color: cs.onSurface.withOpacity(0.5)), maxLines: 1, overflow: TextOverflow.ellipsis),
          ])),
          Text('${amount >= 0 ? '+' : ''}M ${amount.toStringAsFixed(2)}',
              style: TextStyle(color: color, fontWeight: FontWeight.bold, fontSize: 14)),
          const SizedBox(width: 8),
          Icon(Icons.arrow_forward_ios, size: 12, color: cs.onSurface.withOpacity(0.25)),
        ]),
      ),
    );
  }

  IconData _txIcon(String type) {
    switch (type) {
      case 'DEPOSIT':       return Icons.arrow_downward_rounded;
      case 'WITHDRAWAL':    return Icons.arrow_upward_rounded;
      case 'STAKE_LOCK':    return Icons.lock_outline;
      case 'WINNING':       return Icons.emoji_events_outlined;
      case 'PLATFORM_FEE':  return Icons.percent;
      case 'REFUND':        return Icons.replay;
      case 'SCORE_QUERY':   return Icons.sports_score_outlined;
      default:              return Icons.swap_horiz;
    }
  }

  String _txLabel(String type) {
    switch (type) {
      case 'DEPOSIT':       return 'Deposit';
      case 'WITHDRAWAL':    return 'Withdrawal';
      case 'STAKE_LOCK':    return 'Stake Lock';
      case 'WINNING':       return 'Winnings';
      case 'PLATFORM_FEE':  return 'Platform Fee';
      case 'REFUND':        return 'Refund';
      case 'SCORE_QUERY':   return 'Live Score Query';
      default:              return type.replaceAll('_', ' ');
    }
  }
}
