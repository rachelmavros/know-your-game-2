// api/scores.js — games + live scores + status from ESPN's free scoreboard, for
// any league over a date range. Node function (ESPN blocks Vercel's edge egress).
// Powers Premier League + college fixtures on Today/Calendar and live scores everywhere.
//   /api/scores?league=EPL&start=2026-08-22&end=2026-09-15

import { scoreCompetition, isNationalTv, scoreTennisMatch } from './_verdict.js';
import { classifyStage } from './_stage.js';
import { fetchScoreboardRange } from './_espn.js';

const LEAGUE_PATH = {
  WNBA: 'basketball/wnba', MLB: 'baseball/mlb', NBA: 'basketball/nba',
  NFL: 'football/nfl', NHL: 'hockey/nhl', EPL: 'soccer/eng.1', MLS: 'soccer/usa.1',
  CFB: 'football/college-football',
  WVB: 'volleyball/womens-college-volleyball',
  FIBA: 'basketball/fiba', // ESPN's slug for the FIBA Women's World Cup
  WCBB: 'basketball/womens-college-basketball',
};

function ctParts(iso) {
  try {
    const d = new Date(iso);
    const dateKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    const time = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit', hour12: true }).format(d) + ' CT';
    return { dateKey, time };
  } catch { return { dateKey: '', time: '' }; }
}

