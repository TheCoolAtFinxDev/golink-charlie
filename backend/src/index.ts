import 'dotenv/config';
import app from './app';
import { startMatchPoller } from './lib/matchPoller';
import { startUATProxy } from './lib/uatProxy';
import { reconcilePayments } from './lib/payments/service';

// Fail fast on missing security-critical configuration rather than signing tokens with "undefined".
// (Routes read JWT_SECRET per request, so checking after import is safe.)
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('FATAL: JWT_SECRET must be set and at least 32 characters long');
  process.exit(1);
}

const PORT = process.env.PORT || 8819;

app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
  if (process.env.UAT_PROXY === 'true') startUATProxy();
  startMatchPoller();
  // Backstop for missed webhooks / unknown outcomes: refresh open payments every 2 minutes.
  setInterval(() => reconcilePayments().catch((e) => console.error('[payments] reconcile failed:', e)), 2 * 60_000);
});

export default app;
