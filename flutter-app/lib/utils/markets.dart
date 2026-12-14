/// Betting markets — mirrors backend/src/lib/markets.ts.
///   MATCH_RESULT      HOME_WIN | AWAY_WIN | DRAW   (winner incl. extra time / penalties)
///   BOTH_TEAMS_SCORE  YES | NO                     (90-minute score)
///   OVER_UNDER_2_5    OVER | UNDER                 (total goals after 90 minutes vs 2.5)
const Map<String, String> kMarketNames = {
  'MATCH_RESULT': 'Match result',
  'BOTH_TEAMS_SCORE': 'Both teams to score',
  'OVER_UNDER_2_5': 'Over/Under 2.5 goals',
};

const Map<String, List<String>> kMarketOptions = {
  'MATCH_RESULT': ['HOME_WIN', 'DRAW', 'AWAY_WIN'],
  'BOTH_TEAMS_SCORE': ['YES', 'NO'],
  'OVER_UNDER_2_5': ['OVER', 'UNDER'],
};

String marketName(String? market) => kMarketNames[market ?? 'MATCH_RESULT'] ?? (market ?? 'Match result');

List<String> marketOptions(String? market) => kMarketOptions[market ?? 'MATCH_RESULT'] ?? kMarketOptions['MATCH_RESULT']!;

/// Human label for a prediction. Team names are used for HOME_WIN / AWAY_WIN when given.
String predictionLabel(String prediction, {String? home, String? away}) {
  if (prediction.startsWith('NOT_')) return 'Not ${predictionLabel(prediction.substring(4), home: home, away: away)}';
  switch (prediction) {
    case 'HOME_WIN': return home != null ? '$home win' : 'Home win';
    case 'AWAY_WIN': return away != null ? '$away win' : 'Away win';
    case 'DRAW': return 'Draw';
    case 'YES': return 'Both teams score';
    case 'NO': return 'Not both teams score';
    case 'OVER': return 'Over 2.5 goals';
    case 'UNDER': return 'Under 2.5 goals';
    default: return prediction.replaceAll('_', ' ');
  }
}

String predictionEmoji(String prediction) {
  switch (prediction) {
    case 'HOME_WIN': return '🏠';
    case 'AWAY_WIN': return '✈';
    case 'DRAW': return '🤝';
    case 'YES': return '⚽⚽';
    case 'NO': return '🧤';
    case 'OVER': return '📈';
    case 'UNDER': return '📉';
    default: return '';
  }
}
