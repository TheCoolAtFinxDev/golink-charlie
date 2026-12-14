import 'dart:convert';
import 'dart:math';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

/// API error that keeps the HTTP status and the server's machine-readable `code`
/// (e.g. DOB_REQUIRED). toString() matches the old Exception text so existing
/// `e.toString().replaceFirst('Exception: ', '')` call sites keep working.
class ApiException implements Exception {
  final String message;
  final int statusCode;
  final String? code;
  ApiException(this.message, this.statusCode, [this.code]);
  @override
  String toString() => 'Exception: $message';
}

class ApiService {
  // Override at build time: --dart-define=API_BASE_URL=http://<host-ip>:8819/api
  static const String baseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://10.91.212.164:8819/api', // host Wi-Fi IP (physical device)
  );

  static const _storage = FlutterSecureStorage();

  static Future<String?> getToken() async {
    return await _storage.read(key: 'auth_token');
  }

  static Future<void> saveToken(String token) async {
    await _storage.write(key: 'auth_token', value: token);
  }

  static Future<void> clearToken() async {
    await _storage.delete(key: 'auth_token');
  }

  static Future<Map<String, String>> _headers() async {
    final token = await getToken();
    return {
      'Content-Type': 'application/json',
      if (token != null) 'Authorization': 'Bearer $token',
    };
  }

  static Future<Map<String, dynamic>> post(String path, Map<String, dynamic> body) async {
    final res = await http.post(
      Uri.parse('$baseUrl$path'),
      headers: await _headers(),
      body: jsonEncode(body),
    );
    return _handle(res);
  }

  static Future<dynamic> get(String path) async {
    final res = await http.get(
      Uri.parse('$baseUrl$path'),
      headers: await _headers(),
    );
    return _handleAny(res);
  }

  static Future<Map<String, dynamic>> patch(String path, Map<String, dynamic> body) async {
    final res = await http.patch(
      Uri.parse('$baseUrl$path'),
      headers: await _headers(),
      body: jsonEncode(body),
    );
    return _handle(res);
  }

  static Future<Map<String, dynamic>> delete(String path) async {
    final res = await http.delete(
      Uri.parse('$baseUrl$path'),
      headers: await _headers(),
    );
    return _handle(res);
  }

  static dynamic _handleAny(http.Response res) {
    try {
      final decoded = jsonDecode(res.body);
      if (res.statusCode >= 200 && res.statusCode < 300) return decoded;
      final error = decoded is Map ? decoded['error'] : null;
      final code = decoded is Map ? decoded['code'] as String? : null;
      throw ApiException(error?.toString() ?? 'Request failed (${res.statusCode})', res.statusCode, code);
    } on FormatException {
      throw ApiException('Invalid server response (${res.statusCode})', res.statusCode);
    }
  }

  static Map<String, dynamic> _handle(http.Response res) {
    try {
      final decoded = jsonDecode(res.body);
      if (res.statusCode >= 200 && res.statusCode < 300) {
        if (decoded is! Map<String, dynamic>) throw Exception('Unexpected response format');
        return decoded;
      }
      final error = decoded is Map ? decoded['error'] : null;
      final code = decoded is Map ? decoded['code'] as String? : null;
      throw ApiException(error?.toString() ?? 'Request failed (${res.statusCode})', res.statusCode, code);
    } on FormatException {
      throw ApiException('Invalid server response (${res.statusCode})', res.statusCode);
    }
  }

  /// Random client key: retrying a payment with the same key never creates a second payment.
  static String newRequestId() {
    final r = Random.secure();
    return List.generate(24, (_) => 'abcdefghijklmnopqrstuvwxyz0123456789'[r.nextInt(36)]).join();
  }

  // Auth
  /// dateOfBirth: YYYY-MM-DD (must be 18+).
  static Future<Map<String, dynamic>> register(String email, String username, String password, String dateOfBirth) =>
      post('/auth/register', {'email': email, 'username': username, 'password': password, 'dateOfBirth': dateOfBirth});

  static Future<Map<String, dynamic>> login(String email, String password) =>
      post('/auth/login', {'email': email, 'password': password});

  // Users
  static Future<Map<String, dynamic>> getMe() async => (await get('/users/me')) as Map<String, dynamic>;
  static Future<List<dynamic>> getFriends() async => (await get('/users/friends')) as List<dynamic>;
  static Future<List<dynamic>> getFriendRequests() async => (await get('/users/friends/requests')) as List<dynamic>;
  static Future<List<dynamic>> searchUsers(String username) async => (await get('/users/search?username=$username')) as List<dynamic>;
  static Future<Map<String, dynamic>> sendFriendRequest(String addresseeId) => post('/users/friends/request', {'addresseeId': addresseeId});
  static Future<Map<String, dynamic>> respondFriendRequest(String id, String action) => patch('/users/friends/$id/respond', {'action': action});
  // Payments (Golink Transact). Mobile money is asynchronous: the response status is usually
  // PROCESSING — poll getPayment(id) until SUCCEEDED / FAILED / CANCELLED.
  static Future<Map<String, dynamic>> deposit(double amount, {required String phone, required String rail, String? requestId}) =>
      post('/users/deposit', {'amount': amount, 'phone': phone, 'rail': rail, if (requestId != null) 'requestId': requestId});
  static Future<Map<String, dynamic>> withdraw(double amount, {required String phone, required String rail, String? requestId}) =>
      post('/users/withdraw', {'amount': amount, 'phone': phone, 'rail': rail, if (requestId != null) 'requestId': requestId});
  static Future<Map<String, dynamic>> getPayment(String id) async => (await get('/payments/$id')) as Map<String, dynamic>;
  static Future<List<dynamic>> getPayments() async => (await get('/payments')) as List<dynamic>;
  static Future<Map<String, dynamic>> setDateOfBirth(String dateOfBirth) => patch('/users/profile', {'dateOfBirth': dateOfBirth});
  static Future<List<dynamic>> getTransactions() async => (await get('/users/transactions')) as List<dynamic>;

  // Matches
  static Future<List<dynamic>> getMatches({String? search, DateTime? from, DateTime? to, String? tournament}) async {
    final params = <String, String>{};
    if (search != null && search.isNotEmpty) params['search'] = search;
    if (from != null) params['from'] = from.toIso8601String();
    if (to != null) params['to'] = to.toIso8601String();
    if (tournament != null && tournament.isNotEmpty) params['tournament'] = tournament;
    final query = params.isEmpty ? '' : '?${params.entries.map((e) => '${e.key}=${Uri.encodeComponent(e.value)}').join('&')}';
    return (await get('/matches$query')) as List<dynamic>;
  }

  static Future<List<dynamic>> getTournaments() async => (await get('/matches/tournaments')) as List<dynamic>;

  static Future<Map<String, dynamic>> seedTournament(int leagueId, int season, String tournament) =>
      post('/matches/seed', {'leagueId': leagueId, 'season': season, 'tournament': tournament});

  static Future<Map<String, dynamic>> createMatch(String homeTeam, String awayTeam, String startTime) =>
      post('/matches', {'homeTeam': homeTeam, 'awayTeam': awayTeam, 'startTime': startTime});
  static Future<Map<String, dynamic>> deleteMatch(String matchId) =>
      delete('/matches/$matchId');
  /// Goals are the 90-minute score. Pass [outcome] only when extra time / penalties decided the winner.
  static Future<Map<String, dynamic>> setMatchResult(String matchId, {required int homeGoals, required int awayGoals, String? outcome}) =>
      patch('/matches/$matchId/result', {'homeGoals': homeGoals, 'awayGoals': awayGoals, if (outcome != null) 'outcome': outcome});
  static Future<Map<String, dynamic>> cancelMatch(String matchId) => patch('/matches/$matchId/cancel', {});

  // Challenges
  static Future<List<dynamic>> getChallenges() async => (await get('/challenges')) as List<dynamic>;
  static Future<Map<String, dynamic>> getChallenge(String id) async => (await get('/challenges/$id')) as Map<String, dynamic>;
  /// market: MATCH_RESULT (HOME_WIN/AWAY_WIN/DRAW) | BOTH_TEAMS_SCORE (YES/NO) | OVER_UNDER_2_5 (OVER/UNDER)
  static Future<Map<String, dynamic>> previewChallenge(String receiverId, String matchId, String prediction, double wagerAmount, {String market = 'MATCH_RESULT'}) =>
      post('/challenges/preview', {'receiverId': receiverId, 'matchId': matchId, 'market': market, 'prediction': prediction, 'wagerAmount': wagerAmount});
  static Future<Map<String, dynamic>> createChallenge(String receiverId, String matchId, String prediction, double wagerAmount, {String market = 'MATCH_RESULT'}) =>
      post('/challenges', {'receiverId': receiverId, 'matchId': matchId, 'market': market, 'prediction': prediction, 'wagerAmount': wagerAmount});
  static Future<Map<String, dynamic>> respondChallenge(String id, String action) => patch('/challenges/$id/respond', {'action': action});
  static Future<Map<String, dynamic>> queryLiveScore(String challengeId) => post('/challenges/$challengeId/query-score', {});
  static Future<Map<String, dynamic>> addComment(String challengeId, String content) => post('/challenges/$challengeId/comments', {'content': content});
  static Future<Map<String, dynamic>> toggleLike(String challengeId) => post('/challenges/$challengeId/like', {});

  // Verification
  static Future<Map<String, dynamic>> getVerificationScore() async =>
      (await get('/verification/score')) as Map<String, dynamic>;

  static Future<Map<String, dynamic>> applyForVerification({
    required String fullName,
    required String dateOfBirth,
    required String nationalIdNumber,
    String? idFrontBase64,
    String? idBackBase64,
  }) => post('/verification/apply', {
    'fullName': fullName,
    'dateOfBirth': dateOfBirth,
    'nationalIdNumber': nationalIdNumber,
    if (idFrontBase64 != null) 'idFrontBase64': idFrontBase64,
    if (idBackBase64 != null) 'idBackBase64': idBackBase64,
  });

  static Future<List<dynamic>> getVerificationQueue() async =>
      (await get('/verification/admin/queue')) as List<dynamic>;

  static Future<Map<String, dynamic>> reviewVerification(String id, String action, {String? reviewNotes}) =>
      patch('/verification/admin/$id', {'action': action, if (reviewNotes != null) 'reviewNotes': reviewNotes});

  // Public Challenges
  static Future<List<dynamic>> getPublicChallenges() async =>
      (await get('/public-challenges')) as List<dynamic>;

  static Future<Map<String, dynamic>> setChallengeVisibility(String id, {required bool isPublic, double? minFollowerBet}) =>
      patch('/public-challenges/$id/visibility', {'isPublic': isPublic, if (minFollowerBet != null) 'minFollowerBet': minFollowerBet});

  static Future<Map<String, dynamic>> backChallenge(String id, String supportedId, double amount) =>
      post('/public-challenges/$id/back', {'supportedId': supportedId, 'amount': amount});

  // Group Challenges
  static Future<List<dynamic>> getGroupChallenges({String? status}) async {
    final q = status != null ? '?status=$status' : '';
    return (await get('/group-challenges$q')) as List<dynamic>;
  }

  static Future<Map<String, dynamic>> getGroupChallenge(String id) async =>
      (await get('/group-challenges/$id')) as Map<String, dynamic>;

  static Future<Map<String, dynamic>> joinGroupChallenge(String id, String prediction, double amount) =>
      post('/group-challenges/$id/join', {'prediction': prediction, 'amount': amount});

  static Future<Map<String, dynamic>> topUpGroupChallenge(String id, double topUpAmount) =>
      post('/group-challenges/$id/topup', {'topUpAmount': topUpAmount});

  static Future<Map<String, dynamic>> createGroupChallenge(String matchId, String title, double minEntryFee, {String? description, String market = 'MATCH_RESULT'}) =>
      post('/group-challenges', {'matchId': matchId, 'title': title, 'minEntryFee': minEntryFee, 'market': market, if (description != null) 'description': description});

  static Future<Map<String, dynamic>> updateGroupChallengeStatus(String id, String status) =>
      patch('/group-challenges/$id', {'status': status});

  // User profiles
  static Future<Map<String, dynamic>> getUserProfile(String userId) async => (await get('/users/$userId/profile')) as Map<String, dynamic>;
  static Future<Map<String, dynamic>> updateProfile(String? bio, String? favoriteTeams) =>
      patch('/users/profile', {'bio': bio, 'favoriteTeams': favoriteTeams});
  static Future<Map<String, dynamic>> getTransaction(String id) async => (await get('/users/transactions/$id')) as Map<String, dynamic>;
}
