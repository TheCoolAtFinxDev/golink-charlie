World Cup Peer-to-Peer Challenge App
This plan outlines the architecture, data models, and implementation steps for building the World Cup Challenge mobile app (Flutter) and its Node.js backend.

Proposed Changes
We will create two main directories in our workspace: /backend and /flutter-app.

Backend (Node.js + Express + Prisma + Supabase Postgres)
A RESTful API to serve the mobile client and manage business logic.

Match Data Integration: We will integrate with api-football.com to fetch World Cup fixtures and results.
Database Schema (Prisma):
User: id, email, username (unique), passwordHash, winningsBalance (simulated fiat balance), createdAt
Friendship: user_id, friend_id, status (pending/accepted)
Match: id (mapped to api-football id), homeTeam, awayTeam, startTime, status, outcome
Challenge: id, senderId, receiverId, matchId, prediction (e.g., "HOME_WIN"), status (pending, accepted, resolved), result (sender_won, receiver_won, draw), wagerAmount (simulated amount)
[NEW] /backend/package.json
Dependencies: Express, Prisma, TypeScript, JWT (for auth), bcrypt (for passwords), Axios (for fetching from api-football.com).

[NEW] /backend/prisma/schema.prisma
Defines the Postgres tables and relationships.

[NEW] /backend/src/index.ts
Express server entry point and middleware configuration.

[NEW] /backend/src/routes/...
auth.ts: Registration and Login.
users.ts: Username search, friend requests, and viewing simulated balances.
matches.ts: Fetching upcoming matches.
challenges.ts: Creating, accepting, and viewing challenges.
Mobile App (Flutter)
A cross-platform mobile application communicating with our Node.js backend via REST.

Language: Dart
Networking: http or dio package for API requests.
State Management: Provider or Riverpod (depending on preference, keeping it simple).
Local Storage: flutter_secure_storage for caching the JWT auth token.
Core Screens:

Auth Flow: Login & Registration (email/password, choosing a username).
Home Screen: Displays upcoming matches fetched from the backend. Tapping a match allows you to select an outcome, set a simulated wager amount, and challenge a friend.
Friends Screen: Search for usernames, send/accept friend requests.
Challenges Screen: Inbox to view received challenges (to accept/decline), sent challenges, and current simulated winnings balance.
[NEW] /flutter-app/pubspec.yaml
Configuration for Flutter dependencies.

[NEW] /flutter-app/lib/main.dart
App entry point and routing.

[NEW] /flutter-app/lib/screens/...
Flutter widget screens for the UI flows.

Verification Plan
Automated Tests
Run npx prisma migrate dev to verify the database schema applies cleanly to Supabase.
Manual Verification
Backend Verification: Start the Node.js API locally and use standard HTTP tools to register a user, log in, and create a challenge. Test the api-football.com endpoint integration.
End-to-End Verification: Launch the Flutter App in an emulator. Register two distinct users. Have User A add User B. User A selects a match and challenges User B with a simulated wager. User B accepts. Simulate the match outcome via the backend and verify the challenge resolves correctly, updating both users' simulated winnings balances.