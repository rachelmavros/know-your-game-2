// api/_espn.js — shared ESPN scoreboard fetch. IMPORT HELPER, not an endpoint
// (underscore prefix, same pattern as _push.js / _verdict.js).
//
// ESPN's scoreboard used to take a date range (?dates=20261201-20261215) in one
// call. As of late 2026 it rejects ranges for every sport (HTTP 400) while single
// days still work, which silently blanked every league except football. So: try
// the range once (cheap if ESPN ever restores it), and on failure fetch each day
// in parallel and merge.

const MAX_DAYS = 31; // guard against a runaway window turning into hundreds of calls

const ymd = dk => dk.replace(/-/g, '');
function daysBetween(startKey, endKey) {
  const out = [];
  const d = new Date(startKey + 'T12:00:00Z');
  const end = new Date((endKey || startKey) + 'T12:00:00Z');
  while (d <= end && out.length < MAX_DAYS) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

async function getEvents(url) {
  const r = await fetch(url);
  if (!r.ok) return null;
  const j = await r.json();
  return Array.isArray(j.events) ? j.events : [];
}

// Every event on an ESPN scoreboard between two YYYY-MM-DD keys (inclusive),
// de-duped by event id. Returns { events, status } — status is the HTTP code
// of a failure when nothing could be fetched at all.
export async function fetchScoreboardRange(path, startKey, endKey) {
  const base = `https://site.api.espn.com/apis/site/v2/sports/${path}/scoreboard`;
  const days = daysBetween(startKey, endKey);
  if (days.length > 1) {
    const ranged = await getEvents(`${base}?dates=${ymd(days[0])}-${ymd(days[days.length - 1])}&limit=400`).catch(() => null);
    if (ranged) return { events: ranged, status: 200 };
  }
  const perDay = await Promise.all(days.map(dk => getEvents(`${base}?dates=${ymd(dk)}&limit=400`).catch(() => null)));
  if (perDay.every(x => x === null)) return { events: [], status: 502 };
  const seen = new Set();
  const events = [];
  for (const ev of perDay.flat()) {
    if (!ev || seen.has(ev.id)) continue;
    seen.add(ev.id);
    events.push(ev);
  }
  return { events, status: 200 };
}
