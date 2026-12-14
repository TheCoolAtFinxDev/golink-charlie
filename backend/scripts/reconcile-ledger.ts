/**
 * One-off repair for ledgers written before the platform account existed.
 *
 *  1. PLATFORM_FEE rows were booked as negative rows on a WINNER who was never debited, so the
 *     winner's ledger sum was lower than their balance and the fee vanished from the books.
 *     → Move each such row to the platform account (positive) and credit the platform.
 *  2. SCORE_QUERY charges were debited from users but credited to nobody.
 *     → Book matching platform revenue rows (one per charge, idempotent via description tag).
 *
 * Then report any account whose balance still differs from its COMPLETED ledger sum.
 *
 * Dry run by default:      npx ts-node scripts/reconcile-ledger.ts
 * Apply:                   npx ts-node scripts/reconcile-ledger.ts --apply
 * Uses DATABASE_URL from .env — back up the database first.
 */
import 'dotenv/config';
import prisma from '../src/lib/prisma';
import { PLATFORM_USER_ID, ensurePlatformAccount } from '../src/lib/settlement';

const APPLY = process.argv.includes('--apply');
const r2 = (n: number) => Math.round(n * 100) / 100;

async function main() {
  console.log(`${APPLY ? 'APPLYING' : 'DRY RUN'} against ${process.env.DATABASE_URL}`);

  const feeRows = await prisma.transaction.findMany({
    where: { type: 'PLATFORM_FEE', NOT: { userId: PLATFORM_USER_ID } },
  });
  const feeTotal = r2(feeRows.reduce((s, t) => s + Math.abs(t.amountCents) / 100, 0));
  console.log(`Misbooked PLATFORM_FEE rows: ${feeRows.length} (M ${feeTotal.toFixed(2)})`);

  const scoreRows = await prisma.transaction.findMany({ where: { type: 'SCORE_QUERY', status: 'COMPLETED', NOT: { userId: PLATFORM_USER_ID } } });
  const booked = new Set(
    (await prisma.transaction.findMany({ where: { userId: PLATFORM_USER_ID, description: { startsWith: 'Backfill score query ' } } }))
      .map((t) => t.description),
  );
  const scoreTodo = scoreRows.filter((t) => !booked.has(`Backfill score query ${t.id}`));
  const scoreTotal = r2(scoreTodo.reduce((s, t) => s + Math.abs(t.amountCents) / 100, 0));
  console.log(`Unbooked SCORE_QUERY revenue: ${scoreTodo.length} (M ${scoreTotal.toFixed(2)})`);

  if (APPLY && (feeRows.length || scoreTodo.length)) {
    await prisma.$transaction(async (tx) => {
      await ensurePlatformAccount(tx);
      for (const t of feeRows) {
        const claimed = await tx.transaction.updateMany({
          where: { id: t.id, userId: t.userId, type: 'PLATFORM_FEE' },
          data: { userId: PLATFORM_USER_ID, amountCents: Math.abs(t.amountCents), description: `${t.description ?? 'Platform fee'} (moved from ${t.userId})` },
        });
        if (claimed.count !== 1) throw new Error(`Row ${t.id} changed concurrently — aborting`);
        await tx.user.update({ where: { id: PLATFORM_USER_ID }, data: { winningsBalanceCents: { increment: Math.abs(t.amountCents) } } });
      }
      for (const t of scoreTodo) {
        const amount = Math.abs(t.amountCents);
        await tx.transaction.create({
          data: { userId: PLATFORM_USER_ID, type: 'SCORE_QUERY', amountCents: amount, challengeId: t.challengeId, description: `Backfill score query ${t.id}` },
        });
        await tx.user.update({ where: { id: PLATFORM_USER_ID }, data: { winningsBalanceCents: { increment: amount } } });
      }
    });
    console.log('Applied.');
  }

  // Report remaining drift (after apply, or as it would be before apply).
  const users = await prisma.user.findMany({ select: { id: true, username: true, winningsBalanceCents: true } });
  let drift = 0;
  for (const u of users) {
    const s = await prisma.transaction.aggregate({ where: { userId: u.id, status: 'COMPLETED' }, _sum: { amountCents: true } });
    const ledger = (s._sum.amountCents ?? 0) / 100;
    if (ledger !== r2(u.winningsBalanceCents / 100)) {
      drift++;
      console.log(`  drift: ${u.id} balance=${r2(u.winningsBalanceCents / 100)} ledger=${ledger} diff=${r2(u.winningsBalanceCents / 100 - ledger)}`);
    }
  }
  console.log(drift ? `${drift} account(s) out of balance${APPLY ? '' : ' (before apply)'}` : 'All accounts balance with their ledgers.');
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
