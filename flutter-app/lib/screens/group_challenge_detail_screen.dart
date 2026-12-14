import 'package:flutter/material.dart';
import 'package:golink_app/services/api_service.dart';
import 'package:golink_app/utils/markets.dart';
import 'package:golink_app/utils/app_dialog.dart';
import 'package:intl/intl.dart';

class GroupChallengeDetailScreen extends StatefulWidget {
  final String groupChallengeId;
  const GroupChallengeDetailScreen({super.key, required this.groupChallengeId});

  @override
  State<GroupChallengeDetailScreen> createState() => _GroupChallengeDetailScreenState();
}

class _GroupChallengeDetailScreenState extends State<GroupChallengeDetailScreen> {
  Map<String, dynamic>? _gc;
  bool _loading = true;
  bool _busy = false;
  String? _error;

  String? _selectedPrediction;
  final _amountCtrl  = TextEditingController();
  final _topUpCtrl   = TextEditingController();

  @override
  void initState() { super.initState(); _load(); }

  @override
  void dispose() { _amountCtrl.dispose(); _topUpCtrl.dispose(); super.dispose(); }

  Future<void> _load() async {
    setState(() { _error = null; });
    try {
      final data = await ApiService.getGroupChallenge(widget.groupChallengeId);
      if (mounted) setState(() { _gc = data; _loading = false; });
    } catch (e) {
      if (mounted) setState(() { _loading = false; _error = e.toString().replaceFirst('Exception: ', ''); });
    }
  }

  // ─── Join ─────────────────────────────────────────────────────────────────

