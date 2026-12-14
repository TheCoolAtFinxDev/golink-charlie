import 'package:flutter/material.dart';
import 'package:golink_app/services/api_service.dart';
import 'package:golink_app/utils/markets.dart';
import 'package:golink_app/utils/app_dialog.dart';
import 'package:golink_app/screens/challenge_detail_screen.dart';
import 'package:golink_app/screens/challenge_wizard_screen.dart';
import 'package:golink_app/screens/group_challenge_detail_screen.dart';
import 'package:intl/intl.dart';

class ChallengesScreen extends StatefulWidget {
  const ChallengesScreen({super.key});
  @override
  State<ChallengesScreen> createState() => _ChallengesScreenState();
}

class _ChallengesScreenState extends State<ChallengesScreen> with SingleTickerProviderStateMixin {
  late TabController _tabCtrl;

  @override
  void initState() {
    super.initState();
    _tabCtrl = TabController(length: 2, vsync: this);
  }

  @override
  void dispose() {
    _tabCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Column(children: [
      Container(
        color: Colors.white,
        child: TabBar(
          controller: _tabCtrl,
          labelColor: cs.primary,
          unselectedLabelColor: Colors.black38,
          indicatorColor: cs.primary,
          tabs: const [
            Tab(text: '1v1 Challie'),
            Tab(text: 'Group Challie'),
          ],
        ),
      ),
      Expanded(child: TabBarView(controller: _tabCtrl, children: const [
        _OneVOneTab(),
        _GroupTab(),
      ])),
    ]);
  }
}

// ──────────────────────────────────────────────────────────────────────────────
// 1v1 Tab
// ──────────────────────────────────────────────────────────────────────────────

class _OneVOneTab extends StatefulWidget {
  const _OneVOneTab();
  @override
  State<_OneVOneTab> createState() => _OneVOneTabState();
}

