// api/_push.js — shared helpers for personalized push notifications.
// (Underscore prefix = not a routable endpoint, just an import.)
import { TITLE_RE, BIG_REGULAR_RE, stageName, classifyStage } from './_stage.js';
import webpush from 'web-push';
import { fetchScoreboardRange } from './_espn.js';

const SPORT_EMOJI = { WNBA: '🏀', MLB: '⚾', WC: '⚽', NBA: '🏀' };

// Marquee teams used to pick a "top overall" game when a user has no follows.
const MARQUEE = {
  WNBA: ['Indiana Fever', 'Las Vegas Aces', 'New York Liberty', 'Minnesota Lynx'],
  MLB: ['Los Angeles Dodgers', 'New York Yankees', 'Chicago Cubs', 'New York Mets', 'Atlanta Braves', 'Boston Red Sox', 'Philadelphia Phillies'],
  WC: ['USA', 'Brazil', 'Argentina', 'France', 'England', 'Mexico', 'Spain', 'Portugal'],
};

export function setVapid() {
  const subject = process.env.VAPID_SUBJECT || 'mailto:rachelmavros1@gmail.com';
  webpush.setVapidDetails(subject, process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  return webpush;
}

function ctTime(iso) {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso)) + ' CT';
  } catch { return ''; }
}
function ctDateKey(iso) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(iso));
  const g = t => (p.find(x => x.type === t) || {}).value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}

// BallDontLie endpoints (same as api/schedule.js). Queried directly so the job
// works on protected preview deployments and doesn't depend on our own host.
const BDL = [
  { base: 'https://api.balldontlie.io/wnba/v1/games', key: 'BDL_WNBA_KEY', style: 'range', league: 'WNBA' },
  { base: 'https://api.balldontlie.io/mlb/v1/games', key: 'BDL_MLB_KEY', style: 'dates', league: 'MLB' },
  { base: 'https://api.balldontlie.io/fifa/worldcup/v1/matches', key: 'BDL_FIFA_KEY', style: 'dates', league: 'WC' },
];

// Fetch today's (Central) games across sports straight from BallDontLie.
export async function getTodayGames() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const out = [];
  for (const cfg of BDL) {
    const apiKey = process.env[cfg.key];
    if (!apiKey) continue;
    const params = new URLSearchParams();
    if (cfg.style === 'dates') params.append('dates[]', today);
    else { params.set('start_date', today); params.set('end_date', today); }
    params.set('per_page', '100');
    try {
      const r = await fetch(`${cfg.base}?${params.toString()}`, { headers: { Authorization: apiKey } });
      if (!r.ok) continue;
      const j = await r.json();
      for (const g of (j.data || [])) {
        const iso = g.date || g.datetime || '';
        if (!iso || ctDateKey(iso) !== today) continue;
        // BallDontLie leaves `full_name` empty on newer expansion teams (Portland
        // is city "Portland" + name "Fire" with no full_name), so fall back to
        // city + nickname rather than shipping a push that reads "Fire at Dallas".
        const teamName = t => {
          if (!t) return '';
          if (t.full_name) return t.full_name;
          if (t.display_name) return t.display_name;
          const city = (t.city || '').trim(), name = (t.name || '').trim();
          if (city && name && !name.startsWith(city)) return `${city} ${name}`;
          return name || city || '';
        };
        const home = teamName(g.home_team) || g.home_team_name || '';
        const away = teamName(g.visitor_team) || teamName(g.away_team) || g.away_team_name || '';
        if (!home || !away) continue;
        out.push({ league: cfg.league, home: home.trim(), away: away.trim(), time: ctTime(iso) });
      }
    } catch { /* skip a sport that errors */ }
  }
  return out;
}

// Rank games for a given subscription, using its saved follows. Returns the
// full list sorted most-notable-first (callers take as many as they need).
export function pickTopGames(games, sub) {
  const stars = sub.stars || {};
  const teams = (stars.teams || []).map(t => t.name);
  const leagues = stars.leagues || [];
  const score = g => {
    let s = 0;
    if (teams.includes(g.home) || teams.includes(g.away)) s += 100;
    if (leagues.includes(g.league)) s += 40;
    if ((MARQUEE[g.league] || []).includes(g.home) || (MARQUEE[g.league] || []).includes(g.away)) s += 10;
    return s;
  };
  return [...games].sort((a, b) => score(b) - score(a));
}

