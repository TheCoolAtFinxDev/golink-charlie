/**
 * Register Charlie's webhook endpoint with Golink Transact (one-off, per environment).
 *
 *   npx ts-node scripts/register-transact-webhook.ts https://<public-host>/api/payments/webhooks/golink-transact
 *
 * Uses GOLINK_TRANSACT_API_KEY / GOLINK_TRANSACT_BASE_URL from .env. Transact shows the signing
 * secret ONCE in the response — copy it into GOLINK_TRANSACT_WEBHOOK_SECRET immediately.
 * `--list` prints the registered endpoints instead.
 */
import 'dotenv/config';
import axios from 'axios';
import { TRANSACT_SANDBOX_URL } from '../src/lib/payments/golinkTransact';

async function main() {
  const key = process.env.GOLINK_TRANSACT_API_KEY;
  if (!key) throw new Error('GOLINK_TRANSACT_API_KEY is not set');
  const http = axios.create({
    baseURL: process.env.GOLINK_TRANSACT_BASE_URL || TRANSACT_SANDBOX_URL,
    headers: { 'X-Api-Key': key },
    timeout: 30_000,
  });

  if (process.argv.includes('--list')) {
    const r = await http.get('/webhooks');
    console.log(JSON.stringify(r.data, null, 2));
    return;
  }

  const url = process.argv[2];
  if (!url || !url.startsWith('https://')) throw new Error('Pass the public HTTPS webhook URL as the first argument');
  const r = await http.post('/webhooks', { url, events: ['payment.succeeded', 'payment.failed', 'payment.cancelled'] });
  console.log(`Registered webhook ${r.data.id} → ${r.data.url}`);
  console.log('\nSet this in .env now (it is shown only once):\n');
  console.log(`GOLINK_TRANSACT_WEBHOOK_SECRET="${r.data.secret}"`);
}

main().catch((e) => {
  console.error(e?.response?.data ?? e.message);
  process.exit(1);
});