// The US Open is nothing like a team scoreboard: ESPN returns ONE tournament
// "event" per tour (ATP/WTA) containing `groupings[]` — singles, doubles,
// mixed doubles — each holding every match across the whole two-week draw in
// one response (no date-range query support). We only want singles main-draw
// matches: qualifying rounds and doubles are noise a casual fan didn't ask for.
async function fetchUsOpen(startKey, endKey) {
  const games = [];
  for (const [tour, path] of [['ATP', 'tennis/atp'], ['WTA', 'tennis/wta']]) {
    try {
      const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/${path}/scoreboard`);
      if (!r.ok) continue;
      const j = await r.json();
      for (const ev of (j.events || [])) {
        if (!/us open/i.test(ev.name || '')) continue;
        const singles = (ev.groupings || []).find(g => g.grouping && g.grouping.slug === (tour === 'ATP' ? 'mens-singles' : 'womens-singles'));
        for (const comp of ((singles && singles.competitions) || [])) {
          const roundName = comp.round && comp.round.displayName;
          if (!roundName || /Qualifying/.test(roundName)) continue;   // main draw only
          const cs = comp.competitors || [];
          const H = cs.find(c => c.homeAway === 'home') || cs[0];
          const A = cs.find(c => c.homeAway === 'away') || cs[1];
          if (!H || !A || !H.athlete || !A.athlete) continue;
          const { dateKey, time } = ctParts(comp.date || ev.date || '');
          if (!dateKey || dateKey < startKey || dateKey > endKey) continue;
          let network = '';
          for (const b of (comp.broadcasts || [])) { if (Array.isArray(b.names) && b.names[0]) { network = b.names[0]; break; } }
          const st = (comp.status && comp.status.type) || {};
          const maxSets = comp.format && comp.format.regulation && comp.format.regulation.periods;
          const { verdict, reasons } = scoreTennisMatch(roundName, network, cs, maxSets);
          // notes[0].text is ESPN's own human summary ("X bt Y 7-6 6-3") — far
          // better than us reconstructing a set score from linescores. Used once
          // the match is final; while live we build the running set score below.
          const resultText = (comp.notes && comp.notes[0] && comp.notes[0].text) || '';
          // Live/in-progress set score, e.g. "6-4, 3-6, 4-2" — ESPN gives each
          // competitor's own linescores array (one entry per set played/in progress).
          const hSets = H.linescores || [], aSets = A.linescores || [];
          const setCount = Math.max(hSets.length, aSets.length);
          const setScore = setCount
            ? Array.from({ length: setCount }, (_, i) =>
                `${hSets[i] && hSets[i].value != null ? hSets[i].value : '-'}-${aSets[i] && aSets[i].value != null ? aSets[i].value : '-'}`)
              .join(', ')
            : '';
          games.push({
            league: 'USO', home: H.athlete.displayName, away: A.athlete.displayName,
            homeAbbr: H.athlete.shortName || '', awayAbbr: A.athlete.shortName || '',
            dateKey, time,
            state: st.state || 'pre', detail: (roundName || '') + (st.shortDetail ? ` · ${st.shortDetail}` : ''),
            homeScore: null, awayScore: null, setScore,
            network, isNationalTv: isNationalTv(network),
            verdict, verdictWhy: reasons,
            homeRank: null, awayRank: null, homeRecord: '', awayRecord: '',
            resultText, tour, round: roundName,
          });
        }
      }
    } catch { /* skip a tour that errors, keep the other */ }
  }
  return games;
}

export default async function handler(req, res) {
  // Scores change fast — short CDN cache.
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');
  const league = String(req.query.league || '').toUpperCase();

  const start0 = String(req.query.start || '');
  const end0 = String(req.query.end || '') || start0;
  if (league === 'USO') {
    try {
      const games = await fetchUsOpen(start0, end0);
      return res.status(200).json({ games });
    } catch (err) {
      return res.status(200).json({ games: [], error: String(err) });
    }
  }

  const path = LEAGUE_PATH[league];
  if (!path) return res.status(400).json({ games: [] });

  // ESPN's football endpoints (NFL, CFB) work by week, not date: the no-date
  // default returns the current week, so fetch that plus the following week by
  // number. Every other league goes through the per-day helper in _espn.js.
  const isFootball = league === 'NFL' || league === 'CFB';
  const base = `https://site.api.espn.com/apis/site/v2/sports/${path}/scoreboard`;

  try {
    let events;
    if (isFootball) {
      const r = await fetch(base);
      if (!r.ok) return res.status(200).json({ games: [], _status: r.status });
      const j = await r.json();
      events = [...(j.events || [])];
      if (j.week && j.week.number && j.season) {
        try {
          const nr = await fetch(`${base}?seasontype=${j.season.type}&week=${j.week.number + 1}&dates=${j.season.year}`);
          if (nr.ok) {
            const seen = new Set(events.map(e => e.id));
            for (const e of ((await nr.json()).events || [])) if (!seen.has(e.id)) events.push(e);
          }
        } catch { /* the current week alone is still useful */ }
      }
    } else {
      const got = await fetchScoreboardRange(path, start0, end0);
      if (got.status !== 200) return res.status(200).json({ games: [], _status: got.status });
      events = got.events;
    }
    const games = [];
    for (const ev of events) {
      const comp = (ev.competitions || [])[0];
      if (!comp) continue;
      const cs = comp.competitors || [];
      const H = cs.find(c => c.homeAway === 'home');
      const A = cs.find(c => c.homeAway === 'away');
      if (!H || !A) continue;
      const nm = c => c.team && (c.team.displayName || c.team.name);
      const ab = c => (c.team && c.team.abbreviation) || '';
      const logo = c => (c.team && c.team.logo) || '';
      const st = (ev.status && ev.status.type) || {};
      const { dateKey, time } = ctParts(ev.date || comp.date || '');
      if (!dateKey) continue;
      // Football ignores the requested window upstream, so trim to it here.
      if (isFootball && start0 && (dateKey < start0 || dateKey > end0)) continue;
      let network = '';
      for (const b of (comp.broadcasts || [])) { if (Array.isArray(b.names) && b.names[0]) { network = b.names[0]; break; } }
      // Rate the game from records / AP rank / spread / TV / stakes so the whole
      // slate gets a real verdict instead of a flat "good game" default.
      // Never let a rating failure cost us the game itself: ESPN's shapes vary
      // by league and a single bad record would otherwise blank the whole slate.
      let verdict = 3, reasons = [];
      try {
        const scored = scoreCompetition(comp, ev, network, path);
        verdict = scored.verdict;
        reasons = scored.reasons;
      } catch { /* fall back to a neutral verdict for this one game */ }
      // Title and playoff games get a banner on the card, and never rate
      // below must-watch / worth-your-time.
      let stage = '', stageTier = '';
      try { ({ stage, tier: stageTier } = classifyStage(league, ev, comp)); } catch { /* no banner */ }
      if (stageTier === 'title') { verdict = 5; reasons = ['Championship game', ...reasons]; }
      else if (stageTier === 'playoff' && verdict < 4) { verdict = 4; reasons = ['Playoff game', ...reasons]; }
      const rankOf = c => {
        const r = c.curatedRank && c.curatedRank.current;
        return (typeof r === 'number' && r > 0 && r < 99) ? r : null;
      };
      const recOf = c => {
        const rs = c.records || [];
        const t = rs.find(x => x.type === 'total') || rs[0];
        return (t && t.summary) || '';
      };
      games.push({
        league, home: nm(H), away: nm(A), homeAbbr: ab(H), awayAbbr: ab(A),
        homeLogo: logo(H), awayLogo: logo(A),
        dateKey, time,
        state: st.state || 'pre',              // pre | in | post
        detail: st.shortDetail || '',          // "Scheduled" | "Final" | "45'" | "Top 5th"
        homeScore: H.score != null && H.score !== '' ? Number(H.score) : null,
        awayScore: A.score != null && A.score !== '' ? Number(A.score) : null,
        network, isNationalTv: isNationalTv(network),
        verdict, verdictWhy: reasons,
        stage, stageTier,
        homeRank: rankOf(H), awayRank: rankOf(A),
        homeRecord: recOf(H), awayRecord: recOf(A),
      });
    }
    return res.status(200).json({ games });
  } catch (err) {
    return res.status(200).json({ games: [], error: String(err) });
  }
}
