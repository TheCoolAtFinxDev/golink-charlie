import 'package:flutter/material.dart';
import 'package:golink_app/services/api_service.dart';
import 'package:golink_app/screens/challenge_slip_screen.dart';
import 'package:golink_app/utils/app_dialog.dart';

class CreateChallengeScreen extends StatefulWidget {
  final Map<String, dynamic> match;
  const CreateChallengeScreen({super.key, required this.match});
  @override
  State<CreateChallengeScreen> createState() => _CreateChallengeScreenState();
}

class _CreateChallengeScreenState extends State<CreateChallengeScreen> {
  List<dynamic> _friends = [];
  String? _selectedFriendId;
  String _prediction = 'HOME_WIN';
  final _wagerCtrl = TextEditingController(text: '0');
  bool _loading = false;
  bool _loadingFriends = true;

  final _predictions = ['HOME_WIN', 'AWAY_WIN', 'DRAW'];

  @override
  void initState() {
    super.initState();
    _loadFriends();
  }

  @override
  void dispose() {
    _wagerCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadFriends() async {
    try {
      final friends = await ApiService.getFriends();
      setState(() { _friends = friends; _loadingFriends = false; });
    } catch (_) {
      setState(() { _loadingFriends = false; });
    }
  }

  Future<void> _submit() async {
    if (_selectedFriendId == null) {
      AppDialog.warning(context, title: 'Select a Friend', message: 'Please choose an opponent before sending the challenge.');
      return;
    }
    final wager = double.tryParse(_wagerCtrl.text) ?? 0;
    setState(() { _loading = true; });
    try {
      // Preview: verify live match status before showing the confirmation slip
      final preview = await ApiService.previewChallenge(
        _selectedFriendId!,
        widget.match['id'] as String,
        _prediction,
        wager,
      );
      if (!mounted) return;
      Navigator.push(
        context,
        MaterialPageRoute(builder: (_) => ChallengeSlipScreen(preview: preview)),
      );
    } catch (e) {
      if (mounted) {
        AppDialog.error(context, title: 'Cannot Create Challenge', message: e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() { _loading = false; });
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final match = widget.match;

    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(title: const Text('New Challie')),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              gradient: LinearGradient(colors: [cs.primary.withOpacity(0.3), cs.tertiary.withOpacity(0.2)]),
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: cs.primary.withOpacity(0.3)),
            ),
            child: Row(children: [
              Expanded(child: Text(match['homeTeam'] as String, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16), textAlign: TextAlign.center)),
              const Padding(padding: EdgeInsets.symmetric(horizontal: 12), child: Text('VS', style: TextStyle(fontWeight: FontWeight.w900, color: Colors.black54))),
              Expanded(child: Text(match['awayTeam'] as String, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16), textAlign: TextAlign.center)),
            ]),
          ),
          const SizedBox(height: 24),
          const Text('Select Friend', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
          const SizedBox(height: 10),
          _loadingFriends
              ? const Center(child: CircularProgressIndicator())
              : _friends.isEmpty
                  ? Container(
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(color: cs.surface.withOpacity(0.4), borderRadius: BorderRadius.circular(12)),
                      child: const Text('No friends yet. Add friends from your profile.', style: TextStyle(color: Colors.orange)),
                    )
                  : Container(
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      decoration: BoxDecoration(
                        color: cs.surface.withOpacity(0.5),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: cs.primary.withOpacity(0.3)),
                      ),
                      child: DropdownButtonHideUnderline(
                        child: DropdownButton<String>(
                          value: _selectedFriendId,
                          hint: const Text('Choose opponent'),
                          isExpanded: true,
                          dropdownColor: Colors.white,
                          items: _friends.map((f) {
                            final friend = f as Map<String, dynamic>;
                            return DropdownMenuItem<String>(
                              value: friend['id'] as String,
                              child: Text(friend['username'] as String),
                            );
                          }).toList(),
                          onChanged: (v) => setState(() => _selectedFriendId = v),
                        ),
                      ),
                    ),
          const SizedBox(height: 24),
          const Text('Your Prediction', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
          const SizedBox(height: 10),
          Row(
            children: [
              for (int i = 0; i < _predictions.length; i++) ...[
                if (i > 0) const SizedBox(width: 8),
                Expanded(
                  child: GestureDetector(
                    onTap: () => setState(() => _prediction = _predictions[i]),
                    child: Builder(builder: (context) {
                      final p = _predictions[i];
                      final selected = _prediction == p;
                      final label = p == 'HOME_WIN' ? '🏠 Home Win' : p == 'AWAY_WIN' ? '✈️ Away Win' : '🤝 Draw';
                      return Container(
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        decoration: BoxDecoration(
                          color: selected ? cs.primary : cs.surface.withOpacity(0.4),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: selected ? cs.primary : cs.primary.withOpacity(0.2)),
                        ),
                        child: Center(child: Text(label, style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: selected ? Colors.white : cs.onSurface.withOpacity(0.6)), textAlign: TextAlign.center)),
                      );
                    }),
                  ),
                ),
              ],
            ],
          ),
          const SizedBox(height: 24),
          const Text('Wager Amount (M)', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
          const SizedBox(height: 10),
          TextField(
            controller: _wagerCtrl,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: InputDecoration(
              prefixIcon: const Icon(Icons.attach_money),
              hintText: '0.00',
              filled: true,
              fillColor: cs.surface.withOpacity(0.5),
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: cs.primary.withOpacity(0.3))),
              enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: cs.primary.withOpacity(0.3))),
            ),
          ),
          const SizedBox(height: 32),
          SizedBox(
            width: double.infinity,
            child: ElevatedButton(
              onPressed: _loading ? null : _submit,
              style: ElevatedButton.styleFrom(
                backgroundColor: cs.primary,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(vertical: 16),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              ),
              child: _loading
                  ? const SizedBox(height: 20, width: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                  : const Text('Review Challie', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
            ),
          ),
        ]),
      ),
    );
  }
}
