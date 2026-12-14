import 'package:flutter/material.dart';
import 'package:golink_app/services/api_service.dart';
import 'package:golink_app/utils/app_dialog.dart';

class AddMatchScreen extends StatefulWidget {
  const AddMatchScreen({super.key});
  @override
  State<AddMatchScreen> createState() => _AddMatchScreenState();
}

class _AddMatchScreenState extends State<AddMatchScreen> {
  final _homeCtrl = TextEditingController();
  final _awayCtrl = TextEditingController();
  DateTime? _kickoff;
  bool _loading = false;

  @override
  void dispose() {
    _homeCtrl.dispose();
    _awayCtrl.dispose();
    super.dispose();
  }

  Future<void> _pickDateTime() async {
    final date = await showDatePicker(
      context: context,
      initialDate: DateTime.now().add(const Duration(days: 1)),
      firstDate: DateTime.now(),
      lastDate: DateTime(2027),
      builder: (ctx, child) => Theme(
        data: Theme.of(ctx).copyWith(colorScheme: Theme.of(ctx).colorScheme),
        child: child!,
      ),
    );
    if (date == null || !mounted) return;

    final time = await showTimePicker(
      context: context,
      initialTime: const TimeOfDay(hour: 15, minute: 0),
    );
    if (time == null || !mounted) return;

    setState(() {
      _kickoff = DateTime(date.year, date.month, date.day, time.hour, time.minute);
    });
  }

  Future<void> _submit() async {
    final home = _homeCtrl.text.trim();
    final away = _awayCtrl.text.trim();
    if (home.isEmpty || away.isEmpty) {
      AppDialog.warning(context, title: 'Missing Teams', message: 'Please enter both team names.');
      return;
    }
    if (home == away) {
      AppDialog.warning(context, title: 'Same Team', message: 'Home and away teams must be different.');
      return;
    }
    if (_kickoff == null) {
      AppDialog.warning(context, title: 'No Kickoff Time', message: 'Please select the match date and time.');
      return;
    }

    setState(() => _loading = true);
    try {
      await ApiService.createMatch(home, away, _kickoff!.toUtc().toIso8601String());
      if (mounted) {
        Navigator.pop(context, true); // true = created
      }
    } catch (e) {
      if (mounted) {
        setState(() => _loading = false);
        AppDialog.error(context, title: 'Failed', message: e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(title: const Text('Add Match')),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Home Team', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Colors.black54)),
          const SizedBox(height: 8),
          TextField(
            controller: _homeCtrl,
            textCapitalization: TextCapitalization.words,
            decoration: _inputDec(cs, 'e.g. Brazil', Icons.home),
          ),
          const SizedBox(height: 20),

          const Text('Away Team', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Colors.black54)),
          const SizedBox(height: 8),
          TextField(
            controller: _awayCtrl,
            textCapitalization: TextCapitalization.words,
            decoration: _inputDec(cs, 'e.g. Argentina', Icons.flight_land),
          ),
          const SizedBox(height: 20),

          const Text('Kickoff Date & Time', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Colors.black54)),
          const SizedBox(height: 8),
          GestureDetector(
            onTap: _pickDateTime,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
              decoration: BoxDecoration(
                color: Colors.grey.shade50,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: cs.primary.withOpacity(0.3)),
              ),
              child: Row(children: [
                Icon(Icons.calendar_today, color: _kickoff == null ? Colors.black38 : cs.primary, size: 20),
                const SizedBox(width: 12),
                Text(
                  _kickoff == null
                      ? 'Select date and time'
                      : '${_kickoff!.day}/${_kickoff!.month}/${_kickoff!.year}  ${_kickoff!.hour.toString().padLeft(2, '0')}:${_kickoff!.minute.toString().padLeft(2, '0')}',
                  style: TextStyle(
                    color: _kickoff == null ? Colors.black38 : Colors.black87,
                    fontSize: 15,
                  ),
                ),
              ]),
            ),
          ),
          const SizedBox(height: 40),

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
                  : const Text('Add Match', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
            ),
          ),
        ]),
      ),
    );
  }

  InputDecoration _inputDec(ColorScheme cs, String hint, IconData icon) => InputDecoration(
        hintText: hint,
        prefixIcon: Icon(icon),
        filled: true,
        fillColor: Colors.grey.shade50,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: cs.primary.withOpacity(0.3))),
        focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: cs.primary)),
      );
}
