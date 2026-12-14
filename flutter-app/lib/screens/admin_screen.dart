import 'package:flutter/material.dart';
import 'package:golink_app/services/api_service.dart';
import 'package:golink_app/utils/markets.dart';
import 'package:golink_app/utils/app_dialog.dart';
import 'package:intl/intl.dart';

class AdminScreen extends StatefulWidget {
  const AdminScreen({super.key});
  @override
  State<AdminScreen> createState() => _AdminScreenState();
}

class _AdminScreenState extends State<AdminScreen> with SingleTickerProviderStateMixin {
  late TabController _tab;

  @override
  void initState() {
    super.initState();
    _tab = TabController(length: 3, vsync: this);
  }

  @override
  void dispose() {
    _tab.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(
        title: const Text('Admin Panel'),
        bottom: TabBar(
          controller: _tab,
          labelColor: Colors.white,
          unselectedLabelColor: Colors.white60,
          indicatorColor: Colors.white,
          tabs: const [Tab(text: 'Actions'), Tab(text: 'Group Challies'), Tab(text: 'Verification')],
        ),
      ),
      body: TabBarView(controller: _tab, children: const [
        _ActionsTab(),
        _GroupChallengesAdminTab(),
        _VerificationQueueTab(),
      ]),
    );
  }
}

// ─── Actions Tab ──────────────────────────────────────────────────────────────

class _ActionsTab extends StatefulWidget {
  const _ActionsTab();
  @override
  State<_ActionsTab> createState() => _ActionsTabState();
}

class _ActionsTabState extends State<_ActionsTab> {
  bool _resolving = false;
  String? _result;

  Future<void> _resolve() async {
    setState(() { _resolving = true; _result = null; });
    try {
      final res = await ApiService.post('/challenges/resolve', {});
      setState(() { _result = res['message'] as String?; });
    } catch (e) {
      setState(() { _result = 'Error: ${e.toString().replaceFirst('Exception: ', '')}'; });
    } finally {
      setState(() { _resolving = false; });
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return ListView(padding: const EdgeInsets.all(24), children: [
      Container(
        padding: const EdgeInsets.all(20),
        decoration: BoxDecoration(color: Colors.red.withOpacity(0.1), borderRadius: BorderRadius.circular(16), border: Border.all(color: Colors.red.withOpacity(0.3))),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Row(children: [
            Icon(Icons.admin_panel_settings, color: Colors.red),
            SizedBox(width: 10),
            Text('Admin Actions', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
          ]),
          const SizedBox(height: 10),
          const Text('Resolve all accepted 1v1 challenges for finished matches. Calculates payouts, deducts fees, updates balances.', style: TextStyle(fontSize: 13, color: Colors.white70)),
        ]),
      ),
      const SizedBox(height: 20),
      SizedBox(
        width: double.infinity,
        child: ElevatedButton.icon(
          onPressed: _resolving ? null : _resolve,
          icon: _resolving ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.play_arrow_rounded),
          label: Text(_resolving ? 'Resolving...' : 'Resolve Finished Challenges'),
          style: ElevatedButton.styleFrom(backgroundColor: Colors.deepOrange, foregroundColor: Colors.white, padding: const EdgeInsets.symmetric(vertical: 16), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
        ),
      ),
      if (_result != null) ...[
        const SizedBox(height: 20),
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: (_result!.startsWith('Error') ? Colors.red : Colors.green).withOpacity(0.15),
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: (_result!.startsWith('Error') ? Colors.red : Colors.green).withOpacity(0.4)),
          ),
          child: Row(children: [
            Icon(_result!.startsWith('Error') ? Icons.error_outline : Icons.check_circle_outline,
                color: _result!.startsWith('Error') ? Colors.red : Colors.green),
            const SizedBox(width: 12),
            Expanded(child: Text(_result!, style: const TextStyle(fontSize: 14))),
          ]),
        ),
      ],
      const SizedBox(height: 32),
      const Text('Platform Info', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
      const SizedBox(height: 12),
      _infoTile(cs, Icons.percent, 'Platform Fee', '10% of the pot'),
      _infoTile(cs, Icons.replay, 'Draw Policy', '1v1: sender wins only if their pick is right — a draw pays the receiver unless the sender picked Draw'),
      _infoTile(cs, Icons.block, 'Cancelled Match', 'All stakes, pool entries and backers refunded'),
      _infoTile(cs, Icons.lock_outline, 'Wager Locking', 'Funds locked on challenge acceptance'),
      _infoTile(cs, Icons.verified, 'Settlement', 'Auto-resolved after match finish'),
    ]);
  }

  Widget _infoTile(ColorScheme cs, IconData icon, String title, String subtitle) {
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      decoration: BoxDecoration(color: cs.surface.withOpacity(0.4), borderRadius: BorderRadius.circular(12), border: Border.all(color: cs.primary.withOpacity(0.15))),
      child: Row(children: [
        Icon(icon, color: cs.primary, size: 20),
        const SizedBox(width: 14),
        Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(title, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
          Text(subtitle, style: TextStyle(fontSize: 11, color: cs.onSurface.withOpacity(0.5))),
        ]),
      ]),
    );
  }
}