export function buildPayload(ranked, total) {
  const top = ranked[0];
  const emoji = SPORT_EMOJI[top.league] || '📣';
  // Lead with the actual matchup (game info in the first words); list a few
  // more games below, and end with a short CTA.
  const rest = ranked.slice(1, 4);
  const lines = rest.map(g => `${SPORT_EMOJI[g.league] || '📣'} ${g.away} at ${g.home} · ${g.time}`);
  const remaining = Math.max(0, total - 1 - rest.length);
  lines.push(remaining > 0 ? `+${remaining} more · View all games →` : 'View all games →');
  return JSON.stringify({
    title: `${emoji} ${top.away} at ${top.home} · ${top.time}`,
    body: lines.join('\n'),
    url: `/?league=${encodeURIComponent(top.league)}&home=${encodeURIComponent(top.home)}&away=${encodeURIComponent(top.away)}`,
  });
}

// Send to one subscription; clean up dead ones (404/410). Returns a status string.
export async function sendPush(wp, sub, payload, supabaseUrl, supabaseKey) {
  try {
    await wp.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload);
    return 'sent';
  } catch (err) {
    if (err.statusCode === 404 || err.statusCode === 410) {
      await fetch(`${supabaseUrl}/rest/v1/push_subscriptions?endpoint=eq.${encodeURIComponent(sub.endpoint)}`, {
        method: 'DELETE', headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
      });
      return 'removed';
    }
    return 'error';
  }
}

// ─── Big-game alerts (playoffs, finals, championships) ─────────────────────
// Separate from the routine daily push: fires only when there's postseason or
// title-game action, with copy that says what the game is FOR ("Game 6 · Yankees
// can clinch the World Series") instead of just who's playing.

