import http from 'http';
import https from 'https';
import type { IncomingMessage, ServerResponse } from 'http';

const PROXY_PORT = 8820;
const API_HOST = 'v3.football.api-sports.io';

// Replace only the year in an ISO date string, preserving everything else
function shiftToCurrentYear(dateStr: string): string {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  d.setUTCFullYear(new Date().getUTCFullYear());
  return d.toISOString();
}

// Adjust a single fixture: shift year, then re-derive status from shifted date
function adjustFixture(fixture: any): any {
  if (!fixture?.fixture?.date) return fixture;

  const shifted = new Date(fixture.fixture.date);
  shifted.setUTCFullYear(new Date().getUTCFullYear());
  const now = new Date();
  const isUpcoming = shifted > now;

  return {
    ...fixture,
    fixture: {
      ...fixture.fixture,
      date: shifted.toISOString(),
      timestamp: Math.floor(shifted.getTime() / 1000),
      // Override status for future matches so backend sees NS (not started)
      status: isUpcoming
        ? { long: 'Not Started', short: 'NS', elapsed: null }
        : fixture.fixture.status,
    },
    // Clear winner flags and scores for upcoming matches
    teams: isUpcoming ? {
      home: { ...fixture.teams.home, winner: null },
      away: { ...fixture.teams.away, winner: null },
    } : fixture.teams,
    goals: isUpcoming ? { home: null, away: null } : fixture.goals,
    score: isUpcoming ? {
      halftime: { home: null, away: null },
      fulltime: { home: null, away: null },
      extratime: { home: null, away: null },
      penalty: { home: null, away: null },
    } : fixture.score,
  };
}

export function startUATProxy(): void {
  const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    const apiKey = req.headers['x-apisports-key'];
    if (!apiKey) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Missing x-apisports-key header' }));
      return;
    }

    const options: https.RequestOptions = {
      hostname: API_HOST,
      path: req.url,
      method: req.method ?? 'GET',
      headers: {
        'x-apisports-key': apiKey,
        'Content-Type': 'application/json',
      },
    };

    const proxyReq = https.request(options, (proxyRes) => {
      let body = '';
      proxyRes.on('data', (chunk) => (body += chunk));
      proxyRes.on('end', () => {
        try {
          const data = JSON.parse(body);
          if (Array.isArray(data.response)) {
            data.response = data.response.map(adjustFixture);
          }
          const out = JSON.stringify(data);
          res.writeHead(proxyRes.statusCode ?? 200, { 'Content-Type': 'application/json' });
          res.end(out);
        } catch {
          // Pass through non-JSON responses unchanged
          res.writeHead(proxyRes.statusCode ?? 200, proxyRes.headers);
          res.end(body);
        }
      });
    });

    proxyReq.on('error', (err) => {
      console.error('[uat-proxy] Upstream error:', err.message);
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'UAT proxy upstream error', message: err.message }));
    });

    proxyReq.end();
  });

  server.listen(PROXY_PORT, () => {
    console.log(`[uat-proxy] Listening on :${PROXY_PORT} — shifting all fixture years to ${new Date().getUTCFullYear()}`);
  });
}
