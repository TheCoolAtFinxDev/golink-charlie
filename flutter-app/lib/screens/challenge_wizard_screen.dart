import 'package:flutter/material.dart';
import 'package:golink_app/services/api_service.dart';
import 'package:golink_app/utils/markets.dart';
import 'package:golink_app/utils/app_dialog.dart';

enum _DateFilter { all, today, thisWeek, thisMonth }

const _seedableTournaments = [
  (4,  2024, 'UEFA Euro 2024'),
  (9,  2024, 'Copa America 2024'),
];

class ChallengeWizardScreen extends StatefulWidget {
  const ChallengeWizardScreen({super.key});

  @override
  State<ChallengeWizardScreen> createState() => _ChallengeWizardScreenState();
}

class _ChallengeWizardScreenState extends State<ChallengeWizardScreen> {
  int _step = 0; // 0=Pick Match, 1=Challenge Details, 2=Review Slip

  // Step 1 — match picker state
  List<dynamic> _matches = [];
  List<String> _tournaments = [];
  bool _matchesLoading = true;
  String? _matchesError;
  final _searchCtrl = TextEditingController();
  _DateFilter _dateFilter = _DateFilter.all;
  String? _selectedTournament;
  Map<String, dynamic>? _selectedMatch;

  // Step 2 — challenge form state
  List<dynamic> _friends = [];
  bool _friendsLoading = true;
  String? _selectedReceiverId;
  String? _selectedReceiverName;
  String _market = 'MATCH_RESULT';
  String _prediction = 'HOME_WIN';
  final _wagerCtrl = TextEditingController(text: '0');

  // Step 3 — preview state
  Map<String, dynamic>? _preview;
  bool _confirming = false;

  @override
  void initState() {
    super.initState();
    _loadMatches();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    _wagerCtrl.dispose();
    super.dispose();
  }

  // ─── Step 1 helpers ───────────────────────────────────────────────────────

  Future<void> _loadMatches() async {
    setState(() { _matchesLoading = true; _matchesError = null; });
    try {
      final results = await Future.wait([_fetchMatches(), ApiService.getTournaments()]);
      if (mounted) setState(() {
        _matches = results[0] as List<dynamic>;
        _tournaments = (results[1] as List<dynamic>).cast<String>();
        _matchesLoading = false;
      });
    } catch (e) {
      if (mounted) setState(() { _matchesError = e.toString().replaceFirst('Exception: ', ''); _matchesLoading = false; });
    }
  }

  Future<List<dynamic>> _fetchMatches() async {
    final (from, to) = _dateRange;
    return ApiService.getMatches(
      search: _searchCtrl.text.trim().isEmpty ? null : _searchCtrl.text.trim(),
      from: from, to: to, tournament: _selectedTournament,
    );
  }

  Future<void> _reloadMatches() async {
    setState(() { _matchesLoading = true; _matchesError = null; });
    try {
      final matches = await _fetchMatches();
      if (mounted) setState(() { _matches = matches; _matchesLoading = false; });
    } catch (e) {
      if (mounted) setState(() { _matchesError = e.toString().replaceFirst('Exception: ', ''); _matchesLoading = false; });
    }
  }

  (DateTime?, DateTime?) get _dateRange {
    final now = DateTime.now();
    switch (_dateFilter) {
      case _DateFilter.today:
        final s = DateTime(now.year, now.month, now.day);
        return (s, s.add(const Duration(days: 1)));
      case _DateFilter.thisWeek:
        final s = now.subtract(Duration(days: now.weekday - 1));
        return (DateTime(s.year, s.month, s.day), s.add(const Duration(days: 7)));
      case _DateFilter.thisMonth:
        return (DateTime(now.year, now.month, 1), DateTime(now.year, now.month + 1, 1));
      case _DateFilter.all: return (null, null);
    }
  }