class _OneVOneTabState extends State<_OneVOneTab> {
  List<dynamic> _challenges = [];
  Map<String, dynamic>? _me;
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
      final results = await Future.wait([ApiService.getChallenges(), ApiService.getMe()]);
      if (mounted) setState(() {
        _challenges = results[0] as List<dynamic>;
        _me = results[1] as Map<String, dynamic>;
        _loading = false;
      });
    } catch (e) {
      if (mounted) setState(() { _loading = false; _error = e.toString().replaceFirst('Exception: ', ''); });
    }
  }

  Future<void> _respond(String id, String action) async {
    try {
      await ApiService.respondChallenge(id, action);
      await _load();
      if (mounted) AppDialog.success(context, title: 'Challenge ${action == 'ACCEPTED' ? 'Accepted' : 'Declined'}!');
    } catch (e) {
      if (mounted) AppDialog.error(context, title: 'Failed', message: e.toString().replaceFirst('Exception: ', ''));
    }
  }

  Future<void> _openWizard() async {
    final created = await Navigator.push<bool>(
      context,
      MaterialPageRoute(builder: (_) => const ChallengeWizardScreen(), fullscreenDialog: true),
    );
    if (created == true) _load();
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) return Center(child: Text(_error!, style: const TextStyle(color: Colors.redAccent)));

    return Stack(children: [
      RefreshIndicator(
        onRefresh: _load,
        child: _challenges.isEmpty
            ? ListView(children: [
                const SizedBox(height: 100),
                Center(child: Column(children: [
                  Icon(Icons.emoji_events_outlined, size: 64, color: cs.onSurface.withOpacity(0.3)),
                  const SizedBox(height: 16),
                  Text('No 1v1 challenges yet', style: TextStyle(color: cs.onSurface.withOpacity(0.5))),
                  const SizedBox(height: 8),
                  Text('Tap + to challenge a friend!', style: TextStyle(fontSize: 12, color: cs.onSurface.withOpacity(0.3))),
                ])),
              ])
            : ListView.builder(
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 90),
                itemCount: _challenges.length,
                itemBuilder: (ctx, i) => _challengeCard(_challenges[i] as Map<String, dynamic>, cs),
              ),
      ),
      Positioned(
        right: 20, bottom: 20,
        child: FloatingActionButton.extended(
          heroTag: 'new_challenge',
          onPressed: _openWizard,
          backgroundColor: cs.primary,
          icon: const Icon(Icons.add, color: Colors.white),
          label: const Text('New Challenge', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
        ),
      ),
    ]);
  }

  Widget _challengeCard(Map<String, dynamic> c, ColorScheme cs) {
    final status = c['status'] as String;
    final statusColor = _statusColor(status);
    final isReceiver = _me != null && c['receiverId'] == _me!['id'];
    final wager = (c['wagerAmount'] as num).toDouble();
    final match = c['match'] as Map<String, dynamic>?;
    final sender = c['sender'] as Map<String, dynamic>?;
    final receiver = c['receiver'] as Map<String, dynamic>?;

    return GestureDetector(
      onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ChallengeDetailScreen(challengeId: c['id'] as String))),
      child: Container(
        margin: const EdgeInsets.only(bottom: 14),
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: cs.surface.withOpacity(0.6),
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: statusColor.withOpacity(0.3)),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
              decoration: BoxDecoration(color: statusColor.withOpacity(0.2), borderRadius: BorderRadius.circular(20)),
              child: Text(_statusLabel(status), style: TextStyle(color: statusColor, fontSize: 11, fontWeight: FontWeight.bold)),
            ),
            const Spacer(),
            if (wager > 0)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(color: cs.primary.withOpacity(0.2), borderRadius: BorderRadius.circular(20)),
                child: Text('M ${wager.toStringAsFixed(2)}', style: TextStyle(color: cs.primary, fontSize: 12, fontWeight: FontWeight.bold)),
              ),
          ]),
          const SizedBox(height: 12),
          if (match != null)
            Text('${match['homeTeam']} vs ${match['awayTeam']}', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
          const SizedBox(height: 6),
          Row(children: [
            Icon(Icons.person, size: 14, color: cs.onSurface.withOpacity(0.5)),
            const SizedBox(width: 4),
            Text('${sender?['username'] ?? '?'} → ${receiver?['username'] ?? '?'}',
                style: TextStyle(fontSize: 12, color: cs.onSurface.withOpacity(0.6))),
          ]),
          const SizedBox(height: 4),
          Row(children: [
            Icon(Icons.sports_soccer, size: 14, color: cs.onSurface.withOpacity(0.5)),
            const SizedBox(width: 4),
            Text('${c['market'] != null && c['market'] != 'MATCH_RESULT' ? '${marketName(c['market'] as String)}: ' : 'Prediction: '}${predictionLabel(c['prediction'] as String)}',
                style: TextStyle(fontSize: 12, color: cs.onSurface.withOpacity(0.6))),
          ]),
          if (c['result'] != null) ...[
            const SizedBox(height: 4),
            Row(children: [
              const Icon(Icons.emoji_events, size: 14, color: Colors.amber),
              const SizedBox(width: 4),
              Text('Result: ${(c['result'] as String).replaceAll('_', ' ')}',
                  style: const TextStyle(fontSize: 12, color: Colors.amber)),
            ]),
          ],
          if (isReceiver && status == 'PENDING') ...[
            const SizedBox(height: 14),
            Row(children: [
              Expanded(child: ElevatedButton(
                onPressed: () => _respond(c['id'] as String, 'ACCEPTED'),
                style: ElevatedButton.styleFrom(backgroundColor: Colors.green, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10))),
                child: const Text('Accept'),
              )),
              const SizedBox(width: 10),
              Expanded(child: OutlinedButton(
                onPressed: () => _respond(c['id'] as String, 'DECLINED'),
                style: OutlinedButton.styleFrom(foregroundColor: Colors.red, side: const BorderSide(color: Colors.red), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10))),
                child: const Text('Decline'),
              )),
            ]),
          ],
          Align(alignment: Alignment.centerRight, child: Padding(padding: const EdgeInsets.only(top: 8),
              child: Text('View slip →', style: TextStyle(fontSize: 11, color: cs.onSurface.withOpacity(0.3))))),
        ]),
      ),
    );
  }

  String _statusLabel(String s) {
    switch (s) {
      case 'PENDING':   return 'New';
      case 'ACCEPTED':  return 'Running';
      case 'RESOLVED':  return 'Resolved';
      default:          return 'Cancelled';
    }
  }

  Color _statusColor(String s) {
    switch (s) {
      case 'ACCEPTED':  return Colors.green;
      case 'RESOLVED':  return Colors.amber;
      case 'DECLINED':
      case 'CANCELLED': return Colors.grey;
      default:          return Colors.blue;
    }
  }
}

