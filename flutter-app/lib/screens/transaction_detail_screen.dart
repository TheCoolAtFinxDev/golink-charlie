import 'package:flutter/material.dart';
import 'package:golink_app/services/api_service.dart';
import 'package:golink_app/utils/app_dialog.dart';

class TransactionDetailScreen extends StatefulWidget {
  final String transactionId;
  const TransactionDetailScreen({super.key, required this.transactionId});

  @override
  State<TransactionDetailScreen> createState() => _TransactionDetailScreenState();
}

class _TransactionDetailScreenState extends State<TransactionDetailScreen> {
  Map<String, dynamic>? _tx;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final tx = await ApiService.getTransaction(widget.transactionId);
      if (mounted) setState(() { _tx = tx; _loading = false; });
    } catch (e) {
      if (mounted) {
        setState(() => _loading = false);
        AppDialog.error(context, title: 'Error', message: e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(title: const Text('Transaction Details')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _tx == null
              ? const Center(child: Text('Transaction not found'))
              : _buildContent(cs),
    );
  }

  Widget _buildContent(ColorScheme cs) {
    final tx = _tx!;
    final type = tx['type'] as String;
    final amount = (tx['amount'] as num).toDouble();
    final challenge = tx['challenge'] as Map<String, dynamic>?;
    final isPositive = amount > 0;

    return SingleChildScrollView(
      padding: const EdgeInsets.all(20),
      child: Column(children: [
        // Amount header
        Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(vertical: 32),
          decoration: BoxDecoration(
            gradient: LinearGradient(
              colors: isPositive
                  ? [Colors.green.shade900.withOpacity(0.6), Colors.green.shade800.withOpacity(0.3)]
                  : [Colors.red.shade900.withOpacity(0.6), Colors.red.shade800.withOpacity(0.3)],
            ),
            borderRadius: BorderRadius.circular(20),
            border: Border.all(color: (isPositive ? Colors.green : Colors.red).withOpacity(0.3)),
          ),
          child: Column(children: [
            Icon(_typeIcon(type), size: 40, color: isPositive ? Colors.green : Colors.redAccent),
            const SizedBox(height: 12),
            Text(_typeLabel(type), style: const TextStyle(color: Colors.black54, fontSize: 14)),
            const SizedBox(height: 6),
            Text('${isPositive ? '+' : ''}M ${amount.abs().toStringAsFixed(2)}',
                style: TextStyle(fontWeight: FontWeight.bold, fontSize: 32, color: isPositive ? Colors.greenAccent : Colors.redAccent)),
          ]),
        ),
        const SizedBox(height: 20),

        // Base details
        _card(cs, Column(children: [
          _row('Type', _typeLabel(type)),
          const Divider(color: Colors.black12, height: 20),
          _row('Amount', '${isPositive ? '+' : ''}M ${amount.abs().toStringAsFixed(2)}', color: isPositive ? Colors.green : Colors.red),
          const Divider(color: Colors.black12, height: 20),
          _row('Status', (tx['status'] as String?) ?? 'COMPLETED'),
          const Divider(color: Colors.black12, height: 20),
          _row('Date', _fmtDate(tx['createdAt'] as String?)),
          if (tx['description'] != null) ...[
            const Divider(color: Colors.black12, height: 20),
            _row('Reference', tx['description'] as String),
          ],
        ])),
        const SizedBox(height: 20),

        // Challenge slip (if linked)
        if (challenge != null) ...[
          const Align(alignment: Alignment.centerLeft, child: Text('Linked Challenge', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16))),
          const SizedBox(height: 12),
          _buildChallengeSlip(challenge, cs),
        ],

        // Deposit / Withdrawal details (no linked challenge)
        if (challenge == null && (type == 'DEPOSIT' || type == 'WITHDRAWAL')) ...[
          _card(cs, Column(children: [
            _row('Type', type == 'DEPOSIT' ? 'EcoCash Deposit' : 'Withdrawal'),
            const Divider(color: Colors.black12, height: 20),
            _row('Amount', 'M ${amount.abs().toStringAsFixed(2)}'),
            const Divider(color: Colors.black12, height: 20),
            _row('Status', (tx['status'] as String?) ?? 'COMPLETED'),
            const Divider(color: Colors.black12, height: 20),
            _row('Date', _fmtDate(tx['createdAt'] as String?)),
          ])),
        ],
      ]),
    );
  }

  Widget _buildChallengeSlip(Map<String, dynamic> c, ColorScheme cs) {
    final match = c['match'] as Map<String, dynamic>;
    final sender = c['sender'] as Map<String, dynamic>;
    final receiver = c['receiver'] as Map<String, dynamic>;
    final wager = (c['wagerAmount'] as num).toDouble();
    final result = c['result'] as String?;
    final statusColor = _challengeStatusColor(c['status'] as String);

    return _card(cs, Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
          decoration: BoxDecoration(color: statusColor.withOpacity(0.15), borderRadius: BorderRadius.circular(20)),
          child: Text(_challengeLabel(c['status'] as String), style: TextStyle(color: statusColor, fontSize: 11, fontWeight: FontWeight.bold)),
        ),
        const Spacer(),
        Text(match['tournament'] as String? ?? '', style: const TextStyle(color: Colors.black38, fontSize: 11)),
      ]),
      const SizedBox(height: 14),
      Text('${match['homeTeam']} vs ${match['awayTeam']}', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
      const SizedBox(height: 6),
      Text(_fmtDate(match['startTime'] as String?), style: const TextStyle(color: Colors.black38, fontSize: 12)),
      const Divider(color: Colors.black12, height: 20),
      _row('Challenger', sender['username'] as String),
      const SizedBox(height: 8),
      _row('Opponent', receiver['username'] as String),
      const SizedBox(height: 8),
      _row('Prediction', (c['prediction'] as String).replaceAll('_', ' ')),
      const SizedBox(height: 8),
      _row('Wager', wager > 0 ? 'M ${wager.toStringAsFixed(2)}' : 'Friendly'),
      if (result != null) ...[
        const SizedBox(height: 8),
        _row('Result', result.replaceAll('_', ' '), color: result.contains('DRAW') ? Colors.orange : Colors.green),
      ],
    ]));
  }

  Widget _card(ColorScheme cs, Widget child) => Container(
    width: double.infinity,
    padding: const EdgeInsets.all(18),
    decoration: BoxDecoration(
      color: cs.surface.withOpacity(0.6),
      borderRadius: BorderRadius.circular(18),
      border: Border.all(color: Colors.black12),
    ),
    child: child,
  );

  Widget _row(String label, String value, {Color? color}) => Row(
    mainAxisAlignment: MainAxisAlignment.spaceBetween,
    children: [
      Text(label, style: const TextStyle(color: Colors.black54, fontSize: 13)),
      Flexible(child: Text(value, style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14, color: color), textAlign: TextAlign.end)),
    ],
  );

  String _fmtDate(String? iso) {
    if (iso == null) return 'Unknown';
    try {
      final d = DateTime.parse(iso).toLocal();
      final months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      final hh = d.hour.toString().padLeft(2,'0');
      final mm = d.minute.toString().padLeft(2,'0');
      return '${d.day} ${months[d.month - 1]} ${d.year}  $hh:$mm';
    } catch (_) { return iso!; }
  }

  IconData _typeIcon(String type) {
    switch (type) {
      case 'DEPOSIT':       return Icons.arrow_downward_rounded;
      case 'WITHDRAWAL':    return Icons.arrow_upward_rounded;
      case 'STAKE_LOCK':    return Icons.lock_outline;
      case 'WINNING':       return Icons.emoji_events_outlined;
      case 'PLATFORM_FEE':  return Icons.receipt_long_outlined;
      case 'REFUND':        return Icons.undo_rounded;
      case 'SCORE_QUERY':   return Icons.sports_score_outlined;
      default:              return Icons.swap_horiz_rounded;
    }
  }

  String _typeLabel(String type) {
    switch (type) {
      case 'DEPOSIT':       return 'Deposit';
      case 'WITHDRAWAL':    return 'Withdrawal';
      case 'STAKE_LOCK':    return 'Stake Lock';
      case 'WINNING':       return 'Winnings';
      case 'PLATFORM_FEE':  return 'Platform Fee';
      case 'REFUND':        return 'Refund';
      case 'SCORE_QUERY':   return 'Live Score Query';
      default:              return type;
    }
  }

  String _challengeLabel(String s) {
    switch (s) {
      case 'PENDING':   return 'New';
      case 'ACCEPTED':  return 'Running';
      case 'RESOLVED':  return 'Resolved';
      default:          return 'Cancelled';
    }
  }

  Color _challengeStatusColor(String s) {
    switch (s) {
      case 'PENDING':   return Colors.orange;
      case 'ACCEPTED':  return Colors.blue;
      case 'RESOLVED':  return Colors.green;
      default:          return Colors.grey;
    }
  }
}