  Future<void> _join() async {
    if (_selectedPrediction == null) {
      AppDialog.warning(context, title: 'Pick a side', message: 'Select your prediction before joining.'); return;
    }
    final gc = _gc!;
    final minFee = (gc['minEntryFee'] as num).toDouble();
    final amount = double.tryParse(_amountCtrl.text.trim()) ?? minFee;
    if (amount < minFee) {
      AppDialog.warning(context, title: 'Amount too low', message: 'Minimum entry is M ${minFee.toStringAsFixed(2)}.'); return;
    }

    final match = gc['match'] as Map<String, dynamic>;
    final home  = match['homeTeam'] as String;
    final away  = match['awayTeam'] as String;
    final label = _predLabel(_selectedPrediction!, home, away);

    final ok = await AppDialog.confirm(context,
      title: 'Confirm Entry',
      message: 'Predict $label and stake M ${amount.toStringAsFixed(2)}?',
      confirmLabel: 'Join & Pay',
    );
    if (!ok || !mounted) return;

    setState(() => _busy = true);
    try {
      await ApiService.joinGroupChallenge(widget.groupChallengeId, _selectedPrediction!, amount);
      await _load();
      if (mounted) AppDialog.success(context, title: 'Joined!', message: 'Your prediction of M ${amount.toStringAsFixed(2)} is locked in.');
    } catch (e) {
      if (mounted) AppDialog.error(context, title: 'Failed', message: e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  // ─── Top-up ───────────────────────────────────────────────────────────────

  Future<void> _topUp() async {
    final topUp = double.tryParse(_topUpCtrl.text.trim());
    if (topUp == null || topUp <= 0) {
      AppDialog.warning(context, title: 'Invalid Amount', message: 'Enter a top-up amount greater than 0.'); return;
    }
    final ok = await AppDialog.confirm(context,
      title: 'Top Up Entry',
      message: 'Add M ${topUp.toStringAsFixed(2)} to your entry?',
      confirmLabel: 'Top Up',
    );
    if (!ok || !mounted) return;

    setState(() => _busy = true);
    try {
      await ApiService.topUpGroupChallenge(widget.groupChallengeId, topUp);
      _topUpCtrl.clear();
      await _load();
      if (mounted) AppDialog.success(context, title: 'Topped Up!', message: 'M ${topUp.toStringAsFixed(2)} added to your entry.');
    } catch (e) {
      if (mounted) AppDialog.error(context, title: 'Failed', message: e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────

  String _predLabel(String pred, String home, String away) => predictionLabel(pred, home: home, away: away);

  Color _predColor(String pred) => switch (pred) {
    'HOME_WIN' => Colors.blue,
    'AWAY_WIN' => Colors.purple,
    'DRAW'     => Colors.orange,
    'YES' || 'OVER' => Colors.green,
    'NO' || 'UNDER' => Colors.redAccent,
    _          => Colors.grey,
  };

  String _fmtDate(String iso) {
    try { return DateFormat('dd MMM yyyy  HH:mm').format(DateTime.parse(iso).toLocal()); } catch (_) { return iso; }
  }

  Color _statusColor(String s) => switch (s) {
    'OPEN'      => Colors.green,
    'CLOSED'    => Colors.orange,
    'RESOLVED'  => Colors.blue,
    _           => Colors.grey,
  };

  Color _resultColor(String? r) => switch (r) {
    'WON'      => Colors.green,
    'LOST'     => Colors.red,
    'REFUNDED' => Colors.orange,
    _          => Colors.grey,
  };

  // Estimated payout if user wins with current + top-up
  double _estimatedPayout(double myAmount, double totalPot, double winnerStake) {
    if (winnerStake <= 0) return 0;
    final pool = totalPot * (1 - 0.10);
    return (myAmount / winnerStake) * pool;
  }

  // ─── Build ────────────────────────────────────────────────────────────────

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;

    if (_loading) return const Scaffold(body: Center(child: CircularProgressIndicator()));

    if (_error != null) return Scaffold(body: Center(child: Text(_error!, style: const TextStyle(color: Colors.redAccent))));

    final gc        = _gc!;
    final match     = gc['match'] as Map<String, dynamic>;
    final entries   = gc['entries'] as List<dynamic>;
    final myEntry   = gc['myEntry'] as Map<String, dynamic>?;
    final breakdown = gc['breakdown'] as Map<String, dynamic>;
    final status    = gc['status'] as String;
    final minFee    = (gc['minEntryFee'] as num).toDouble();
    final totalPot  = (gc['totalPot'] as num? ?? 0).toDouble();
    final market    = gc['market'] as String? ?? 'MATCH_RESULT';
    final options   = marketOptions(market);
    double stakeOn(String o) => (breakdown[o] as num? ?? 0).toDouble();
    final locked    = gc['entryLocked'] as bool? ?? false;
    final home      = match['homeTeam'] as String;
    final away      = match['awayTeam'] as String;
    final isOpen    = status == 'OPEN' && match['status'] == 'SCHEDULED' && !locked;
    final alreadyJoined = myEntry != null;


    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(title: Text(gc['title'] as String)),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(padding: const EdgeInsets.all(20), children: [

          // Status + lock
          Row(children: [
            _badge(status, _statusColor(status)),
            if (locked) ...[const SizedBox(width: 8), _badge('Entries Locked', Colors.red)],
            const Spacer(),
            Text('${entries.length} participant${entries.length == 1 ? '' : 's'}', style: const TextStyle(color: Colors.black54, fontSize: 13)),
          ]),
          const SizedBox(height: 16),

          // Match card
          _matchCard(match, home, away, cs),
          const SizedBox(height: 16),

          // Market
          Row(children: [
            const Icon(Icons.category_outlined, size: 16, color: Colors.black45),
            const SizedBox(width: 6),
            Text(marketName(market), style: const TextStyle(fontWeight: FontWeight.w600, color: Colors.black54)),
            if (market != 'MATCH_RESULT') const Text('  · 90-minute score', style: TextStyle(color: Colors.black38, fontSize: 12)),
          ]),
          const SizedBox(height: 12),

          // Prize pool card
          _prizeCard(totalPot, minFee, entries.length, cs),
          const SizedBox(height: 16),

          // Breakdown bar (by stake amount)
          const Text('Stake Distribution', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
          const SizedBox(height: 10),
          _breakdownBar(options, stakeOn, totalPot, home, away),
          const SizedBox(height: 20),

          // My entry
          if (alreadyJoined) ...[
            _myEntryCard(myEntry!, home, away, totalPot, stakeOn(myEntry['prediction'] as String), cs),
            const SizedBox(height: 16),

            // Top-up section
            if (isOpen) ...[
              _sectionHeader('Increase Your Entry', Icons.add_circle_outline, cs.primary),
              const SizedBox(height: 8),
              const Text('Add more funds before kickoff to increase your potential payout.',
                  style: TextStyle(color: Colors.black38, fontSize: 12)),
              const SizedBox(height: 12),
              _amountField(_topUpCtrl, 'Top-up amount (M)', cs.primary),
              const SizedBox(height: 8),
              Wrap(spacing: 8, children: [10, 25, 50, 100, 200].map((v) => ActionChip(
                label: Text('+M $v', style: TextStyle(color: cs.primary, fontSize: 12, fontWeight: FontWeight.w600)),
                backgroundColor: cs.primary.withOpacity(0.1),
                side: BorderSide(color: cs.primary.withOpacity(0.3)),
                onPressed: () => setState(() => _topUpCtrl.text = v.toString()),
              )).toList()),
              const SizedBox(height: 12),
              _actionButton('Top Up Entry', cs.primary, _busy ? null : _topUp),
              const SizedBox(height: 20),
            ],
          ],

          // Join section
          if (!alreadyJoined && (isOpen || (status == 'OPEN' && !locked))) ...[
            if (locked)
              _lockedBanner()
            else ...[
              _sectionHeader('Pick Your Side', Icons.how_to_vote_outlined, cs.primary),
              const SizedBox(height: 12),
              for (final o in options) ...[
                _predButton(o, _predLabel(o, home, away), _predColor(o), home, away),
                const SizedBox(height: 8),
              ],
              const SizedBox(height: 16),
              _sectionHeader('Your Stake', Icons.attach_money, Colors.green),
              const SizedBox(height: 8),
              Text('Min entry: M ${minFee.toStringAsFixed(2)}', style: const TextStyle(color: Colors.black38, fontSize: 12)),
              const SizedBox(height: 8),
              _amountField(_amountCtrl, 'Amount (M)', Colors.green, hint: minFee.toStringAsFixed(0)),
              const SizedBox(height: 8),
              Wrap(spacing: 8, children: _quickAmounts(minFee).map((v) => ActionChip(
                label: Text('M ${v.toStringAsFixed(0)}', style: const TextStyle(color: Colors.green, fontSize: 12, fontWeight: FontWeight.w600)),
                backgroundColor: Colors.green.withOpacity(0.1),
                side: BorderSide(color: Colors.green.withOpacity(0.3)),
                onPressed: () => setState(() => _amountCtrl.text = v.toStringAsFixed(0)),
              )).toList()),
              const SizedBox(height: 16),
              _actionButton('Join & Lock Stake', cs.primary, _busy ? null : _join),
              const SizedBox(height: 20),
            ],
          ],

          if (!alreadyJoined && status != 'OPEN') ...[
            _lockedBanner(),
            const SizedBox(height: 20),
          ],

          // Participants leaderboard
          if (entries.isNotEmpty) ...[
            Text('Participants (${entries.length})', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
            const SizedBox(height: 10),
            ...entries.map((e) => _entryTile(e as Map<String, dynamic>, home, away, totalPot, cs)),
          ],
        ]),
      ),
    );
  }

  // ─── Widgets ──────────────────────────────────────────────────────────────

  Widget _badge(String label, Color color) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
    decoration: BoxDecoration(color: color.withOpacity(0.15), borderRadius: BorderRadius.circular(20), border: Border.all(color: color.withOpacity(0.5))),
    child: Text(label, style: TextStyle(color: color, fontWeight: FontWeight.bold, fontSize: 11)),
  );

  Widget _matchCard(Map<String, dynamic> match, String home, String away, ColorScheme cs) => Container(
    padding: const EdgeInsets.all(20),
    decoration: BoxDecoration(
      gradient: LinearGradient(colors: [cs.primary.withOpacity(0.3), cs.tertiary.withOpacity(0.3)], begin: Alignment.topLeft, end: Alignment.bottomRight),
      borderRadius: BorderRadius.circular(18),
      border: Border.all(color: cs.primary.withOpacity(0.3)),
    ),
    child: Column(children: [
      if (match['tournament'] != null) Text(match['tournament'] as String, style: const TextStyle(color: Colors.black54, fontSize: 11)),
      const SizedBox(height: 10),
      Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
        Expanded(child: Text(home, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16), textAlign: TextAlign.center)),
        Container(padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4), decoration: BoxDecoration(color: Colors.black12, borderRadius: BorderRadius.circular(8)),
            child: const Text('VS', style: TextStyle(fontWeight: FontWeight.bold, color: Colors.black54, fontSize: 13))),
        Expanded(child: Text(away, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16), textAlign: TextAlign.center)),
      ]),
      const SizedBox(height: 10),
      Text(_fmtDate(match['startTime'] as String), style: const TextStyle(color: Colors.black54, fontSize: 12)),
    ]),
  );

  Widget _prizeCard(double totalPot, double minFee, int count, ColorScheme cs) => Container(
    padding: const EdgeInsets.all(16),
    decoration: BoxDecoration(color: Colors.amber.withOpacity(0.08), borderRadius: BorderRadius.circular(16), border: Border.all(color: Colors.amber.withOpacity(0.3))),
    child: Row(children: [
      const Icon(Icons.emoji_events_outlined, color: Colors.amber, size: 28),
      const SizedBox(width: 14),
      Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text('Total Prize Pool', style: TextStyle(color: Colors.black54, fontSize: 12)),
        Text('M ${totalPot.toStringAsFixed(2)}', style: const TextStyle(color: Colors.amber, fontWeight: FontWeight.bold, fontSize: 24)),
        Text('90% to winners · 10% platform fee', style: const TextStyle(color: Colors.black38, fontSize: 11)),
      ]),
      const Spacer(),
      Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
        const Text('Min Entry', style: TextStyle(color: Colors.black38, fontSize: 11)),
        Text('M ${minFee.toStringAsFixed(2)}', style: const TextStyle(color: Colors.black54, fontWeight: FontWeight.bold, fontSize: 15)),
      ]),
    ]),
  );

  Widget _breakdownBar(List<String> options, double Function(String) stakeOn, double total, String home, String away) {
    if (total <= 0) return const Text('No entries yet', style: TextStyle(color: Colors.black38, fontSize: 13));
    return Column(children: [
      ClipRRect(borderRadius: BorderRadius.circular(6), child: Row(children: [
        for (final o in options)
          if (stakeOn(o) > 0) Expanded(flex: (stakeOn(o) * 100 / total).round().clamp(1, 100), child: Container(height: 14, color: _predColor(o))),
      ])),
      const SizedBox(height: 8),
      Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
        for (final o in options) _bdLabel(o == 'HOME_WIN' ? home : o == 'AWAY_WIN' ? away : _predLabel(o, home, away), stakeOn(o), total, _predColor(o)),
      ]),
    ]);
  }

  Widget _bdLabel(String label, double amt, double total, Color color) {
    final pct = total > 0 ? (amt / total * 100).round() : 0;
    return Column(children: [
      Container(width: 10, height: 10, decoration: BoxDecoration(shape: BoxShape.circle, color: color)),
      const SizedBox(height: 3),
      Text(label, style: const TextStyle(fontSize: 10, color: Colors.black38), maxLines: 1, overflow: TextOverflow.ellipsis),
      Text('M ${amt.toStringAsFixed(0)} ($pct%)', style: TextStyle(fontSize: 11, color: color, fontWeight: FontWeight.bold)),
    ]);
  }

  Widget _myEntryCard(Map<String, dynamic> entry, String home, String away, double totalPot, double sideStake, ColorScheme cs) {
    final myAmount = (entry['amount'] as num).toDouble();
    final pred     = entry['prediction'] as String;
    final result   = entry['result'] as String?;
    final payout   = (entry['payout'] as num?)?.toDouble();
    final predColor = _predColor(pred);

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(color: cs.primary.withOpacity(0.1), borderRadius: BorderRadius.circular(16), border: Border.all(color: cs.primary.withOpacity(0.4))),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          const Icon(Icons.how_to_vote_outlined, color: Colors.black54, size: 18),
          const SizedBox(width: 8),
          const Text('My Entry', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
          const Spacer(),
          if (result != null) _badge(result, _resultColor(result)),
        ]),
        const Divider(color: Colors.black12, height: 20),
        Row(children: [
          Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('My Prediction', style: TextStyle(color: Colors.black38, fontSize: 11)),
            Text(_predLabel(pred, home, away), style: TextStyle(color: predColor, fontWeight: FontWeight.bold, fontSize: 15)),
          ]),
          const SizedBox(width: 32),
          Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('My Stake', style: TextStyle(color: Colors.black38, fontSize: 11)),
            Text('M ${myAmount.toStringAsFixed(2)}', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 15)),
          ]),
          if (result == null && totalPot > 0) ...[
            const SizedBox(width: 32),
            Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Est. Payout*', style: TextStyle(color: Colors.black38, fontSize: 11)),
              Text('M ${_estimatedPayout(myAmount, totalPot, sideStake > 0 ? sideStake : myAmount).toStringAsFixed(2)}',
                  style: const TextStyle(color: Colors.amber, fontWeight: FontWeight.bold, fontSize: 15)),
            ]),
          ],
          if (result == 'WON' && payout != null) ...[
            const SizedBox(width: 32),
            Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Won', style: TextStyle(color: Colors.black38, fontSize: 11)),
              Text('M ${payout.toStringAsFixed(2)}', style: const TextStyle(color: Colors.green, fontWeight: FontWeight.bold, fontSize: 15)),
            ]),
          ],
        ]),
        if (result == null && totalPot > 0)
          const Padding(padding: EdgeInsets.only(top: 6), child: Text('*based on current pool if only you win this side', style: TextStyle(color: Colors.black26, fontSize: 10))),
      ]),
    );
  }

  Widget _predButton(String pred, String label, Color color, String home, String away) {
    final selected = _selectedPrediction == pred;
    return GestureDetector(
      onTap: () => setState(() => _selectedPrediction = pred),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 150),
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
        decoration: BoxDecoration(
          color: selected ? color.withOpacity(0.2) : color.withOpacity(0.05),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: selected ? color : color.withOpacity(0.25), width: selected ? 2 : 1),
        ),
        child: Row(children: [
          Icon(Icons.sports_soccer, color: color, size: 20),
          const SizedBox(width: 12),
          Text(label, style: TextStyle(color: selected ? color : Colors.black54, fontWeight: selected ? FontWeight.bold : FontWeight.normal, fontSize: 15)),
          const Spacer(),
          if (selected) Icon(Icons.check_circle, color: color, size: 20),
        ]),
      ),
    );
  }

  Widget _amountField(TextEditingController ctrl, String label, Color color, {String? hint}) => TextField(
    controller: ctrl,
    keyboardType: const TextInputType.numberWithOptions(decimal: true),
    decoration: InputDecoration(
      labelText: label,
      hintText: hint ?? '0.00',
      prefixText: 'M  ',
      prefixStyle: TextStyle(color: color, fontWeight: FontWeight.bold),
      filled: true,
      fillColor: Theme.of(context).colorScheme.surface.withOpacity(0.5),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: color.withOpacity(0.4))),
      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: color)),
    ),
  );

  Widget _actionButton(String label, Color color, VoidCallback? onTap) => SizedBox(
    width: double.infinity,
    child: ElevatedButton(
      onPressed: onTap,
      style: ElevatedButton.styleFrom(backgroundColor: color, foregroundColor: Colors.white, padding: const EdgeInsets.symmetric(vertical: 16), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
      child: _busy
          ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
          : Text(label, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
    ),
  );

  Widget _sectionHeader(String label, IconData icon, Color color) => Row(children: [
    Icon(icon, color: color, size: 18),
    const SizedBox(width: 8),
    Text(label, style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15, color: color)),
  ]);

  Widget _lockedBanner() => Container(
    padding: const EdgeInsets.all(14),
    decoration: BoxDecoration(color: Colors.red.withOpacity(0.1), borderRadius: BorderRadius.circular(14), border: Border.all(color: Colors.red.withOpacity(0.3))),
    child: const Row(children: [
      Icon(Icons.lock_outline, color: Colors.red, size: 18),
      SizedBox(width: 10),
      Expanded(child: Text('Entries are closed for this challenge', style: TextStyle(color: Colors.red, fontSize: 13))),
    ]),
  );

  Widget _entryTile(Map<String, dynamic> e, String home, String away, double totalPot, ColorScheme cs) {
    final user   = e['user'] as Map<String, dynamic>;
    final pred   = e['prediction'] as String;
    final amount = (e['amount'] as num).toDouble();
    final result = e['result'] as String?;
    final payout = (e['payout'] as num?)?.toDouble();
    final predColor = _predColor(pred);
    final pct = totalPot > 0 ? (amount / totalPot * 100).round() : 0;

    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(color: cs.surface.withOpacity(0.4), borderRadius: BorderRadius.circular(12)),
      child: Row(children: [
        CircleAvatar(radius: 16, backgroundColor: cs.primary.withOpacity(0.2),
            child: Text((user['username'] as String)[0].toUpperCase(), style: TextStyle(color: cs.primary, fontWeight: FontWeight.bold, fontSize: 13))),
        const SizedBox(width: 12),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(user['username'] as String, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
          Row(children: [
            Text(_predLabel(pred, home, away), style: TextStyle(color: predColor, fontSize: 11)),
            Text(' · M ${amount.toStringAsFixed(2)} ($pct% of pot)', style: const TextStyle(color: Colors.black38, fontSize: 10)),
          ]),
        ])),
        if (result != null)
          result == 'WON' && payout != null
              ? Text('+M ${payout.toStringAsFixed(2)}', style: const TextStyle(color: Colors.green, fontWeight: FontWeight.bold, fontSize: 13))
              : Text(result, style: TextStyle(color: _resultColor(result), fontSize: 11, fontWeight: FontWeight.w600)),
      ]),
    );
  }

  List<double> _quickAmounts(double min) {
    final amounts = <double>[];
    final base = [10.0, 25.0, 50.0, 100.0, 200.0, 500.0];
    for (final v in base) { if (v >= min) amounts.add(v); if (amounts.length >= 5) break; }
    if (amounts.isEmpty || amounts.first > min) amounts.insert(0, min);
    return amounts.take(5).toList();
  }
}