const BIG_EMOJI = { WNBA: '🏀', NBA: '🏀', MLB: '⚾', NFL: '🏈', CFB: '🏈', NHL: '🏒', MLS: '⚽', EPL: '⚽', WC: '⚽', WVB: '🏐', WCBB: '🏀' };
const BIG_PATHS = {
  NFL: 'football/nfl', CFB: 'football/college-football', NBA: 'basketball/nba', WNBA: 'basketball/wnba',
  MLB: 'baseball/mlb', NHL: 'hockey/nhl', MLS: 'soccer/usa.1', WVB: 'volleyball/womens-college-volleyball',
  WCBB: 'basketball/womens-college-basketball',
};
export const BIG_LEAGUES = Object.keys(BIG_PATHS);
// Title games — anything that crowns a champion. Matched against ESPN's note headline.
const dayName = dk => new Date(dk + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
const nickname = c => (c.team && (c.team.shortDisplayName || c.team.name)) || '';

function stakesFor(comp, H, A, isFootball) {
  // Best-of-N series: ESPN gives each side's wins and the series length.
  const s = comp.series;
  if (s && Array.isArray(s.competitors) && s.totalCompetitions > 1) {
    const need = Math.ceil(s.totalCompetitions / 2);
    const wins = id => ((s.competitors.find(x => String(x.id) === String(id)) || {}).wins) || 0;
    const hw = wins(H.id), aw = wins(A.id);
    const lead = hw === aw ? `Series tied ${hw}-${aw}`
      : hw > aw ? `${nickname(H)} lead ${hw}-${aw}` : `${nickname(A)} lead ${aw}-${hw}`;
    if (hw === need - 1 && aw === need - 1) return { series: lead, stakes: 'Winner take all', hot: true };
    if (hw === need - 1) return { series: lead, stakes: `${nickname(H)} can clinch`, hot: true };
    if (aw === need - 1) return { series: lead, stakes: `${nickname(A)} can clinch`, hot: true };
    return { series: lead, stakes: '', hot: false };
  }
  // Single games in a bracket (NFL/CFB/MLS/wild-card rounds): one and done.
  if (isFootball || (s && s.totalCompetitions === 1)) return { series: '', stakes: 'Win or go home', hot: true };
  return { series: '', stakes: '', hot: false };
}

async function fetchLeagueBig(league, path, startKey, endKey) {
  const base = `https://site.api.espn.com/apis/site/v2/sports/${path}/scoreboard`;
  const isFootball = league === 'NFL' || league === 'CFB';
  const events = [];
  try {
    if (isFootball) {
      // Football works by week: the default (current week) + next week covers a 7-day window.
      const r = await fetch(base);
      if (!r.ok) return [];
      const j = await r.json();
      events.push(...(j.events || []));
      if (j.week && j.season) {
        const nr = await fetch(`${base}?seasontype=${j.season.type}&week=${j.week.number + 1}&dates=${j.season.year}`).catch(() => null);
        if (nr && nr.ok) events.push(...(((await nr.json()).events) || []));
      }
    } else {
      events.push(...(await fetchScoreboardRange(path, startKey, endKey)).events);
    }
  } catch { return []; }

  const out = [];
  const seen = new Set();
  for (const ev of events) {
    if (seen.has(ev.id)) continue;
    seen.add(ev.id);
    const comp = (ev.competitions || [])[0];
    if (!comp) continue;
    const { headline, postseason: post } = classifyStage(league, ev, comp);
    if (!post && !BIG_REGULAR_RE.test(headline)) continue;
    // College bowl season is ~40 games; only the playoff itself is alert-worthy.
    if (league === 'CFB' && !/playoff|cfp|national championship/i.test(headline)) continue;
    // Women's hoops: March Madness only (not the WNIT or other postseason events).
    if (league === 'WCBB' && !/ncaa women's (basketball )?championship|final four/i.test(headline)) continue;
    const st = (ev.status && ev.status.type) || {};
    if (st.state === 'post') continue;
    const cs = comp.competitors || [];
    const H = cs.find(c => c.homeAway === 'home'), A = cs.find(c => c.homeAway === 'away');
    if (!H || !A) continue;
    // Bracket slots not filled yet ("TBD at TBD") aren't worth an alert.
    if (/^tbd\b/i.test((H.team && H.team.displayName) || '') || /^tbd\b/i.test((A.team && A.team.displayName) || '')) continue;
    const iso = ev.date || comp.date || '';
    const dateKey = ctDateKey(iso);
    if (dateKey < startKey || dateKey > endKey) continue;
    let network = '';
    for (const b of (comp.broadcasts || [])) { if (Array.isArray(b.names) && b.names[0]) { network = b.names[0]; break; } }
    // Single knockout games, like football: MLS past round one, in-season cup knockouts.
    const knockout = isFootball || league === 'WVB' || league === 'WCBB' || (league === 'MLS' && !/round one/i.test(headline)) || /cup - (semi|quarter|champ)/i.test(headline);
    const { series, stakes, hot } = stakesFor(comp, H, A, knockout);
    const title = TITLE_RE.test(headline);
    out.push({
      league, dateKey, time: ctTime(iso), network, startMs: Date.parse(iso) || null,
      home: (H.team && H.team.displayName) || '', away: (A.team && A.team.displayName) || '',
      homeShort: nickname(H), awayShort: nickname(A),
      // "World Series - Game 6" → "World Series · Game 6"
      stage: stageName(league, headline),
      series, stakes, isTitle: title,
      // Ranking: title games, then must-win/clinch games, then the rest.
      weight: (title ? 100 : 0) + (hot ? 40 : 0) + (stakes === 'Winner take all' ? 30 : 0),
    });
  }
  return out;
}

// Every playoff/finals game across leagues between two Central-time date keys.
export async function getBigGames(startKey, endKey) {
  const sets = await Promise.all(Object.entries(BIG_PATHS).map(([lg, p]) => fetchLeagueBig(lg, p, startKey, endKey)));
  return sets.flat().sort((a, b) => a.dateKey.localeCompare(b.dateKey) || (b.weight - a.weight));
}

export function ctToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
export function ctAddDays(dk, n) {
  const d = new Date(dk + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Which big games a subscriber wants: alerts on (default) and in their chosen
// leagues (none chosen = all). Their followed teams float to the top.
export function bigGamesFor(games, sub, prefKey) {
  const prefs = sub.prefs || {};
  if (prefs[prefKey] === false) return [];
  const leagues = Array.isArray(prefs.bigLeagues) && prefs.bigLeagues.length ? prefs.bigLeagues : null;
  const teams = ((sub.stars && sub.stars.teams) || []).map(t => t.name);
  const mine = g => teams.includes(g.home) || teams.includes(g.away);
  return games
    .filter(g => !leagues || leagues.includes(g.league))
    .sort((a, b) => (mine(b) - mine(a)) || (b.weight - a.weight));
}

const stakesText = g => [g.series, g.stakes].filter(Boolean).join(' — ');
const deepLink = g => `/?league=${encodeURIComponent(g.league)}&home=${encodeURIComponent(g.home)}&away=${encodeURIComponent(g.away)}`;

// Game-day alert: "🏆 World Series · Game 6 tonight" / "Dodgers at Yankees ·
// 7:08 PM CT on FOX — Yankees lead 3-2, can clinch".
export function buildBigTodayPayload(games) {
  const top = games[0];
  const icon = top.isTitle ? '🏆' : (top.stakes ? '🔥' : (BIG_EMOJI[top.league] || '📣'));
  const when = /PM/.test(top.time) && parseInt(top.time, 10) >= 5 && parseInt(top.time, 10) !== 12 ? 'tonight' : 'today';
  const title = `${icon} ${top.stage} ${when}`;
  const lead = `${top.awayShort} at ${top.homeShort} · ${top.time}${top.network ? ` on ${top.network}` : ''}`;
  const lines = [stakesText(top) ? `${lead}\n${stakesText(top)}` : lead];
  const more = games.slice(1, 4).map(g =>
    `${BIG_EMOJI[g.league] || '📣'} ${g.stage}: ${g.awayShort} at ${g.homeShort} · ${g.time}${g.stakes ? ` (${g.stakes})` : ''}`);
  lines.push(...more);
  if (games.length > 4) lines.push(`+${games.length - 4} more playoff games today`);
  return JSON.stringify({ title, body: lines.join('\n'), url: deepLink(top), tag: `big-${top.dateKey}` });
}

// Monday digest: the week's playoff/finals schedule in one notification.
export function buildBigWeekPayload(games) {
  const titles = games.filter(g => g.isTitle).length;
  const title = titles
    ? `🏆 Championship week: ${titles} title game${titles > 1 ? 's' : ''} on deck`
    : `🔥 Big games this week: ${games.length} playoff game${games.length > 1 ? 's' : ''}`;
  // One line per game, chronological, capped so it stays readable on a lock screen.
  const pick = [...games].sort((a, b) => b.weight - a.weight).slice(0, 5)
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  const lines = pick.map(g => `${dayName(g.dateKey)} · ${g.stage}: ${g.awayShort} at ${g.homeShort}${g.stakes ? ` — ${g.stakes}` : ''}`);
  if (games.length > pick.length) lines.push(`+${games.length - pick.length} more · See the week →`);
  return JSON.stringify({ title, body: lines.join('\n'), url: '/', tag: `bigweek-${games[0].dateKey}` });
}

// ─── Starting-soon alerts (belled games + championships) ───────────────────
// Run every 15 minutes by a GitHub Actions schedule (.github/workflows/game-alerts.yml).

// "2026-12-20" + "2:30 PM CT" → UTC epoch ms, honoring Central daylight time.
export function ctStartMs(dateKey, time) {
  const m = /(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(time || '');
  if (!dateKey || !m) return null;
  const [y, mo, d] = dateKey.split('-').map(Number);
  const h = (+m[1] % 12) + (/pm/i.test(m[3]) ? 12 : 0);
  const asUtc = Date.UTC(y, mo - 1, d, h, +m[2]);
  // CST is UTC-6, CDT is UTC-5. Ask Intl which one applies on that date.
  const zone = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', timeZoneName: 'short' })
    .formatToParts(new Date(asUtc + 6 * 3600e3)).find(x => x.type === 'timeZoneName');
  const offset = zone && /CDT/.test(zone.value) ? 5 : 6;
  return asUtc + offset * 3600e3;
}

// Pros go by nickname ("Celtics"), colleges by school ("Louisville").
const COLLEGE = new Set(['CFB', 'WVB', 'WCBB']);
const TWO_WORD_MASCOT = /\s(Nittany Lions|Blue Devils|Tar Heels|Crimson Tide|Fighting Irish|Golden Gophers|Red Raiders|Blue Hens|Golden Hurricane|Mean Green|Sun Devils|Horned Frogs|Yellow Jackets|Demon Deacons|Scarlet Knights|Rainbow Wahine|Golden Bears|Golden Eagles|Lady Vols|Fighting Illini|Blue Raiders)$/;
const shortName = (n, league) => {
  const name = (n || '').replace(/^#\d+\s+/, '');
  if (!COLLEGE.has(league)) return name.split(' ').slice(-1)[0];
  const school = name.replace(TWO_WORD_MASCOT, '');
  return school !== name ? school : name.split(' ').slice(0, -1).join(' ') || name;
};
const bellKey = g => `${g.dateKey}|${g.league}|${g.home || g.title || ''}|${g.away || ''}`;

// Games a subscriber should hear about in the next `windowMin` minutes:
// the ones they tapped the bell on, plus (unless turned off) every title game
// in their chosen sports. Each comes back with a stable key for de-duping.
export function soonGamesFor(sub, titleGames, nowMs, windowMin = 45) {
  const prefs = sub.prefs || {};
  const out = new Map();
  const add = (g, kind) => {
    const start = g.startMs || ctStartMs(g.dateKey, g.time);
    if (!start) return;
    const mins = (start - nowMs) / 60000;
    if (mins <= 0 || mins > windowMin) return;
    const key = bellKey(g);
    if (!out.has(key)) out.set(key, { ...g, start, mins: Math.round(mins), kind });
  };
  for (const g of (Array.isArray(prefs.bellGames) ? prefs.bellGames : [])) add(g, 'bell');
  if (prefs.titleSoon !== false) {
    const leagues = Array.isArray(prefs.bigLeagues) && prefs.bigLeagues.length ? prefs.bigLeagues : null;
    for (const g of titleGames) if (!leagues || leagues.includes(g.league)) add(g, 'title');
  }
  return [...out.entries()].map(([key, g]) => ({ key, ...g }));
}

// "🏆 NCAA Volleyball · National Championship starts in 30 min"
export function buildSoonPayload(g) {
  const isTitle = g.kind === 'title' || g.stageTier === 'title' || g.isTitle;
  const icon = isTitle ? '🏆' : '🔔';
  const matchup = g.away && g.home ? `${g.awayShort || shortName(g.away, g.league)} at ${g.homeShort || shortName(g.home, g.league)}` : (g.title || 'Your game');
  const lead = g.stage || matchup;
  const title = `${icon} ${lead} starts in ${g.mins} min`;
  const time = (g.time || '').replace(/\s*CT$/, '');
  const net = g.network || g.channel || '';
  const body = `${g.stage ? `${matchup} · ` : ''}${time} CT${net ? ` on ${net}` : ''}${g.stakes ? `\n${g.stakes}` : ''}`;
  const url = g.away && g.home ? deepLink(g) : '/';
  return JSON.stringify({ title, body, url, tag: `soon-${g.key}` });
}

// Morning-of reminder: every game the subscriber belled for today.
export function buildMorningPayload(games) {
  const sorted = [...games].sort((a, b) => (ctStartMs(a.dateKey, a.time) || 0) - (ctStartMs(b.dateKey, b.time) || 0));
  const line = g => `${g.stageTier === 'title' ? '🏆' : (BIG_EMOJI[g.league] || '📣')} ${g.away && g.home ? `${shortName(g.away, g.league)} at ${shortName(g.home, g.league)}` : g.title} · ${(g.time || 'TBD').replace(/\s*CT$/, '')}${g.channel ? ` on ${g.channel}` : ''}`;
  const title = games.length === 1 ? `🔔 Today: ${line(sorted[0]).replace(/^\S+\s/, '')}` : `🔔 You have ${games.length} games today`;
  const body = games.length === 1 ? (sorted[0].stage || 'You set an alert for this one.') : sorted.slice(0, 5).map(line).join('\n');
  return JSON.stringify({ title, body, url: '/', tag: `morning-${sorted[0].dateKey}` });
}