// ─── Group Challenges Admin Tab ───────────────────────────────────────────────

class _GroupChallengesAdminTab extends StatefulWidget {
  const _GroupChallengesAdminTab();
  @override
  State<_GroupChallengesAdminTab> createState() => _GroupChallengesAdminTabState();
}

class _GroupChallengesAdminTabState extends State<_GroupChallengesAdminTab> {
  List<dynamic> _gcs = [];
  List<dynamic> _matches = [];
  bool _loading = true;
  bool _creating = false;

  // Create form state
  String? _selectedMatchId;
  String _market = 'MATCH_RESULT';
  final _titleCtrl = TextEditingController();
  final _descCtrl  = TextEditingController();
  final _feeCtrl   = TextEditingController();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _titleCtrl.dispose();
    _descCtrl.dispose();
    _feeCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final results = await Future.wait([
        ApiService.getGroupChallenges(),
        ApiService.getMatches(),
      ]);
      if (mounted) setState(() {
        _gcs     = results[0] as List<dynamic>;
        _matches = (results[1] as List<dynamic>).where((m) => (m as Map)['status'] == 'SCHEDULED').toList();
        _loading = false;
      });
    } catch (e) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _create() async {
    if (_selectedMatchId == null) { AppDialog.warning(context, title: 'Select a match', message: 'Pick the match first.'); return; }
    final title = _titleCtrl.text.trim();
    if (title.isEmpty) { AppDialog.warning(context, title: 'Title required', message: 'Enter a title for this group challenge.'); return; }
    final fee = double.tryParse(_feeCtrl.text.trim());
    if (fee == null || fee <= 0) { AppDialog.warning(context, title: 'Invalid fee', message: 'Enter a valid entry fee.'); return; }

    setState(() => _creating = true);
    try {
      await ApiService.createGroupChallenge(_selectedMatchId!, title, fee, description: _descCtrl.text.trim().isEmpty ? null : _descCtrl.text.trim(), market: _market);
      // fee is minEntryFee
      _titleCtrl.clear(); _descCtrl.clear(); _feeCtrl.clear();
      setState(() { _selectedMatchId = null; _market = 'MATCH_RESULT'; });
      await _load();
      if (mounted) AppDialog.success(context, title: 'Created!', message: 'Group challenge is now open.');
    } catch (e) {
      if (mounted) AppDialog.error(context, title: 'Failed', message: e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _creating = false);
    }
  }

  Future<void> _updateStatus(String id, String status) async {
    try {
      await ApiService.updateGroupChallengeStatus(id, status);
      await _load();
    } catch (e) {
      if (mounted) AppDialog.error(context, title: 'Failed', message: e.toString().replaceFirst('Exception: ', ''));
    }
  }

  String _fmtDate(String iso) {
    try { return DateFormat('dd MMM HH:mm').format(DateTime.parse(iso).toLocal()); } catch (_) { return iso; }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    if (_loading) return const Center(child: CircularProgressIndicator());

    return ListView(padding: const EdgeInsets.all(20), children: [
      // Create form
      Container(
        padding: const EdgeInsets.all(18),
        decoration: BoxDecoration(color: cs.primary.withOpacity(0.08), borderRadius: BorderRadius.circular(18), border: Border.all(color: cs.primary.withOpacity(0.3))),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Icon(Icons.add_circle_outline, color: cs.primary),
            const SizedBox(width: 8),
            Text('Create Group Challenge', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15, color: cs.primary)),
          ]),
          const SizedBox(height: 16),

          // Match picker
          DropdownButtonFormField<String>(
            value: _selectedMatchId,
            decoration: InputDecoration(
              labelText: 'Match',
              filled: true,
              fillColor: cs.surface.withOpacity(0.5),
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
            ),
            dropdownColor: Colors.white,
            items: _matches.map((m) {
              final match = m as Map<String, dynamic>;
              return DropdownMenuItem(
                value: match['id'] as String,
                child: Text('${match['homeTeam']} vs ${match['awayTeam']} (${_fmtDate(match['startTime'] as String)})',
                    style: const TextStyle(fontSize: 13)),
              );
            }).toList(),
            onChanged: (v) => setState(() => _selectedMatchId = v),
          ),
          const SizedBox(height: 12),

          DropdownButtonFormField<String>(
            value: _market,
            decoration: InputDecoration(
              labelText: 'Market',
              helperText: _market == 'MATCH_RESULT' ? '3-way: home / draw / away' : '2-way, settled on the 90-minute score',
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
            ),
            items: kMarketNames.entries.map((e) => DropdownMenuItem(value: e.key, child: Text(e.value))).toList(),
            onChanged: (v) => setState(() => _market = v ?? 'MATCH_RESULT'),
          ),
          const SizedBox(height: 12),

          TextField(
            controller: _titleCtrl,
            decoration: InputDecoration(
              labelText: 'Title',
              hintText: 'e.g. UCL Quarter Final: Real Madrid vs Man City',
              filled: true, fillColor: cs.surface.withOpacity(0.5),
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
            ),
          ),
          const SizedBox(height: 12),

          TextField(
            controller: _descCtrl,
            decoration: InputDecoration(
              labelText: 'Description (optional)',
              filled: true, fillColor: cs.surface.withOpacity(0.5),
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
            ),
          ),
          const SizedBox(height: 12),

          TextField(
            controller: _feeCtrl,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: InputDecoration(
              labelText: 'Min Entry Fee (M)',
              prefixText: 'M  ',
              filled: true, fillColor: cs.surface.withOpacity(0.5),
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
            ),
          ),
          const SizedBox(height: 16),

          SizedBox(
            width: double.infinity,
            child: ElevatedButton(
              onPressed: _creating ? null : _create,
              style: ElevatedButton.styleFrom(backgroundColor: cs.primary, foregroundColor: Colors.white, padding: const EdgeInsets.symmetric(vertical: 14), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
              child: _creating ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                               : const Text('Create & Open', style: TextStyle(fontWeight: FontWeight.bold)),
            ),
          ),
        ]),
      ),
      const SizedBox(height: 24),

      if (_gcs.isEmpty)
        const Center(child: Padding(padding: EdgeInsets.all(32), child: Text('No group challenges yet', style: TextStyle(color: Colors.white38))))
      else ...[
        const Text('Existing Group Challenges', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
        const SizedBox(height: 12),
        ..._gcs.map((gc) => _gcAdminCard(gc as Map<String, dynamic>, cs)),
      ],
    ]);
  }

  Widget _gcAdminCard(Map<String, dynamic> gc, ColorScheme cs) {
    final match      = gc['match'] as Map<String, dynamic>;
    final status     = gc['status'] as String;
    final entryCount = gc['entryCount'] as int? ?? 0;
    final entryFee   = (gc['entryFee'] as num).toDouble();

    final statusColor = status == 'OPEN' ? Colors.green : status == 'CLOSED' ? Colors.orange : status == 'RESOLVED' ? Colors.blue : Colors.grey;

    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: cs.surface.withOpacity(0.4), borderRadius: BorderRadius.circular(14), border: Border.all(color: statusColor.withOpacity(0.25))),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(child: Text(gc['title'] as String, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13))),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
            decoration: BoxDecoration(color: statusColor.withOpacity(0.15), borderRadius: BorderRadius.circular(10)),
            child: Text(status, style: TextStyle(color: statusColor, fontSize: 10, fontWeight: FontWeight.bold)),
          ),
        ]),
        const SizedBox(height: 4),
        Text('${match['homeTeam']} vs ${match['awayTeam']}', style: const TextStyle(color: Colors.white54, fontSize: 12)),
        Text('$entryCount entries · M ${entryFee.toStringAsFixed(2)} each · Pot: M ${(entryFee * entryCount).toStringAsFixed(2)}',
            style: const TextStyle(color: Colors.white38, fontSize: 11)),
        if (status == 'OPEN' || status == 'CLOSED') ...[
          const SizedBox(height: 10),
          Row(children: [
            if (status == 'OPEN')
              _adminBtn('Close Entries', Colors.orange, () => _updateStatus(gc['id'] as String, 'CLOSED')),
            if (status == 'OPEN' || status == 'CLOSED')
              _adminBtn('Cancel', Colors.red, () => _updateStatus(gc['id'] as String, 'CANCELLED')),
          ]),
        ],
      ]),
    );
  }

  Widget _adminBtn(String label, Color color, VoidCallback onTap) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        margin: const EdgeInsets.only(right: 8),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        decoration: BoxDecoration(color: color.withOpacity(0.12), borderRadius: BorderRadius.circular(8), border: Border.all(color: color.withOpacity(0.4))),
        child: Text(label, style: TextStyle(color: color, fontSize: 11, fontWeight: FontWeight.bold)),
      ),
    );
  }
}