  Future<void> _showSeedPicker() async {
    final picked = await showModalBottomSheet<(int, int, String)>(
      context: context,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      builder: (ctx) => Padding(
        padding: const EdgeInsets.fromLTRB(24, 16, 24, 32),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Center(child: Container(width: 40, height: 4, decoration: BoxDecoration(color: Colors.black26, borderRadius: BorderRadius.circular(2)))),
          const SizedBox(height: 20),
          const Text('Load Tournament', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18)),
          const SizedBox(height: 6),
          const Text('Fixtures are adjusted to the current year for UAT', style: TextStyle(color: Colors.black38, fontSize: 12)),
          const SizedBox(height: 20),
          ..._seedableTournaments.map((t) => Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: InkWell(
              borderRadius: BorderRadius.circular(14),
              onTap: () => Navigator.pop(ctx, t),
              child: Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(color: Colors.grey.shade100, borderRadius: BorderRadius.circular(14), border: Border.all(color: Colors.black12)),
                child: Row(children: [
                  const Icon(Icons.emoji_events_outlined, color: Colors.amber, size: 22),
                  const SizedBox(width: 14),
                  Expanded(child: Text(t.$3, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15))),
                  const Icon(Icons.chevron_right, color: Colors.black38),
                ]),
              ),
            ),
          )),
        ]),
      ),
    );
    if (picked == null || !mounted) return;

    final confirmed = await AppDialog.confirm(context,
      title: 'Load ${picked.$3}',
      message: 'This will import all fixtures from ${picked.$3} with dates adjusted to ${DateTime.now().year}.',
      confirmLabel: 'Import',
    );
    if (!confirmed || !mounted) return;

    setState(() => _matchesLoading = true);
    try {
      final res = await ApiService.seedTournament(picked.$1, picked.$2, picked.$3);
      await _loadMatches();
      if (mounted) AppDialog.success(context, title: 'Fixtures Loaded', message: res['message'] as String? ?? 'Done.');
    } catch (e) {
      if (mounted) {
        setState(() => _matchesLoading = false);
        AppDialog.error(context, title: 'Import Failed', message: e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  void _selectMatch(Map<String, dynamic> match) {
    setState(() { _selectedMatch = match; _step = 1; });
    _loadFriends();
  }

  // ─── Step 2 helpers ───────────────────────────────────────────────────────

  Future<void> _loadFriends() async {
    setState(() => _friendsLoading = true);
    try {
      final friends = await ApiService.getFriends();
      if (mounted) setState(() { _friends = friends; _friendsLoading = false; });
    } catch (e) {
      if (mounted) setState(() { _friendsLoading = false; });
    }
  }

  Future<void> _previewChallenge() async {
    if (_selectedReceiverId == null) {
      AppDialog.warning(context, title: 'Select a friend', message: 'Pick who you want to challenge.');
      return;
    }
    final wager = double.tryParse(_wagerCtrl.text.trim()) ?? 0;
    setState(() => _confirming = true);
    try {
      final preview = await ApiService.previewChallenge(
        _selectedReceiverId!, _selectedMatch!['id'] as String, _prediction, wager, market: _market,
      );
      if (mounted) setState(() { _preview = preview; _confirming = false; _step = 2; });
    } catch (e) {
      if (mounted) {
        setState(() => _confirming = false);
        AppDialog.error(context, title: 'Preview Failed', message: e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  // ─── Step 3 helpers ───────────────────────────────────────────────────────

  Future<void> _confirmChallenge() async {
    setState(() => _confirming = true);
    try {
      final wager = double.tryParse(_wagerCtrl.text.trim()) ?? 0;
      await ApiService.createChallenge(
        _selectedReceiverId!, _selectedMatch!['id'] as String, _prediction, wager, market: _market,
      );
      if (mounted) {
        Navigator.pop(context, true); // return true = refresh challenges list
        AppDialog.success(context, title: 'Challenge Sent!', message: 'Waiting for ${_selectedReceiverName ?? 'your friend'} to accept.');
      }
    } catch (e) {
      if (mounted) {
        setState(() => _confirming = false);
        AppDialog.error(context, title: 'Failed', message: e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  // ─── Shared helpers ───────────────────────────────────────────────────────

  String _fmtDate(String? iso) {
    if (iso == null) return 'TBD';
    try {
      final d = DateTime.parse(iso).toLocal();
      final months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      return '${d.day} ${months[d.month - 1]} ${d.year}  ${d.hour.toString().padLeft(2,'0')}:${d.minute.toString().padLeft(2,'0')}';
    } catch (_) { return iso!; }
  }

  // ─── Build ────────────────────────────────────────────────────────────────

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final titles = ['Pick a Match', 'Challenge Details', 'Review & Send'];

    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(
        title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(titles[_step], style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
          Text('Step ${_step + 1} of 3', style: const TextStyle(fontSize: 11, color: Colors.white70)),
        ]),
        leading: IconButton(
          icon: const Icon(Icons.close),
          onPressed: () => Navigator.pop(context),
        ),
      ),
      body: Column(children: [
        // Step progress bar
        _StepBar(current: _step),
        Expanded(child: IndexedStack(
          index: _step,
          children: [
            _buildStep1(cs),
            _buildStep2(cs),
            _buildStep3(cs),
          ],
        )),
      ]),
    );
  }

  // ─── Step 1: Match Picker ─────────────────────────────────────────────────

  Widget _buildStep1(ColorScheme cs) {
    return Stack(children: [
      Column(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
          child: Column(children: [
            TextField(
              controller: _searchCtrl,
              decoration: InputDecoration(
                hintText: 'Search teams…',
                prefixIcon: const Icon(Icons.search, size: 20),
                suffixIcon: _searchCtrl.text.isNotEmpty
                    ? IconButton(icon: const Icon(Icons.clear, size: 18), onPressed: () { _searchCtrl.clear(); _reloadMatches(); })
                    : null,
                contentPadding: const EdgeInsets.symmetric(vertical: 10),
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
                filled: true, fillColor: cs.surface.withOpacity(0.6),
              ),
              onSubmitted: (_) => _reloadMatches(),
              textInputAction: TextInputAction.search,
            ),
            const SizedBox(height: 10),
            SizedBox(
              height: 34,
              child: ListView(scrollDirection: Axis.horizontal, children: [
                _chip(cs, 'All', _selectedTournament == null, () { setState(() => _selectedTournament = null); _reloadMatches(); }),
                ..._tournaments.map((t) => _chip(cs, t, _selectedTournament == t, () { setState(() => _selectedTournament = t); _reloadMatches(); })),
                if (_tournaments.isNotEmpty) ...[
                  const SizedBox(width: 8),
                  Container(width: 1, height: 28, color: Colors.black12, margin: const EdgeInsets.only(right: 8, top: 3)),
                ],
                ...{_DateFilter.all: 'Any Date', _DateFilter.today: 'Today', _DateFilter.thisWeek: 'This Week', _DateFilter.thisMonth: 'This Month'}
                    .entries.map((e) => _chip(cs, e.value, _dateFilter == e.key, () { setState(() => _dateFilter = e.key); _reloadMatches(); })),
              ]),
            ),
          ]),
        ),
        Expanded(
          child: _matchesLoading
              ? const Center(child: CircularProgressIndicator())
              : _matchesError != null
                  ? Center(child: Text(_matchesError!, style: const TextStyle(color: Colors.redAccent)))
                  : RefreshIndicator(
                      onRefresh: _loadMatches,
                      child: _matches.isEmpty
                          ? ListView(children: [
                              const SizedBox(height: 100),
                              Center(child: Column(children: [
                                Icon(Icons.stadium_outlined, size: 64, color: cs.onSurface.withOpacity(0.3)),
                                const SizedBox(height: 16),
                                Text('No matches found', style: TextStyle(color: cs.onSurface.withOpacity(0.5))),
                                const SizedBox(height: 8),
                                Text('Tap ↓ to load tournament fixtures', style: TextStyle(fontSize: 12, color: cs.onSurface.withOpacity(0.3))),
                              ])),
                            ])
                          : ListView.builder(
                              padding: const EdgeInsets.fromLTRB(16, 12, 16, 90),
                              itemCount: _matches.length,
                              itemBuilder: (_, i) => _matchCard(_matches[i] as Map<String, dynamic>, cs),
                            ),
                    ),
        ),
      ]),
      // Seed FAB
      Positioned(
        right: 20, bottom: 20,
        child: FloatingActionButton(
          heroTag: 'seed',
          onPressed: _showSeedPicker,
          backgroundColor: Colors.teal,
          tooltip: 'Load tournament fixtures',
          child: const Icon(Icons.download_outlined, color: Colors.white),
        ),
      ),
    ]);
  }

  Widget _matchCard(Map<String, dynamic> match, ColorScheme cs) {
    final status = match['status'] as String;
    final isScheduled = status == 'SCHEDULED';
    final statusColor = isScheduled ? Colors.blue : status == 'LIVE' ? Colors.red : status == 'FINISHED' ? Colors.green : Colors.grey;
    final tournament = match['tournament'] as String?;

    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      decoration: BoxDecoration(
        color: cs.surface.withOpacity(0.6),
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: isScheduled ? cs.primary.withOpacity(0.4) : Colors.black12),
      ),
      child: Material(
        color: Colors.transparent,
        borderRadius: BorderRadius.circular(18),
        child: InkWell(
          borderRadius: BorderRadius.circular(18),
          onTap: isScheduled ? () => _selectMatch(match) : null,
          child: Padding(
            padding: const EdgeInsets.all(18),
            child: Column(children: [
              Row(children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(color: statusColor.withOpacity(0.2), borderRadius: BorderRadius.circular(20)),
                  child: Text(
                    isScheduled ? 'Upcoming' : status == 'LIVE' ? 'Ongoing' : status == 'FINISHED' ? 'Completed' : 'Cancelled',
                    style: TextStyle(color: statusColor, fontSize: 11, fontWeight: FontWeight.bold),
                  ),
                ),
                const SizedBox(width: 8),
                if (tournament != null)
                  Expanded(child: Text(tournament, style: TextStyle(color: cs.onSurface.withOpacity(0.4), fontSize: 11), overflow: TextOverflow.ellipsis))
                else const Spacer(),
              ]),
              const SizedBox(height: 16),
              Row(children: [
                Expanded(child: Column(children: [
                  const Icon(Icons.home, size: 20, color: Colors.blue),
                  const SizedBox(height: 6),
                  Text(match['homeTeam'] as String, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15), textAlign: TextAlign.center),
                  const Text('HOME', style: TextStyle(fontSize: 10, color: Colors.blue)),
                ])),
                const Text('VS', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 18, color: Colors.black54)),
                Expanded(child: Column(children: [
                  const Icon(Icons.flight_land, size: 20, color: Colors.orange),
                  const SizedBox(height: 6),
                  Text(match['awayTeam'] as String, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15), textAlign: TextAlign.center),
                  const Text('AWAY', style: TextStyle(fontSize: 10, color: Colors.orange)),
                ])),
              ]),
              const SizedBox(height: 14),
              Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                Icon(Icons.schedule, size: 13, color: cs.onSurface.withOpacity(0.45)),
                const SizedBox(width: 5),
                Text(_fmtDate(match['startTime'] as String?), style: TextStyle(fontSize: 12, color: cs.onSurface.withOpacity(0.55))),
              ]),
              if (isScheduled) ...[
                const SizedBox(height: 10),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  decoration: BoxDecoration(
                    gradient: LinearGradient(colors: [cs.primary.withOpacity(0.3), cs.tertiary.withOpacity(0.3)]),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Center(child: Text('Tap to select this match →', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600))),
                ),
              ],
            ]),
          ),
        ),
      ),
    );
  }

  Widget _chip(ColorScheme cs, String label, bool selected, VoidCallback onTap) => Padding(
    padding: const EdgeInsets.only(right: 8),
    child: FilterChip(
      label: Text(label, style: TextStyle(fontSize: 12, fontWeight: selected ? FontWeight.bold : FontWeight.normal)),
      selected: selected,
      onSelected: (_) => onTap(),
      showCheckmark: false,
      selectedColor: cs.primary.withOpacity(0.3),
      backgroundColor: cs.surface.withOpacity(0.5),
      side: BorderSide(color: selected ? cs.primary : Colors.black12),
    ),
  );

  // ─── Step 2: Challenge Details ─────────────────────────────────────────────

  Widget _buildStep2(ColorScheme cs) {
    if (_selectedMatch == null) return const SizedBox.shrink();
    final match = _selectedMatch!;

    return SingleChildScrollView(
      padding: const EdgeInsets.all(20),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        // Selected match summary
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(color: cs.surface.withOpacity(0.5), borderRadius: BorderRadius.circular(16), border: Border.all(color: Colors.black12)),
          child: Row(children: [
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${match['homeTeam']} vs ${match['awayTeam']}', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
              const SizedBox(height: 4),
              Text(_fmtDate(match['startTime'] as String?), style: const TextStyle(color: Colors.black38, fontSize: 12)),
              if (match['tournament'] != null)
                Text(match['tournament'] as String, style: const TextStyle(color: Colors.black38, fontSize: 11)),
            ])),
            TextButton(
              onPressed: () => setState(() => _step = 0),
              child: const Text('Change', style: TextStyle(fontSize: 12)),
            ),
          ]),
        ),
        const SizedBox(height: 24),

        // Opponent picker
        const Text('Challenge', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
        const SizedBox(height: 12),
        _friendsLoading
            ? const Center(child: Padding(padding: EdgeInsets.all(16), child: CircularProgressIndicator()))
            : _friends.isEmpty
                ? Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(color: cs.surface.withOpacity(0.4), borderRadius: BorderRadius.circular(14)),
                    child: const Text('No friends yet. Add friends from the Friends tab first.', style: TextStyle(color: Colors.black54)),
                  )
                : Column(
                    children: _friends.map((f) {
                      final fm = f as Map<String, dynamic>;
                      final isSelected = _selectedReceiverId == fm['id'];
                      return GestureDetector(
                        onTap: () => setState(() { _selectedReceiverId = fm['id'] as String; _selectedReceiverName = fm['username'] as String; }),
                        child: Container(
                          margin: const EdgeInsets.only(bottom: 8),
                          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                          decoration: BoxDecoration(
                            color: isSelected ? cs.primary.withOpacity(0.15) : cs.surface.withOpacity(0.4),
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(color: isSelected ? cs.primary : Colors.black12),
                          ),
                          child: Row(children: [
                            CircleAvatar(radius: 18, backgroundColor: cs.primary.withOpacity(0.2), child: Text((fm['username'] as String)[0].toUpperCase(), style: TextStyle(color: cs.primary, fontWeight: FontWeight.bold))),
                            const SizedBox(width: 12),
                            Expanded(child: Text(fm['username'] as String, style: const TextStyle(fontWeight: FontWeight.w600))),
                            if (isSelected) Icon(Icons.check_circle, color: cs.primary, size: 20),
                          ]),
                        ),
                      );
                    }).toList(),
                  ),
        const SizedBox(height: 24),

        // Market
        const Text('Market', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
        const SizedBox(height: 12),
        Wrap(spacing: 8, runSpacing: 8, children: kMarketNames.entries.map((e) => ChoiceChip(
          label: Text(e.value, style: const TextStyle(fontSize: 12)),
          selected: _market == e.key,
          selectedColor: cs.primary.withOpacity(0.2),
          onSelected: (_) => setState(() { _market = e.key; _prediction = marketOptions(e.key).first; }),
        )).toList()),
        const SizedBox(height: 24),

        // Prediction
        const Text('Your Prediction', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
        const SizedBox(height: 12),
        Row(children: [
          for (final (i, o) in marketOptions(_market).indexed) ...[
            if (i > 0) const SizedBox(width: 8),
            _predBtn(cs, o, '${predictionEmoji(o)} ${o == 'HOME_WIN' ? match['homeTeam'] : o == 'AWAY_WIN' ? match['awayTeam'] : predictionLabel(o)}'),
          ],
        ]),
        const SizedBox(height: 8),
        Text(
          'You win only if your pick is right — otherwise ${_selectedReceiverName ?? 'your pal'} wins.'
          '${_market == 'MATCH_RESULT' ? '' : ' Settled on the 90-minute score.'}',
          style: const TextStyle(fontSize: 11, color: Colors.black45),
        ),
        const SizedBox(height: 24),

        // Wager
        const Text('Wager Amount (M)', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
        const SizedBox(height: 12),
        TextField(
          controller: _wagerCtrl,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: InputDecoration(
            prefixText: 'M ',
            hintText: '0.00',
            filled: true,
            fillColor: cs.surface.withOpacity(0.5),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
            enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: cs.primary.withOpacity(0.3))),
          ),
        ),
        const SizedBox(height: 32),

        SizedBox(
          width: double.infinity,
          child: ElevatedButton(
            onPressed: (_confirming || _friends.isEmpty) ? null : _previewChallenge,
            style: ElevatedButton.styleFrom(
              backgroundColor: cs.primary,
              foregroundColor: Colors.white,
              padding: const EdgeInsets.symmetric(vertical: 16),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            ),
            child: _confirming
                ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                : const Text('Preview Challenge →', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
          ),
        ),
      ]),
    );
  }

  Widget _predBtn(ColorScheme cs, String value, String label) {
    final selected = _prediction == value;
    return Expanded(child: GestureDetector(
      onTap: () => setState(() => _prediction = value),
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 12),
        decoration: BoxDecoration(
          color: selected ? cs.primary.withOpacity(0.2) : cs.surface.withOpacity(0.4),
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: selected ? cs.primary : Colors.black12, width: selected ? 1.5 : 1),
        ),
        child: Text(label, textAlign: TextAlign.center, style: TextStyle(fontSize: 11, fontWeight: selected ? FontWeight.bold : FontWeight.normal, color: selected ? cs.primary : Colors.black54)),
      ),
    ));
  }

  // ─── Step 3: Review Slip ──────────────────────────────────────────────────

  Widget _buildStep3(ColorScheme cs) {
    if (_preview == null || _selectedMatch == null) return const SizedBox.shrink();
    final match = _selectedMatch!;
    final wager = double.tryParse(_wagerCtrl.text.trim()) ?? 0;
    final winnings = (wager * 2 * 0.9);

    return SingleChildScrollView(
      padding: const EdgeInsets.all(20),
      child: Column(children: [
        // Match
        _slipCard(cs, Column(children: [
          Row(children: [
            if (match['tournament'] != null)
              _badge(match['tournament'] as String, cs.primary),
            const Spacer(),
            _badge('Upcoming', Colors.blue),
          ]),
          const SizedBox(height: 20),
          Row(children: [
            Expanded(child: Column(children: [
              const Icon(Icons.home, size: 24, color: Colors.blue),
              const SizedBox(height: 8),
              Text(match['homeTeam'] as String, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16), textAlign: TextAlign.center),
              const Text('HOME', style: TextStyle(fontSize: 10, color: Colors.blue)),
            ])),
            const Text('VS', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 20, color: Colors.black38)),
            Expanded(child: Column(children: [
              const Icon(Icons.flight_land, size: 24, color: Colors.orange),
              const SizedBox(height: 8),
              Text(match['awayTeam'] as String, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16), textAlign: TextAlign.center),
              const Text('AWAY', style: TextStyle(fontSize: 10, color: Colors.orange)),
            ])),
          ]),
          const SizedBox(height: 14),
          Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            const Icon(Icons.schedule, size: 13, color: Colors.black38),
            const SizedBox(width: 5),
            Text(_fmtDate(match['startTime'] as String?), style: const TextStyle(fontSize: 12, color: Colors.black54)),
          ]),
        ])),
        const SizedBox(height: 16),

        // Challenge details
        _slipCard(cs, Column(children: [
          _slipRow('Challenging', _selectedReceiverName ?? '?'),
          const Divider(color: Colors.black12, height: 20),
          _slipRow('Market', marketName(_market)),
          const Divider(color: Colors.black12, height: 20),
          _slipRow('Your Prediction', predictionLabel(_prediction, home: match['homeTeam'] as String?, away: match['awayTeam'] as String?)),
          const Divider(color: Colors.black12, height: 20),
          _slipRow('Wager', wager > 0 ? 'M ${wager.toStringAsFixed(2)}' : 'Friendly'),
          if (wager > 0) ...[
            const Divider(color: Colors.black12, height: 20),
            _slipRow('If you win', 'M ${winnings.toStringAsFixed(2)}', color: Colors.greenAccent),
            const SizedBox(height: 4),
            Text('(90% of pot after 10% platform fee)', style: TextStyle(color: cs.onSurface.withOpacity(0.35), fontSize: 11), textAlign: TextAlign.right),
          ],
        ])),
        const SizedBox(height: 24),

        Row(children: [
          Expanded(child: OutlinedButton(
            onPressed: _confirming ? null : () => setState(() => _step = 1),
            style: OutlinedButton.styleFrom(
              foregroundColor: Colors.black54,
              side: const BorderSide(color: Colors.black26),
              padding: const EdgeInsets.symmetric(vertical: 14),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            ),
            child: const Text('← Edit'),
          )),
          const SizedBox(width: 12),
          Expanded(flex: 2, child: ElevatedButton(
            onPressed: _confirming ? null : _confirmChallenge,
            style: ElevatedButton.styleFrom(
              backgroundColor: Colors.green,
              foregroundColor: Colors.white,
              padding: const EdgeInsets.symmetric(vertical: 14),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            ),
            child: _confirming
                ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                : const Text('Confirm & Send Challenge', style: TextStyle(fontWeight: FontWeight.bold)),
          )),
        ]),
        const SizedBox(height: 20),
      ]),
    );
  }

  Widget _slipCard(ColorScheme cs, Widget child) => Container(
    width: double.infinity,
    padding: const EdgeInsets.all(18),
    decoration: BoxDecoration(
      color: cs.surface.withOpacity(0.6),
      borderRadius: BorderRadius.circular(18),
      border: Border.all(color: Colors.black12),
    ),
    child: child,
  );

  Widget _badge(String label, Color color) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
    decoration: BoxDecoration(color: color.withOpacity(0.15), borderRadius: BorderRadius.circular(20)),
    child: Text(label, style: TextStyle(color: color, fontSize: 11, fontWeight: FontWeight.bold)),
  );

  Widget _slipRow(String label, String value, {Color? color}) => Row(
    mainAxisAlignment: MainAxisAlignment.spaceBetween,
    children: [
      Text(label, style: const TextStyle(color: Colors.black54, fontSize: 13)),
      Text(value, style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14, color: color)),
    ],
  );
}

// ─── Step progress indicator ──────────────────────────────────────────────────

class _StepBar extends StatelessWidget {
  final int current;
  const _StepBar({required this.current});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Container(
      color: Colors.grey.shade100,
      padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
      child: Row(children: List.generate(3, (i) {
        final done = i < current;
        final active = i == current;
        return Expanded(child: Row(children: [
          Expanded(child: AnimatedContainer(
            duration: const Duration(milliseconds: 300),
            height: 4,
            decoration: BoxDecoration(
              color: done || active ? cs.primary : Colors.black12,
              borderRadius: BorderRadius.circular(2),
            ),
          )),
          if (i < 2) const SizedBox(width: 4),
        ]));
      })),
    );
  }
}
