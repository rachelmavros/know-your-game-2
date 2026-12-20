// api/notify.js — push jobs, picked by ?kind=:
//   (default) daily    — each subscriber's "top game today", plus a morning-of
//                        reminder listing the games they tapped the bell on
//   big                — game-day alert when there are playoff/finals games today
//   week               — Monday digest of this week's playoff/finals games
//   soon               — "starts in 30 min" for belled games and title games.
//                        Run every 15 min by .github/workflows/game-alerts.yml,
//                        since Vercel's free plan only allows daily crons.
// The big/week alerts only fire when there's something at stake, so they
// never nag on a quiet day.

import {
  setVapid, getTodayGames, pickTopGames, buildPayload, sendPush,
  getBigGames, bigGamesFor, buildBigTodayPayload, buildBigWeekPayload, ctToday, ctAddDays,
  soonGamesFor, buildSoonPayload, buildMorningPayload,
} from './_push.js';

const SENT_KEY = 'soon-alerts-sent';

export default async function handler(req, res) {
  // If CRON_SECRET is set, Vercel Cron (and the GitHub schedule) send it as a Bearer token.
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers['authorization'] !== `Bearer ${secret}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseKey || !process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) {
    return res.status(500).json({ error: 'Missing env vars' });
  }
  const sb = { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` };

  const kind = String(req.query.kind || 'daily');
  const wp = setVapid();
  const today = ctToday();

  const subRes = await fetch(`${supabaseUrl}/rest/v1/push_subscriptions?select=*`, { headers: sb });
  if (!subRes.ok) {
    return res.status(500).json({ error: `Supabase read failed: ${await subRes.text()}` });
  }
  const subs = await subRes.json();
  const bellToday = sub => ((sub.prefs && sub.prefs.bellGames) || []).filter(g => g.dateKey === today);

  // Each job maps a subscriber to a list of { key?, payload } to send.
  let payloadsFor, games = [], sentLog = null;
  if (kind === 'soon') {
    const now = Date.now();
    // Title games only matter if someone could get one; skip the ESPN calls otherwise.
    const wantsTitles = subs.some(s => !s.prefs || s.prefs.titleSoon !== false);
    games = wantsTitles ? (await getBigGames(today, today)).filter(g => g.isTitle) : [];
    // Remember what already went out so a game is announced once, even though
    // it sits inside the 45-minute window for several 15-minute runs.
    sentLog = await readSent(supabaseUrl, sb);
    payloadsFor = sub => soonGamesFor(sub, games, now)
      .map(g => ({ key: `${sub.endpoint.slice(-32)}|${g.key}`, payload: buildSoonPayload(g) }))
      .filter(p => !sentLog[p.key])
      .slice(0, 3);
  } else if (kind === 'big' || kind === 'week') {
    games = await getBigGames(today, kind === 'week' ? ctAddDays(today, 6) : today);
    payloadsFor = sub => {
      const mine = bigGamesFor(games, sub, kind === 'week' ? 'weeklyBig' : 'mustWatch');
      if (!mine.length) return [];
      return [{ payload: kind === 'week' ? buildBigWeekPayload(mine) : buildBigTodayPayload(mine) }];
    };
  } else {
    games = await getTodayGames();
    payloadsFor = sub => {
      const out = [];
      const ranked = pickTopGames(games, sub);
      if (ranked.length) out.push({ payload: buildPayload(ranked, games.length) });
      const mine = bellToday(sub);
      if (mine.length && (!sub.prefs || sub.prefs.morning !== false)) out.push({ payload: buildMorningPayload(mine) });
      return out;
    };
  }

  let sent = 0, removed = 0, skipped = 0;
  for (const sub of subs) {
    const list = payloadsFor(sub);
    if (!list.length) { skipped++; continue; }
    for (const { key, payload } of list) {
      const result = await sendPush(wp, sub, payload, supabaseUrl, supabaseKey);
      if (result === 'sent') { sent++; if (key && sentLog) sentLog[key] = Date.now(); }
      else if (result === 'removed') { removed++; break; }
    }
  }
  if (sentLog && sent) await writeSent(supabaseUrl, sb, sentLog);

  return res.status(200).json({ kind, total: subs.length, games: games.length, sent, removed, skipped });
}

async function readSent(url, sb) {
  try {
    const r = await fetch(`${url}/rest/v1/app_cache?key=eq.${SENT_KEY}&select=value`, { headers: sb });
    const v = ((await r.json())[0] || {}).value || {};
    // Forget anything older than two days so the log stays small.
    const cutoff = Date.now() - 2 * 86400e3;
    return Object.fromEntries(Object.entries(v).filter(([, t]) => t > cutoff));
  } catch { return {}; }
}

async function writeSent(url, sb, log) {
  try {
    await fetch(`${url}/rest/v1/app_cache?on_conflict=key`, {
      method: 'POST',
      headers: { ...sb, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ key: SENT_KEY, value: log, updated_at: new Date().toISOString() }),
    });
  } catch { /* worst case a game is announced twice */ }
}
