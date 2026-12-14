/**
 * Golink Transact sandbox check — talks to Transact directly through Charlie's adapter.
 * Does NOT touch Charlie's database or any balance.
 *
 *   npx ts-node scripts/transact-sandbox-check.ts                       # validate key (lists recent payments)
 *   npx ts-node scripts/transact-sandbox-check.ts deposit  MPESA 5xxxxxxx 1.00
 *   npx ts-node scripts/transact-sandbox-check.ts withdraw MPESA 5xxxxxxx 1.00
 *   npx ts-node scripts/transact-sandbox-check.ts status <transact-payment-id>
 *
 * deposit  = DEBIT/C2B: sends a USSD prompt to the phone; approve it there.
 * withdraw = CREDIT/B2C: pays out to the phone wallet (ECOCASH is routed via CPAY + walletOperator).
 * Prints the raw Transact responses so the adapter's status mapping can be checked against reality.
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { GolinkTransactProvider, TRANSACT_SANDBOX_URL } from '../src/lib/payments/golinkTransact';
import { FINAL_STATUSES } from '../src/lib/payments/provider';
import { normalizePhone } from '../src/lib/payments/service';

const key = process.env.GOLINK_TRANSACT_API_KEY ?? '';
const baseURL = process.env.GOLINK_TRANSACT_BASE_URL || TRANSACT_SANDBOX_URL;

function show(label: string, data: unknown) {
  console.log(`\n── ${label} ──\n${JSON.stringify(data, null, 2)}`);
}

async function main() {
  if (!key) throw new Error('GOLINK_TRANSACT_API_KEY is empty in backend/.env');
  if (!key.startsWith('glk_test_') && !process.argv.includes('--allow-live')) {
    throw new Error('Refusing to run: key is not a sandbox key (glk_test_…). Pass --allow-live only if you really mean it.');
  }
  const p = new GolinkTransactProvider(key, baseURL);
  const [cmd, a1, a2, a3] = process.argv.slice(2).filter((x) => !x.startsWith('--'));
  console.log(`Transact: ${baseURL}  key: ${key.slice(0, 12)}…`);

  if (!cmd) {
    const r = await p.http.get('/payments', { params: { limit: 5 } });
    show('GET /payments (key OK)', r.data);
    return;
  }

  if (cmd === 'status') {
    const r = await p.http.get(`/payments/${a1}`);
    show(`GET /payments/${a1}`, r.data);
    return;
  }

  if (cmd !== 'deposit' && cmd !== 'withdraw') throw new Error('command must be deposit | withdraw | status');
  const rail = (a1 ?? '').toUpperCase();
  const phone = normalizePhone(a2);
  const amount = Number(a3 ?? '1');
  if (!phone) throw new Error('phone must be a Lesotho number (8 digits or 266XXXXXXXX)');
  if (!Number.isFinite(amount) || amount <= 0 || amount > 20) throw new Error('amount must be > 0 and ≤ 20 for a sandbox check');

  const [providerRail, walletOperator] = cmd === 'withdraw' && rail === 'ECOCASH' ? ['CPAY', 'ecocash'] : [rail, null];
  const req = {
    paymentId: `sandbox-check-${randomUUID()}`,
    idempotencyKey: `charlie:sandbox-check:${randomUUID()}`,
    direction: (cmd === 'deposit' ? 'DEPOSIT' : 'WITHDRAWAL') as 'DEPOSIT' | 'WITHDRAWAL',
    rail: providerRail,
    walletOperator,
    amountCents: Math.round(amount * 100),
    currency: 'LSL',
    phone,
    name: 'GoLink Sandbox Check',
    description: `GoLink sandbox ${cmd} check`,
    userId: 'sandbox-check',
  };
  show('Request body', p.buildBody(req));

  const raw = await p.http.post('/payments', p.buildBody(req)).then((r) => r.data, (e) => { show(`POST failed (${e?.response?.status})`, e?.response?.data ?? e.message); throw e; });
  show('POST /payments → raw', raw);
  const id = raw?.id;
  if (!id) return;

  console.log(cmd === 'deposit' ? '\nApprove the USSD prompt on the phone. Polling every 10 s for up to 3 min…' : '\nPolling every 10 s for up to 3 min…');
  for (let i = 0; i < 18; i++) {
    await new Promise((r) => setTimeout(r, 10_000));
    const s = await p.status(id);
    console.log(`  ${new Date().toISOString()}  adapter → ${s.status}${s.reason ? ` (${s.reason})` : ''}`);
    if (FINAL_STATUSES.includes(s.status)) {
      show('Final GET /payments/:id → raw', (await p.http.get(`/payments/${id}`)).data);
      return;
    }
  }
  console.log(`Still not final. Check later: npx ts-node scripts/transact-sandbox-check.ts status ${id}`);
}

main().catch((e) => {
  console.error('\nERROR:', e?.response?.data ?? e.message);
  process.exit(1);
});