// ──────────────────────────────────────────────────────────────────────────────
// Group Tab
// ──────────────────────────────────────────────────────────────────────────────

class _GroupTab extends StatefulWidget {
  const _GroupTab();
  @override
  State<_GroupTab> createState() => _GroupTabState();
}

class _GroupTabState extends State<_GroupTab> {
  List<dynamic> _gcs = [];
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
      final data = await ApiService.getGroupChallenges();
      if (mounted) setState(() { _gcs = data; _loading = false; });
    } catch (e) {
      if (mounted) setState(() { _loading = false; _error = e.toString().replaceFirst('Exception: ', ''); });
    }
  }

  String _fmtDate(String iso) {
    try {
      final dt = DateTime.parse(iso).toLocal();
      return DateFormat('dd MMM  HH:mm').format(dt);
    } catch (_) { return iso; }
  }

  Color _statusColor(String s) {
    switch (s) {
      case 'OPEN':     return Colors.green;
      case 'CLOSED':   return Colors.orange;
      case 'RESOLVED': return Colors.blue;
      default:         return Colors.grey;
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) return Center(child: Text(_error!, style: const TextStyle(color: Colors.redAccent)));

    return RefreshIndicator(
      onRefresh: _load,
      child: _gcs.isEmpty
          ? ListView(children: [
              const SizedBox(height: 100),
              Center(child: Column(children: [
                Icon(Icons.groups_outlined, size: 64, color: cs.onSurface.withOpacity(0.3)),
                const SizedBox(height: 16),
                Text('No group challenges yet', style: TextStyle(color: cs.onSurface.withOpacity(0.5))),
                const SizedBox(height: 8),
                Text('Admin will post high-impact matches here', style: TextStyle(fontSize: 12, color: cs.onSurface.withOpacity(0.3))),
              ])),
            ])
          : ListView.builder(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
              itemCount: _gcs.length,
              itemBuilder: (ctx, i) => _gcCard(_gcs[i] as Map<String, dynamic>, cs),
            ),
    );
  }

  Widget _gcCard(Map<String, dynamic> gc, ColorScheme cs) {
    final match     = gc['match'] as Map<String, dynamic>;
    final status    = gc['status'] as String;
    final entryFee  = (gc['minEntryFee'] as num).toDouble();
    final totalPot  = (gc['totalPot'] as num? ?? 0).toDouble();
    final entryCount = gc['entryCount'] as int? ?? 0;
    final myEntry   = gc['myEntry'] as Map<String, dynamic>?;
    final breakdown = gc['breakdown'] as Map<String, dynamic>? ?? {};
    final home      = match['homeTeam'] as String;
    final away      = match['awayTeam'] as String;

    return GestureDetector(
      onTap: () => Navigator.push(context, MaterialPageRoute(
          builder: (_) => GroupChallengeDetailScreen(groupChallengeId: gc['id'] as String)))
          .then((_) => _load()),
      child: Container(
        margin: const EdgeInsets.only(bottom: 16),
        decoration: BoxDecoration(
          color: cs.surface.withOpacity(0.6),
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: _statusColor(status).withOpacity(0.3)),
        ),
        child: Column(children: [
          // Header gradient
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              gradient: LinearGradient(colors: [cs.primary.withOpacity(0.25), cs.tertiary.withOpacity(0.25)], begin: Alignment.topLeft, end: Alignment.bottomRight),
              borderRadius: const BorderRadius.vertical(top: Radius.circular(20)),
            ),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Expanded(child: Text(gc['title'] as String, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15))),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                  decoration: BoxDecoration(color: _statusColor(status).withOpacity(0.2), borderRadius: BorderRadius.circular(12)),
                  child: Text(status, style: TextStyle(color: _statusColor(status), fontSize: 11, fontWeight: FontWeight.bold)),
                ),
              ]),
              const SizedBox(height: 10),
              Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                Expanded(child: Text(home, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13), textAlign: TextAlign.center)),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                  decoration: BoxDecoration(color: Colors.black12, borderRadius: BorderRadius.circular(8)),
                  child: const Text('VS', style: TextStyle(color: Colors.black54, fontSize: 11, fontWeight: FontWeight.bold)),
                ),
                Expanded(child: Text(away, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13), textAlign: TextAlign.center)),
              ]),
              const SizedBox(height: 6),
              Center(child: Text(_fmtDate(match['startTime'] as String), style: const TextStyle(color: Colors.black38, fontSize: 11))),
            ]),
          ),

          // Stats row
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            child: Row(children: [
              _stat(Icons.people_outline, '$entryCount joined', Colors.black54),
              const SizedBox(width: 16),
              _stat(Icons.emoji_events_outlined, 'M ${totalPot.toStringAsFixed(2)} pot', Colors.amber),
              const SizedBox(width: 16),
              _stat(Icons.login, 'Min M ${entryFee.toStringAsFixed(2)}', cs.primary),
            ]),
          ),

          // Prediction bar
          if (totalPot > 0)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 0),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(4),
                child: Row(children: [
                  if ((breakdown['HOME_WIN'] as num? ?? 0) > 0)
                    Expanded(flex: ((breakdown['HOME_WIN'] as num) * 100 ~/ totalPot), child: Container(height: 6, color: Colors.blue)),
                  if ((breakdown['DRAW'] as num? ?? 0) > 0)
                    Expanded(flex: ((breakdown['DRAW'] as num) * 100 ~/ totalPot), child: Container(height: 6, color: Colors.orange)),
                  if ((breakdown['AWAY_WIN'] as num? ?? 0) > 0)
                    Expanded(flex: ((breakdown['AWAY_WIN'] as num) * 100 ~/ totalPot), child: Container(height: 6, color: Colors.purple)),
                ]),
              ),
            ),

          // My entry / CTA
          Padding(
            padding: const EdgeInsets.all(14),
            child: myEntry != null
                ? Row(children: [
                    const Icon(Icons.check_circle_outline, color: Colors.green, size: 16),
                    const SizedBox(width: 6),
                    Text('Your pick: ${_predLabel(myEntry['prediction'] as String, home, away)}',
                        style: const TextStyle(color: Colors.green, fontSize: 12, fontWeight: FontWeight.w600)),
                    const Spacer(),
                    const Text('View →', style: TextStyle(color: Colors.black38, fontSize: 11)),
                  ])
                : status == 'OPEN'
                    ? Row(children: [
                        Icon(Icons.touch_app_outlined, size: 14, color: cs.primary),
                        const SizedBox(width: 6),
                        Text('Tap to join — pick your side', style: TextStyle(color: cs.primary, fontSize: 12, fontWeight: FontWeight.w600)),
                        const Spacer(),
                        const Text('Enter →', style: TextStyle(color: Colors.black38, fontSize: 11)),
                      ])
                    : const Text('Entries closed', style: TextStyle(color: Colors.black38, fontSize: 12)),
          ),
        ]),
      ),
    );
  }

  Widget _stat(IconData icon, String label, Color color) {
    return Row(mainAxisSize: MainAxisSize.min, children: [
      Icon(icon, size: 13, color: color),
      const SizedBox(width: 4),
      Text(label, style: TextStyle(fontSize: 11, color: color)),
    ]);
  }

  String _predLabel(String pred, String home, String away) => predictionLabel(pred, home: home, away: away);

}
