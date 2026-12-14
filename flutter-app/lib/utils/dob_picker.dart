import 'package:flutter/material.dart';

/// Minimum age to use GoLink (enforced by the backend too).
const int kMinAge = 18;

/// Date-of-birth picker limited to people who are at least [kMinAge] today.
/// Returns YYYY-MM-DD, or null if cancelled.
Future<String?> pickDateOfBirth(BuildContext context, {DateTime? initial}) async {
  final now = DateTime.now();
  final latest = DateTime(now.year - kMinAge, now.month, now.day);
  final picked = await showDatePicker(
    context: context,
    initialDate: initial ?? DateTime(latest.year - 7, 1, 1),
    firstDate: DateTime(1900),
    lastDate: latest,
    helpText: 'Date of birth (18+ only)',
    initialEntryMode: DatePickerEntryMode.calendarOnly,
  );
  return picked == null ? null : formatDob(picked);
}

String formatDob(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
