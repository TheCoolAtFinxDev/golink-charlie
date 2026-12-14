-- AlterTable
ALTER TABLE "Match" ADD COLUMN "awayGoals" INTEGER;
ALTER TABLE "Match" ADD COLUMN "homeGoals" INTEGER;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Challenge" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "senderId" TEXT NOT NULL,
    "receiverId" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "market" TEXT NOT NULL DEFAULT 'MATCH_RESULT',
    "prediction" TEXT NOT NULL,
    "wagerAmountCents" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "result" TEXT,
    "isPublic" BOOLEAN NOT NULL DEFAULT false,
    "minFollowerBetCents" INTEGER NOT NULL DEFAULT 500,
    "isTrending" BOOLEAN NOT NULL DEFAULT false,
    "followerPotCents" INTEGER NOT NULL DEFAULT 0,
    "followerCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Challenge_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Challenge_receiverId_fkey" FOREIGN KEY ("receiverId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Challenge_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Challenge" ("createdAt", "followerCount", "followerPotCents", "id", "isPublic", "isTrending", "matchId", "minFollowerBetCents", "prediction", "receiverId", "result", "senderId", "status", "updatedAt", "wagerAmountCents") SELECT "createdAt", "followerCount", "followerPotCents", "id", "isPublic", "isTrending", "matchId", "minFollowerBetCents", "prediction", "receiverId", "result", "senderId", "status", "updatedAt", "wagerAmountCents" FROM "Challenge";
DROP TABLE "Challenge";
ALTER TABLE "new_Challenge" RENAME TO "Challenge";
CREATE TABLE "new_GroupChallenge" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "matchId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "market" TEXT NOT NULL DEFAULT 'MATCH_RESULT',
    "minEntryFeeCents" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "GroupChallenge_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_GroupChallenge" ("createdAt", "description", "id", "matchId", "minEntryFeeCents", "status", "title", "updatedAt") SELECT "createdAt", "description", "id", "matchId", "minEntryFeeCents", "status", "title", "updatedAt" FROM "GroupChallenge";
DROP TABLE "GroupChallenge";
ALTER TABLE "new_GroupChallenge" RENAME TO "GroupChallenge";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