// ─── Verification Queue Tab ───────────────────────────────────────────────────

class _VerificationQueueTab extends StatefulWidget {
  const _VerificationQueueTab();
  @override
  State<_VerificationQueueTab> createState() => _VerificationQueueTabState();
}

class _VerificationQueueTabState extends State<_VerificationQueueTab> {
  List<dynamic> _requests = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final r = await ApiService.getVerificationQueue();
      if (mounted) setState(() { _requests = r; _loading = false; });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _review(String id, String username, String action) async {
    String notes = '';
    if (action == 'REJECTED') {
      final ctrl = TextEditingController();
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          backgroundColor: Colors.white,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
          title: const Text('Reject & Add Notes'),
          content: TextField(controller: ctrl, maxLines: 3, decoration: const InputDecoration(labelText: 'Reason for rejection', filled: true, fillColor: Colors.black12, border: OutlineInputBorder())),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            ElevatedButton(style: ElevatedButton.styleFrom(backgroundColor: Colors.red), onPressed: () { notes = ctrl.text; Navigator.pop(ctx, true); }, child: const Text('Reject')),
          ],
        ),
      ) ?? false;
      if (!confirmed || !mounted) return;
    } else {
      final ok = await AppDialog.confirm(context, title: 'Approve @$username', message: 'Grant verified status to this user?', confirmLabel: 'Approve');
      if (!ok || !mounted) return;
    }

    try {
      await ApiService.reviewVerification(id, action, reviewNotes: notes.isEmpty ? null : notes);
      await _load();
      if (mounted) AppDialog.success(context, title: action == 'APPROVED' ? 'Approved!' : 'Rejected', message: '@$username has been ${action.toLowerCase()}.');
    } catch (e) {
      if (mounted) AppDialog.error(context, title: 'Error', message: e.toString().replaceFirst('Exception: ', ''));
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_requests.isEmpty) return Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
      Icon(Icons.verified_user, size: 52, color: Colors.white24),
      const SizedBox(height: 14),
      const Text('No pending verification requests', style: TextStyle(color: Colors.white38)),
    ]));

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.builder(
        padding: const EdgeInsets.all(16),
        itemCount: _requests.length,
        itemBuilder: (ctx, i) {
          final r = _requests[i] as Map<String, dynamic>;
          final u = r['user'] as Map<String, dynamic>;
          return Container(
            margin: const EdgeInsets.only(bottom: 14),
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: cs.surface.withOpacity(0.5),
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: Colors.white10),
            ),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                CircleAvatar(radius: 18, backgroundColor: cs.primary.withOpacity(0.2), child: Text((u['username'] as String)[0].toUpperCase(), style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14))),
                const SizedBox(width: 12),
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('@${u['username']}', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
                  Text(u['email'] as String, style: const TextStyle(color: Colors.white38, fontSize: 12)),
                ])),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(color: Colors.yellow.withOpacity(0.1), borderRadius: BorderRadius.circular(8), border: Border.all(color: Colors.yellow.withOpacity(0.3))),
                  child: const Text('PENDING', style: TextStyle(color: Colors.yellow, fontSize: 10, fontWeight: FontWeight.bold)),
                ),
              ]),
              const Divider(color: Colors.white10, height: 16),
              _row('Full Name', r['fullName'] as String),
              const SizedBox(height: 6),
              _row('Date of Birth', r['dateOfBirth'] as String),
              const SizedBox(height: 6),
              _row('National ID', r['nationalIdNumber'] as String),
              if (r['idFrontPath'] != null) ...[
                const SizedBox(height: 6),
                _row('ID Photo', 'Front uploaded' + (r['idBackPath'] != null ? ' + Back' : '')),
              ],
              const SizedBox(height: 14),
              Row(children: [
                Expanded(child: ElevatedButton.icon(
                  icon: const Icon(Icons.check_circle_outline, size: 16),
                  label: const Text('Approve'),
                  style: ElevatedButton.styleFrom(backgroundColor: Colors.green, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10))),
                  onPressed: () => _review(r['id'] as String, u['username'] as String, 'APPROVED'),
                )),
                const SizedBox(width: 10),
                Expanded(child: ElevatedButton.icon(
                  icon: const Icon(Icons.cancel_outlined, size: 16),
                  label: const Text('Reject'),
                  style: ElevatedButton.styleFrom(backgroundColor: Colors.red.shade800, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10))),
                  onPressed: () => _review(r['id'] as String, u['username'] as String, 'REJECTED'),
                )),
              ]),
            ]),
          );
        },
      ),
    );
  }

  Widget _row(String label, String value) => Row(children: [
    Text('$label: ', style: const TextStyle(color: Colors.white38, fontSize: 13)),
    Expanded(child: Text(value, style: const TextStyle(fontWeight: FontWeight.w500, fontSize: 13))),
  ]);
}
