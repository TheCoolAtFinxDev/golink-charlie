import 'package:flutter/material.dart';
import 'package:golink_app/services/api_service.dart';
import 'package:golink_app/screens/create_challenge_screen.dart';
import 'package:golink_app/utils/app_dialog.dart';

enum _DateFilter { all, today, thisWeek, thisMonth }

// Known tournaments available to seed — leagueId, season, display name
const _seedableTournaments = [
  (4,  2024, 'UEFA Euro 2024'),
  (9,  2024, 'Copa America 2024'),
];

class MatchesScreen extends StatefulWidget {
  const MatchesScreen({super.key});
  @override
  State<MatchesScreen> createState() => _MatchesScreenState();
}

class _MatchesScreenState extends State<MatchesScreen> {
  List<dynamic> _matches = [];
  List<String> _tournaments = [];
  bool _loading = true;
  String? _error;

  final _searchController = TextEditingController();
  _DateFilter _dateFilter = _DateFilter.all;
  String? _selectedTournament;

  @override
  void initState() {
    super.initState();
    _loadAll();
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _loadAll() async {
    setState(() { _loading = true; _error = null; });
    try {
      final results = await Future.wait([
        _fetchMatches(),
        ApiService.getTournaments(),
      ]);
      if (mounted) {
        setState(() {
          _matches = results[0] as List<dynamic>;
          _tournaments = (results[1] as List<dynamic>).map((e) => e as String).toList();
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) setState(() { _error = e.toString().replaceFirst('Exception: ', ''); _loading = false; });
    }
  }

  Future<List<dynamic>> _fetchMatches() async {
    final (from, to) = _dateRange;
    return ApiService.getMatches(
      search: _searchController.text.trim().isEmpty ? null : _searchController.text.trim(),
      from: from,
      to: to,
      tournament: _selectedTournament,
    );
  }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    try {
      final matches = await _fetchMatches();
      if (mounted) setState(() { _matches = matches; _loading = false; });
    } catch (e) {
      if (mounted) setState(() { _error = e.toString().replaceFirst('Exception: ', ''); _loading = false; });
    }
  }

  (DateTime?, DateTime?) get _dateRange {
    final now = DateTime.now();
    switch (_dateFilter) {
      case _DateFilter.today:
        final start = DateTime(now.year, now.month, now.day);
        return (start, start.add(const Duration(days: 1)));
      case _DateFilter.thisWeek:
        final start = now.subtract(Duration(days: now.weekday - 1));
        return (DateTime(start.year, start.month, start.day), start.add(const Duration(days: 7)));
      case _DateFilter.thisMonth:
        return (DateTime(now.year, now.month, 1), DateTime(now.year, now.month + 1, 1));
      case _DateFilter.all:
        return (null, null);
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
                decoration: BoxDecoration(
                  color: Colors.white.withOpacity(0.06),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: Colors.white12),
                ),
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

    final confirmed = await AppDialog.confirm(
      context,
      title: 'Load ${picked.$3}',
      message: 'This will import all fixtures from ${picked.$3} with dates adjusted to ${DateTime.now().year}.',
      confirmLabel: 'Import',
    );
    if (!confirmed || !mounted) return;

    setState(() { _loading = true; });
    try {
      final res = await ApiService.seedTournament(picked.$1, picked.$2, picked.$3);
      await _loadAll();
      if (mounted) AppDialog.success(context, title: 'Fixtures Loaded', message: res['message'] as String? ?? 'Done.');
    } catch (e) {
      if (mounted) {
        setState(() { _loading = false; });
        AppDialog.error(context, title: 'Import Failed', message: e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
          child: Column(children: [
            // Search bar
            TextField(
              controller: _searchController,
              decoration: InputDecoration(
                hintText: 'Search teams…',
                prefixIcon: const Icon(Icons.search, size: 20),
                suffixIcon: _searchController.text.isNotEmpty
                    ? IconButton(icon: const Icon(Icons.clear, size: 18), onPressed: () { _searchController.clear(); _load(); })
                    : null,
                contentPadding: const EdgeInsets.symmetric(vertical: 10),
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
                filled: true,
                fillColor: cs.surface.withOpacity(0.6),
              ),
              onSubmitted: (_) => _load(),
              textInputAction: TextInputAction.search,
            ),
            const SizedBox(height: 10),
            // Tournament + date filter chips
            SizedBox(
              height: 34,
              child: ListView(
                scrollDirection: Axis.horizontal,
                children: [
                  // "All tournaments" chip
                  _filterChip(cs, 'All', _selectedTournament == null, () {
                    setState(() => _selectedTournament = null);
                    _load();
                  }),
                  // One chip per loaded tournament
                  ..._tournaments.map((t) => _filterChip(cs, t, _selectedTournament == t, () {
                    setState(() => _selectedTournament = t);
                    _load();
                  })),
                  const SizedBox(width: 8),
                  // Divider
                  if (_tournaments.isNotEmpty) Container(width: 1, height: 28, color: Colors.white12, margin: const EdgeInsets.only(right: 8, top: 3)),
                  // Date filters
                  ..._DateFilter.values.map((f) {
                    final labels = {_DateFilter.all: 'Any Date', _DateFilter.today: 'Today', _DateFilter.thisWeek: 'This Week', _DateFilter.thisMonth: 'This Month'};
                    return _filterChip(cs, labels[f]!, f == _dateFilter, () {
                      setState(() => _dateFilter = f);
                      _load();
                    });
                  }),
                ],
              ),
            ),
          ]),
        ),

        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _error != null
                  ? Center(child: Text(_error!, style: const TextStyle(color: Colors.redAccent)))
                  : Stack(children: [
                      RefreshIndicator(
                        onRefresh: _loadAll,
                        child: _matches.isEmpty
                            ? ListView(children: [
                                const SizedBox(height: 120),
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
                                itemBuilder: (ctx, i) => _matchCard(_matches[i] as Map<String, dynamic>, cs),
                              ),
                      ),
                      Positioned(
                        right: 20,
                        bottom: 20,
                        child: FloatingActionButton(
                          heroTag: 'seed',
                          onPressed: _showSeedPicker,
                          backgroundColor: Colors.teal,
                          tooltip: 'Load tournament fixtures',
                          child: const Icon(Icons.download_outlined, color: Colors.white),
                        ),
                      ),
                    ]),
        ),
      ],
    );
  }

  Widget _filterChip(ColorScheme cs, String label, bool selected, VoidCallback onTap) {
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: FilterChip(
        label: Text(label, style: TextStyle(fontSize: 12, fontWeight: selected ? FontWeight.bold : FontWeight.normal)),
        selected: selected,
        onSelected: (_) => onTap(),
        showCheckmark: false,
        selectedColor: cs.primary.withOpacity(0.3),
        backgroundColor: cs.surface.withOpacity(0.5),
        side: BorderSide(color: selected ? cs.primary : Colors.white12),
      ),
    );
  }

  Widget _matchCard(Map<String, dynamic> match, ColorScheme cs) {
    final status = match['status'] as String;
    final statusColor = _statusColor(status);
    final isScheduled = status == 'SCHEDULED';
    final tournament = match['tournament'] as String?;

    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      decoration: BoxDecoration(
        color: cs.surface.withOpacity(0.6),
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: statusColor.withOpacity(0.3)),
      ),
      child: Material(
        color: Colors.transparent,
        borderRadius: BorderRadius.circular(18),
        child: InkWell(
          borderRadius: BorderRadius.circular(18),
          onTap: isScheduled ? () => Navigator.push(context, MaterialPageRoute(builder: (_) => CreateChallengeScreen(match: match))) : null,
          child: Padding(
            padding: const EdgeInsets.all(18),
            child: Column(children: [
              Row(children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(color: statusColor.withOpacity(0.2), borderRadius: BorderRadius.circular(20)),
                  child: Text(_matchLabel(status), style: TextStyle(color: statusColor, fontSize: 11, fontWeight: FontWeight.bold)),
                ),
                const SizedBox(width: 8),
                if (tournament != null)
                  Expanded(
                    child: Text(tournament, style: TextStyle(color: cs.onSurface.withOpacity(0.4), fontSize: 11), overflow: TextOverflow.ellipsis),
                  )
                else
                  const Spacer(),
                Icon(Icons.sports_soccer, color: cs.onSurface.withOpacity(0.4), size: 16),
              ]),
              const SizedBox(height: 16),
              Row(children: [
                Expanded(child: Column(children: [
                  const Icon(Icons.home, size: 20, color: Colors.blue),
                  const SizedBox(height: 6),
                  Text(match['homeTeam'] as String, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15), textAlign: TextAlign.center),
                  const Text('HOME', style: TextStyle(fontSize: 10, color: Colors.blue)),
                ])),
                Column(children: [
                  const Text('VS', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 18, color: Colors.white54)),
                  if (match['outcome'] != null)
                    Container(
                      margin: const EdgeInsets.only(top: 4),
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                      decoration: BoxDecoration(color: Colors.green.withOpacity(0.2), borderRadius: BorderRadius.circular(10)),
                      child: Text((match['outcome'] as String).replaceAll('_', ' '), style: const TextStyle(color: Colors.green, fontSize: 10)),
                    ),
                ]),
                Expanded(child: Column(children: [
                  const Icon(Icons.flight_land, size: 20, color: Colors.orange),
                  const SizedBox(height: 6),
                  Text(match['awayTeam'] as String, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15), textAlign: TextAlign.center),
                  const Text('AWAY', style: TextStyle(fontSize: 10, color: Colors.orange)),
                ])),
              ]),
              const SizedBox(height: 14),
              // Kickoff date row
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(Icons.schedule, size: 13, color: cs.onSurface.withOpacity(0.45)),
                  const SizedBox(width: 5),
                  Text(_fmtKickoff(match['startTime'] as String?), style: TextStyle(fontSize: 12, color: cs.onSurface.withOpacity(0.55))),
                ],
              ),
              const SizedBox(height: 10),
              if (isScheduled)
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  decoration: BoxDecoration(
                    gradient: LinearGradient(colors: [cs.primary.withOpacity(0.3), cs.tertiary.withOpacity(0.3)]),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Center(child: Text('Tap to challenge a friend', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600))),
                )
              else if (status == 'LIVE')
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  decoration: BoxDecoration(color: Colors.red.withOpacity(0.15), borderRadius: BorderRadius.circular(10)),
                  child: const Center(child: Text('● LIVE', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: Colors.red))),
                ),
            ]),
          ),
        ),
      ),
    );
  }

  String _fmtKickoff(String? iso) {
    if (iso == null) return 'TBD';
    try {
      final d = DateTime.parse(iso).toLocal();
      final months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      final hh = d.hour.toString().padLeft(2,'0');
      final mm = d.minute.toString().padLeft(2,'0');
      return '${d.day} ${months[d.month - 1]} ${d.year}  $hh:$mm';
    } catch (_) { return iso; }
  }

  String _matchLabel(String status) {
    switch (status) {
      case 'SCHEDULED': return 'Upcoming';
      case 'LIVE':      return 'Ongoing';
      case 'FINISHED':  return 'Completed';
      case 'CANCELLED': return 'Cancelled';
      default:          return status;
    }
  }

  Color _statusColor(String status) {
    switch (status) {
      case 'LIVE':      return Colors.red;
      case 'FINISHED':  return Colors.green;
      case 'CANCELLED': return Colors.grey;
      default:          return Colors.blue;
    }
  }
}
