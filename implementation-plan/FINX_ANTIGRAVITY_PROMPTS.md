# FinX Fan Challenge - Antigravity Prompt Pack

## 00 - Master Project Prompt

You are the lead software engineer for a World Cup peer-to-peer challenge platform.

Stack:
- Nx Monorepo
- NestJS
- Prisma ORM
- Supabase PostgreSQL
- Angular
- Tailwind CSS
- Swagger
- Docker

Core Rules:
- Use append-only wallet ledger
- Never mutate balances directly
- Platform fee = 10%
- Settlement must be atomic and idempotent
- Group challenges are binary YES/NO pools
- Challenge types:
  - MATCH_WINNER
  - BOTH_TEAMS_SCORE
  - OVER_UNDER_2_5

Before writing code:
1. Create architecture plan
2. Create module breakdown
3. Create database design
4. Create API design
5. Create risk assessment
6. Create test strategy

Do not generate implementation code until plan approval.

---

## 01 - Architecture Task

Design the complete architecture for the FinX Fan Challenge platform.

Deliver:
- Context Diagram
- Container Diagram
- Module Diagram
- Domain Model
- Event Flow
- Security Model
- Deployment Architecture

---

## 02 - Prisma Schema Task

Design Prisma schema for:

- User
- Wallet
- WalletLedgerEntry
- Match
- Team
- Challenge
- ChallengeParticipant
- GroupChallenge
- GroupChallengeParticipant
- Settlement
- PlatformFee
- Notification

Requirements:
- UUID keys
- Decimal money fields
- Audit fields
- Soft delete strategy
- Idempotency support

---

## 03 - Wallet Ledger Task

Implement Wallet Ledger Module.

Requirements:
- DEPOSIT
- WITHDRAWAL
- STAKE_LOCK
- STAKE_RELEASE
- WINNING
- REFUND
- PLATFORM_FEE

Use database transactions.

Generate:
- Controller
- Service
- DTOs
- Tests
- Swagger

---

## 04 - Match Feed Task

Implement Match Feed Module.

Features:
- Match sync
- Team management
- Match status updates
- Result processing

Generate:
- Controllers
- Services
- DTOs
- Tests

---

## 05 - One vs One Challenge Task

Implement one-vs-one challenge flow.

Features:
- Create challenge
- Invite friend
- Accept challenge
- Stake escrow
- Cancel challenge
- Refund challenge

Generate tests for edge cases.

---

## 06 - Group Challenge Task

Implement binary group challenge.

Features:
- YES side
- NO side
- Join challenge
- Leave challenge before lock
- Close challenge before kickoff

Settlement:
- Proportional payout
- 10% platform fee

Generate:
- Controllers
- Services
- Tests

---

## 07 - Settlement Engine Task

Implement settlement engine.

Requirements:
- Atomic
- Idempotent
- Retry-safe
- Refund-safe

Generate:
- Settlement service
- Transaction service
- Integration tests

---

## 08 - Angular UI Task

Generate Angular UI for:

- Landing Page
- Login
- Dashboard
- Match Feed
- Challenge Creation
- Challenge Acceptance
- Group Challenges
- Wallet Ledger
- Settlement Result
- Admin Dashboard

Use:
- Angular
- Tailwind
- Mobile-first

---

## 09 - API Documentation Task

Generate:
- OpenAPI Documentation
- Endpoint catalog
- Request examples
- Response examples
- Error handling guide

---

## 10 - Security Review Prompt

Review code for:

- Direct balance mutation
- Missing transactions
- Race conditions
- Double settlement
- Missing authorization
- SQL injection
- Privilege escalation

Provide fixes.

---

## 11 - Code Review Prompt

Review generated code.

Check:
- Architecture compliance
- Business rule compliance
- Missing tests
- Missing documentation
- Code smells

Return:
- Findings
- Risks
- Recommendations

---

## 12 - Refactoring Prompt

Refactor repository.

Goals:
- Reduce duplication
- Improve maintainability
- Improve performance
- Improve testability

Preserve business rules.

---

## 13 - Release Readiness Prompt

Validate release readiness.

Checklist:
- Tests passing
- Swagger complete
- Security review complete
- Settlement verified
- Wallet ledger verified
- Deployment verified

Generate Go/No-Go report.

---

## 14 - Demo Prompt (GDG)

Build a World Cup Challenge App MVP.

Demonstrate:
1. Create plan
2. Create tasks
3. Generate schema
4. Generate wallet module
5. Generate challenge module
6. Review code
7. Generate documentation

Focus on showing plans, tasks, reviews and engineering workflow.
