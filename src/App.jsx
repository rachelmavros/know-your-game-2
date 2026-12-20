import { useState, useEffect, useRef } from "react";

/* ─────────────────────────────────────────────────────────────
   KNOW YOUR GAME · light mode · ESPN-caliber sports companion
   ───────────────────────────────────────────────────────────── */

/* ─── DATE HELPERS — dynamic "today", not hardcoded ─────────── */
// All app data is dateKey'd as YYYY-MM-DD strings. These helpers
// compute the real current date so "Today" always means today.

function todayKey() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function addDays(dateKey, n) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() + n);
  const ny = date.getFullYear();
  const nm = String(date.getMonth() + 1).padStart(2, "0");
  const nd = String(date.getDate()).padStart(2, "0");
  return `${ny}-${nm}-${nd}`;
}

function dayLabel(dateKey) {
  const today = todayKey();
  if (dateKey === today) return "Today";
  if (dateKey === addDays(today, 1)) return "Tomorrow";
  const [y, m, d] = dateKey.split("-").map(Number);
  return ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][new Date(y, m - 1, d).getDay()];
}

function weekdayShort(dateKey) {
  const [y, m, d] = dateKey.split("-").map(Number);
  return ["SUN","MON","TUE","WED","THU","FRI","SAT"][new Date(y, m - 1, d).getDay()];
}

function dayNum(dateKey) {
  return parseInt(dateKey.split("-")[2], 10);
}

// Days since epoch — for comparing two dateKeys across months/years, which
// dayNum (day-of-month only) can't do.
function epochDay(dateKey) {
  const [y, m, d] = String(dateKey).split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

// "Today" / "Tomorrow" / "Sat, Sep 6" — friendly relative day label for a dateKey.
function fmtDayLabel(dateKey) {
  try {
    const diff = epochDay(dateKey) - epochDay(todayKey());
    if (diff === 0) return "Today";
    if (diff === 1) return "Tomorrow";
    return new Date(dateKey + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  } catch { return ""; }
}

function monthName(dateKey) {
  const [y, m] = dateKey.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleString("en-US", { month: "long" });
}

function daysInMonth(year, month) { // month is 1-indexed
  return new Date(year, month, 0).getDate();
}

function firstWeekdayOfMonth(year, month) { // Sun-first index: 0=Sun .. 6=Sat
  return new Date(year, month - 1, 1).getDay();
}

/* ─── LIVE SCHEDULE (BallDontLie) ──────────────────────────────
   Fetches real game schedules so the calendar is accurate whenever
   you open the app — no manual updates needed. Falls back silently
   to the built-in schedule if the API is unreachable or keys aren't
   set yet, so the app always works.

   Free tier = games endpoint only (no live scores needed here, just
   the schedule). One free key per sport, set as Vercel env vars.
   ──────────────────────────────────────────────────────────────── */

// BallDontLie uses some abbreviations that differ from the app's.
// Map BDL → app abbreviations so colors/logos stay consistent.
const BDL_ABBR_FIX = {
  // WNBA
  "NY": "NYL", "LV": "LVA", "LA": "LAS", "WAS": "WAS", "GS": "GSV",
  "CONN": "CON", "PHO": "PHX",
  // (MLB and World Cup abbreviations mostly match already)
};

function fixAbbr(a) {
  if (!a) return a;
  return BDL_ABBR_FIX[a] || a;
}

// Convert a BallDontLie ISO-UTC datetime to { dateKey, time } in Central Time.
function bdlToLocal(iso) {
  // Date-only strings (YYYY-MM-DD) must be treated as local noon, not UTC
  // midnight — UTC midnight shifts the date backward in Central time.
  let d;
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, mo, dy] = iso.split("-").map(Number);
    d = new Date(y, mo - 1, dy, 12, 0, 0);
  } else {
    d = new Date(iso);
  }
  // dateKey in America/Chicago
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(d);
  const get = t => parts.find(p => p.type === t)?.value;
  const dateKey = `${get("year")}-${get("month")}-${get("day")}`;
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago", hour: "numeric", minute: "2-digit", hour12: true,
  }).format(d) + " CT";
  return { dateKey, time };
}

// Map one BallDontLie game object → the app's lightweight calendar-event shape.
// Short "why watch" context for notable teams, used to auto-generate
// descriptions for live API games that don't have curated blurbs.
const TEAM_NOTES = {
  // WNBA — stars and contenders
  "Indiana Fever": "Caitlin Clark's team — the league's biggest draw",
  "New York Liberty": "defending-caliber contender with a deep roster",
  "Las Vegas Aces": "perennial title contenders led by A'ja Wilson",
  "Minnesota Lynx": "one of the league's best teams this season",
  "Connecticut Sun": "rebuilding after losing key veterans",
  "Chicago Sky": "a young Chicago team fighting for a playoff spot",
  "Phoenix Mercury": "a veteran group in the playoff hunt",
  "Seattle Storm": "a steady playoff team out West",
  "Atlanta Dream": "Angel Reese's team, a young squad on the rise in the East",
  "Los Angeles Sparks": "a storied franchise rebuilding its core",
  "Washington Mystics": "in a rebuilding year",
  "Dallas Wings": "building around young talent",
  "Golden State Valkyries": "the league's exciting newest franchise",
  "Toronto Tempo": "a brand-new expansion team",
  "Portland Fire": "an expansion team in its debut season",
  // MLB — marquee draws
  "Los Angeles Dodgers": "baseball's biggest draw, with Shohei Ohtani",
  "New York Yankees": "the sport's most storied franchise",
  "Chicago Cubs": "always a draw at Wrigley Field",
  "Atlanta Braves": "a perennial contender",
  "Houston Astros": "a recent powerhouse, usually in the hunt",
  "Philadelphia Phillies": "a hard-hitting playoff contender",
  "New York Mets": "a big-market team chasing October",
  "San Diego Padres": "a star-studded West Coast club",
  "Boston Red Sox": "a storied AL East franchise",
};

// Build a short, informative description for a live API game.
function describeMatchup(away, home, league) {
  const homeNote = TEAM_NOTES[home];
  const awayNote = TEAM_NOTES[away];

  let tagline, summary;
  if (league === "MLB") {
    tagline = `${away} at ${home}`;
  } else {
    tagline = `${away} at ${home}`;
  }

  // Compose a 1–2 sentence summary using whatever notes we have.
  if (homeNote && awayNote) {
    summary = `${home} (${homeNote}) host ${away} (${awayNote}). A matchup with star power on both sides.`;
  } else if (homeNote) {
    summary = `${home} — ${homeNote} — host ${away} in ${league === "MLB" ? "a regular-season matchup" : "league play"}.`;
  } else if (awayNote) {
    summary = `${away} — ${awayNote} — head to ${home} for ${league === "MLB" ? "a regular-season game" : "a road test"}.`;
  } else {
    summary = league === "MLB"
      ? `A regular-season matchup between ${away} and ${home} — good background baseball.`
      : `A WNBA matchup between ${away} and ${home}.`;
  }
  return { tagline, summary };
}

// BallDontLie ships the newest WNBA expansion teams with a blank city and a
// full_name that's only the nickname:
//   { id: 31, city: "", name: "Fire",  full_name: "Fire",  abbreviation: "POR" }
//   { id: 30, city: "", name: "Tempo", full_name: "Tempo", abbreviation: "TOR" }
// so games rendered as "Fire at Dallas Wings". full_name is present but wrong,
// so it can't simply be fallen back on — patch by abbreviation instead.
const BDL_TEAM_NAME_FIX = {
  WNBA: { POR: "Portland Fire", TOR: "Toronto Tempo" },
};

function bdlTeamName(t, league) {
  if (!t) return "";
  const city = (t.city || "").trim();
  const name = (t.name || "").trim();
  const full = (t.full_name || "").trim();
  // A blank city plus a full_name no longer than the nickname means the feed
  // never filled this team in — fall back to our own canonical name.
  if (!city && (!full || full === name)) {
    const fix = (BDL_TEAM_NAME_FIX[league] || {})[t.abbreviation];
    if (fix) return fix;
  }
  if (full && full !== name) return full;
  if (city && name && !name.startsWith(city)) return `${city} ${name}`;
  return full || name || city || "";
}

function mapBdlGame(g, league) {
  const home = g.home_team || {};
  const visitor = g.visitor_team || {};
  const { dateKey, time } = bdlToLocal(g.date);
  const homeName = bdlTeamName(home, league);
  const awayName = bdlTeamName(visitor, league);
  const { tagline, summary } = describeMatchup(awayName, homeName, league);
  return {
    league,
    home: homeName,
    homeAbbr: fixAbbr(home.abbreviation),
    away: awayName,
    awayAbbr: fixAbbr(visitor.abbreviation),
    time,
    dateKey,
    // The API doesn't rank importance, so default everything to a neutral
    // "good game" verdict. Our curated GAMES/CAL_EVENTS still override the
    // highlights; this just fills in the full slate so nothing's missing.
    verdict: 3,
    status: g.status,
    homeScore: g.home_score,
    awayScore: g.away_score,
    tagline,
    summary,
    note: summary,
    fromApi: true,
  };
}

// Map a BallDontLie MLB game → app event shape. MLB uses a newer schema than
// WNBA: home_team/away_team (not visitor_team), display_name, *_team_data.runs,
// and STATUS_* strings.
function mapMlbGame(g) {
  const { dateKey, time } = bdlToLocal(g.date);
  const home = g.home_team || {};
  const away = g.away_team || {};
  const homeName = home.display_name || home.full_name || g.home_team_name || "";
  const awayName = away.display_name || away.full_name || g.away_team_name || "";
  if (!homeName || !awayName) return {};
  const { tagline, summary } = describeMatchup(awayName, homeName, "MLB");
  const st = (g.status || "").toUpperCase();
  const status = st.includes("FINAL") ? "post"
    : (st.includes("PROGRESS") || st.includes("IN_")) ? "live"
    : "upcoming";
  return {
    league: "MLB",
    home: homeName, homeAbbr: fixAbbr(home.abbreviation),
    away: awayName, awayAbbr: fixAbbr(away.abbreviation),
    time, dateKey, verdict: 3, status,
    homeScore: g.home_team_data ? g.home_team_data.runs : null,
    awayScore: g.away_team_data ? g.away_team_data.runs : null,
    tagline, summary, note: summary, fromApi: true,
  };
}

// Map a BallDontLie FIFA World Cup match → app event shape.
// The FIFA endpoint uses different field names than WNBA/MLB.
function mapFifaMatch(g) {
  const dateStr = g.datetime || g.date || g.kickoff || "";
  if (!dateStr) return {};
  let dateKey, time;
  try {
    ({ dateKey, time } = bdlToLocal(dateStr));
  } catch {
    return {};
  }
  // FIFA API may use home_team/away_team objects or flat name strings
  const home = (g.home_team && (g.home_team.name || g.home_team.country)) ||
               g.home_team_name || g.home || "";
  const away = (g.away_team && (g.away_team.name || g.away_team.country)) ||
               g.away_team_name || g.away || "";
  if (!home || !away) return {};
  const homeScore = g.home_score ?? g.home_goals ?? null;
  const awayScore = g.away_score ?? g.away_goals ?? null;
  return {
    league: "WC",
    home, away,
    homeAbbr: home.slice(0, 3).toUpperCase(),
    awayAbbr: away.slice(0, 3).toUpperCase(),
    time, dateKey,
    verdict: 4,
    status: g.status,
    homeScore, awayScore,
    note: `${away} vs ${home} — World Cup match`,
    fromApi: true,
  };
}

// Fetch a sport's schedule for a date window. Returns [] on any failure.
async function fetchSchedule(sport, startDate, endDate) {
  try {
    const url = `/api/schedule?sport=${sport}&start_date=${startDate}&end_date=${endDate}`;
    const res = await fetch(url);
    if (!res.ok) return [];
    const json = await res.json();
    return Array.isArray(json.data) ? json.data : [];
  } catch {
    return [];
  }
}

// React hook: on mount, pull WNBA + MLB + World Cup schedules for a window
// around today, group them by dateKey, and hand back a CAL_EVENTS-shaped map.
// Components merge this over the built-in CAL_EVENTS so live data wins where
// present but the app still works before keys are configured.
function useLiveSchedule() {
  const [liveEvents, setLiveEvents] = useState(null); // null = not loaded yet
  const [status, setStatus] = useState("idle"); // idle | loading | done | empty
  const [counts, setCounts] = useState({ wnba: null, mlb: null, worldcup: null });

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      setStatus("loading");
      const today = todayKey();
      const wnbaStart = addDays(today, -3);
      const wnbaEnd = addDays(today, 21);
      const mlbStart = addDays(today, -1);
      const mlbEnd = addDays(today, 14);
      const wcStart = addDays(today, -3);
      const wcEnd = addDays(today, 14);

      const [wnba, mlb, wc] = await Promise.all([
        fetchSchedule("wnba", wnbaStart, wnbaEnd),
        fetchSchedule("mlb", mlbStart, mlbEnd),
        fetchSchedule("worldcup", wcStart, wcEnd),
      ]);

      if (cancelled) return;

      const grouped = {};
      const add = (rows, league, mapper) => {
        rows.forEach(g => {
          const ev = mapper(g, league);
          if (!ev.dateKey) return;
          (grouped[ev.dateKey] = grouped[ev.dateKey] || []).push(ev);
        });
      };
      add(wnba, "WNBA", mapBdlGame);
      add(mlb, "MLB", mapMlbGame);
      add(wc, "WC", mapFifaMatch);

      // Auto-refreshed World Cup slate (cached in Supabase; live feed is paywalled).
      let wcCache = [];
      try {
        const wcRes = await fetch("/api/worldcup");
        const wcJson = await wcRes.json();
        wcCache = Array.isArray(wcJson.data) ? wcJson.data : [];
      } catch { /* fall back to curated CAL_EVENTS */ }
      if (!cancelled) {
        wcCache.forEach(g => {
          if (!g.date || !g.home || !g.away) return;
          (grouped[g.date] = grouped[g.date] || []).push({
            league: "WC", dateKey: g.date, away: g.away, home: g.home,
            time: g.time || "", verdict: g.verdict || 3, channel: g.channel || "Fox",
            note: g.note || "", fromApi: true,
          });
        });
      }

      // Premier League fixtures + live scores/status for all leagues (ESPN, free).
      const normT = s => (s || "").toLowerCase().split(/\s+/).pop();
      const mapState = st => st === "in" ? "live" : st === "post" ? "post" : "upcoming";
      const scoresFor = async (lg, s, e) => {
        try {
          const r = await fetch(`/api/scores?league=${lg}&start=${s}&end=${e}`);
          const j = await r.json();
          return Array.isArray(j.games) ? j.games : [];
        } catch { return []; }
      };
      // Leagues we source entirely from ESPN (fixtures AND scores), vs. the
      // BallDontLie leagues below where ESPN only supplies the live overlay.
      const ESPN_LEAGUES = [
        { lg: "EPL",  back: 3, fwd: 21, blurb: "Premier League",         atWord: "vs" },
        { lg: "CFB",  back: 2, fwd: 14, blurb: "College Football",       atWord: "at" },
        { lg: "WVB",  back: 2, fwd: 14, blurb: "College Volleyball",     atWord: "vs" },
        { lg: "WCBB", back: 2, fwd: 14, blurb: "Women's College Basketball", atWord: "at" },
        { lg: "USO",  back: 2, fwd: 14, blurb: "US Open",                atWord: "vs" },
        { lg: "NFL",  back: 2, fwd: 14, blurb: "NFL",                    atWord: "at" },
        { lg: "NBA",  back: 2, fwd: 14, blurb: "NBA",                    atWord: "at" },
        { lg: "NHL",  back: 2, fwd: 14, blurb: "NHL",                    atWord: "at" },
        { lg: "MLS",  back: 3, fwd: 21, blurb: "MLS",                    atWord: "vs" },
      ];
      const [espnSets, wnbaScores, mlbScores] = await Promise.all([
        Promise.all(ESPN_LEAGUES.map(c => scoresFor(c.lg, addDays(today, -c.back), addDays(today, c.fwd)))),
        scoresFor("WNBA", addDays(today, -2), addDays(today, 2)),
        scoresFor("MLB", addDays(today, -2), addDays(today, 2)),
      ]);
      const espnGames = espnSets.flat();
      // ESPN hands back each team's crest — register them so NBA/NHL/NFL/etc.
      // show real logos instead of monogram discs.
      registerLogos([...espnGames, ...wnbaScores, ...mlbScores].flatMap(g => [[g.home, g.homeLogo], [g.away, g.awayLogo]]));
      if (!cancelled) {
        ESPN_LEAGUES.forEach((cfg, i) => (espnSets[i] || []).forEach(g => {
          if (!g.dateKey || !g.home || !g.away) return;
          // College volleyball runs ~200 games a day across every division —
          // too many for either Today or Calendar's day view. Rather than the
          // old "ranked or decent rating" bar (still let through ~185/day, since
          // nearly every game has SOME broadcast — usually a school's own
          // streaming feed), keep only games on an actual TV network. This is
          // the one filter applied at the shared-data level (not just Today),
          // since even Calendar's day list doesn't have room for 200 rows.
          // Both college volleyball (~200/day) and the US Open early rounds
          // (~60/day) are far too many to list in full. Keep only nationally
          // televised matches — applied at the shared-data level so both Today
          // and Calendar stay readable.
          if ((cfg.lg === "WVB" || cfg.lg === "USO") && !g.isNationalTv) return;
          // Rank prefix reads the way TV does: "#3 Ohio State".
          const withRank = (name, rank) => (rank ? `#${rank} ${name}` : name);
          // Tennis is player vs player in a named round, not a team matchup.
          // No league name in the label itself — the league pill/badge on the
          // card already says that, so spelling it out again here would just
          // repeat it.
          const label = cfg.lg === "USO"
            ? `${g.away} vs ${g.home}${g.round ? ` · ${g.round}` : ""}`
            : `${withRank(g.away, g.awayRank)} ${cfg.atWord} ${withRank(g.home, g.homeRank)}`;
          (grouped[g.dateKey] = grouped[g.dateKey] || []).push({
            league: cfg.lg, dateKey: g.dateKey, home: g.home, away: g.away,
            homeAbbr: g.homeAbbr, awayAbbr: g.awayAbbr, time: g.time,
            verdict: g.verdict || 3, verdictWhy: g.verdictWhy || [],
            homeRank: g.homeRank, awayRank: g.awayRank,
            homeRecord: g.homeRecord, awayRecord: g.awayRecord,
            atWord: cfg.atWord,
            status: mapState(g.state), clock: g.detail,
            score: g.homeScore != null ? { [g.homeAbbr]: g.homeScore, [g.awayAbbr]: g.awayScore } : null,
            channel: g.network || "", tagline: label,
            note: label, fromApi: true,
            round: g.round || "", resultText: g.resultText || "", tour: g.tour || "", setScore: g.setScore || "",
            stage: g.stage || "", stageTier: g.stageTier || "",
          });
        }));
        // Overlay live scores + status onto WNBA/MLB games from BallDontLie.
        const overlay = (lg, list) => {
          const lookup = {};
          list.forEach(g => { lookup[`${g.dateKey}|${normT(g.home)}|${normT(g.away)}`] = g; });
          Object.values(grouped).forEach(arr => arr.forEach(ev => {
            if (ev.league !== lg) return;
            const g = lookup[`${ev.dateKey}|${normT(ev.home)}|${normT(ev.away)}`];
            if (!g) return;
            ev.status = mapState(g.state);
            ev.clock = g.detail;
            // ESPN carries proper full team names; BallDontLie lags on expansion
            // teams. Since this game already matched, adopt ESPN's naming so a
            // future new team self-heals without waiting on a code change.
            if (g.home && g.home.length > (ev.home || "").length) ev.home = g.home;
            if (g.away && g.away.length > (ev.away || "").length) ev.away = g.away;
            if (g.homeScore != null) ev.score = { [ev.homeAbbr]: g.homeScore, [ev.awayAbbr]: g.awayScore };
            // Curated games keep their hand-written verdict; API-filled ones
            // (which all defaulted to a flat 3) take the computed rating.
            if (g.verdict && ev.fromApi) { ev.verdict = g.verdict; ev.verdictWhy = g.verdictWhy || []; }
            if (g.homeRecord) { ev.homeRecord = g.homeRecord; ev.awayRecord = g.awayRecord; }
            if (g.stageTier) { ev.stage = g.stage; ev.stageTier = g.stageTier; }
          }));
        };
        overlay("WNBA", wnbaScores);
        overlay("MLB", mlbScores);
      }

      const total = wnba.length + mlb.length + wc.length + wcCache.length + espnGames.length;
      setCounts({ wnba: wnba.length, mlb: mlb.length, worldcup: wc.length + wcCache.length });
      setLiveEvents(grouped);
      setStatus(total > 0 ? "done" : "empty");
    };
    run();
    return () => { cancelled = true; };
  }, []);

  return { liveEvents, status, counts };
}

// Merge live events into the built-in CAL_EVENTS for a given dateKey.
// Curated events (with real verdicts/notes) come first; live API games
// that aren't already represented get appended so the slate is complete.
function mergeDayEvents(dateKey, liveEvents) {
  const curated = CAL_EVENTS[dateKey] || [];
  if (!liveEvents || !liveEvents[dateKey]) return curated;

  const seen = new Set(curated.map(e => `${e.league}:${e.homeAbbr || e.home}:${e.awayAbbr || e.away}`));
  const extras = liveEvents[dateKey].filter(e => {
    const key = `${e.league}:${e.homeAbbr || e.home}:${e.awayAbbr || e.away}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return [...curated, ...extras];
}


const C = {
  bg:       "#F4F6F8",
  surface:  "#FFFFFF",
  raised:   "#FFFFFF",
  ink:      "#15202B",
  inkMid:   "#46535F",
  inkDim:   "#6B7785",
  inkFaint: "#9AA5B1",
  line:     "#E3E8ED",
  lineSoft: "#EEF1F4",
  red:      "#C8102E",
  redSoft:  "#FBE9EC",
};

// League colors chosen for contrast on white
const LEAGUE_COLORS = {
  WNBA: "#E8590C",   // orange
  NBA:  "#1D5BBF",   // blue
  MLB:  "#1F7A4D",   // green
  NFL:  "#C0392B",   // red
  NHL:  "#0E7C9D",   // teal
  MLS:  "#6B4FBB",   // purple
  WC:   "#0E8C5A",   // World Cup green
  EPL:  "#3D195B",   // Premier League purple
  CFB:  "#8C1D40",   // college football maroon
  WVB:  "#0F766E",   // women's college volleyball teal-green
  WCBB: "#B5197A",   // women's college basketball magenta
  FIBA: "#F77F00",   // FIBA orange
  USO:  "#1B4D3E",   // US Open (tennis) hunter green
};
const LEAGUE_SPORT = { WCBB:"Basketball · Women's College", WNBA:"Basketball", NBA:"Basketball", MLB:"Baseball", NFL:"Football", NHL:"Hockey", MLS:"Soccer", WC:"Soccer · World Cup", EPL:"Soccer · Premier League", CFB:"Football · College", WVB:"Volleyball · College", FIBA:"Basketball · FIBA Women's World Cup", USO:"Tennis · US Open" };
// Full names for headers/menus where the abbreviation alone isn't obvious.
// Full names for anywhere the bare acronym isn't obvious to a non-fan (used on
// pill/tab labels). WNBA/NBA/MLB/NFL/NHL/EPL/MLS are common enough to leave as
// acronyms; kept short enough to fit a scrollable pill, with the fuller
// "Women's College Volleyball" / "FIBA Women's World Cup" spelled out wherever
// there's room (Standings header, Sports 101, blurbs).
const LEAGUE_LABEL = { CFB: "College Football", WVB: "College Volleyball", WCBB: "Women's College Basketball", FIBA: "FIBA Women's World Cup", USO: "US Open", EPL: "Premier League", WC: "World Cup" };
const leagueLabel = lg => LEAGUE_LABEL[lg] || lg;
// Every sport the app covers — every tab offers all of them (ordered by season).
const ALL_LEAGUES = ["WNBA", "NBA", "MLB", "NFL", "NHL", "MLS", "EPL", "WC", "CFB", "WCBB", "WVB", "USO"];

// The verdict scale. `bg`/`text` style the badge; `dot` is the swatch used in
// the legend — they MUST stay in sync so the key actually explains the badges.
const VERDICT = {
  5: { label: "MUST WATCH",      bg: "#C8102E", text: "#fff",    dot: "#C8102E", short: "Must watch" },
  4: { label: "WORTH YOUR TIME", bg: "#E8590C", text: "#fff",    dot: "#E8590C", short: "Worth your time" },
  3: { label: "GOOD GAME",       bg: "#1D5BBF", text: "#fff",    dot: "#1D5BBF", short: "Good game" },
  2: { label: "CASUAL VIEWING",  bg: "#EDF0F3", text: "#7A8592", dot: "#C2CAD2", short: "Casual" },
};
const VERDICT_TIERS = [5, 4, 3, 2];

/* ─── DATA ────────────────────────────────────────────────── */

const GAMES = [
  // WNBA — real Sunday June 21 slate
  {
    id: "wnba-gsv-lva", league: "WNBA", city: "Las Vegas",
    home: "Las Vegas Aces", homeAbbr: "LVA", away: "Golden State Valkyries", awayAbbr: "GSV",
    time: "3:00 PM CT", day: "Today", dateKey: "2026-06-21",
    status: "upcoming", verdict: 4, winProb: { LVA: 60.7, GSV: 39.3 },
    tagline: "🏀 Aces host the league's newest team",
    summary: "Las Vegas is favored at home, but the Valkyries have been a fun surprise in their second season. Good Sunday afternoon basketball.",
    channel: "League Pass", channelUrl: "https://www.wnba.com/leaguepass",
    featured: true,
  },
  {
    id: "wnba-min-was", league: "WNBA", city: "Minneapolis",
    home: "Minnesota Lynx", homeAbbr: "MIN", away: "Washington Mystics", awayAbbr: "WAS",
    time: "5:00 PM CT", day: "Today", dateKey: "2026-06-21",
    status: "upcoming", verdict: 2, winProb: { MIN: 88.4, WAS: 11.6 },
    tagline: "🏀 Lynx heavily favored at home",
    summary: "Minnesota is one of the league's best teams this year. Washington is rebuilding — expect a lopsided one.",
    channel: "League Pass", channelUrl: "https://www.wnba.com/leaguepass",
  },
  {
    id: "wnba-las-nyl", league: "WNBA", city: "Los Angeles",
    home: "Los Angeles Sparks", homeAbbr: "LAS", away: "New York Liberty", awayAbbr: "NYL",
    time: "7:00 PM CT", day: "Today", dateKey: "2026-06-21",
    status: "upcoming", verdict: 4, winProb: { LAS: 36.8, NYL: 63.2 },
    tagline: "🏀 Liberty on the road out West",
    summary: "NY Liberty are championship contenders with a deep, veteran roster — a good game to see what title-level WNBA looks like.",
    channel: "ESPN2", channelUrl: "https://www.espn.com/watch/",
  },
  // FIFA World Cup 2026 — group stage, live tournament
  {
    id: "wc-esp-ksa", league: "WC", city: "USA",
    home: "Spain", homeAbbr: "ESP", away: "Saudi Arabia", awayAbbr: "KSA",
    time: "11:00 AM CT", day: "Today", dateKey: "2026-06-21",
    status: "upcoming", verdict: 4, winProb: { ESP: 89.4, KSA: 2.9 },
    tagline: "⚽ World Cup group stage",
    summary: "Spain is a heavy favorite and one of the tournament's best squads. Worth tuning in to see a contender in group play.",
    channel: "Fox Sports", channelUrl: "https://www.foxsports.com/live",
  },
  {
    id: "wc-bel-irn", league: "WC", city: "USA",
    home: "Belgium", homeAbbr: "BEL", away: "Iran", awayAbbr: "IRN",
    time: "2:00 PM CT", day: "Today", dateKey: "2026-06-21",
    status: "upcoming", verdict: 5, winProb: { BEL: 67.6, IRN: 12.4 },
    tagline: "⚽ World Cup — Belgium favored",
    summary: "The World Cup is happening right now, live in the US, Mexico, and Canada. Belgium is a strong European side — a great entry point if you've never watched soccer.",
    channel: "Fox Sports", channelUrl: "https://www.foxsports.com/live",
  },
  {
    id: "wc-uru-cpv", league: "WC", city: "USA",
    home: "Uruguay", homeAbbr: "URU", away: "Cape Verde", awayAbbr: "CPV",
    time: "5:00 PM CT", day: "Today", dateKey: "2026-06-21",
    status: "upcoming", verdict: 3, winProb: { URU: 65.8, CPV: 11.7 },
    tagline: "⚽ Cape Verde's World Cup debut run",
    summary: "Cape Verde is one of this World Cup's great underdog stories. Uruguay is favored, but a small nation chasing an upset is always fun to watch.",
    channel: "Fox Sports", channelUrl: "https://www.foxsports.com/live",
  },
  // MLB — real Sunday June 21 slate
  {
    id: "mlb-lad-bal", league: "MLB", city: "Los Angeles",
    home: "Los Angeles Dodgers", homeAbbr: "LAD", away: "Baltimore Orioles", awayAbbr: "BAL",
    time: "3:10 PM CT", day: "Today", dateKey: "2026-06-21",
    status: "upcoming", verdict: 3,
    tagline: "⚾ Dodgers at home — Ohtani watch",
    summary: "The Dodgers are baseball's biggest draw, and Shohei Ohtani alone is worth tuning in for, win or lose.",
    channel: "Apple TV+", channelUrl: "https://tv.apple.com",
  },
  {
    id: "mlb-chc-tor", league: "MLB", city: "Chicago",
    home: "Chicago Cubs", homeAbbr: "CHC", away: "Toronto Blue Jays", awayAbbr: "TOR",
    time: "1:20 PM CT", day: "Today", dateKey: "2026-06-21",
    status: "upcoming", verdict: 2,
    tagline: "⚾ Cubs host the Blue Jays",
    summary: "Regular-season interleague matchup at Wrigley. Low stakes, decent Sunday afternoon baseball.",
    channel: "Marquee", channelUrl: "https://www.marqueesportsnetwork.com",
  },
];

// NBA season has concluded — Knicks won the 2026 championship.
const NBA_SEASON_RESULT = {
  champion: "New York Knicks",
  runnerUp: "San Antonio Spurs",
  result: "Knicks won the Finals 4–1",
  note: "The Knicks beat the Spurs in 5 games to win their first championship in over 50 years. The NBA season is now over — next season tips off in October.",
};

// All other games today — the full slate, shown condensed in grey.
const OTHER_GAMES = [
  { id: "o-mlb-nyy-cin", league: "MLB", away: "Cincinnati Reds", home: "New York Yankees", time: "12:35 PM CT", day: "Today", city: "New York", verdict: 2, channel: "MLB.tv", channelUrl: "https://www.mlb.com/tv", note: "Sunday afternoon interleague matchup." },
  { id: "o-mlb-atl-mil", league: "MLB", away: "Milwaukee Brewers", home: "Atlanta Braves", time: "12:35 PM CT", day: "Today", city: "Atlanta", verdict: 2, channel: "MLB.tv", channelUrl: "https://www.mlb.com/tv", note: "NL contenders in a low-stakes June series finale." },
  { id: "o-mlb-mia-sf", league: "MLB", away: "San Francisco Giants", home: "Miami Marlins", time: "12:40 PM CT", day: "Today", city: "Miami", verdict: 2, channel: "MLB.tv", channelUrl: "https://www.mlb.com/tv", note: "NL series finale." },
  { id: "o-mlb-tb-wsh", league: "MLB", away: "Washington Nationals", home: "Tampa Bay Rays", time: "12:40 PM CT", day: "Today", city: "Tampa", verdict: 2, channel: "MLB.tv", channelUrl: "https://www.mlb.com/tv", note: "Interleague matchup." },
  { id: "o-mlb-det-cws", league: "MLB", away: "Chicago White Sox", home: "Detroit Tigers", time: "12:40 PM CT", day: "Today", city: "Detroit", verdict: 2, channel: "MLB.tv", channelUrl: "https://www.mlb.com/tv", note: "AL Central series finale." },
  { id: "o-mlb-hou-cle", league: "MLB", away: "Cleveland Guardians", home: "Houston Astros", time: "1:10 PM CT", day: "Today", city: "Houston", verdict: 2, channel: "MLB.tv", channelUrl: "https://www.mlb.com/tv", note: "AL series finale." },
  { id: "o-mlb-kc-stl", league: "MLB", away: "St. Louis Cardinals", home: "Kansas City Royals", time: "1:10 PM CT", day: "Today", city: "Kansas City", verdict: 2, channel: "MLB.tv", channelUrl: "https://www.mlb.com/tv", note: "I-70 rivalry series finale." },
  { id: "o-mlb-tex-sd", league: "MLB", away: "San Diego Padres", home: "Texas Rangers", time: "1:35 PM CT", day: "Today", city: "Arlington", verdict: 2, channel: "MLB.tv", channelUrl: "https://www.mlb.com/tv", note: "Interleague series finale." },
  { id: "o-mlb-col-pit", league: "MLB", away: "Pittsburgh Pirates", home: "Colorado Rockies", time: "2:10 PM CT", day: "Today", city: "Denver", verdict: 2, channel: "MLB.tv", channelUrl: "https://www.mlb.com/tv", note: "Coors Field — usually high-scoring." },
  { id: "o-mlb-az-min", league: "MLB", away: "Minnesota Twins", home: "Arizona Diamondbacks", time: "2:15 PM CT", day: "Today", city: "Phoenix", verdict: 2, channel: "MLB.tv", channelUrl: "https://www.mlb.com/tv", note: "Interleague series finale." },
  { id: "o-mlb-ath-laa", league: "MLB", away: "LA Angels", home: "Athletics", time: "3:05 PM CT", day: "Today", city: "Sacramento", verdict: 2, channel: "MLB.tv", channelUrl: "https://www.mlb.com/tv", note: "AL West series finale." },
  { id: "o-mlb-sea-bos", league: "MLB", away: "Boston Red Sox", home: "Seattle Mariners", time: "3:10 PM CT", day: "Today", city: "Seattle", verdict: 2, channel: "MLB.tv", channelUrl: "https://www.mlb.com/tv", note: "Interleague series finale." },
  { id: "o-mlb-phi-nym", league: "MLB", away: "New York Mets", home: "Philadelphia Phillies", time: "6:20 PM CT", day: "Today", city: "Philadelphia", verdict: 3, channel: "ESPN", channelUrl: "https://www.espn.com/watch/", note: "NL East rivalry on Sunday Night Baseball." },
];

// Condensed full slate per calendar day — every other game so nothing's missing.
const DAY_OTHER_GAMES = {
  "2026-06-21": [
    { league: "MLB", away: "Cincinnati Reds", home: "New York Yankees", time: "12:35 PM CT" },
    { league: "MLB", away: "Milwaukee Brewers", home: "Atlanta Braves", time: "12:35 PM CT" },
    { league: "MLB", away: "San Francisco Giants", home: "Miami Marlins", time: "12:40 PM CT" },
    { league: "MLB", away: "Washington Nationals", home: "Tampa Bay Rays", time: "12:40 PM CT" },
    { league: "MLB", away: "Chicago White Sox", home: "Detroit Tigers", time: "12:40 PM CT" },
    { league: "MLB", away: "Cleveland Guardians", home: "Houston Astros", time: "1:10 PM CT" },
    { league: "MLB", away: "St. Louis Cardinals", home: "Kansas City Royals", time: "1:10 PM CT" },
    { league: "MLB", away: "San Diego Padres", home: "Texas Rangers", time: "1:35 PM CT" },
    { league: "MLB", away: "Pittsburgh Pirates", home: "Colorado Rockies", time: "2:10 PM CT" },
    { league: "MLB", away: "Minnesota Twins", home: "Arizona Diamondbacks", time: "2:15 PM CT" },
    { league: "MLB", away: "LA Angels", home: "Athletics", time: "3:05 PM CT" },
    { league: "MLB", away: "Boston Red Sox", home: "Seattle Mariners", time: "3:10 PM CT" },
  ],
  "2026-06-22": [
    { league: "WNBA", away: "Chicago Sky", home: "Connecticut Sun", time: "6:00 PM CT" },
    { league: "WNBA", away: "Toronto Tempo", home: "Atlanta Dream", time: "6:30 PM CT" },
    { league: "MLB", away: "New York Yankees", home: "Detroit Tigers", time: "5:10 PM CT" },
    { league: "MLB", away: "Texas Rangers", home: "Miami Marlins", time: "5:40 PM CT" },
  ],
  "2026-06-23": [
    { league: "WC", away: "Algeria", home: "Jordan", time: "9:00 PM CT" },
    { league: "MLB", away: "Houston Astros", home: "Toronto Blue Jays", time: "3:07 PM CT" },
    { league: "MLB", away: "Seattle Mariners", home: "Pittsburgh Pirates", time: "5:40 PM CT" },
  ],
  "2026-06-24": [
    { league: "WNBA", away: "Phoenix Mercury", home: "Indiana Fever", time: "6:30 PM CT" },
    { league: "WNBA", away: "Minnesota Lynx", home: "Washington Mystics", time: "6:30 PM CT" },
  ],
  "2026-06-25": [
    { league: "WC", away: "Uzbekistan", home: "Portugal", time: "11:00 AM CT" },
    { league: "WNBA", away: "Portland Fire", home: "Chicago Sky", time: "7:00 PM CT" },
  ],
};

const CAL_EVENTS = {
  "2026-06-17": [
    { league: "WNBA", away: "Indiana Fever", home: "Las Vegas Aces", time: "9:00 PM CT", verdict: 4, channel: "ESPN", note: "Clark vs. the Aces' star core — a marquee national-TV matchup." },
  ],
  "2026-06-18": [
    { league: "WC",   away: "Canada", home: "Qatar", time: "4:00 PM CT", verdict: 2, channel: "Fox Sports", note: "World Cup group stage — host nation Canada in action." },
    { league: "WNBA", away: "Atlanta Dream", home: "Indiana Fever", time: "6:30 PM CT", verdict: 4, channel: "ESPN", note: "Fever fall in a tight one — Clark and company on national TV." },
  ],
  "2026-06-19": [
    { league: "WC",   away: "Australia", home: "USA", time: "1:00 PM CT", verdict: 5, channel: "Fox Sports", note: "USA opens at home in the World Cup — a huge national moment." },
    { league: "WC",   away: "Morocco", home: "Scotland", time: "4:00 PM CT", verdict: 3, channel: "Fox Sports", note: "Group stage action." },
    { league: "WNBA", away: "Toronto Tempo", home: "Connecticut Sun", time: "6:30 PM CT", verdict: 2, channel: "League Pass", note: "Two rebuilding teams." },
    { league: "WNBA", away: "Washington Mystics", home: "New York Liberty", time: "6:30 PM CT", verdict: 3, channel: "ESPN2", note: "Liberty stay hot at home." },
  ],
  "2026-06-20": [
    { league: "WC",   away: "Sweden", home: "Netherlands", time: "11:00 AM CT", verdict: 3, channel: "Fox Sports", note: "Netherlands roll 5-1 in group play." },
    { league: "WC",   away: "Ivory Coast", home: "Germany", time: "2:00 PM CT", verdict: 4, channel: "Fox Sports", note: "Germany survive a scare from Ivory Coast." },
    { league: "WNBA", away: "Indiana Fever", home: "Atlanta Dream", time: "12:00 PM CT", verdict: 4, channel: "ABC", note: "Sunday national TV window — Fever on the road." },
    { league: "WNBA", away: "Seattle Storm", home: "Phoenix Mercury", time: "2:00 PM CT", verdict: 2, channel: "League Pass", note: "Mercury handle Seattle at home." },
    { league: "MLB",  away: "Chicago Sky", home: "Dallas Wings", time: "7:00 PM CT", verdict: 3, channel: "League Pass", note: "Tight one — Wings edge Chicago." },
  ],
  "2026-06-21": [
    { league: "WNBA", away: "Golden State Valkyries", home: "Las Vegas Aces", time: "3:00 PM CT", verdict: 4, channel: "League Pass", note: "Aces host the WNBA's newest franchise — a fun Sunday matchup." },
    { league: "WNBA", away: "Washington Mystics", home: "Minnesota Lynx", time: "5:00 PM CT", verdict: 2, channel: "League Pass", note: "Lynx are one of the league's best — expect a lopsided game." },
    { league: "WNBA", away: "New York Liberty", home: "LA Sparks", time: "7:00 PM CT", verdict: 4, channel: "ESPN2", note: "Liberty on the road — championship-contender basketball." },
    { league: "WC",   away: "Saudi Arabia", home: "Spain", time: "10:00 AM CT", verdict: 4, channel: "Fox Sports", note: "Spain is one of the tournament's strongest sides." },
    { league: "WC",   away: "Iran", home: "Belgium", time: "1:00 PM CT", verdict: 5, channel: "Fox Sports", note: "World Cup group stage — Belgium favored, live now in the US." },
    { league: "WC",   away: "Cape Verde", home: "Uruguay", time: "4:00 PM CT", verdict: 3, channel: "Fox Sports", note: "Cape Verde is this World Cup's great underdog story." },
  ],
  "2026-06-22": [
    { league: "WC",   away: "Austria", home: "Argentina", time: "11:00 AM CT", verdict: 5, channel: "Fox", note: "Defending champions Argentina, led by Lionel Messi in likely his final World Cup, look to lock up the group. Their biggest draw of the group stage." },
    { league: "WC",   away: "Iraq", home: "France", time: "4:00 PM CT", verdict: 4, channel: "Fox", note: "France — runners-up in 2022 and a tournament favorite with Mbappé — are heavily favored against an Iraq side making a rare World Cup appearance." },
    { league: "WC",   away: "Senegal", home: "Norway", time: "7:00 PM CT", verdict: 3, channel: "Fox", note: "A tight Group I clash with real knockout-round implications — Norway, back at the World Cup after decades, against an athletic Senegal side." },
    { league: "WC",   away: "Algeria", home: "Jordan", time: "10:00 PM CT", verdict: 2, channel: "FS1", note: "A late-night group-stage game between two teams chasing an outside shot at advancing." },
  ],
  "2026-06-23": [
    { league: "WC",   away: "Uzbekistan", home: "Portugal", time: "12:00 PM CT", verdict: 4, channel: "Fox", note: "Portugal — a tournament favorite featuring Cristiano Ronaldo — face World Cup debutants Uzbekistan in a marquee group-stage matchup." },
    { league: "WC",   away: "Ghana", home: "England", time: "3:00 PM CT", verdict: 4, channel: "FS1", note: "England, perennial contenders chasing their first title since 1966, take on a dangerous Ghana side that can cause an upset." },
    { league: "WC",   away: "Croatia", home: "Panama", time: "6:00 PM CT", verdict: 3, channel: "Fox", note: "Croatia, 2018 finalists with a veteran core, are favored against a scrappy Panama team enjoying a rare World Cup run." },
    { league: "WC",   away: "DR Congo", home: "Colombia", time: "9:00 PM CT", verdict: 3, channel: "FS1", note: "Colombia, one of South America's strongest sides, look to secure their place in the knockout rounds in this Group K clash." },
  ],
  "2026-06-24": [
    { league: "WC",   away: "Scotland", home: "Brazil", time: "5:00 PM CT", verdict: 5, channel: "Fox", note: "Brazil — five-time champions and always must-watch — bring the tournament's deepest attacking talent against a Scotland side savoring its World Cup return." },
    { league: "WC",   away: "Czechia", home: "Mexico", time: "8:00 PM CT", verdict: 4, channel: "Fox", note: "Co-hosts Mexico close out the group stage at home in front of a massive crowd — a huge national moment with a knockout spot on the line." },
  ],
  "2026-06-25": [
    { league: "WC",   away: "Ecuador", home: "Germany", time: "3:00 PM CT", verdict: 4, channel: "Fox", note: "Germany — four-time world champions — face a physical Ecuador team in a group-stage decider that could shape the knockout bracket." },
    { league: "WC",   away: "Turkiye", home: "USA", time: "9:00 PM CT", verdict: 5, channel: "Fox", note: "🇺🇸 The USA's final group game on home soil — the biggest match for American fans this tournament, with the host nation fighting to advance." },
  ],
  // ── Round of 32 (knockout stage) — refreshed for the week of June 29, 2026.
  // Times converted from the ET broadcast schedule to Central (ET − 1 hr).
  "2026-06-29": [
    { league: "WC",   away: "Japan", home: "Brazil", time: "12:00 PM CT", verdict: 5, channel: "Fox", note: "Knockout round of 32 — five-time champions Brazil face a sharp, well-drilled Japan side in Houston. Brazil's attacking firepower makes them must-watch." },
    { league: "WC",   away: "Paraguay", home: "Germany", time: "3:30 PM CT", verdict: 4, channel: "FS1", note: "Four-time champions Germany meet a resilient Paraguay in Boston, with a quarterfinal spot on the line." },
    { league: "WC",   away: "Morocco", home: "Netherlands", time: "8:00 PM CT", verdict: 4, channel: "Fox", note: "A rematch of a famous upset — the Netherlands take on Morocco, the side that stunned the world in 2022, in Monterrey." },
  ],
  "2026-06-30": [
    { league: "WC",   away: "Norway", home: "Ivory Coast", time: "12:00 PM CT", verdict: 3, channel: "FS1", note: "Round of 32 — an athletic Ivory Coast against a Norway side back on the big stage, in Dallas." },
    { league: "WC",   away: "Sweden", home: "France", time: "4:00 PM CT", verdict: 4, channel: "Fox", note: "France — a tournament favorite with Kylian Mbappé — take on a stubborn Sweden at MetLife Stadium." },
    { league: "WC",   away: "Ecuador", home: "Mexico", time: "8:00 PM CT", verdict: 5, channel: "Fox", note: "Co-hosts Mexico play a knockout game in front of a roaring crowd at the iconic Estadio Azteca — a huge national moment." },
  ],
  "2026-07-01": [
    { league: "WC",   away: "Congo", home: "England", time: "11:00 AM CT", verdict: 4, channel: "FS1", note: "England, chasing a first title since 1966, are heavily favored against debutants Congo in Atlanta." },
    { league: "WC",   away: "Senegal", home: "Belgium", time: "3:00 PM CT", verdict: 3, channel: "Fox", note: "A heavyweight clash — Belgium's golden generation against a powerful Senegal in Seattle." },
    { league: "WC",   away: "Bosnia and Herzegovina", home: "USA", time: "7:00 PM CT", verdict: 5, channel: "Fox", note: "🇺🇸 The USMNT's knockout game on home soil in the Bay Area — the biggest match of the tournament for American fans." },
  ],
};

// Season-context used by the AI rundown and the Sports 101 tab
/* Season timelines, DATE-DRIVEN so they stop going stale.
   Previously `phase` and `pct` were hand-typed numbers that drifted out of date
   within weeks (WNBA sat at "just past the halfway mark" well into August).
   Now each league declares its milestone dates once and progress/phase/next-up
   are computed from today. `when` is the human label — kept vaguer than the ISO
   date wherever the real schedule isn't pinned down yet, so we never show more
   precision than we actually have. */
const SEASON_CONTEXT = {
  WCBB: {
    start: "2026-11-03", detail: "Non-conference games give way to conference play in January. Everything builds to March Madness — the 68-team NCAA Tournament.",
    milestones: [
      { date: "2026-11-03", label: "Season tips off", when: "Early November", phase: "Non-conference play" },
      { date: "2027-01-01", label: "Conference play", when: "January", phase: "Conference play" },
      { date: "2027-03-14", label: "Selection Sunday", when: "Mid-March" },
      { date: "2027-03-19", label: "March Madness", when: "Mid-March", phase: "NCAA Tournament" },
      { date: "2027-04-02", label: "Final Four", when: "Early April", phase: "Final Four" },
    ],
  },
  WNBA: {
    start: "2026-05-15", detail: "The 44-game regular season is in its final stretch — playoff seeding is being decided right now. The top 8 teams advance.",
    milestones: [
      { date: "2026-05-15", label: "Regular season", when: "Mid-May", phase: "Regular season" },
      { date: "2026-09-14", label: "Playoffs begin (top 8)", when: "Mid-September", phase: "Playoffs" },
      { date: "2026-10-03", label: "WNBA Finals", when: "Early October", phase: "Finals" },
    ],
  },
  MLB: {
    start: "2026-03-26", detail: "The 162-game season is winding down. August and September are when wild-card races tighten and contenders separate from the pack.",
    milestones: [
      { date: "2026-03-26", label: "Regular season", when: "Late March", phase: "Regular season" },
      { date: "2026-07-14", label: "All-Star Game", when: "Mid-July" },
      { date: "2026-09-29", label: "Playoffs begin", when: "Late September", phase: "Playoffs" },
      { date: "2026-10-20", label: "World Series", when: "Late October", phase: "World Series" },
    ],
  },
  CFB: {
    start: "2026-08-22", detail: "College football season just kicked off. Teams play about 12 games, and the weekly AP Top 25 poll drives everything — one loss can end a title run.",
    milestones: [
      { date: "2026-08-22", label: "Season kicks off", when: "Late August", phase: "Regular season" },
      { date: "2026-12-05", label: "Conference championships", when: "Early December", phase: "Championship week" },
      { date: "2026-12-19", label: "College Football Playoff", when: "Mid-December", phase: "Playoff" },
      { date: "2027-01-11", label: "National Championship", when: "Mid-January", phase: "Title game" },
    ],
  },
  WVB: {
    start: "2026-08-21", detail: "College volleyball is underway — non-conference tournaments first, then conference play. Matches are best-of-five sets.",
    milestones: [
      { date: "2026-08-21", label: "Season begins", when: "Late August", phase: "Non-conference play" },
      { date: "2026-09-18", label: "Conference play", when: "Mid-September", phase: "Conference play" },
      { date: "2026-12-03", label: "NCAA Tournament", when: "Early December", phase: "NCAA Tournament" },
      { date: "2026-12-17", label: "Final Four", when: "Mid-December", phase: "Final Four" },
    ],
  },
  EPL: {
    start: "2026-08-15", detail: "The 2026-27 Premier League season is just underway — 20 clubs, 38 matches each, no playoffs. Most points in May wins the title.",
    milestones: [
      { date: "2026-08-15", label: "Season kicks off", when: "Mid-August", phase: "Regular season" },
      { date: "2027-01-01", label: "Winter transfer window", when: "January" },
      { date: "2027-05-23", label: "Final day — title & relegation decided", when: "Late May", phase: "Final day" },
    ],
  },
  NFL: {
    start: "2026-09-10", preLabel: "Preseason", detail: "Preseason games are on now; the regular season kicks off in early September. Every team plays 17 games, and with so few of them each one carries weight.",
    milestones: [
      { date: "2026-09-10", label: "Regular season kicks off", when: "Early September", phase: "Regular season" },
      { date: "2027-01-09", label: "Playoffs begin", when: "Mid-January", phase: "Playoffs" },
      { date: "2027-02-07", label: "Super Bowl", when: "Early February", phase: "Super Bowl" },
    ],
  },
  NHL: {
    start: "2026-10-07", detail: "The 82-game regular season runs October to April. Sixteen teams make the playoffs, and the Stanley Cup takes four best-of-seven rounds to win.",
    milestones: [
      { date: "2026-10-07", label: "Season opens", when: "Early October", phase: "Regular season" },
      { date: "2027-04-17", label: "Playoffs begin", when: "Mid-April", phase: "Playoffs" },
      { date: "2027-06-03", label: "Stanley Cup Final", when: "June", phase: "Stanley Cup Final" },
    ],
  },
  NBA: {
    start: "2026-10-20", preLabel: "Off-season", detail: "The Knicks beat the Spurs 4–1 for the 2026 title. The league is in its off-season — training camps open late September, and the new season tips off in October.",
    milestones: [
      { date: "2026-10-20", label: "Season tips off", when: "Late October", phase: "Regular season" },
      { date: "2027-02-14", label: "All-Star Weekend", when: "Mid-February" },
      { date: "2027-04-17", label: "Playoffs begin", when: "Mid-April", phase: "Playoffs" },
      { date: "2027-06-03", label: "NBA Finals", when: "June", phase: "Finals" },
    ],
  },
  FIBA: {
    start: "2026-09-04", detail: "The FIBA Women's World Cup is on now — a short, two-week tournament where 16 countries compete for the title. It runs September 4–14 in Berlin.",
    milestones: [
      { date: "2026-09-04", label: "Group stage", when: "Sept 4", phase: "Group stage" },
      { date: "2026-09-11", label: "Quarterfinals", when: "Sept 11", phase: "Knockout rounds" },
      { date: "2026-09-13", label: "Semifinals", when: "Sept 13", phase: "Semifinals" },
      { date: "2026-09-14", label: "Final & medal games", when: "Sept 14", phase: "Final" },
    ],
  },
  USO: {
    // Tennis has four majors a year; this timeline frames the US Open within
    // the season for a fan who doesn't know how the sport is structured.
    // Dates verified directly against ESPN's actual round-by-round schedule
    // (not estimated) — a prior guess had the finals a full week too early.
    start: "2026-08-23", detail: "The US Open is the year's final Grand Slam — the four biggest tournaments in tennis. It's a two-week, single-elimination bracket in New York: lose once and you're out.",
    milestones: [
      { date: "2026-08-23", label: "First rounds", when: "Aug 23", phase: "Early rounds" },
      { date: "2026-09-07", label: "Quarterfinals", when: "Sept 7–8", phase: "Quarterfinals" },
      { date: "2026-09-09", label: "Women's semifinal", when: "Sept 9", phase: "Semifinals" },
      { date: "2026-09-10", label: "Men's semifinal", when: "Sept 10", phase: "Semifinals" },
      { date: "2026-09-12", label: "Women's final", when: "Sept 12", phase: "Finals weekend" },
      { date: "2026-09-13", label: "Men's final", when: "Sept 13", phase: "Finals weekend" },
    ],
  },
};

// Turn a league's milestone dates into live progress: how far through the
// season we are, what phase that is, and what's next (with its date).
function seasonStatus(league, todayK) {
  const ctx = SEASON_CONTEXT[league];
  if (!ctx) return null;
  const t = epochDay(todayK);
  const ms = (ctx.milestones || [])
    .map(m => ({ ...m, n: epochDay(m.date) }))
    .sort((a, b) => a.n - b.n);
  if (!ms.length) return null;

  const startN = epochDay(ctx.start);
  const lastN = ms[ms.length - 1].n;
  const next = ms.find(m => m.n > t) || null;
  // Only milestones that OPEN a period set the current phase. One-day events
  // like the All-Star Game carry no `phase`, so the standing phase survives
  // them — otherwise late-August MLB would read "All-Star Game".
  const passedPhases = ms.filter(m => m.n <= t && m.phase);

  const started = t >= startN;
  // The last milestone (Finals, title game) runs a couple of weeks; after that
  // the season is over and the league is off-season until it's updated.
  const ended = t > lastN + (ctx.endGraceDays != null ? ctx.endGraceDays : 21);
  const pct = !started ? 0
    : Math.max(2, Math.min(100, Math.round(((t - startN) / Math.max(1, lastN - startN)) * 100)));
  const phase = ended ? "Off-season" : !started ? (ctx.preLabel || "Off-season")
    : (passedPhases.length ? passedPhases[passedPhases.length - 1].phase : "Underway");

  return {
    pct, phase, next, started, ended,
    detail: ended ? (ctx.offDetail || "That season's in the books — it's the off-season until next year's schedule starts.") : ctx.detail,
    daysToNext: next ? next.n - t : null,
    // Sort key: in-season leagues first, furthest along at the top; leagues
    // that haven't started sort to the bottom by how soon they begin.
    // Finished seasons go last of all, behind leagues we don't track.
    sortKey: ended ? 6000 + (t - lastN) : started ? 1000 - pct : 2000 + Math.max(0, startN - t),
    milestones: ms,
  };
}

// Season-aware priority for ordering sport pills/filters everywhere: leagues
// playing right now, and further along into their season/tournament, sort
// first (a low sortKey wins). Leagues with no tracked season context
// (MLS, WC) fall behind them, and finished seasons go last.
function sportPriority(lg) {
  const st = seasonStatus(lg, todayKey());
  return st ? st.sortKey : 5000;
}
function sortLeaguesByPriority(list) {
  return [...list].sort((a, b) => sportPriority(a) - sportPriority(b));
}

// Sport emoji per league — used on headlines everywhere
const SPORT_EMOJI = { WCBB: "🏀", WNBA: "🏀", NBA: "🏀", MLB: "⚾", NFL: "🏈", NHL: "🏒", MLS: "⚽", WC: "⚽", EPL: "⚽", CFB: "🏈", WVB: "🏐", FIBA: "🏀", USO: "🎾" };

// Team color accents for logo badges (monogram discs). Keyed by full team name.
const TEAM_COLORS = {
  "Indiana Fever": "#E03A3E", "Chicago Sky": "#5091CD", "New York Liberty": "#6ECEB2",
  "Atlanta Dream": "#E31837", "Las Vegas Aces": "#000000", "Seattle Storm": "#2C5234",
  "Minnesota Lynx": "#236192", "Connecticut Sun": "#E03A3E", "Phoenix Mercury": "#E56020",
  "Dallas Wings": "#0C2340", "Los Angeles Sparks": "#552583", "Golden State Valkyries": "#5A2D81",
  "Washington Mystics": "#0C2340", "Toronto Tempo": "#C8102E", "Portland Fire": "#D93A2B",
  "San Antonio Spurs": "#000000", "New York Knicks": "#006BB6", "Oklahoma City Thunder": "#007AC1",
  "Cleveland Cavaliers": "#860038", "Boston Celtics": "#007A33",
  "LA Dodgers": "#005A9C", "Los Angeles Dodgers": "#005A9C", "NY Yankees": "#003087", "New York Yankees": "#003087",
  "Kansas City Royals": "#004687", "Chicago Cubs": "#0E3386", "Chicago White Sox": "#27251F",
  "Colorado Rockies": "#333366", "Toronto Blue Jays": "#134A8E", "Houston Astros": "#EB6E1F",
  "Kansas City Chiefs": "#E31837", "Chicago Bears": "#0B162A",
};
const teamColor = name => TEAM_COLORS[name] || "#64748B";
const teamAbbr = name => {
  // crude 2-3 letter monogram from team's last word(s)
  const words = name.split(" ");
  const last = words[words.length - 1];
  return last.slice(0, 3).toUpperCase();
};

/* ─── TEAM IMAGES (logos / flags) ──────────────────────────────
   Real logos & flags with graceful fallback to monogram badges.
   World Cup nations → country flags via flagcdn (hotlink-friendly).
   WNBA / MLB → ESPN's public logo CDN (may or may not load; falls
   back to monogram automatically if blocked). Nothing breaks if an
   image fails — the <img> onError swaps in the existing badge.
   ──────────────────────────────────────────────────────────────── */

// ISO 2-letter codes for World Cup nations → flagcdn flags.
const NATION_FLAG = {
  "Argentina": "ar", "France": "fr", "Portugal": "pt", "England": "gb-eng",
  "USA": "us", "Brazil": "br", "Spain": "es", "Germany": "de", "Mexico": "mx",
  "Canada": "ca", "Netherlands": "nl", "Belgium": "be", "Croatia": "hr",
  "Morocco": "ma", "Japan": "jp", "South Korea": "kr", "Uruguay": "uy",
  "Colombia": "co", "Switzerland": "ch", "Senegal": "sn", "Norway": "no",
  "Australia": "au", "Iran": "ir", "Saudi Arabia": "sa", "Egypt": "eg",
  "Ghana": "gh", "Ivory Coast": "ci", "Ecuador": "ec", "Scotland": "gb-sct",
  "Cape Verde": "cv", "Austria": "at", "Sweden": "se", "Tunisia": "tn",
  "Paraguay": "py", "Türkiye": "tr", "Turkiye": "tr", "New Zealand": "nz",
  "Qatar": "qa", "South Africa": "za", "Czechia": "cz", "Haiti": "ht",
  "Bosnia & Herz.": "ba", "Curaçao": "cw", "DR Congo": "cd", "Congo DR": "cd",
  "Uzbekistan": "uz", "Panama": "pa", "Jordan": "jo", "Algeria": "dz", "Iraq": "iq",
};

// ESPN logo CDN abbreviations for WNBA & MLB (lowercase team codes).
const ESPN_LOGO = {
  // WNBA
  "Indiana Fever": ["wnba", "ind"], "Las Vegas Aces": ["wnba", "lv"],
  "New York Liberty": ["wnba", "ny"], "Chicago Sky": ["wnba", "chi"],
  "Dallas Wings": ["wnba", "dal"], "Minnesota Lynx": ["wnba", "min"],
  "Phoenix Mercury": ["wnba", "phx"], "Seattle Storm": ["wnba", "sea"],
  "Atlanta Dream": ["wnba", "atl"], "Connecticut Sun": ["wnba", "conn"],
  "Washington Mystics": ["wnba", "wsh"], "Los Angeles Sparks": ["wnba", "la"],
  "Golden State Valkyries": ["wnba", "gs"],
  // MLB
  "New York Yankees": ["mlb", "nyy"], "Los Angeles Dodgers": ["mlb", "lad"],
  "Chicago Cubs": ["mlb", "chc"], "Chicago White Sox": ["mlb", "chw"],
  "Atlanta Braves": ["mlb", "atl"], "Houston Astros": ["mlb", "hou"],
  "Philadelphia Phillies": ["mlb", "phi"], "New York Mets": ["mlb", "nym"],
  "San Diego Padres": ["mlb", "sd"], "Boston Red Sox": ["mlb", "bos"],
  "Baltimore Orioles": ["mlb", "bal"], "Toronto Blue Jays": ["mlb", "tor"],
  "Detroit Tigers": ["mlb", "det"], "Cleveland Guardians": ["mlb", "cle"],
  "Minnesota Twins": ["mlb", "min"], "Kansas City Royals": ["mlb", "kc"],
  "Texas Rangers": ["mlb", "tex"], "Seattle Mariners": ["mlb", "sea"],
  "Colorado Rockies": ["mlb", "col"], "Arizona Diamondbacks": ["mlb", "ari"],
  "San Francisco Giants": ["mlb", "sf"], "Miami Marlins": ["mlb", "mia"],
  "Tampa Bay Rays": ["mlb", "tb"], "Washington Nationals": ["mlb", "wsh"],
  "Milwaukee Brewers": ["mlb", "mil"], "Cincinnati Reds": ["mlb", "cin"],
  "St. Louis Cardinals": ["mlb", "stl"], "Pittsburgh Pirates": ["mlb", "pit"],
  "Los Angeles Angels": ["mlb", "laa"], "Athletics": ["mlb", "ath"],
};

// Returns a real image URL for a team, or null if none known.
// Runtime logo map, filled from live API data (standings/team lists) so leagues
// not in the static ESPN_LOGO map (e.g. Premier League) still get real crests.
const RUNTIME_LOGO = {};
const normTeamName = s => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
function registerLogos(pairs) {
  // pairs: array of [teamName, logoUrl]
  for (const [name, url] of pairs) { if (name && url) RUNTIME_LOGO[normTeamName(name)] = url; }
}

function teamImageUrl(team) {
  if (NATION_FLAG[team]) return `https://flagcdn.com/h120/${NATION_FLAG[team]}.png`;
  if (ESPN_LOGO[team]) {
    const [lg, code] = ESPN_LOGO[team];
    return `https://a.espncdn.com/i/teamlogos/${lg}/500/${code}.png`;
  }
  const rl = RUNTIME_LOGO[normTeamName(team)];
  if (rl) return rl;
  return null;
}

// Sports 101 external reading links per league
const SPORT_101_LINKS = {
  WNBA: { label: "WNBA.com — official site", url: "https://www.wnba.com" },
  NBA:  { label: "NBA.com — playoffs hub", url: "https://www.nba.com/playoffs" },
  MLB:  { label: "MLB.com — standings & schedule", url: "https://www.mlb.com" },
  NFL:  { label: "NFL.com — official site", url: "https://www.nfl.com" },
  WC:   { label: "FIFA.com — World Cup hub", url: "https://www.fifa.com/en/tournaments/mens/worldcup/canadamexicousa2026" },
};

// NBA Finals bracket — the road to the 2026 title
const NBA_BRACKET = {
  rounds: [
    {
      name: "Conference Finals",
      series: [
        { conf: "West", teamA: "San Antonio Spurs", teamB: "Oklahoma City Thunder", scoreA: 4, scoreB: 3, winner: "A", done: true },
        { conf: "East", teamA: "New York Knicks", teamB: "Cleveland Cavaliers", scoreA: 4, scoreB: 0, winner: "A", done: true },
      ],
    },
    {
      name: "NBA Finals — Final",
      series: [
        { conf: "Championship", teamA: "New York Knicks", teamB: "San Antonio Spurs", scoreA: 4, scoreB: 1, winner: "A", done: true },
      ],
    },
  ],
};

// Standings for every league. `playoffCut` = how many teams make the playoffs (for the cut line).
// `status` set when a league isn't in active play, which renders a status card instead of a table.
const STANDINGS = {
  // College sports have 350-400 teams across divisions, so a win-loss table
  // means nothing to a casual fan. The AP Top 25 poll is what people actually
  // follow and talk about, so that's the "standings" we show.
  WCBB: {
    emoji: "🏀", label: "Women's College Basketball AP Top 25",
    blurb: "Sportswriters vote every week on the 25 best teams. The poll shapes March Madness seeding — the top teams get the easiest path to the Final Four.",
    cols: [], playoffCut: 16, isPoll: true,
  },
  CFB: {
    emoji: "🏈", label: "College Football AP Top 25",
    blurb: "Sportswriters vote every week on the 25 best teams in the country. Moving up the poll matters — the top teams play for the national championship in January.",
    cols: [], playoffCut: 12, isPoll: true,
  },
  WVB: {
    emoji: "🏐", label: "Women's College Volleyball Top 25",
    blurb: "The weekly national poll of the 25 best college volleyball programs. The season builds to the NCAA Tournament and the Final Four in December.",
    cols: [], playoffCut: 0, isPoll: true,
  },
  USO: {
    emoji: "🎾", label: "Tennis World Rankings",
    blurb: "The official ATP (men) and WTA (women) singles rankings — the seeding behind the US Open draw. Players earn points at tournaments all year; the top names are the ones to watch.",
    cols: [], playoffCut: 0, isPoll: true, isTennis: true,
  },
  FIBA: {
    emoji: "🏀", label: "FIBA Women's World Cup",
    blurb: "16 national teams in four groups of four. The top teams from each group advance to the knockout rounds. Ranked here by wins, then point differential.",
    cols: ["W–L", "DIFF"], playoffCut: 0, isGroups: true,
  },
  EPL: {
    emoji: "⚽", label: "Premier League Table",
    blurb: "England's top soccer division — 20 clubs ranked by points (3 for a win, 1 for a draw). The top few qualify for Europe's Champions League.",
    cols: ["PTS", "PLAYED"], playoffCut: 0,
  },
  WNBA: {
    emoji: "🏀", label: "WNBA Playoff Picture", playoffCut: 8,
    blurb: "The top 8 teams make the playoffs — seeded by record across the whole league, not by conference. The dashed line marks the cut.",
    cols: ["W–L", "GB"],
    rows: [
      { rank: 1,  team: "Minnesota Lynx",         conf: "W", w: 18, l: 6,  gb: "—" },
      { rank: 2,  team: "Las Vegas Aces",         conf: "W", w: 17, l: 6,  gb: "0.5" },
      { rank: 3,  team: "Golden State Valkyries", conf: "W", w: 17, l: 7,  gb: "1.0" },
      { rank: 4,  team: "Dallas Wings",           conf: "W", w: 16, l: 8,  gb: "2.0" },
      { rank: 5,  team: "Indiana Fever",          conf: "E", w: 14, l: 9,  gb: "3.5" },
      { rank: 6,  team: "Atlanta Dream",          conf: "E", w: 14, l: 10, gb: "4.0" },
      { rank: 7,  team: "Washington Mystics",     conf: "E", w: 12, l: 10, gb: "5.0" },
      { rank: 8,  team: "New York Liberty",       conf: "E", w: 13, l: 11, gb: "5.0" },
      { rank: 9,  team: "Los Angeles Sparks",     conf: "W", w: 10, l: 12, gb: "7.0" },
      { rank: 10, team: "Portland Fire",          conf: "W", w: 10, l: 14, gb: "8.0" },
      { rank: 11, team: "Toronto Tempo",          conf: "E", w: 10, l: 14, gb: "8.0" },
      { rank: 12, team: "Phoenix Mercury",        conf: "W", w: 8,  l: 17, gb: "10.5" },
      { rank: 13, team: "Chicago Sky",            conf: "E", w: 7,  l: 16, gb: "10.5" },
      { rank: 14, team: "Seattle Storm",          conf: "W", w: 6,  l: 19, gb: "12.5" },
      { rank: 15, team: "Connecticut Sun",        conf: "E", w: 5,  l: 18, gb: "12.5" },
    ],
  },
  NBA: {
    emoji: "🏀", label: "NBA Standings", bracket: true,
    blurb: "30 teams in two conferences. The top 6 in each conference go straight to the playoffs; 7 through 10 play a quick Play-In for the last two spots. Every playoff series is best-of-7.",
  },
  MLB: {
    emoji: "⚾", label: "MLB Standings", playoffCut: 6, splitLabel: true,
    blurb: "Each league (American & National) sends its 3 division winners plus 3 wild-card teams — 6 per side — to October. Both leagues shown below.",
    cols: ["W–L", "GB"],
    rows: [
      { rank: 1, team: "Los Angeles Dodgers",  conf: "W", w: 58, l: 31, gb: "—" },
      { rank: 2, team: "Milwaukee Brewers",    conf: "C", w: 54, l: 32, gb: "2.5" },
      { rank: 3, team: "Atlanta Braves",       conf: "E", w: 51, l: 35, gb: "5.5" },
      { rank: 4, team: "Philadelphia Phillies", conf: "E", w: 49, l: 39, gb: "8.5" },
      { rank: 5, team: "Chicago Cubs",         conf: "C", w: 49, l: 39, gb: "8.5" },
      { rank: 6, team: "St. Louis Cardinals",  conf: "C", w: 46, l: 39, gb: "10.0" },
      { rank: 7, team: "Miami Marlins",        conf: "E", w: 47, l: 42, gb: "11.0" },
      { rank: 8, team: "Washington Nationals", conf: "E", w: 46, l: 43, gb: "12.0" },
      { rank: 9, team: "Pittsburgh Pirates",   conf: "C", w: 44, l: 45, gb: "14.0" },
      { rank: 10, team: "San Diego Padres",    conf: "W", w: 43, l: 44, gb: "14.0" },
      { rank: 11, team: "Arizona Diamondbacks", conf: "W", w: 43, l: 44, gb: "14.0" },
      { rank: 12, team: "Cincinnati Reds",     conf: "C", w: 40, l: 47, gb: "17.0" },
      { rank: 13, team: "San Francisco Giants", conf: "W", w: 36, l: 51, gb: "21.0" },
      { rank: 14, team: "New York Mets",       conf: "E", w: 36, l: 52, gb: "21.5" },
      { rank: 15, team: "Colorado Rockies",    conf: "W", w: 36, l: 53, gb: "22.0" },
    ],
  },
  NFL: {
    emoji: "🏈", label: "NFL Standings", status: "Standings update every morning",
    blurb: "Seven teams per conference make the playoffs — the four division winners plus three wild cards. Only the No. 1 seed in each conference gets a first-round bye.",
    next: "Pulled fresh from ESPN daily",
  },
  NHL: {
    emoji: "🏒", label: "NHL Standings", status: "Standings update every morning",
    blurb: "Sixteen teams make the playoffs, eight per conference. Teams get 2 points for a win and 1 for an overtime loss, so the table is ranked by points.",
    next: "Pulled fresh from ESPN daily",
  },
  MLS: {
    emoji: "⚽", label: "MLS Standings", playoffCut: 9, splitLabel: true,
    blurb: "Ranked by points in each conference (3 for a win, 1 for a tie). The top 9 in each conference make the MLS Cup Playoffs.",
    cols: ["PTS", "PLAYED"],
    rows: [
      { rank: 1, team: "Nashville SC",       conf: "E", pts: 33, played: 14 },
      { rank: 2, team: "Inter Miami",        conf: "E", pts: 31, played: 15 },
      { rank: 3, team: "Chicago Fire",       conf: "E", pts: 26, played: 14 },
      { rank: 4, team: "New England Revolution", conf: "E", pts: 25, played: 14 },
      { rank: 5, team: "New York Red Bulls", conf: "E", pts: 22, played: 15 },
      { rank: 6, team: "Charlotte FC",       conf: "E", pts: 21, played: 15 },
      { rank: 7, team: "FC Cincinnati",      conf: "E", pts: 20, played: 15 },
      { rank: 8, team: "NYCFC",              conf: "E", pts: 19, played: 15 },
      { rank: 9, team: "DC United",          conf: "E", pts: 18, played: 15 },
      { rank: 10, team: "Columbus Crew",     conf: "E", pts: 16, played: 15 },
      { rank: 11, team: "CF Montréal",       conf: "E", pts: 14, played: 14 },
      { rank: 12, team: "Orlando City",      conf: "E", pts: 14, played: 15 },
      { rank: 13, team: "Toronto FC",        conf: "E", pts: 14, played: 14 },
      { rank: 14, team: "Atlanta United",    conf: "E", pts: 11, played: 14 },
      { rank: 15, team: "Philadelphia Union", conf: "E", pts: 7, played: 15 },
    ],
  },
  WC: {
    emoji: "⚽", label: "FIFA World Cup", status: "Between tournaments",
    blurb: "The men's World Cup in the US, Canada and Mexico wrapped up in July 2026. The next one is in 2030, hosted by Spain, Portugal and Morocco.",
    next: "🏆 Next World Cup · Summer 2030",
    knockout: [
      { round: "Semifinals", games: ["Spain 2–0 France", "Argentina 2–1 England"] },
      { round: "Quarterfinals", games: ["Spain 2–1 Belgium", "France 2–0 Morocco", "Argentina 3–1 Switzerland (extra time)", "England 2–1 Norway (extra time)"] },
    ],
  },
};

// Full World Cup group standings (snapshot — refresh during the tournament).
// W/D/L and points per team. Top 2 of each group + best 8 third-place advance.
const WC_GROUPS = {
  A: [
    { team: "Mexico", abbr: "MEX", w: 2, d: 0, l: 0, pts: 6 },
    { team: "South Korea", abbr: "KOR", w: 1, d: 0, l: 1, pts: 3 },
    { team: "Czechia", abbr: "CZE", w: 0, d: 1, l: 1, pts: 1 },
    { team: "South Africa", abbr: "RSA", w: 0, d: 1, l: 1, pts: 1 },
  ],
  B: [
    { team: "Canada", abbr: "CAN", w: 1, d: 1, l: 0, pts: 4 },
    { team: "Switzerland", abbr: "SUI", w: 1, d: 1, l: 0, pts: 4 },
    { team: "Bosnia & Herz.", abbr: "BIH", w: 0, d: 1, l: 1, pts: 1 },
    { team: "Qatar", abbr: "QAT", w: 0, d: 1, l: 1, pts: 1 },
  ],
  C: [
    { team: "Brazil", abbr: "BRA", w: 1, d: 1, l: 0, pts: 4 },
    { team: "Morocco", abbr: "MAR", w: 1, d: 1, l: 0, pts: 4 },
    { team: "Scotland", abbr: "SCO", w: 1, d: 0, l: 1, pts: 3 },
    { team: "Haiti", abbr: "HTI", w: 0, d: 0, l: 2, pts: 0 },
  ],
  D: [
    { team: "USA", abbr: "USA", w: 2, d: 0, l: 0, pts: 6 },
    { team: "Australia", abbr: "AUS", w: 1, d: 0, l: 1, pts: 3 },
    { team: "Paraguay", abbr: "PAR", w: 1, d: 0, l: 1, pts: 3 },
    { team: "Türkiye", abbr: "TUR", w: 0, d: 0, l: 2, pts: 0 },
  ],
  E: [
    { team: "Germany", abbr: "GER", w: 2, d: 0, l: 0, pts: 6 },
    { team: "Ivory Coast", abbr: "CIV", w: 1, d: 0, l: 1, pts: 3 },
    { team: "Ecuador", abbr: "ECU", w: 0, d: 1, l: 1, pts: 1 },
    { team: "Curaçao", abbr: "CUW", w: 0, d: 1, l: 1, pts: 1 },
  ],
  F: [
    { team: "Netherlands", abbr: "NED", w: 1, d: 1, l: 0, pts: 4 },
    { team: "Japan", abbr: "JPN", w: 1, d: 1, l: 0, pts: 4 },
    { team: "Sweden", abbr: "SWE", w: 1, d: 0, l: 1, pts: 3 },
    { team: "Tunisia", abbr: "TUN", w: 0, d: 0, l: 2, pts: 0 },
  ],
  G: [
    { team: "Egypt", abbr: "EGY", w: 1, d: 1, l: 0, pts: 4 },
    { team: "Iran", abbr: "IRN", w: 0, d: 2, l: 0, pts: 2 },
    { team: "Belgium", abbr: "BEL", w: 0, d: 2, l: 0, pts: 2 },
    { team: "New Zealand", abbr: "NZL", w: 0, d: 1, l: 1, pts: 1 },
  ],
  H: [
    { team: "Spain", abbr: "ESP", w: 1, d: 1, l: 0, pts: 4 },
    { team: "Uruguay", abbr: "URU", w: 0, d: 2, l: 0, pts: 2 },
    { team: "Cape Verde", abbr: "CPV", w: 0, d: 2, l: 0, pts: 2 },
    { team: "Saudi Arabia", abbr: "KSA", w: 0, d: 1, l: 1, pts: 1 },
  ],
  I: [
    { team: "Norway", abbr: "NOR", w: 1, d: 0, l: 0, pts: 3 },
    { team: "France", abbr: "FRA", w: 1, d: 0, l: 0, pts: 3 },
    { team: "Senegal", abbr: "SEN", w: 0, d: 0, l: 1, pts: 0 },
    { team: "Iraq", abbr: "IRQ", w: 0, d: 0, l: 1, pts: 0 },
  ],
  J: [
    { team: "Argentina", abbr: "ARG", w: 2, d: 0, l: 0, pts: 6 },
    { team: "Austria", abbr: "AUT", w: 1, d: 0, l: 1, pts: 3 },
    { team: "Jordan", abbr: "JOR", w: 0, d: 0, l: 1, pts: 0 },
    { team: "Algeria", abbr: "DZA", w: 0, d: 0, l: 1, pts: 0 },
  ],
  K: [
    { team: "Colombia", abbr: "COL", w: 1, d: 0, l: 0, pts: 3 },
    { team: "DR Congo", abbr: "COD", w: 0, d: 1, l: 0, pts: 1 },
    { team: "Portugal", abbr: "POR", w: 0, d: 1, l: 0, pts: 1 },
    { team: "Uzbekistan", abbr: "UZB", w: 0, d: 0, l: 1, pts: 0 },
  ],
  L: [
    { team: "England", abbr: "ENG", w: 1, d: 0, l: 0, pts: 3 },
    { team: "Ghana", abbr: "GHA", w: 1, d: 0, l: 0, pts: 3 },
    { team: "Panama", abbr: "PAN", w: 0, d: 0, l: 1, pts: 0 },
    { team: "Croatia", abbr: "CRO", w: 0, d: 0, l: 1, pts: 0 },
  ],
};

// Players per league. Each league has a coach list, marquee "stars" (with deep info),
// and a wider roster of role players shown after filtering by team.
const NO_CURATED_PLAYERS = { stars: [], roster: [], coaches: [] };
const PLAYERS = {
  EPL: { stars: [], roster: [], coaches: [] },
  WNBA: {
    stars: [
      { name: "Caitlin Clark", team: "Indiana Fever", pos: "Guard", debut: 2024, note: "The biggest name in the sport. A deep-range shooter and electric passer who's brought millions of new fans to the WNBA.",
        stats: [["PPG", "19.2"], ["APG", "8.4"], ["3PM/G", "3.1"]],
        facts: ["NCAA all-time leading scorer (men's or women's) before turning pro.", "2024 WNBA Rookie of the Year.", "Set the WNBA single-season assist record as a rookie."],
        link: "https://en.wikipedia.org/wiki/Caitlin_Clark" },
      { name: "A'ja Wilson", team: "Las Vegas Aces", pos: "Forward", debut: 2018, note: "The league's most dominant all-around player and a multiple-time MVP. The gold standard at her position.",
        stats: [["PPG", "26.9"], ["RPG", "11.9"], ["BPG", "2.6"]],
        facts: ["Multiple-time WNBA MVP and champion.", "Set the WNBA single-season scoring record in 2024.", "Olympic gold medalist with Team USA."],
        link: "https://en.wikipedia.org/wiki/A%27ja_Wilson" },
      { name: "Breanna Stewart", team: "New York Liberty", pos: "Forward", debut: 2016, note: "A former MVP and champion, the centerpiece of a stacked Liberty title contender.",
        stats: [["PPG", "20.4"], ["RPG", "8.5"], ["APG", "3.8"]],
        facts: ["Won 4 straight NCAA titles at UConn.", "Two-time WNBA champion and two-time Finals MVP.", "Olympic gold medalist."],
        link: "https://en.wikipedia.org/wiki/Breanna_Stewart" },
      { name: "Angel Reese", team: "Atlanta Dream", pos: "Forward", debut: 2024, note: "A rebounding machine and one of the league's most magnetic personalities — Clark's college rival turned pro rival.",
        stats: [["PPG", "13.6"], ["RPG", "13.1"], ["APG", "1.9"]],
        facts: ["Set a WNBA record with consecutive double-doubles as a rookie.", "Won an NCAA title at LSU in 2023.", "Known as 'the Bayou Barbie.'"],
        link: "https://en.wikipedia.org/wiki/Angel_Reese" },
      { name: "Paige Bueckers", team: "Dallas Wings", pos: "Guard", debut: 2025, note: "A polished young star carrying the rebuild in Dallas. One of the most skilled guards in the league.",
        stats: [["PPG", "18.5"], ["APG", "5.4"], ["FG%", "47.8"]],
        facts: ["No. 1 overall pick in the 2025 WNBA Draft.", "Won an NCAA championship at UConn.", "First freshman to win national player of the year."],
        link: "https://en.wikipedia.org/wiki/Paige_Bueckers" },
    ],
    roster: [
      { name: "Kelsey Mitchell", team: "Indiana Fever", pos: "Guard" },
      { name: "Aliyah Boston", team: "Indiana Fever", pos: "Center" },
      { name: "Jackie Young", team: "Las Vegas Aces", pos: "Guard" },
      { name: "Chelsea Gray", team: "Las Vegas Aces", pos: "Guard" },
      { name: "Sabrina Ionescu", team: "New York Liberty", pos: "Guard" },
      { name: "Jonquel Jones", team: "New York Liberty", pos: "Center" },
      { name: "Ariel Atkins", team: "Chicago Sky", pos: "Guard" },
      { name: "Arike Ogunbowale", team: "Dallas Wings", pos: "Guard" },
    ],
    coaches: [
      { name: "Stephanie White", team: "Indiana Fever", role: "Head Coach" },
      { name: "Becky Hammon", team: "Las Vegas Aces", role: "Head Coach" },
      { name: "Sandy Brondello", team: "New York Liberty", role: "Head Coach" },
      { name: "Tyler Marsh", team: "Chicago Sky", role: "Head Coach" },
      { name: "Chris Koclanes", team: "Dallas Wings", role: "Head Coach" },
    ],
  },
  NBA: {
    stars: [
      { name: "Victor Wembanyama", team: "San Antonio Spurs", pos: "Center", debut: 2023, note: "A 7'4\" once-in-a-generation talent who scores, passes, and blocks shots at a historic rate. The face of the Finals.",
        stats: [["PPG", "24.3"], ["RPG", "11.0"], ["BPG", "3.8"]],
        facts: ["No. 1 overall pick in 2023.", "2024 Rookie of the Year.", "Already among the best shot-blockers in NBA history."],
        link: "https://en.wikipedia.org/wiki/Victor_Wembanyama" },
      { name: "Jalen Brunson", team: "New York Knicks", pos: "Guard", debut: 2018, note: "The Knicks' clutch engine — a crafty scorer who's carried New York's championship run.",
        stats: [["PPG", "28.7"], ["APG", "7.3"], ["FG%", "48.1"]],
        facts: ["Won two NCAA titles at Villanova.", "Named to the All-NBA team.", "Son of former NBA player Rick Brunson."],
        link: "https://en.wikipedia.org/wiki/Jalen_Brunson" },
      { name: "Shai Gilgeous-Alexander", team: "Oklahoma City Thunder", pos: "Guard", debut: 2018, note: "A reigning MVP-caliber scorer whose Thunder pushed the Spurs to seven games in the West Finals.",
        stats: [["PPG", "32.7"], ["APG", "6.4"], ["SPG", "2.0"]],
        facts: ["Led the NBA in scoring.", "Canadian-born star and Olympic medalist.", "Known for an elite mid-range game."],
        link: "https://en.wikipedia.org/wiki/Shai_Gilgeous-Alexander" },
    ],
    roster: [
      { name: "Devin Vassell", team: "San Antonio Spurs", pos: "Guard" },
      { name: "Stephon Castle", team: "San Antonio Spurs", pos: "Guard" },
      { name: "Karl-Anthony Towns", team: "New York Knicks", pos: "Center" },
      { name: "Mikal Bridges", team: "New York Knicks", pos: "Forward" },
      { name: "Jalen Williams", team: "Oklahoma City Thunder", pos: "Forward" },
      { name: "Chet Holmgren", team: "Oklahoma City Thunder", pos: "Center" },
    ],
    coaches: [
      { name: "Mitch Johnson", team: "San Antonio Spurs", role: "Head Coach" },
      { name: "Tom Thibodeau", team: "New York Knicks", role: "Head Coach" },
      { name: "Mark Daigneault", team: "Oklahoma City Thunder", role: "Head Coach" },
    ],
  },
  MLB: {
    stars: [
      { name: "Shohei Ohtani", team: "LA Dodgers", pos: "DH / Pitcher", debut: 2018, note: "The most famous player in baseball — a global superstar who both hits home runs and pitches at an elite level. Nobody else does both.",
        stats: [["HR", "31"], ["AVG", ".302"], ["OPS", "1.012"]],
        facts: ["Multiple-time MVP in both leagues.", "First-ever 50 HR / 50 SB season in 2024.", "Signed the largest contract in sports history."],
        link: "https://en.wikipedia.org/wiki/Shohei_Ohtani" },
      { name: "Aaron Judge", team: "NY Yankees", pos: "Outfield", debut: 2016, note: "Baseball's premier power hitter. When he's at bat, a home run feels possible every swing.",
        stats: [["HR", "29"], ["AVG", ".322"], ["OPS", "1.084"]],
        facts: ["Set the AL single-season home run record with 62 in 2022.", "AL MVP.", "Yankees team captain."],
        link: "https://en.wikipedia.org/wiki/Aaron_Judge" },
      { name: "Bobby Witt Jr.", team: "Kansas City Royals", pos: "Shortstop", debut: 2022, note: "A dazzling young all-around talent — speed, power, and defense. The future of the sport.",
        stats: [["HR", "18"], ["AVG", ".310"], ["SB", "24"]],
        facts: ["Son of former MLB pitcher Bobby Witt.", "One of the fastest players in baseball.", "Signed a long-term deal with Kansas City."],
        link: "https://en.wikipedia.org/wiki/Bobby_Witt_Jr." },
    ],
    roster: [
      { name: "Mookie Betts", team: "LA Dodgers", pos: "Infield" },
      { name: "Freddie Freeman", team: "LA Dodgers", pos: "First Base" },
      { name: "Juan Soto", team: "NY Yankees", pos: "Outfield" },
      { name: "Gerrit Cole", team: "NY Yankees", pos: "Pitcher" },
      { name: "Vinnie Pasquantino", team: "Kansas City Royals", pos: "First Base" },
    ],
    coaches: [
      { name: "Dave Roberts", team: "LA Dodgers", role: "Manager" },
      { name: "Aaron Boone", team: "NY Yankees", role: "Manager" },
      { name: "Matt Quatraro", team: "Kansas City Royals", role: "Manager" },
    ],
  },
  NFL: {
    stars: [
      { name: "Patrick Mahomes", team: "Kansas City Chiefs", pos: "Quarterback", debut: 2017, note: "The best player in football and a multiple-time Super Bowl champion. Must-watch every Sunday in season.",
        stats: [["TD", "27"], ["YDS", "3,928"], ["RATING", "105.2"]],
        facts: ["Multiple-time Super Bowl MVP.", "Known for no-look passes and sidearm throws.", "Son of former MLB pitcher Pat Mahomes."],
        link: "https://en.wikipedia.org/wiki/Patrick_Mahomes" },
      { name: "Caleb Williams", team: "Chicago Bears", pos: "Quarterback", debut: 2024, note: "A dynamic young quarterback Chicago is building its future around.",
        stats: [["TD", "20"], ["YDS", "3,541"], ["RATING", "87.8"]],
        facts: ["No. 1 overall pick in 2024.", "Won the Heisman Trophy at USC.", "Known for improvising outside the pocket."],
        link: "https://en.wikipedia.org/wiki/Caleb_Williams" },
    ],
    roster: [
      { name: "Travis Kelce", team: "Kansas City Chiefs", pos: "Tight End" },
      { name: "Chris Jones", team: "Kansas City Chiefs", pos: "Defensive Tackle" },
      { name: "DJ Moore", team: "Chicago Bears", pos: "Wide Receiver" },
      { name: "Rome Odunze", team: "Chicago Bears", pos: "Wide Receiver" },
    ],
    coaches: [
      { name: "Andy Reid", team: "Kansas City Chiefs", role: "Head Coach" },
      { name: "Ben Johnson", team: "Chicago Bears", role: "Head Coach" },
    ],
  },
  WC: {
    stars: [
      { name: "Lionel Messi", team: "Argentina", pos: "Forward", debut: 2006, note: "The defending champion's captain and arguably the greatest player ever, likely playing in his final World Cup. Still the heartbeat of Argentina's attack.",
        stats: [["World Cups", "6"], ["WC Goals", "16"], ["Titles", "1 (2022)"]],
        facts: ["Led Argentina to the 2022 World Cup title.", "All-time leading scorer in World Cup history.", "Multiple-time world player of the year."],
        link: "https://en.wikipedia.org/wiki/Lionel_Messi" },
      { name: "Kylian Mbappé", team: "France", pos: "Forward", debut: 2018, note: "France's superstar and one of the fastest, most lethal forwards on the planet. A World Cup winner who scored a hat-trick in the 2022 final.",
        stats: [["WC Goals", "12"], ["Titles", "1 (2018)"], ["Age", "27"]],
        facts: ["World Cup winner with France in 2018.", "Scored a hat-trick in the 2022 final.", "Among the most expensive and marketable players in the world."],
        link: "https://en.wikipedia.org/wiki/Kylian_Mbapp%C3%A9" },
      { name: "Cristiano Ronaldo", team: "Portugal", pos: "Forward", debut: 2006, note: "One of the greatest goalscorers in history, chasing an elusive World Cup in what is almost certainly his final tournament.",
        stats: [["World Cups", "6"], ["Career Goals", "900+"], ["Age", "41"]],
        facts: ["All-time leading scorer in men's international football.", "Five-time world player of the year.", "Has played in a record number of World Cups."],
        link: "https://en.wikipedia.org/wiki/Cristiano_Ronaldo" },
      { name: "Jude Bellingham", team: "England", pos: "Midfielder", debut: 2022, note: "England's young engine and one of the best midfielders in the world — the player they'll lean on to finally end a title drought since 1966.",
        stats: [["Club", "Real Madrid"], ["Age", "22"], ["Position", "Mid"]],
        facts: ["A Champions League winner at club level.", "Became a star at a remarkably young age.", "Central to England's title hopes."],
        link: "https://en.wikipedia.org/wiki/Jude_Bellingham" },
      { name: "Christian Pulisic", team: "USA", pos: "Forward", debut: 2022, note: "The face of US soccer and the host nation's biggest star. The player Americans will rally around as the USA chases a deep home run.",
        stats: [["Caps", "70+"], ["Club", "AC Milan"], ["Age", "27"]],
        facts: ["The most prominent American men's player of his generation.", "Plays for AC Milan in Italy's Serie A.", "Captains the US attack on home soil."],
        link: "https://en.wikipedia.org/wiki/Christian_Pulisic" },
      { name: "Vinícius Júnior", team: "Brazil", pos: "Forward", debut: 2022, note: "Brazil's electric winger and one of the most exciting dribblers in the game, leading a five-time champion hungry for another title.",
        stats: [["Club", "Real Madrid"], ["Age", "25"], ["Position", "Wing"]],
        facts: ["A Champions League winner with Real Madrid.", "Known for breathtaking one-on-one dribbling.", "The creative spark of Brazil's attack."],
        link: "https://en.wikipedia.org/wiki/Vin%C3%ADcius_J%C3%BAnior" },
    ],
    roster: [
      { name: "Lamine Yamal", team: "Spain", pos: "Forward" },
      { name: "Erling Haaland", team: "Norway", pos: "Forward" },
      { name: "Harry Kane", team: "England", pos: "Forward" },
      { name: "Kevin De Bruyne", team: "Belgium", pos: "Midfielder" },
      { name: "Jamal Musiala", team: "Germany", pos: "Midfielder" },
      { name: "Achraf Hakimi", team: "Morocco", pos: "Defender" },
      { name: "Virgil van Dijk", team: "Netherlands", pos: "Defender" },
      { name: "Heung-min Son", team: "South Korea", pos: "Forward" },
    ],
    coaches: [
      { name: "Lionel Scaloni", team: "Argentina", role: "Manager" },
      { name: "Mauricio Pochettino", team: "USA", role: "Manager" },
      { name: "Thomas Tuchel", team: "England", role: "Manager" },
      { name: "Didier Deschamps", team: "France", role: "Manager" },
      { name: "Carlo Ancelotti", team: "Brazil", role: "Manager" },
    ],
  },
};

const STAR_TEAMS = {
  // 2026 WNBA — 15 teams. (E) Eastern, (W) Western conference.
  WNBA: [
    "Atlanta Dream","Chicago Sky","Connecticut Sun","Indiana Fever","New York Liberty","Toronto Tempo","Washington Mystics",
    "Dallas Wings","Golden State Valkyries","Las Vegas Aces","Los Angeles Sparks","Minnesota Lynx","Phoenix Mercury","Portland Fire","Seattle Storm",
  ],
  NBA:  [
    "Atlanta Hawks","Boston Celtics","Brooklyn Nets","Charlotte Hornets","Chicago Bulls","Cleveland Cavaliers","Dallas Mavericks","Denver Nuggets","Detroit Pistons","Golden State Warriors","Houston Rockets","Indiana Pacers","LA Clippers","LA Lakers","Memphis Grizzlies","Miami Heat","Milwaukee Bucks","Minnesota Timberwolves","New Orleans Pelicans","New York Knicks","Oklahoma City Thunder","Orlando Magic","Philadelphia 76ers","Phoenix Suns","Portland Trail Blazers","Sacramento Kings","San Antonio Spurs","Toronto Raptors","Utah Jazz","Washington Wizards",
  ],
  MLB:  [
    "Arizona Diamondbacks","Atlanta Braves","Baltimore Orioles","Boston Red Sox","Chicago Cubs","Chicago White Sox","Cincinnati Reds","Cleveland Guardians","Colorado Rockies","Detroit Tigers","Houston Astros","Kansas City Royals","LA Angels","LA Dodgers","Miami Marlins","Milwaukee Brewers","Minnesota Twins","NY Mets","NY Yankees","Oakland Athletics","Philadelphia Phillies","Pittsburgh Pirates","San Diego Padres","San Francisco Giants","Seattle Mariners","St. Louis Cardinals","Tampa Bay Rays","Texas Rangers","Toronto Blue Jays","Washington Nationals",
  ],
  NFL:  [
    "Arizona Cardinals","Atlanta Falcons","Baltimore Ravens","Buffalo Bills","Carolina Panthers","Chicago Bears","Cincinnati Bengals","Cleveland Browns","Dallas Cowboys","Denver Broncos","Detroit Lions","Green Bay Packers","Houston Texans","Indianapolis Colts","Jacksonville Jaguars","Kansas City Chiefs","Las Vegas Raiders","LA Chargers","LA Rams","Miami Dolphins","Minnesota Vikings","New England Patriots","New Orleans Saints","NY Giants","NY Jets","Philadelphia Eagles","Pittsburgh Steelers","San Francisco 49ers","Seattle Seahawks","Tampa Bay Buccaneers","Tennessee Titans","Washington Commanders",
  ],
  NHL:  [
    "Anaheim Ducks","Boston Bruins","Buffalo Sabres","Calgary Flames","Carolina Hurricanes","Chicago Blackhawks","Colorado Avalanche","Columbus Blue Jackets","Dallas Stars","Detroit Red Wings","Edmonton Oilers","Florida Panthers","LA Kings","Minnesota Wild","Montreal Canadiens","Nashville Predators","New Jersey Devils","NY Islanders","NY Rangers","Ottawa Senators","Philadelphia Flyers","Pittsburgh Penguins","San Jose Sharks","Seattle Kraken","St. Louis Blues","Tampa Bay Lightning","Toronto Maple Leafs","Utah Hockey Club","Vancouver Canucks","Vegas Golden Knights","Washington Capitals","Winnipeg Jets",
  ],
  MLS:  [
    "Atlanta United","Austin FC","Charlotte FC","Chicago Fire","FC Cincinnati","Colorado Rapids","Columbus Crew","DC United","FC Dallas","Houston Dynamo","Inter Miami","LA Galaxy","LAFC","Minnesota United","CF Montréal","Nashville SC","New England Revolution","New York City FC","New York Red Bulls","Orlando City","Philadelphia Union","Portland Timbers","Real Salt Lake","San Diego FC","San Jose Earthquakes","Seattle Sounders","Sporting Kansas City","St. Louis City","Toronto FC","Vancouver Whitecaps",
  ],
};

// WNBA conference map for the Sports 101 / future bracket features
const WNBA_CONFERENCES = {
  East: ["Atlanta Dream","Chicago Sky","Connecticut Sun","Indiana Fever","New York Liberty","Toronto Tempo","Washington Mystics"],
  West: ["Dallas Wings","Golden State Valkyries","Las Vegas Aces","Los Angeles Sparks","Minnesota Lynx","Phoenix Mercury","Portland Fire","Seattle Storm"],
};

const CITIES = ["Chicago","New York","Los Angeles","San Antonio","Indianapolis","Seattle","Denver","Toronto","Atlanta"];

/* ─── STORAGE ─────────────────────────────────────────────── */
const load = (k, fb) => { try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : fb; } catch { return fb; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

/* ─── ATOMS ───────────────────────────────────────────────── */

function LeaguePill({ league, small }) {
  return (
    <span style={{
      display: "inline-block", background: LEAGUE_COLORS[league], color: "#fff",
      fontSize: small ? 9 : 10, fontWeight: 800, letterSpacing: "0.08em",
      padding: small ? "2px 6px" : "3px 8px", borderRadius: 3,
    }}>{league}</span>
  );
}

// Full sport name for banners ("College Volleyball", not "WVB").
const sportName = lg => LEAGUE_LABEL[lg] || lg;
// Title games first, then playoff games, then everything else.
const stageRank = g => g.stageTier === "title" ? 2 : g.stageTier === "playoff" ? 1 : 0;
const GOLD = "#B8860B";

// Banner across the top of a card for championship and playoff games, so a
// title game can't be mistaken for a regular-season one.
// "NCAA Volleyball · National Championship" → headline "NATIONAL CHAMPIONSHIP"
// on the left, the sport on the right.
function StageBanner({ game, radius = 0 }) {
  if (game.stageTier !== "title" && game.stageTier !== "playoff") return null;
  const title = game.stageTier === "title";
  const parts = (game.stage || "").split(" · ");
  const headline = title
    ? (/national championship|final$|finals|series|super bowl|cup/i.test(parts[parts.length - 1]) && parts.length > 1 ? parts[parts.length - 1] : "Championship")
    : (parts.length > 1 ? parts.slice(1).join(" · ") : "Playoffs");
  const event = parts.length > 1 ? parts[0] : (game.stage || "");
  return (
    <div style={{
      background: title ? `linear-gradient(90deg, ${GOLD} 0%, #DAA520 100%)` : C.ink,
      color: "#fff", padding: "8px 14px", display: "flex", alignItems: "center", gap: 8,
      borderRadius: radius, flexWrap: "wrap",
    }}>
      <span style={{ fontSize: 15 }}>{title ? "🏆" : "🔥"}</span>
      <span style={{ fontSize: 12, fontWeight: 900, letterSpacing: "0.1em", textTransform: "uppercase" }}>{headline}</span>
      <span style={{ fontSize: 11.5, fontWeight: 700, color: "rgba(255,255,255,0.85)", marginLeft: "auto" }}>
        {SPORT_EMOJI[game.league] || ""} {event && !/playoffs?$/i.test(event) ? event : sportName(game.league)}
      </span>
    </div>
  );
}

// Team logo badge — colored disc with the team's monogram. Always renders, no broken images.
function TeamLogo({ team, size = 26 }) {
  const c = teamColor(team);
  const url = teamImageUrl(team);
  const [failed, setFailed] = useState(false);

  // Monogram badge — the fallback (and what shows if no image URL exists)
  const badge = (
    <span style={{
      display: "inline-flex", alignItems: "center", justifyContent: "center",
      width: size, height: size, borderRadius: "50%", flexShrink: 0,
      background: c, color: "#fff", fontSize: size * 0.34, fontWeight: 900,
      letterSpacing: "0.02em", border: "1.5px solid rgba(255,255,255,0.25)",
      boxShadow: "0 1px 3px rgba(0,0,0,0.15)",
    }}>{teamAbbr(team)}</span>
  );

  if (!url || failed) return badge;

  // Real image with white circular backing; falls back to badge on error.
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", justifyContent: "center",
      width: size, height: size, borderRadius: "50%", flexShrink: 0,
      background: "#fff", border: `1px solid ${C.line}`, overflow: "hidden",
      boxShadow: "0 1px 3px rgba(0,0,0,0.12)",
    }}>
      <img
        src={url}
        alt={team}
        width={size * 0.78}
        height={size * 0.78}
        loading="lazy"
        onError={() => setFailed(true)}
        style={{ objectFit: "contain", width: size * 0.78, height: size * 0.78 }}
      />
    </span>
  );
}

function VerdictChip({ level }) {
  const v = VERDICT[level] || VERDICT[2];
  return (
    <span style={{
      display: "inline-block", background: v.bg, color: v.text,
      fontSize: 9, fontWeight: 800, letterSpacing: "0.1em",
      padding: "3px 8px", borderRadius: 3, textTransform: "uppercase",
    }}>{v.label}</span>
  );
}

// Badge + the plain-English reasons behind it ("#3 vs #12 · National TV").
// Showing the "why" is what turns a rating into something a casual fan trusts.
function VerdictLine({ level, why }) {
  const reasons = (why || []).filter(Boolean);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
      <VerdictChip level={level} />
      {reasons.length > 0 && (
        <span style={{ fontSize: 11, color: C.inkFaint, fontWeight: 600 }}>
          {reasons.slice(0, 3).join(" · ")}
        </span>
      )}
    </div>
  );
}

// One-sentence description for a game — no network call, built entirely from
// data already on the card. Curated games (hand-written summary) use that.
// Never falls back to the verdict "why" reasons: every card already shows
// those right under the badge, so repeating them read as a duplicate line.
function gameBlurb(game) {
  if (game.summary && game.summary.trim() !== (game.tagline || "").trim()) return game.summary;
  // Tennis (USO) often has no records/rank to generate a "why" reason, but
  // the round itself — and the final score once it's over — is real info
  // that isn't shown anywhere else on the card.
  if (game.round) return [game.round, game.resultText].filter(Boolean).join(" · ");
  // API-sourced games' tagline is just "{team} at/vs {team}" — identical to
  // what's already shown in the header, so falling back to it here would
  // just repeat the team names rather than add anything. Curated games'
  // taglines are genuine hand-written quips, so those are worth reusing.
  if (!game.fromApi && game.tagline) return game.tagline;
  return "";
}

// Just the "why" reasons, no badge — for cards that already show the verdict
// badge in a corner (repeating it in the body would label the same thing twice).
function VerdictReasons({ why }) {
  const reasons = (why || []).filter(Boolean);
  if (!reasons.length) return null;
  return (
    <div style={{ fontSize: 11, color: C.inkFaint, fontWeight: 600, marginBottom: 8 }}>
      {reasons.slice(0, 3).join(" · ")}
    </div>
  );
}

// Small colored dot standing in for the verdict on condensed one-line rows,
// using the same scale as the badge and the legend.
function VerdictDot({ level }) {
  const v = VERDICT[level] || VERDICT[2];
  return (
    <span title={v.short} style={{
      width: 8, height: 8, borderRadius: "50%", background: v.dot,
      flexShrink: 0, display: "inline-block",
    }} />
  );
}

function Toggle({ on, onChange }) {
  return (
    <div onClick={() => onChange(!on)} style={{
      width: 44, height: 26, borderRadius: 13, position: "relative", cursor: "pointer",
      background: on ? "#1F7A4D" : "#D4DAE0", transition: "background 0.2s", flexShrink: 0,
    }}>
      <div style={{
        position: "absolute", top: 3, left: on ? 21 : 3, width: 20, height: 20,
        borderRadius: "50%", background: "#fff", transition: "left 0.2s",
        boxShadow: "0 1px 3px rgba(0,0,0,0.25)",
      }} />
    </div>
  );
}

// Default ways to watch per league (used when a game has no specific channel,
// e.g. live API games). Real, clickable streaming/broadcast links.
const LEAGUE_WATCH = {
  EPL: [
    { name: "Peacock", url: "https://www.peacocktv.com/" },
    { name: "USA Network", url: "https://www.usanetwork.com/live" },
    { name: "Fubo", url: "https://www.fubo.tv" },
  ],
  WNBA: [
    { name: "League Pass", url: "https://www.wnba.com/leaguepass" },
    { name: "ESPN", url: "https://www.espn.com/watch/" },
    { name: "Prime Video", url: "https://www.amazon.com/gp/video/storefront" },
  ],
  MLB: [
    { name: "MLB.TV", url: "https://www.mlb.com/tv" },
    { name: "ESPN", url: "https://www.espn.com/watch/" },
    { name: "Apple TV+", url: "https://tv.apple.com" },
  ],
  WC: [
    { name: "Fox Sports", url: "https://www.foxsports.com/live" },
    { name: "Telemundo", url: "https://www.telemundo.com/now" },
    { name: "Fubo", url: "https://www.fubo.tv" },
  ],
  NBA: [
    { name: "League Pass", url: "https://www.nba.com/watch" },
    { name: "ESPN", url: "https://www.espn.com/watch/" },
  ],
  NFL: [
    { name: "NFL+", url: "https://www.nfl.com/plus/" },
    { name: "ESPN", url: "https://www.espn.com/watch/" },
    { name: "Peacock", url: "https://www.peacocktv.com/" },
  ],
};

// Real watch pages for common US sports networks, so "Watch on <network>"
// lands on the actual place to stream it, not a search.
const NETWORK_URLS = {
  "espn": "https://www.espn.com/watch/", "espn2": "https://www.espn.com/watch/",
  "espn3": "https://www.espn.com/watch/", "espnu": "https://www.espn.com/watch/",
  "abc": "https://www.espn.com/watch/", "espn+": "https://plus.espn.com/",
  "fox": "https://www.foxsports.com/live", "fs1": "https://www.foxsports.com/live",
  "fs2": "https://www.foxsports.com/live", "ion": "https://www.iontelevision.com/schedule",
  "nba tv": "https://www.nba.com/watch", "mlb network": "https://www.mlb.com/network",
  "mlb.tv": "https://www.mlb.com/tv", "mlbn": "https://www.mlb.com/network",
  "tnt": "https://www.tntdrama.com/watchtnt", "tbs": "https://www.tbs.com/watchtbs",
  "trutv": "https://www.trutv.com/full-episodes", "telemundo": "https://www.telemundo.com/now",
  "peacock": "https://www.peacocktv.com/", "apple tv+": "https://tv.apple.com",
  "prime video": "https://www.amazon.com/gp/video/storefront",
  "amazon prime video": "https://www.amazon.com/gp/video/storefront",
  "cbs": "https://www.paramountplus.com/", "paramount+": "https://www.paramountplus.com/",
  "nbc": "https://www.nbc.com/live", "usa network": "https://www.usanetwork.com/live",
  "nfl network": "https://www.nfl.com/network/", "nfln": "https://www.nfl.com/network/",
  "nfl+": "https://www.nfl.com/plus/",
};
const netUrl = name => {
  const n = String(name || "").toLowerCase().trim();
  if (!n) return null;
  if (NETWORK_URLS[n]) return NETWORK_URLS[n];
  const k = Object.keys(NETWORK_URLS).find(key => n.includes(key) || key.includes(n));
  return k ? NETWORK_URLS[k] : null;
};

// Build the watch options: lead with the game's ACTUAL broadcaster (from the
// ESPN feed or curated data) when known, then the league's real streaming homes
// so there's always a legitimate place to watch — never a bare search.
function getWatchOptions(game) {
  if (game.watchAll && game.watchAll.length) return game.watchAll;
  const defs = LEAGUE_WATCH[game.league] || [];
  const list = [];
  const seen = new Set();
  const add = (name, url) => {
    const k = String(name).toLowerCase();
    if (!name || !url || seen.has(k)) return;
    seen.add(k); list.push({ name, url });
  };

  // 1) The actual broadcaster for THIS game leads, when we know it.
  if (game.channel) {
    add(game.channel, game.channelUrl || netUrl(game.channel) || (defs[0] && defs[0].url));
  }
  // 2) The league's real streaming homes — always valid places to watch.
  for (const o of defs) add(o.name, o.url);
  // 3) Absolute last resort, only if a league has no defaults.
  if (!list.length) {
    add("Find where to watch", `https://www.google.com/search?q=${encodeURIComponent(`where to watch ${game.away || ""} vs ${game.home || ""} today`)}`);
  }
  return list;
}

// --- Tonight's real broadcast networks (from /api/broadcasts → ESPN feed) ---
// Loose team-name match: exact, substring, or shared nickname (last word).
function teamNameMatch(a, b) {
  if (!a || !b) return false;
  a = a.toLowerCase().trim(); b = b.toLowerCase().trim();
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const la = a.split(/\s+/).pop(), lb = b.split(/\s+/).pop();
  return la === lb && la.length > 3;
}

// React hook: fetch tonight's broadcasts once; returns networkFor(game).
function useBroadcasts() {
  const [bc, setBc] = useState([]);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/broadcasts")
      .then(r => r.json())
      .then(j => { if (!cancelled) setBc(Array.isArray(j.games) ? j.games : []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);
  return (game) => {
    if (!game) return "";
    const hit = bc.find(b => b.league === game.league &&
      teamNameMatch(game.home, b.home) && teamNameMatch(game.away, b.away));
    return (hit && hit.network) || "";
  };
}

// Watch options: shows the primary channel + a "see all" expander when there are several.
// Compact "Watch" split-button: tap the main part to open the primary
// network; the ▾ opens the other ways to watch as a small menu.
function WatchOptions({ game, color, big }) {
  const [open, setOpen] = useState(null); // null = closed, else {top, left} for the fixed menu
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(null); };
    const closeNow = () => setOpen(null);
    document.addEventListener("pointerdown", close);
    window.addEventListener("scroll", closeNow, true);
    return () => { document.removeEventListener("pointerdown", close); window.removeEventListener("scroll", closeNow, true); };
  }, [open]);
  // Positioned against the viewport (cards clip overflow for their rounded corners).
  const toggle = e => {
    e.stopPropagation();
    if (open) return setOpen(null);
    const r = ref.current.getBoundingClientRect();
    setOpen({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - 200)) });
  };
  const all = getWatchOptions(game);
  const primary = all[0];
  const extra = all.slice(1);
  const h = big ? 34 : 30;
  const fs = big ? 13 : 12;

  return (
    <div ref={ref} style={{ position: "relative", display: "inline-flex", height: h, borderRadius: h / 2, background: color, flexShrink: 0 }}>
      <a href={primary.url} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} style={{
        display: "inline-flex", alignItems: "center", gap: 6, color: "#fff", textDecoration: "none",
        padding: extra.length ? "0 10px 0 13px" : "0 14px", fontSize: fs, fontWeight: 700, whiteSpace: "nowrap",
      }}>▶ {primary.name}</a>
      {extra.length > 0 && (
        <button onClick={toggle} aria-label="More ways to watch" aria-expanded={!!open} style={{
          border: "none", borderLeft: "1px solid rgba(255,255,255,0.3)", background: "transparent", color: "#fff",
          padding: "0 10px", cursor: "pointer", fontSize: 10, fontFamily: "inherit", borderRadius: `0 ${h / 2}px ${h / 2}px 0`,
        }}>▼</button>
      )}
      {open && (
        <div style={{
          position: "fixed", top: open.top, left: open.left, zIndex: 60, minWidth: 180, background: C.surface,
          border: `1px solid ${C.line}`, borderRadius: 10, boxShadow: "0 10px 30px rgba(20,32,43,0.16)", padding: 5,
        }}>
          <div style={{ fontSize: 9, fontWeight: 800, letterSpacing: "0.1em", color: C.inkFaint, padding: "6px 9px 4px" }}>ALSO ON</div>
          {extra.map(o => (
            <a key={o.name} href={o.url} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} style={{
              display: "block", padding: "8px 9px", borderRadius: 7, fontSize: 13, fontWeight: 600, color: C.ink, textDecoration: "none",
            }}>▶ {o.name}</a>
          ))}
        </div>
      )}
    </div>
  );
}

// Round bell toggle for game alerts — an icon, not a full button.
function AlertBell({ on, onClick, size = 30 }) {
  return (
    <button onClick={e => { e.stopPropagation(); onClick(); }} aria-label={on ? "Remove alert" : "Alert me"} aria-pressed={on}
      title={on ? "Alert set — tap to remove" : "Alert me"} style={{
      width: size, height: size, borderRadius: "50%", flexShrink: 0, cursor: "pointer", padding: 0,
      display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.45,
      background: on ? C.redSoft : C.surface, border: `1px solid ${on ? C.red : C.line}`,
      filter: on ? "none" : "grayscale(1)", opacity: on ? 1 : 0.75,
    }}>🔔</button>
  );
}

// Tap a team name/logo to open that team's page (replaces the separate
// "learn about" buttons that used to crowd every card).
function TeamTap({ league, team, children }) {
  return (
    <span role="button" tabIndex={0} title={`About ${team}`}
      onClick={e => { e.stopPropagation(); NAV_VIEW_TEAM && NAV_VIEW_TEAM(league, team); }}
      onKeyDown={e => { if (e.key === "Enter") NAV_VIEW_TEAM && NAV_VIEW_TEAM(league, team); }}
      style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>{children}</span>
  );
}

// One-line rating key: a segmented bar in the verdict colors, labels beneath.
function RatingKey({ style }) {
  return (
    <div style={{ marginTop: 24, ...style }}>
      <div style={{ display: "flex", height: 5, borderRadius: 3, overflow: "hidden", gap: 2 }}>
        {VERDICT_TIERS.map(t => <span key={t} style={{ flex: 1, background: VERDICT[t].dot }} />)}
      </div>
      <div style={{ display: "flex", marginTop: 5 }}>
        {VERDICT_TIERS.map(t => (
          <span key={t} style={{ flex: 1, fontSize: 10, fontWeight: 700, color: C.inkFaint, textAlign: "center" }}>{VERDICT[t].short}</span>
        ))}
      </div>
    </div>
  );
}

/* ─── FILTER BAR ──────────────────────────────────────────── */

// Extract the city portion from a full team name ("Kansas City Chiefs" → "Kansas City").
// Falls back to checking CITIES for a match inside the team name.
function teamCity(teamName) {
  if (!teamName) return "";
  for (const city of CITIES) {
    if (teamName.startsWith(city)) return city;
  }
  // Two-word cities that ESPN uses
  const twoWord = ["New York", "Los Angeles", "San Francisco", "San Antonio", "San Diego",
    "Kansas City", "Oklahoma City", "Salt Lake", "Green Bay", "Las Vegas", "Golden State",
    "Tampa Bay", "New Orleans", "St. Louis", "New England"];
  for (const c of twoWord) { if (teamName.startsWith(c)) return c; }
  // Single-word city = first word (works for "Chicago Bears", "Dallas Cowboys", etc.)
  const parts = teamName.split(" ");
  return parts.length > 1 ? parts[0] : "";
}

// One filter dropdown — a pill-shaped button showing the current pick, which
// opens a menu of options (each with its own icon) below it. Closes on an
// outside tap or Escape.
function FilterDropdown({ label, value, options, onChange, accent, minWidth = 220 }) {
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = e => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  const cur = options.find(o => o.value === value) || options[0];
  const active = value !== "ALL";

  return (
    <div ref={ref} style={{ position: "relative", flex: "1 1 150px", minWidth: 0 }}>
      <button onClick={() => {
        // Open the menu toward whichever side has room, so it never runs off-screen.
        const r = ref.current && ref.current.getBoundingClientRect();
        if (r) setAlignRight(r.left + Math.min(minWidth, window.innerWidth * 0.92) > window.innerWidth - 8);
        setOpen(o => !o);
      }} aria-expanded={open} style={{
        width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "8px 12px",
        borderRadius: 12, cursor: "pointer", fontFamily: "inherit", textAlign: "left",
        background: active ? accent + "12" : C.surface,
        border: `1px solid ${active || open ? accent : C.line}`,
        boxShadow: open ? `0 0 0 3px ${accent}22` : "0 1px 3px rgba(20,32,43,0.05)",
      }}>
        {cur.icon && <span style={{ display: "inline-flex", flexShrink: 0 }}>{cur.icon}</span>}
        <span style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1 }}>
          <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: "0.1em", color: C.inkFaint }}>{label}</span>
          <span style={{ fontSize: 13, fontWeight: 700, color: active ? accent : C.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cur.label}</span>
        </span>
        <span style={{ fontSize: 10, color: C.inkFaint, transform: open ? "rotate(180deg)" : "none", transition: "transform 0.15s", flexShrink: 0 }}>▼</span>
      </button>

      {open && (
        <div role="listbox" style={{
          position: "absolute", top: "calc(100% + 6px)", [alignRight ? "right" : "left"]: 0, zIndex: 30,
          width: "max-content", minWidth: `max(100%, min(${minWidth}px, 92vw))`, maxWidth: "92vw",
          maxHeight: 340, overflowY: "auto", background: C.surface, borderRadius: 12,
          border: `1px solid ${C.line}`, boxShadow: "0 10px 30px rgba(20,32,43,0.16)", padding: 6,
        }}>
          {options.map(o => {
            const sel = o.value === value;
            return (
              <button key={o.value} role="option" aria-selected={sel} onClick={() => { onChange(o.value); setOpen(false); }} style={{
                width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "9px 10px",
                borderRadius: 8, border: "none", cursor: "pointer", fontFamily: "inherit", textAlign: "left",
                background: sel ? accent + "14" : "transparent",
              }}>
                {o.icon && <span style={{ display: "inline-flex", width: 24, justifyContent: "center", flexShrink: 0 }}>{o.icon}</span>}
                <span style={{ flex: 1, fontSize: 13, fontWeight: sel ? 800 : 600, color: sel ? accent : C.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{o.label}</span>
                {o.count != null && <span style={{ fontSize: 11, fontWeight: 700, color: C.inkFaint, flexShrink: 0 }}>{o.count}</span>}
                {sel && <span style={{ fontSize: 12, color: accent, fontWeight: 900, flexShrink: 0 }}>✓</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Home-page filters: Sport / Team / City dropdowns. Options come from the games
// actually on today's slate (with counts), so every pick returns something.
function FilterBar({ filters, setFilters, games = [] }) {
  const activeCount = Object.values(filters).filter(v => v !== "ALL").length;
  const lc = LEAGUE_COLORS[filters.sport] || C.red;
  const countBy = (list, keyFn) => list.reduce((m, g) => { keyFn(g).forEach(k => { if (k) m[k] = (m[k] || 0) + 1; }); return m; }, {});

  const sportCounts = countBy(games, g => [g.league]);
  const sports = sortLeaguesByPriority(ALL_LEAGUES)
    .sort((a, b) => (sportCounts[b] ? 1 : 0) - (sportCounts[a] ? 1 : 0)); // playing today first
  const emoji = lg => <span style={{ fontSize: 17, lineHeight: 1 }}>{SPORT_EMOJI[lg] || "🏟️"}</span>;
  const sportOpts = [
    { value: "ALL", label: "All sports", icon: <span style={{ fontSize: 17, lineHeight: 1 }}>🏟️</span>, count: games.length },
    ...sports.map(lg => ({ value: lg, label: leagueLabel(lg), icon: emoji(lg), count: sportCounts[lg] || 0 })),
  ];

  const inSport = games.filter(g => filters.sport === "ALL" || g.league === filters.sport);
  const teamCounts = countBy(inSport, g => [g.home, g.away]);
  const teamOpts = [
    { value: "ALL", label: "All teams", icon: <span style={{ fontSize: 17, lineHeight: 1 }}>👥</span> },
    ...Object.keys(teamCounts).sort().map(t => ({ value: t, label: t, icon: <TeamLogo team={t} size={24} /> })),
  ];
  if (filters.team !== "ALL" && !teamCounts[filters.team])
    teamOpts.push({ value: filters.team, label: filters.team, icon: <TeamLogo team={filters.team} size={24} /> });

  const pin = <span style={{ fontSize: 15, lineHeight: 1 }}>📍</span>;
  const cityOpts = [
    { value: "ALL", label: "Any city", icon: pin },
    ...CITIES.map(c => ({ value: c, label: c, icon: pin })),
  ];

  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <FilterDropdown label="SPORT" value={filters.sport} options={sportOpts} accent={lc}
          onChange={v => setFilters(f => ({ ...f, sport: v, team: "ALL" }))} />
        <FilterDropdown label="TEAM" value={filters.team} options={teamOpts} accent={lc} minWidth={260}
          onChange={v => setFilters(f => ({ ...f, team: v }))} />
        <FilterDropdown label="CITY" value={filters.city} options={cityOpts} accent="#1F7A4D" minWidth={180}
          onChange={v => setFilters(f => ({ ...f, city: v }))} />
      </div>
      {activeCount > 0 && (
        <button onClick={() => setFilters({ sport: "ALL", team: "ALL", city: "ALL" })} style={{
          background: "none", border: "none", cursor: "pointer", padding: "8px 0 0",
          fontSize: 11, fontWeight: 700, color: C.inkFaint, fontFamily: "inherit",
        }}>✕ Clear filters</button>
      )}
    </div>
  );
}

// Single sport picker in the same dropdown style as the home filters.
function LeagueDropdown({ leagues, value, onChange, allLabel, style }) {
  const icon = lg => <span style={{ fontSize: 17, lineHeight: 1 }}>{SPORT_EMOJI[lg] || "🏟️"}</span>;
  const opts = [
    ...(allLabel ? [{ value: "ALL", label: allLabel, icon: icon("ALL") }] : []),
    ...leagues.map(lg => ({ value: lg, label: leagueLabel(lg), icon: icon(lg) })),
  ];
  return (
    <div style={{ display: "flex", maxWidth: 320, marginBottom: 16, ...style }}>
      <FilterDropdown label="SPORT" value={value} options={opts} onChange={onChange} accent={LEAGUE_COLORS[value] || C.red} />
    </div>
  );
}

/* ─── EXPANDABLE "OTHER GAME" ROW ─────────────────────────── */
// Condensed one-liner that unfolds into the full game card when tapped.
function ExpandableOtherGame({ game, alertOn, onAlert, first }) {
  const [open, setOpen] = useState(false);
  const topBorder = first ? "none" : `1px solid ${C.lineSoft}`;

  if (open) {
    return (
      <div style={{ borderTop: topBorder, padding: "12px 12px 2px", background: C.bg }}>
        <GameCard game={game} alertOn={alertOn} onAlert={onAlert} />
        <button onClick={() => setOpen(false)} style={{
          background: "none", border: "none", color: C.inkFaint, cursor: "pointer",
          fontSize: 12, fontWeight: 700, fontFamily: "inherit", padding: "2px 4px 10px",
        }}>▴ Show less</button>
      </div>
    );
  }

  return (
    <div onClick={() => setOpen(true)} style={{
      display: "flex", alignItems: "center", gap: 10, padding: "11px 14px",
      borderTop: topBorder, cursor: "pointer",
    }}>
      <VerdictDot level={game.verdict} />
      <span style={{ fontSize: 8, fontWeight: 800, color: "#fff", background: LEAGUE_COLORS[game.league], borderRadius: 3, padding: "2px 5px", flexShrink: 0, maxWidth: 90, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{leagueLabel(game.league)}</span>
      <TeamLogo team={game.away} size={18} />
      <span style={{ fontSize: 13, color: C.inkMid, fontWeight: 600, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {game.away} {game.atWord || "at"} {game.home}
      </span>
      <TeamLogo team={game.home} size={18} />
      <span style={{ fontSize: 11, color: C.inkFaint, flexShrink: 0 }}>{game.time}</span>
      <span style={{ fontSize: 13, color: C.inkFaint, flexShrink: 0 }}>›</span>
    </div>
  );
}

/* ─── HERO ────────────────────────────────────────────────── */

function HeroCard({ game, alertOn, onAlert }) {
  const lc = LEAGUE_COLORS[game.league];
  return (
    <div style={{
      background: C.surface, borderRadius: 14, overflow: "hidden", marginBottom: 22,
      border: `1px solid ${C.line}`, boxShadow: "0 6px 24px rgba(20,32,43,0.08)",
    }}>
      <StageBanner game={game} />
      <div style={{ background: lc, padding: "10px 20px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <span style={{ fontSize: 11, fontWeight: 800, color: "#fff", letterSpacing: "0.14em" }}>★ EDITOR'S PICK · {sportName(game.league).toUpperCase()}</span>
        <span style={{ fontSize: 12, fontWeight: 700, color: "rgba(255,255,255,0.9)" }}>{game.day} · {game.time}</span>
      </div>
      <div style={{ padding: "22px 20px 24px" }}>
        {/* Team crests alongside the matchup — every other card shows them, and
            the hero is the one a casual fan looks at first. */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 6 }}>
          <TeamTap league={game.league} team={game.away}>
            <TeamLogo team={game.away} size={38} />
            <span style={{ fontSize: 28, fontWeight: 900, color: C.ink, lineHeight: 1.1, letterSpacing: "-0.02em" }}>{game.away}</span>
          </TeamTap>
          <span style={{ fontSize: 17, color: C.inkFaint, fontWeight: 400 }}>{game.atWord || "at"}</span>
          <TeamTap league={game.league} team={game.home}>
            <TeamLogo team={game.home} size={38} />
            <span style={{ fontSize: 28, fontWeight: 900, color: C.ink, lineHeight: 1.1, letterSpacing: "-0.02em" }}>{game.home}</span>
          </TeamTap>
        </div>
        <div style={{ marginBottom: 10 }}><VerdictLine level={game.verdict} why={game.verdictWhy} /></div>
        {(() => {
          const blurb = gameBlurb(game);
          if (!blurb) return null;
          return <p style={{ fontSize: 14, color: C.inkMid, lineHeight: 1.6, margin: "0 0 14px", maxWidth: 500 }}>{blurb}</p>;
        })()}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <WatchOptions game={game} color={lc} big />
          <MatchupBreakdown game={game} />
          <span style={{ marginLeft: "auto" }}><AlertBell on={alertOn} onClick={() => onAlert(game.id, game)} size={34} /></span>
        </div>
      </div>
    </div>
  );
}

/* ─── MATCHUP BREAKDOWN ───────────────────────────────────── */
// Module-level nav bridge: a game card can jump the app to the Players tab
// for one of its teams. App wires this up on mount.
let NAV_VIEW_TEAM = null;

// On-demand AI matchup breakdown.
function MatchupBreakdown({ game }) {
  const [state, setState] = useState("idle"); // idle | loading | done | error
  const [text, setText] = useState("");
  const lc = LEAGUE_COLORS[game.league];

  const analyze = async () => {
    setState("loading");
    try {
      const res = await fetch("/api/ai?action=matchup", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ league: game.league, home: game.home, away: game.away }),
      });
      const data = await res.json();
      if (data && data.ok && data.text) { setText(data.text); setState("done"); }
      else setState("error");
    } catch { setState("error"); }
  };

  if (state === "idle") {
    return (
      <button onClick={e => { e.stopPropagation(); analyze(); }} style={{
        height: 30, background: "transparent", color: lc, border: `1px solid ${C.line}`, borderRadius: 15,
        padding: "0 12px", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap",
      }}>🔍 Breakdown</button>
    );
  }

  // Loading/done/error take the full row width, so they get their own line
  // below whatever else is in the shared button row.
  return (
    <div style={{ flexBasis: "100%", order: 10 }}>
      {state === "loading" && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: C.inkDim, padding: "4px 0" }}>
          <span style={{ width: 13, height: 13, border: `2px solid ${C.line}`, borderTopColor: lc, borderRadius: "50%", animation: "spin 0.8s linear infinite", display: "inline-block" }} />
          Researching both teams (a few seconds)…
        </div>
      )}
      {state === "done" && (
        <p style={{ fontSize: 13, color: C.inkMid, lineHeight: 1.65, margin: "6px 0 0", background: C.bg, borderRadius: 8, padding: "12px 14px", whiteSpace: "pre-wrap" }}>{text}</p>
      )}
      {state === "error" && (
        <p style={{ fontSize: 12.5, color: C.inkDim, margin: "4px 0 0" }}>
          Couldn't load the breakdown. <span onClick={analyze} style={{ color: lc, textDecoration: "underline", cursor: "pointer" }}>Try again</span>.
        </p>
      )}
    </div>
  );
}

/* ─── GAME CARD ───────────────────────────────────────────── */

function GameCard({ game, alertOn, onAlert, compact }) {
  const lc = LEAGUE_COLORS[game.league];
  const isLive = game.status === "live";
  const isFinal = game.status === "post";
  const hasScore = (isLive || isFinal) && game.score;
  // Tennis has no team score object — a running set score ("6-4, 3-6, 4-2")
  // or ESPN's own finished-match summary stands in for it.
  const isTennis = game.league === "USO";
  const tennisScore = isTennis ? (game.setScore || game.resultText) : "";
  // Compact mode for verdict <= 4 — smaller type, no summary/tagline, collapsed
  // watch options. Only "must watch" (5) always gets the full-size treatment;
  // everything else condenses, live games included, so a full slate of lower-
  // stakes games doesn't eat the whole screen.
  const slim = compact && game.verdict < 5 && !stageRank(game);
  const [expanded, setExpanded] = useState(false);

  if (slim && !expanded) {
    const liveBit = isTennis ? (tennisScore || "LIVE") : (game.score ? `${game.score[game.awayAbbr]}-${game.score[game.homeAbbr]}` : "LIVE");
    // Collapsed preview stays ONE line, no description — tap to expand for
    // that. Cramming a description in here is exactly the clutter this
    // condensed view exists to avoid.
    return (
      <div onClick={() => setExpanded(true)} style={{
        display: "flex", background: C.surface, borderRadius: 10, overflow: "hidden", marginBottom: 8,
        border: `1px solid ${isLive ? "#C8102E40" : C.line}`, cursor: "pointer",
        boxShadow: "0 1px 4px rgba(20,32,43,0.03)",
      }}>
        <div style={{ width: 4, background: lc, flexShrink: 0 }} />
        <div style={{ flex: 1, padding: "10px 14px", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <VerdictDot level={game.verdict} />
          <LeaguePill league={game.league} small />
          <div style={{ display: "flex", alignItems: "center", gap: 5, flex: 1, minWidth: 0 }}>
            <TeamLogo team={game.away} size={20} />
            <span style={{ fontSize: 13, fontWeight: 700, color: C.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {game.awayRank ? `#${game.awayRank} ` : ""}{game.away}
            </span>
            <span style={{ color: C.inkFaint, fontSize: 11 }}>{game.atWord || "at"}</span>
            <TeamLogo team={game.home} size={20} />
            <span style={{ fontSize: 13, fontWeight: 700, color: C.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {game.homeRank ? `#${game.homeRank} ` : ""}{game.home}
            </span>
          </div>
          {isLive ? (
            <span style={{ display: "flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
              <span style={{ width: 5, height: 5, borderRadius: "50%", background: C.red, animation: "pulse 1.4s infinite" }} />
              <span style={{ fontSize: 11, fontWeight: 800, color: C.red }}>{liveBit}</span>
            </span>
          ) : (
            <span style={{ fontSize: 11, color: C.inkFaint, flexShrink: 0 }}>{game.time}</span>
          )}
          {game.channel && <span style={{ fontSize: 10, color: C.inkDim, fontWeight: 600, flexShrink: 0 }}>{game.channel}</span>}
          <span style={{ fontSize: 12, color: C.inkFaint, flexShrink: 0 }}>›</span>
        </div>
      </div>
    );
  }

  const big = stageRank(game) > 0;
  return (
    <div style={{
      background: C.surface, borderRadius: 11, overflow: "hidden", marginBottom: 11,
      border: big ? `2px solid ${game.stageTier === "title" ? GOLD : C.ink}` : `1px solid ${isLive ? "#C8102E40" : C.line}`,
      boxShadow: big ? "0 6px 20px rgba(20,32,43,0.10)" : "0 2px 8px rgba(20,32,43,0.04)",
    }}>
    <StageBanner game={game} />
    <div style={{ display: "flex" }}>
      <div style={{ width: 5, background: lc, flexShrink: 0 }} />
      <div style={{ flex: 1, padding: "14px 16px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 9, flexWrap: "wrap" }}>
          <LeaguePill league={game.league} />
          {isLive ? (
            <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: C.red, animation: "pulse 1.4s infinite" }} />
              <span style={{ fontSize: 11, fontWeight: 800, color: C.red, letterSpacing: "0.06em" }}>LIVE · {game.clock}</span>
            </span>
          ) : isFinal ? (
            <span style={{ fontSize: 11, fontWeight: 800, color: C.inkMid, letterSpacing: "0.06em" }}>{game.clock || "FINAL"}</span>
          ) : (
            <span style={{ fontSize: 11, color: C.inkDim, fontWeight: 600 }}>{game.day} · {game.time}</span>
          )}
          {game.seriesLine && <span style={{ fontSize: 11, color: lc, fontWeight: 700 }}>{game.seriesLine}</span>}
          <span style={{ marginLeft: "auto" }}><VerdictChip level={game.verdict} /></span>
        </div>

        {hasScore ? (
          <div style={{ fontSize: 20, fontWeight: 900, color: C.ink, marginBottom: 4, display: "flex", alignItems: "center", gap: 8 }}>
            <TeamTap league={game.league} team={game.away}>
              <TeamLogo team={game.away} size={22} />{game.awayAbbr || game.away} <span style={{ color: isLive ? C.red : C.ink }}>{game.score[game.awayAbbr]}</span>
            </TeamTap>
            <span style={{ color: C.inkFaint, fontSize: 14 }}>–</span>
            <TeamTap league={game.league} team={game.home}>
              <span style={{ color: isLive ? C.red : C.ink }}>{game.score[game.homeAbbr]}</span> {game.homeAbbr || game.home}<TeamLogo team={game.home} size={22} />
            </TeamTap>
          </div>
        ) : isTennis && (isLive || isFinal) && tennisScore ? (
          <div style={{ marginBottom: 4 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <TeamLogo team={game.away} size={22} />
                <span style={{ fontSize: 16, fontWeight: 800, color: C.ink }}>{game.away}</span>
              </span>
              <span style={{ color: C.inkFaint, fontSize: 13, fontWeight: 400 }}>vs</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <TeamLogo team={game.home} size={22} />
                <span style={{ fontSize: 16, fontWeight: 800, color: C.ink }}>{game.home}</span>
              </span>
            </div>
            <div style={{ fontSize: 15, fontWeight: 800, color: isLive ? C.red : C.ink, marginTop: 4 }}>{tennisScore}</div>
          </div>
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4, flexWrap: "wrap" }}>
            <TeamTap league={game.league} team={game.away}>
              <TeamLogo team={game.away} size={24} />
              <span style={{ fontSize: 18, fontWeight: 800, color: C.ink }}>{game.away}</span>
            </TeamTap>
            <span style={{ color: C.inkFaint, fontSize: 13, fontWeight: 400 }}>{game.atWord || "at"}</span>
            <TeamTap league={game.league} team={game.home}>
              <TeamLogo team={game.home} size={24} />
              <span style={{ fontSize: 18, fontWeight: 800, color: C.ink }}>{game.home}</span>
            </TeamTap>
          </div>
        )}

        {/* The corner badge above already labels the verdict — only show the
            "why" reasons here, not the badge a second time. */}
        <VerdictReasons why={game.verdictWhy} />

        {(game.awayRecord || game.homeRecord) && (
          <div style={{ fontSize: 11.5, color: C.inkFaint, fontWeight: 600, marginBottom: 8 }}>
            {game.away} {game.awayRecord} · {game.home} {game.homeRecord}
          </div>
        )}

        {/* One-sentence description on every full card — real summary if
            we have a curated one, otherwise the verdict reasons already
            computed on the server. */}
        {(() => {
          const blurb = gameBlurb(game);
          if (!blurb) return null;
          return <p style={{ fontSize: 13, color: C.inkDim, lineHeight: 1.55, margin: "0 0 12px" }}>{blurb}</p>;
        })()}

        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <WatchOptions game={game} color={lc} />
          <MatchupBreakdown game={game} />
          <span style={{ marginLeft: "auto" }}><AlertBell on={alertOn} onClick={() => onAlert(game.id, game)} /></span>
        </div>
        {expanded && (
          <button onClick={e => { e.stopPropagation(); setExpanded(false); }} style={{
            background: "none", border: "none", color: C.inkFaint, cursor: "pointer",
            fontSize: 12, fontWeight: 700, fontFamily: "inherit", padding: "6px 0 0",
          }}>▴ Show less</button>
        )}
      </div>
    </div>
    </div>
  );
}

/* ─── CALENDAR ────────────────────────────────────────────── */

// One full day-detail game card (used directly for notable games and inside
// the expandable rows for everything else).
function CalGameCard({ e, aid, alerts, onAlert }) {
  const lc = LEAGUE_COLORS[e.league];
  const hasMatchup = e.away && e.home;
  return (
    <div style={{
      background: C.surface, border: `1px solid ${C.line}`,
      borderLeft: `4px solid ${e.verdict >= 5 ? C.red : lc}`,
      borderRadius: 10, padding: "15px 16px", marginBottom: 8,
    }}>
      {stageRank(e) > 0 && <div style={{ margin: "-15px -16px 12px", overflow: "hidden", borderRadius: "0 9px 0 0" }}><StageBanner game={e} /></div>}
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
        <LeaguePill league={e.league} small />
        <span style={{ fontSize: 11, color: C.inkDim, fontWeight: 600 }}>{e.time}</span>
        <span style={{ marginLeft: "auto" }}><VerdictChip level={e.verdict} /></span>
      </div>

      {hasMatchup ? (
        <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 6, flexWrap: "wrap" }}>
          <TeamLogo team={e.away} size={22} />
          <span style={{ fontSize: 16, fontWeight: 800, color: C.ink }}>{e.away}</span>
          <span style={{ color: C.inkFaint, fontSize: 12 }}>at</span>
          <TeamLogo team={e.home} size={22} />
          <span style={{ fontSize: 16, fontWeight: 800, color: C.ink }}>{e.home}</span>
        </div>
      ) : (
        <div style={{ fontSize: 17, fontWeight: 800, color: C.ink, marginBottom: 6 }}>{e.title}</div>
      )}

      {e.note && !(e.fromApi && e.note === e.tagline) && <p style={{ fontSize: 13, color: C.inkDim, lineHeight: 1.55, margin: "0 0 12px" }}>{e.note}</p>}

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <WatchOptions game={e} color={lc} />
        <span style={{ marginLeft: "auto" }}><AlertBell on={alerts.includes(aid)} onClick={() => onAlert(aid, e)} /></span>
      </div>
    </div>
  );
}

// Condensed calendar row that unfolds into the full day-detail card.
function ExpandableCalGame({ e, aid, alerts, onAlert, first }) {
  const [open, setOpen] = useState(false);
  const topBorder = first ? "none" : `1px solid ${C.lineSoft}`;
  if (open) {
    return (
      <div style={{ borderTop: topBorder, padding: "12px 12px 2px", background: C.bg }}>
        <CalGameCard e={e} aid={aid} alerts={alerts} onAlert={onAlert} />
        <button onClick={() => setOpen(false)} style={{
          background: "none", border: "none", color: C.inkFaint, cursor: "pointer",
          fontSize: 12, fontWeight: 700, fontFamily: "inherit", padding: "2px 4px 10px",
        }}>▴ Show less</button>
      </div>
    );
  }
  const label = e.away && e.home ? `${e.away} at ${e.home}` : e.title;
  return (
    <div onClick={() => setOpen(true)} style={{
      display: "flex", alignItems: "center", gap: 10, padding: "11px 14px",
      borderTop: topBorder, cursor: "pointer",
    }}>
      <span style={{ fontSize: 8, fontWeight: 800, color: "#fff", background: LEAGUE_COLORS[e.league], borderRadius: 3, padding: "2px 5px", flexShrink: 0, maxWidth: 90, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{leagueLabel(e.league)}</span>
      {e.away && <TeamLogo team={e.away} size={18} />}
      <span style={{ fontSize: 13, color: C.inkMid, fontWeight: 600, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {label}
      </span>
      {e.home && <TeamLogo team={e.home} size={18} />}
      <span style={{ fontSize: 11, color: C.inkFaint, flexShrink: 0 }}>{e.time}</span>
      <span style={{ fontSize: 13, color: C.inkFaint, flexShrink: 0 }}>›</span>
    </div>
  );
}

function CalendarTab({ alerts, onAlert }) {
  const [view, setView] = useState("month");
  const today = todayKey();
  const [cursorMonth, setCursorMonth] = useState(() => today.slice(0, 7)); // "YYYY-MM", for month navigation
  const [selected, setSelected] = useState(today);
  const [calFilters, setCalFilters] = useState({ sport: "ALL", team: "ALL", city: "ALL" });

  const [cy, cm] = cursorMonth.split("-").map(Number);
  const monthDays = (() => {
    const days = [];
    const lead = firstWeekdayOfMonth(cy, cm);
    for (let i = 0; i < lead; i++) days.push(null);
    const total = daysInMonth(cy, cm);
    for (let d = 1; d <= total; d++) days.push(`${cy}-${String(cm).padStart(2,"0")}-${String(d).padStart(2,"0")}`);
    return days;
  })();

  // Filter calendar events by sport, team, and (optionally) city
  const filterEvents = evs => evs.filter(e =>
    (calFilters.sport === "ALL" || e.league === calFilters.sport) &&
    (calFilters.team === "ALL" || e.home === calFilters.team || e.away === calFilters.team) &&
    (calFilters.city === "ALL" || teamCity(e.home) === calFilters.city || teamCity(e.away) === calFilters.city));

  // Live schedule merged over curated highlights
  const { liveEvents, status: liveStatus, counts } = useLiveSchedule();
  const eventsFor = k => mergeDayEvents(k, liveEvents);

  // Everything on the visible month — feeds the dropdowns' teams and counts.
  const monthGames = monthDays.flatMap(k => (k ? eventsFor(k) : []));

  const dayEvents = filterEvents(selected ? eventsFor(selected) : []);
  const selDayNum = selected ? dayNum(selected) : null;

  const topVerdict = k => {
    const evs = filterEvents(eventsFor(k));
    return evs.reduce((m, e) => Math.max(m, e.verdict), 0);
  };
  const dotColor = v => v >= 5 ? C.red : v === 4 ? "#E8590C" : v === 3 ? "#1D5BBF" : "#C2CAD2";

  return (
    <div>
      {liveStatus === "done" && (
        <div style={{
          display: "flex", alignItems: "center", gap: 6, marginBottom: 10,
          fontSize: 11, color: C.inkFaint, fontWeight: 600,
        }}>
          <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#21A35A", display: "inline-block", flexShrink: 0 }} />
          Live schedule connected
        </div>
      )}
      <FilterBar filters={calFilters} setFilters={setCalFilters} games={monthGames} />

      {/* view switch */}
      <div style={{ display: "flex", gap: 4, marginBottom: 18, background: C.lineSoft, borderRadius: 9, padding: 4 }}>
        {["week", "month"].map(v => (
          <button key={v} onClick={() => setView(v)} style={{
            flex: 1, padding: "9px 0", borderRadius: 6, border: "none", cursor: "pointer",
            background: view === v ? C.surface : "transparent",
            color: view === v ? C.ink : C.inkDim,
            fontSize: 13, fontWeight: 700, fontFamily: "inherit",
            boxShadow: view === v ? "0 1px 4px rgba(20,32,43,0.1)" : "none",
          }}>{v === "week" ? "This Week" : "This Month"}</button>
        ))}
      </div>

      {view === "month" && (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
            <button onClick={() => {
              const prevMonth = addDays(`${cursorMonth}-01`, -1).slice(0, 7);
              setCursorMonth(prevMonth);
            }} style={{
              background: C.surface, border: `1px solid ${C.line}`, borderRadius: 8,
              width: 30, height: 30, cursor: "pointer", fontSize: 14, color: C.inkMid, fontFamily: "inherit",
            }}>‹</button>
            <div style={{ display: "flex", alignItems: "baseline", gap: 8, flex: 1 }}>
              <span style={{ fontSize: 22, fontWeight: 900, color: C.ink, letterSpacing: "-0.01em" }}>{monthName(`${cursorMonth}-01`)}</span>
              <span style={{ fontSize: 15, color: C.inkFaint, fontWeight: 600 }}>{cy}</span>
            </div>
            <button onClick={() => {
              const nextMonth = addDays(`${cursorMonth}-01`, 32).slice(0, 7);
              setCursorMonth(nextMonth);
            }} style={{
              background: C.surface, border: `1px solid ${C.line}`, borderRadius: 8,
              width: 30, height: 30, cursor: "pointer", fontSize: 14, color: C.inkMid, fontFamily: "inherit",
            }}>›</button>
            {cursorMonth !== today.slice(0,7) && (
              <button onClick={() => { setCursorMonth(today.slice(0,7)); setSelected(today); }} style={{
                background: C.redSoft, border: `1px solid ${C.red}`, borderRadius: 8,
                padding: "6px 12px", cursor: "pointer", fontSize: 11, fontWeight: 700, color: C.red, fontFamily: "inherit",
              }}>Today</button>
            )}
          </div>

          {/* quick-jump: this month + the next two */}
          <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
            {[0, 1, 2].map(off => {
              const [ty, tm] = today.slice(0, 7).split("-").map(Number);
              const d = new Date(ty, tm - 1 + off, 1);
              const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
              const active = cursorMonth === key;
              return (
                <button key={key} onClick={() => setCursorMonth(key)} style={{
                  flex: 1, padding: "7px 0", borderRadius: 8, cursor: "pointer",
                  background: active ? C.ink : C.surface, color: active ? "#fff" : C.inkDim,
                  fontSize: 12, fontWeight: 700, fontFamily: "inherit",
                  border: `1px solid ${active ? C.ink : C.line}`,
                }}>{d.toLocaleString("en-US", { month: "short" })}</button>
              );
            })}
          </div>

          {/* weekday header */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 4, marginBottom: 6 }}>
            {["S","M","T","W","T","F","S"].map((d, i) => (
              <div key={i} style={{ textAlign: "center", fontSize: 10, fontWeight: 800, color: C.inkFaint, letterSpacing: "0.06em" }}>{d}</div>
            ))}
          </div>

          {/* month grid */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 4, marginBottom: 22 }}>
            {monthDays.map((k, i) => {
              if (k === null) return <div key={i} />;
              const d = dayNum(k);
              const dayEvs = filterEvents(eventsFor(k)); // dots respect the active filters
              const hasEvents = dayEvs.length > 0;
              const dayLeagues = [...new Set(dayEvs.map(e => e.league))];
              const isSelected = selected === k;
              const isToday = k === today;
              return (
                <button key={i} onClick={() => setSelected(k)} disabled={!hasEvents} style={{
                  aspectRatio: "1", border: `1px solid ${isSelected ? C.ink : isToday ? C.red : C.line}`,
                  borderWidth: isSelected ? 2 : 1,
                  borderRadius: 9, cursor: hasEvents ? "pointer" : "default",
                  background: isSelected ? C.ink : C.surface,
                  display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2,
                  padding: 0, fontFamily: "inherit",
                  opacity: hasEvents || isToday ? 1 : 0.55,
                }}>
                  <span style={{
                    fontSize: 14, fontWeight: isToday || isSelected ? 800 : 600,
                    color: isSelected ? "#fff" : isToday ? C.red : C.ink,
                  }}>{d}</span>
                  {hasEvents && (
                    <span style={{ fontSize: 9, lineHeight: 1, letterSpacing: "-1px" }}>
                      {dayLeagues.slice(0, 3).map(lg => SPORT_EMOJI[lg]).join("")}
                    </span>
                  )}
                  {hasEvents && (
                    <div style={{ display: "flex", gap: 2 }}>
                      {dayEvs.slice(0, 3).map((e, j) => (
                        <span key={j} style={{
                          width: 5, height: 5, borderRadius: "50%",
                          background: isSelected ? "#fff" : dotColor(e.verdict),
                        }} />
                      ))}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </>
      )}

      {view === "week" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 5, marginBottom: 22 }}>
          {Array.from({ length: 7 }, (_, i) => addDays(today, i - 3)).map(k => {
            const evs = filterEvents(eventsFor(k));
            const isToday = k === today;
            const isSelected = selected === k;
            return (
              <button key={k} onClick={() => setSelected(k)} style={{
                border: `1px solid ${isSelected ? C.ink : isToday ? C.red : C.line}`,
                borderWidth: isSelected ? 2 : 1,
                borderRadius: 10, cursor: "pointer", padding: "10px 4px",
                background: isSelected ? C.ink : C.surface, fontFamily: "inherit",
                display: "flex", flexDirection: "column", alignItems: "center", gap: 6,
              }}>
                <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: "0.05em", color: isSelected ? "rgba(255,255,255,0.7)" : C.inkFaint }}>{weekdayShort(k)}</span>
                <span style={{ fontSize: 15, fontWeight: 800, color: isSelected ? "#fff" : isToday ? C.red : C.ink }}>{dayNum(k)}</span>
                <div style={{ display: "flex", gap: 2, minHeight: 6 }}>
                  {evs.slice(0,3).map((e,j) => (
                    <span key={j} style={{ width: 5, height: 5, borderRadius: "50%", background: isSelected ? "#fff" : dotColor(e.verdict) }} />
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* selected day detail */}
      <div>
        <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.12em", color: C.inkFaint, marginBottom: 12 }}>
          {selected === today ? "● TODAY" : "GAMES"} · {monthName(selected).toUpperCase()} {selDayNum}
        </div>
        {(() => {
          const isNotable = e => e.verdict >= 4 || (!e.fromApi && e.verdict >= 3);
          const notable = dayEvents.filter(isNotable);
          const others = dayEvents.filter(e => !isNotable(e));
          const extraRows = filterEvents(DAY_OTHER_GAMES[selected] || []);
          const aidFor = e => selected + "-" + e.league + "-" + (e.home || e.title || "");

          if (dayEvents.length === 0 && extraRows.length === 0) {
            return (
              <div style={{ background: C.surface, border: `1px solid ${C.line}`, borderRadius: 10, padding: 24, textAlign: "center", color: C.inkDim, fontSize: 14 }}>
                No games scheduled this day. Tap a highlighted date to see what's on.
              </div>
            );
          }

          return (
            <>
              {notable.map((e, i) => (
                <CalGameCard key={"n" + i} e={e} aid={aidFor(e)} alerts={alerts} onAlert={onAlert} />
              ))}

              {(others.length > 0 || extraRows.length > 0) && (
                <div style={{ marginTop: notable.length ? 16 : 0 }}>
                  <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: C.inkFaint, marginBottom: 8 }}>
                    EVERY OTHER GAME · {monthName(selected).toUpperCase()} {selDayNum}
                  </div>
                  <div style={{ fontSize: 12, color: C.inkFaint, marginBottom: 10 }}>
                    Tap any game to see details and where to watch.
                  </div>
                  <div style={{ background: C.surface, border: `1px solid ${C.line}`, borderRadius: 10, overflow: "hidden" }}>
                    {others.map((e, i) => (
                      <ExpandableCalGame key={"o" + i} e={e} aid={aidFor(e)} alerts={alerts} onAlert={onAlert} first={i === 0} />
                    ))}
                    {extraRows.map((g, i) => (
                      <div key={"x" + i} style={{
                        display: "flex", alignItems: "center", gap: 9, padding: "10px 14px",
                        borderTop: (others.length === 0 && i === 0) ? "none" : `1px solid ${C.lineSoft}`,
                      }}>
                        <span style={{ fontSize: 8, fontWeight: 800, color: "#fff", background: LEAGUE_COLORS[g.league], borderRadius: 3, padding: "2px 5px", flexShrink: 0 }}>{g.league}</span>
                        <TeamLogo team={g.away} size={18} />
                        <span style={{ fontSize: 12, color: C.inkMid, fontWeight: 600, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {g.away} at {g.home}
                        </span>
                        <span style={{ fontSize: 11, color: C.inkFaint, flexShrink: 0 }}>{g.time}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          );
        })()}
      </div>

      <RatingKey />
    </div>
  );
}

/* ─── ALERTS ──────────────────────────────────────────────── */

/* ─── SAVE TO HOME SCREEN ─────────────────────────────────── */

/* ─── UPDATE CHECKER ──────────────────────────────────────── */
// Registers a no-op service worker (needed for some browsers' update
// lifecycle) and polls /version.json periodically. If the deployed
// version differs from the one loaded at app start, shows a banner
// prompting the user to refresh.

const CURRENT_VERSION_KEY = "kyg-app-version";

function registerServiceWorker() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("/sw.js").catch(() => {
    // Fails silently — update banner still works via polling even without SW
  });
}

function useUpdateChecker(intervalMs = 5 * 60 * 1000) {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const initialVersion = useRef(null);

  useEffect(() => {
    registerServiceWorker();

    let cancelled = false;

    const checkVersion = async () => {
      try {
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;

        if (initialVersion.current === null) {
          initialVersion.current = data.version;
          return;
        }
        if (data.version !== initialVersion.current) {
          setUpdateAvailable(true);
        }
      } catch {
        // Network hiccup — ignore, try again next interval
      }
    };

    checkVersion();
    const id = setInterval(checkVersion, intervalMs);

    // Also check whenever the tab becomes visible again —
    // catches the common case of someone reopening the home-screen app
    const onVisible = () => { if (!document.hidden) checkVersion(); };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [intervalMs]);

  return updateAvailable;
}

function UpdateBanner({ visible, onRefresh, onDismiss }) {
  if (!visible) return null;
  return (
    <div style={{
      position: "fixed", top: 0, left: 0, right: 0, zIndex: 500,
      background: "#15202B", color: "#fff",
      padding: "11px 18px", display: "flex", alignItems: "center", gap: 12,
      boxShadow: "0 2px 12px rgba(0,0,0,0.25)",
    }}>
      <span style={{ fontSize: 16, flexShrink: 0 }}>✦</span>
      <div style={{ flex: 1, fontSize: 13, fontWeight: 600, lineHeight: 1.4 }}>
        A new version of Know Your Game is ready.
      </div>
      <button onClick={onRefresh} style={{
        background: C.red, color: "#fff", border: "none", borderRadius: 7,
        padding: "8px 16px", fontSize: 12.5, fontWeight: 800, cursor: "pointer",
        fontFamily: "inherit", flexShrink: 0, whiteSpace: "nowrap",
      }}>Refresh now</button>
      <button onClick={onDismiss} style={{
        background: "none", border: "none", color: "rgba(255,255,255,0.5)",
        fontSize: 18, cursor: "pointer", padding: "0 2px", flexShrink: 0, lineHeight: 1,
      }}>×</button>
    </div>
  );
}

function detectPlatform() {
  if (typeof navigator === "undefined") return "other";
  const ua = navigator.userAgent || "";
  const isIOS = /iPhone|iPad|iPod/.test(ua);
  const isChrome = /CriOS|Chrome/.test(ua);
  const isSafari = /Safari/.test(ua) && !isChrome;
  const isAndroid = /Android/.test(ua);
  if (isIOS && isChrome) return "ios-chrome";
  if (isIOS && isSafari) return "ios-safari";
  if (isIOS) return "ios-other";
  if (isAndroid) return "android";
  return "other";
}

const INSTALL_STEPS = {
  "ios-safari": [
    "Tap the Share icon (square with an upward arrow) in the toolbar",
    "Scroll down and tap Add to Home Screen",
    "Tap Add in the top-right corner",
  ],
  "ios-chrome": [
    "Tap the Share icon to the right of the address bar",
    "Scroll down and select Add to Home Screen",
    "Tap Add in the top-right corner",
  ],
  "ios-other": [
    "Open this site in Safari or Chrome for the best results",
    "Tap the Share icon in the toolbar",
    "Select Add to Home Screen",
  ],
  "android": [
    "Tap the ⋮ menu in the top-right corner",
    "Tap Add to Home Screen or Install app",
    "Confirm by tapping Add or Install",
  ],
  "other": [
    "Open this site on your phone in Safari or Chrome",
    "Use the Share or Menu button in your browser",
    "Look for Add to Home Screen or Install app",
  ],
};

function InstallPrompt({ compact }) {
  const [platform] = useState(detectPlatform);
  const [open, setOpen] = useState(false);
  const steps = INSTALL_STEPS[platform];

  if (compact) {
    return (
      <div style={{
        background: C.surface, border: `1px solid ${C.line}`, borderRadius: 12,
        padding: "16px 18px", marginTop: 24,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{
            width: 40, height: 40, borderRadius: 10, background: C.red, flexShrink: 0,
            display: "flex", alignItems: "center", justifyContent: "center",
            color: "#fff", fontWeight: 900, fontSize: 17,
          }}>K</div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: C.ink }}>Get this on your home screen</div>
            <div style={{ fontSize: 11, color: C.inkFaint }}>Opens full-screen like a real app — no App Store needed</div>
          </div>
          <button onClick={() => setOpen(!open)} style={{
            background: C.redSoft, color: C.red, border: "none", borderRadius: 7,
            padding: "8px 14px", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
            flexShrink: 0,
          }}>{open ? "Hide" : "Show me"}</button>
        </div>
        {open && (
          <ol style={{ margin: "14px 0 0", paddingLeft: 20 }}>
            {steps.map((s, i) => (
              <li key={i} style={{ fontSize: 13, color: C.inkMid, lineHeight: 1.7, marginBottom: 4 }}>{s}</li>
            ))}
          </ol>
        )}
      </div>
    );
  }

  // Full version for the Alerts tab
  return (
    <div style={{
      background: "linear-gradient(135deg, #15202B 0%, #243240 100%)",
      borderRadius: 14, padding: "20px 20px 22px", marginBottom: 22, color: "#fff",
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <div style={{
          width: 44, height: 44, borderRadius: 11, background: C.red, flexShrink: 0,
          display: "flex", alignItems: "center", justifyContent: "center",
          color: "#fff", fontWeight: 900, fontSize: 19,
        }}>K</div>
        <div>
          <div style={{ fontSize: 16, fontWeight: 900 }}>Save to your home screen</div>
          <div style={{ fontSize: 12, color: "rgba(255,255,255,0.6)" }}>Get one-tap access, full-screen, like a real app</div>
        </div>
      </div>
      <ol style={{ margin: "0 0 4px", paddingLeft: 20 }}>
        {steps.map((s, i) => (
          <li key={i} style={{ fontSize: 13.5, color: "rgba(255,255,255,0.85)", lineHeight: 1.8, marginBottom: 2 }}>{s}</li>
        ))}
      </ol>
      <div style={{ fontSize: 11, color: "rgba(255,255,255,0.45)", marginTop: 10 }}>
        Detected: {platform.startsWith("ios") ? "iPhone/iPad" : platform === "android" ? "Android" : "your device"} — steps shown are for your browser.
      </div>
    </div>
  );
}

/* ─── PUSH NOTIFICATIONS ──────────────────────────────────── */

// Public VAPID key — safe to ship to the browser. Private key lives in Vercel.
const VAPID_PUBLIC_KEY = "BDs--PHiB772_AHohQu542PTaBMWzkeAKBpn39D8W0IZ8rDGzyetLYLzCPeSy7TwPWsdh2rSKPociaZvXLlr0Pk";

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}

function pushSupported() {
  return typeof window !== "undefined" &&
    "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

async function getPushSubscription() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

// Save a subscription + the user's current prefs/follows to the server, so the
// daily job can personalize. Used on first subscribe and to re-sync on changes.
async function savePushSubscription(sub, prefs, stars) {
  const json = sub.toJSON();
  const res = await fetch("/api/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      endpoint: json.endpoint,
      p256dh: json.keys.p256dh,
      auth: json.keys.auth,
      prefs: prefs || null,
      stars: stars || null,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error("save-failed: " + res.status + " " + text);
  }
  return json.endpoint;
}

async function subscribeToPush(prefs, stars) {
  if (!pushSupported()) throw new Error("unsupported");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("denied");
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
  }
  await savePushSubscription(sub, prefs, stars);
  return true;
}

// Fire the personalized notification to this device on demand (test button).
async function sendTestPush(prefs, stars, kind = "daily") {
  const sub = await getPushSubscription();
  if (!sub) throw new Error("not-subscribed");
  await savePushSubscription(sub, prefs, stars); // sync latest prefs first
  const res = await fetch("/api/test-push", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint: sub.toJSON().endpoint, kind }),
  });
  if (!res.ok) throw new Error(await res.text().catch(() => "test failed"));
  return res.json();
}

// The fields the server needs to time a belled game's alert. Calendar ids
// start with the date ("2026-12-20-WVB-…"), which covers curated entries
// that don't carry a dateKey of their own.
function alertInfo(g, id) {
  const dateKey = g.dateKey || g.d || (/^\d{4}-\d{2}-\d{2}/.exec(id || "") || [])[0] || "";
  return {
    league: g.league, home: g.home || "", away: g.away || "", title: g.title || "",
    dateKey, time: g.time || "", channel: g.channel || "",
    stage: g.stage || "", stageTier: g.stageTier || "",
  };
}

// Today-tab banner until notifications are on.
function AlertsNudge({ onGo }) {
  return (
    <button onClick={onGo} style={{
      display: "flex", alignItems: "center", gap: 12, width: "100%", textAlign: "left",
      background: C.surface, border: `1px solid ${C.line}`, borderRadius: 12,
      padding: "12px 14px", marginBottom: 14, cursor: "pointer", fontFamily: "inherit",
    }}>
      <span style={{ fontSize: 22 }}>🔔</span>
      <span style={{ flex: 1 }}>
        <span style={{ display: "block", fontSize: 13.5, fontWeight: 800, color: C.ink }}>Never miss a big game</span>
        <span style={{ display: "block", fontSize: 12, color: C.inkDim, lineHeight: 1.45 }}>Get a push before championships, playoff games and any game you tap the bell on.</span>
      </span>
      <span style={{ fontSize: 12, fontWeight: 800, color: C.red, whiteSpace: "nowrap" }}>Turn on ›</span>
    </button>
  );
}

function PushCard({ prefs, stars, onPushChange }) {
  const [state, setState] = useState("loading"); // loading|on|off|working|denied|unsupported|error
  const [errMsg, setErrMsg] = useState("");
  const [testState, setTestState] = useState("idle"); // idle|sending|sent|error

  useEffect(() => {
    if (!pushSupported()) { setState("unsupported"); return; }
    if (Notification.permission === "denied") { setState("denied"); return; }
    getPushSubscription()
      .then(sub => setState(sub ? "on" : "off"))
      .catch(() => setState("off"));
  }, []);

  // The App keeps the server's copy of prefs current; just tell it we're on.
  useEffect(() => { if (state === "on" && onPushChange) onPushChange(true); }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  const enable = async () => {
    setState("working");
    try {
      await subscribeToPush(prefs, stars);
      setState("on");
    } catch (e) {
      setErrMsg(e && e.message ? e.message : String(e));
      setState(e.message === "denied" ? "denied" : "error");
    }
  };

  const test = async kind => {
    setTestState("sending");
    try {
      await sendTestPush(prefs, stars, kind);
      setTestState("sent");
      setTimeout(() => setTestState("idle"), 4000);
    } catch (e) {
      setTestState("error");
    }
  };

  return (
    <div style={{ background: C.surface, border: `1px solid ${C.line}`, borderRadius: 12, padding: "16px 18px", marginBottom: 22 }}>
      <div style={{ fontSize: 14, fontWeight: 800, color: C.ink, marginBottom: 6 }}>📲 Push notifications</div>
      {state === "loading" && (
        <div style={{ fontSize: 12.5, color: C.inkDim }}>Checking…</div>
      )}
      {state === "on" && (
        <>
          <div style={{ fontSize: 12.5, color: C.inkMid, lineHeight: 1.55, marginBottom: 12 }}>
            ✓ You're all set. Choose what you hear about below. Tap any alert to jump straight to that game.
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            {[["soon", "⏰ Test starting-soon"], ["big", "🏆 Test playoff alert"], ["daily", "🔔 Test daily alert"]].map(([k, lbl]) => (
              <button key={k} onClick={() => test(k)} disabled={testState === "sending"} style={{
                background: C.surface, color: C.red, border: `1px solid ${C.red}`,
                borderRadius: 8, padding: "8px 14px", fontSize: 12.5, fontWeight: 700,
                cursor: testState === "sending" ? "default" : "pointer", fontFamily: "inherit",
              }}>{testState === "sending" ? "Sending…" : lbl}</button>
            ))}
            {testState === "sent" && <span style={{ fontSize: 12, color: "#1F7A4D", fontWeight: 700 }}>Sent! Check your notifications.</span>}
            {testState === "error" && <span style={{ fontSize: 12, color: C.red, fontWeight: 700 }}>Couldn't send — try again.</span>}
          </div>
        </>
      )}
      {(state === "off" || state === "error" || state === "working") && (
        <>
          <div style={{ fontSize: 12.5, color: C.inkMid, lineHeight: 1.55, marginBottom: 12 }}>
            Get a push before championships, playoff games, and any game you tap the 🔔 on.
          </div>
          <button onClick={enable} disabled={state === "working"} style={{
            background: state === "working" ? C.line : C.red, color: "#fff", border: "none",
            borderRadius: 9, padding: "11px 18px", fontSize: 13, fontWeight: 800,
            cursor: state === "working" ? "default" : "pointer", fontFamily: "inherit",
          }}>{state === "working" ? "Turning on…" : "Turn on notifications"}</button>
          {state === "error" && (
            <div style={{ fontSize: 12, color: C.red, marginTop: 10, wordBreak: "break-word" }}>
              Error: {errMsg || "unknown"}
            </div>
          )}
        </>
      )}
      {state === "denied" && (
        <div style={{ fontSize: 12.5, color: C.inkMid, lineHeight: 1.55 }}>
          Notifications are blocked for this site. Turn them back on in your browser or phone settings, then refresh.
        </div>
      )}
      {state === "unsupported" && (
        <div style={{ fontSize: 12.5, color: C.inkMid, lineHeight: 1.55 }}>
          On iPhone, add this app to your home screen first (steps above), then open it from there to enable notifications.
        </div>
      )}
    </div>
  );
}

// Leagues the playoff/finals alerts can cover (matches BIG_LEAGUES in api/_push.js).
const BIG_ALERT_LEAGUES = ["NFL", "NBA", "WNBA", "MLB", "NHL", "CFB", "WCBB", "WVB", "MLS"];

function AlertsTab({ prefs, pushPrefs, onPrefChange, gameAlerts, calAlerts, stars, alertGames, onRemoveAlert, onPushChange }) {
  // Empty/missing list = every league.
  const bigLeagues = Array.isArray(prefs.bigLeagues) && prefs.bigLeagues.length ? prefs.bigLeagues : BIG_ALERT_LEAGUES;
  const toggleBigLeague = lg => {
    const next = bigLeagues.includes(lg) ? bigLeagues.filter(x => x !== lg) : [...bigLeagues, lg];
    onPrefChange("bigLeagues", next.length === BIG_ALERT_LEAGUES.length ? [] : next);
  };
  const playoffOn = prefs.titleSoon !== false || prefs.mustWatch !== false || prefs.weeklyBig !== false;
  const today = todayKey();
  // Upcoming belled games, soonest first. Older ones drop off on their own.
  const mine = [...new Set([...gameAlerts, ...calAlerts])]
    .map(id => ({ id, g: alertGames[id] }))
    .filter(x => x.g && x.g.dateKey >= today)
    .sort((a, b) => (a.g.dateKey + timeSortKey(a.g.time)).localeCompare(b.g.dateKey + timeSortKey(b.g.time)));
  const row = r => (
    <div key={r.key} style={{ display: "flex", alignItems: "center", gap: 14, padding: "15px 16px" }}>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: C.ink, marginBottom: 3 }}>{r.label}</div>
        <div style={{ fontSize: 12, color: C.inkDim, lineHeight: 1.45 }}>{r.desc}</div>
      </div>
      <Toggle on={prefs[r.key] !== false} onChange={v => onPrefChange(r.key, v)} />
    </div>
  );
  const divider = <div style={{ height: 1, background: C.lineSoft }} />;
  const card = { background: C.surface, border: `1px solid ${C.line}`, borderRadius: 12, marginBottom: 22, overflow: "hidden" };
  const heading = t => <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.12em", color: C.inkFaint, marginBottom: 12 }}>{t}</div>;
  return (
    <div>
      <InstallPrompt />
      <PushCard prefs={pushPrefs} stars={stars} onPushChange={onPushChange} />

      {heading("🏆 PLAYOFF & CHAMPIONSHIP ALERTS")}
      <div style={card}>
        {row({ key: "titleSoon", label: "Championship games: 30 min before", desc: "A push half an hour before every title game, like a national championship, the Finals or the Super Bowl. No bell tap needed." })}
        {divider}
        {row({ key: "mustWatch", label: "Playoff game days", desc: "At 10am CT on any day with playoff or finals games: what's at stake, when, and where to watch." })}
        {divider}
        {row({ key: "weeklyBig", label: "This week's big games", desc: "Every Monday: the week's playoff and title games in one notification." })}
        {divider}
        <div style={{ padding: "14px 16px", opacity: playoffOn ? 1 : 0.45 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: C.inkMid, marginBottom: 10 }}>Sports to cover</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {BIG_ALERT_LEAGUES.map(lg => {
              const on = bigLeagues.includes(lg);
              const lc = LEAGUE_COLORS[lg] || C.ink;
              return (
                <button key={lg} disabled={!playoffOn} onClick={() => toggleBigLeague(lg)} style={{
                  padding: "6px 12px", borderRadius: 16, cursor: playoffOn ? "pointer" : "default", fontFamily: "inherit",
                  fontSize: 12, fontWeight: 700, background: on ? lc : C.surface, color: on ? "#fff" : C.inkDim,
                  border: `1px solid ${on ? lc : C.line}`,
                }}>{on ? "✓ " : ""}{SPORT_EMOJI[lg]} {leagueLabel(lg)}</button>
              );
            })}
          </div>
          <div style={{ fontSize: 11.5, color: C.inkFaint, lineHeight: 1.5, marginTop: 12 }}>
            Example: <span style={{ color: C.inkMid, fontWeight: 600 }}>🏆 NCAA Volleyball · National Championship starts in 30 min</span>: "Louisville at Pittsburgh · 2:30 PM CT on ABC"
          </div>
        </div>
      </div>

      {heading(`🔔 YOUR GAME ALERTS${mine.length ? ` · ${mine.length}` : ""}`)}
      <div style={card}>
        {mine.length ? mine.map(({ id, g }, i) => (
          <div key={id}>
            {i > 0 && divider}
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 16px" }}>
              <span style={{ fontSize: 16 }}>{g.stageTier === "title" ? "🏆" : (SPORT_EMOJI[g.league] || "📣")}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: C.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {g.away && g.home ? `${g.away} at ${g.home}` : g.title}
                </div>
                <div style={{ fontSize: 11.5, color: C.inkDim }}>
                  {dayLabel(g.dateKey)}{g.time ? ` · ${g.time}` : ""}{g.channel ? ` · ${g.channel}` : ""}{g.stage ? ` · ${g.stage}` : ""}
                </div>
              </div>
              <button onClick={() => onRemoveAlert(id)} aria-label="Remove alert" style={{
                background: "none", border: `1px solid ${C.line}`, borderRadius: 14, width: 28, height: 28,
                color: C.inkDim, cursor: "pointer", fontSize: 13, flexShrink: 0, fontFamily: "inherit",
              }}>✕</button>
            </div>
          </div>
        )) : (
          <div style={{ padding: "16px", fontSize: 12.5, color: C.inkDim, lineHeight: 1.55 }}>
            Tap the 🔔 on any game card and we'll send a push 30 minutes before it starts.
          </div>
        )}
        {divider}
        {row({ key: "morning", label: "Morning-of reminder", desc: "Each morning, a list of the games you've belled for that day." })}
      </div>
    </div>
  );
}

// "2:30 PM CT" → "1430" so belled games sort by start time.
function timeSortKey(t) {
  const m = /(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(t || "");
  if (!m) return "9999";
  const h = (+m[1] % 12) + (/pm/i.test(m[3]) ? 12 : 0);
  return String(h).padStart(2, "0") + m[2];
}

/* ─── FEED ────────────────────────────────────────────────── */

function FeedTab({ stars, alerts, onAlert, onGoEdit }) {
  const feed = GAMES.filter(g =>
    (stars.leagues||[]).includes(g.league) ||
    (stars.teams||[]).some(t => t.league === g.league && (g.home === t.name || g.away === t.name))
  ).sort((a,b) => b.verdict - a.verdict);

  if (!stars.leagues?.length && !stars.teams?.length) return (
    <div style={{ textAlign: "center", padding: "56px 0" }}>
      <div style={{ fontSize: 40, marginBottom: 16 }}>🏟️</div>
      <div style={{ fontSize: 18, fontWeight: 800, color: C.ink, marginBottom: 8 }}>Your feed is empty</div>
      <div style={{ fontSize: 14, color: C.inkDim, marginBottom: 22, lineHeight: 1.5 }}>Follow a league or team to build your feed.</div>
      <button onClick={onGoEdit} style={{
        background: C.red, color: "#fff", border: "none", borderRadius: 8,
        padding: "12px 28px", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
      }}>Set up my feed</button>
    </div>
  );

  return (
    <>
      <div style={{ fontSize: 12, color: C.inkDim, marginBottom: 14 }}>
        {feed.length} game{feed.length !== 1 ? "s" : ""} from your followed leagues & teams, ranked by importance.
      </div>
      {feed.length ? feed.map(g => <GameCard key={g.id} game={g} alertOn={alerts.includes(g.id)} onAlert={onAlert} />) : (
        <div style={{ background: C.surface, border: `1px solid ${C.line}`, borderRadius: 10, padding: 24, textAlign: "center", color: C.inkDim, fontSize: 14 }}>
          No games for your teams in the next few days.
        </div>
      )}
    </>
  );
}

/* ─── EDIT ────────────────────────────────────────────────── */

function EditTab({ stars, onToggleLeague, onToggleTeam }) {
  const leagues = sortLeaguesByPriority(ALL_LEAGUES);
  const [open, setOpen] = useState(leagues[0]);
  // Leagues without a built-in team list (EPL, college, World Cup…) load theirs
  // from the same feed the Players tab uses, the first time they're opened.
  const [apiTeams, setApiTeams] = useState({});
  useEffect(() => {
    if (!open || STAR_TEAMS[open] || apiTeams[open] || open === "USO") return;
    let cancelled = false;
    fetch(`/api/players?league=${encodeURIComponent(open)}`)
      .then(r => r.json())
      .then(j => {
        if (cancelled || !Array.isArray(j.teams)) return;
        registerLogos(j.teams.map(t => [t.name, t.logo]));
        setApiTeams(m => ({ ...m, [open]: j.teams.map(t => t.name).sort() }));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [open, apiTeams]);
  return (
    <div>
      <p style={{ fontSize: 13, color: C.inkDim, lineHeight: 1.6, marginBottom: 18 }}>
        Follow leagues or specific teams. Your feed and alerts are built from these choices.
      </p>
      {leagues.map(id => {
        const lc = LEAGUE_COLORS[id];
        const teamList = STAR_TEAMS[id] || apiTeams[id] || [];
        const allStarred = stars.leagues?.includes(id);
        const isOpen = open === id;
        const teamCount = (stars.teams||[]).filter(t => t.league === id).length;
        return (
          <div key={id} style={{
            background: C.surface, borderRadius: 11, marginBottom: 8, overflow: "hidden",
            border: `1px solid ${allStarred ? lc : C.line}`,
          }}>
            <div onClick={() => setOpen(isOpen ? null : id)} style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 16px", cursor: "pointer" }}>
              <LeaguePill league={id} />
              <span style={{ fontSize: 13, color: C.inkDim, flex: 1 }}>
                {teamCount > 0 && <span style={{ color: lc, fontWeight: 700 }}>{teamCount} followed · </span>}
                {LEAGUE_SPORT[id]}
              </span>
              <button onClick={e => { e.stopPropagation(); onToggleLeague(id); }} style={{
                background: allStarred ? lc : C.surface, color: allStarred ? "#fff" : C.inkDim,
                border: `1px solid ${allStarred ? lc : C.line}`, borderRadius: 6,
                padding: "6px 14px", cursor: "pointer", fontSize: 11, fontWeight: 800, fontFamily: "inherit", letterSpacing: "0.03em",
              }}>{allStarred ? "★ Following" : "Follow all"}</button>
              <span style={{ color: C.inkFaint, transform: isOpen ? "rotate(180deg)" : "none", transition: "transform 0.2s", fontSize: 13 }}>▾</span>
            </div>
            {isOpen && (
              <div style={{ padding: "0 16px 16px", borderTop: `1px solid ${C.lineSoft}`, paddingTop: 12, display: "flex", flexWrap: "wrap", gap: 7 }}>
                {id === "USO" && <span style={{ fontSize: 12.5, color: C.inkDim }}>Tennis is players, not teams — follow the US Open as a whole with "Follow all".</span>}
                {id !== "USO" && !teamList.length && <span style={{ fontSize: 12.5, color: C.inkFaint }}>Loading teams…</span>}
                {(id === "CFB" || id === "WVB" || id === "WCBB") && teamList.length > 0 && <div style={{ flexBasis: "100%", fontSize: 11.5, color: C.inkFaint }}>This week's Top 25:</div>}
                {teamList.map(team => {
                  const following = (stars.teams||[]).some(t => t.name === team && t.league === id);
                  return (
                    <button key={team} onClick={() => onToggleTeam(id, { name: team })} style={{
                      padding: "7px 14px", borderRadius: 18, cursor: "pointer",
                      background: following ? lc : C.surface,
                      border: `1px solid ${following ? lc : C.line}`,
                      color: following ? "#fff" : C.inkMid,
                      fontSize: 12, fontWeight: 600, fontFamily: "inherit",
                    }}>{following ? "★ " : ""}{team}</button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ─── LOGIN MODAL ─────────────────────────────────────────── */

function LoginModal({ onClose, onLogin }) {
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const input = {
    width: "100%", padding: "12px 14px", background: C.bg, border: `1px solid ${C.line}`,
    borderRadius: 8, color: C.ink, fontSize: 14, fontFamily: "inherit", outline: "none", marginBottom: 10,
  };
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(20,32,43,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200, padding: 20 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: C.surface, borderRadius: 14, padding: "28px", width: "100%", maxWidth: 400, boxShadow: "0 20px 60px rgba(20,32,43,0.3)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
          <div style={{ fontSize: 20, fontWeight: 900, color: C.ink }}>{mode === "login" ? "Sign in" : "Create account"}</div>
          <button onClick={onClose} style={{ background: "none", border: "none", color: C.inkFaint, fontSize: 22, cursor: "pointer" }}>×</button>
        </div>
        <p style={{ fontSize: 13, color: C.inkDim, marginBottom: 20, lineHeight: 1.5 }}>Save your feed and alerts across devices. Free, no spam.</p>
        {mode === "signup" && <input value={name} onChange={e => setName(e.target.value)} placeholder="Your name" style={input} />}
        <input value={email} onChange={e => setEmail(e.target.value)} placeholder="Email address" type="email" style={input} />
        <input placeholder="Password" type="password" style={{ ...input, marginBottom: 18 }} />
        <button onClick={() => { if (email) { onLogin({ email, name: name || email.split("@")[0] }); onClose(); } }} style={{
          width: "100%", padding: "13px", background: C.red, color: "#fff", border: "none",
          borderRadius: 8, fontSize: 15, fontWeight: 800, cursor: "pointer", fontFamily: "inherit", marginBottom: 14,
        }}>{mode === "login" ? "Sign in" : "Create account"}</button>
        <div style={{ textAlign: "center", fontSize: 13, color: C.inkDim }}>
          {mode === "login"
            ? <>No account? <span onClick={() => setMode("signup")} style={{ color: C.red, cursor: "pointer", fontWeight: 700 }}>Sign up</span></>
            : <>Have one? <span onClick={() => setMode("login")} style={{ color: C.red, cursor: "pointer", fontWeight: 700 }}>Sign in</span></>}
        </div>
      </div>
    </div>
  );
}

/* ─── AI WEEK RUNDOWN ─────────────────────────────────────── */

function WeekRundown({ liveEvents, stars }) {
  const [state, setState] = useState("idle"); // idle | loading | done | error
  const [text, setText] = useState("");
  const [wcCache, setWcCache] = useState([]);

  // Auto-refreshed World Cup slate (cached in Supabase; live feed is paywalled).
  useEffect(() => {
    let cancelled = false;
    fetch("/api/worldcup")
      .then(r => r.json())
      .then(j => { if (!cancelled) setWcCache(Array.isArray(j.data) ? j.data : []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // The next 7 days' notable games — used both for the prompt and the bullet list
  const today = todayKey();
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const curated = days.flatMap(d => (CAL_EVENTS[d] || []).map(e => ({ d, ...e })));
  // Milestone events (playoffs starting, championship rounds) belong here too,
  // even when the actual matchup isn't set yet — a title-only entry (no
  // home/away) renders as "TBD" rather than getting dropped. These matter to
  // a casual fan regardless of which two teams end up in it.
  const curatedMilestones = days.flatMap(d => BIG_EVENTS
    .filter(e => e.dateKey === d)
    .map(e => ({ d, league: e.league, title: e.title, time: "", verdict: 5, channel: e.tv || "", note: e.note || e.span || "" })));
  const curatedWcKeys = new Set(
    curated.filter(e => e.league === "WC").map(e => `${e.d}:${e.home}:${e.away}`)
  );
  const wcExtras = wcCache
    .filter(g => days.includes(g.date) && !curatedWcKeys.has(`${g.date}:${g.home}:${g.away}`))
    .map(g => ({
      d: g.date, league: "WC", home: g.home, away: g.away,
      time: g.time || "", verdict: g.verdict || 3, channel: g.channel || "Fox", note: g.note || "",
    }));

  // Live games for the week across EVERY sport currently in season — not just
  // WNBA. The old WNBA-only filter meant this went blank (and felt "broken")
  // whenever WNBA had a quiet week even while other sports (US Open, NFL,
  // CFB, FIBA…) were in full swing.
  const liveWeek = days.flatMap(d => (liveEvents && liveEvents[d] ? liveEvents[d] : [])
    .map(e => ({
      d, league: e.league, home: e.home, away: e.away,
      time: e.time || "", verdict: e.verdict || 3, channel: e.channel || "",
      note: e.note || e.summary || e.tagline || "",
      stage: e.stage || "", stageTier: e.stageTier || "",
    })));

  // Merge curated + live + WC, de-duping by date + teams. Filtered against
  // the user's follows so the slate isn't a wall of daily baseball for
  // someone who follows the WNBA — followed leagues/teams always show,
  // non-followed sports only surface when a game is actually big.
  const followsLeague = lg => (stars?.leagues || []).includes(lg);
  const followsTeam = g => (stars?.teams || []).some(t => t.league === g.league && (g.home === t.name || g.away === t.name));
  const seen = new Set();
  const personalScore = e => followsTeam(e) ? 2 : followsLeague(e.league) ? 1 : 0;
  const qualifying = [...curated, ...curatedMilestones, ...liveWeek, ...wcExtras]
    .filter(e => {
      // Keep this list short and high-signal. Games with a team you follow
      // always qualify. Games in a league you follow need to be "worth your
      // time" (4+). Everything else only makes it if it's a true must-watch (5),
      // e.g. a title game or a curated milestone.
      const v = e.verdict || 0;
      const ok = followsTeam(e) || (followsLeague(e.league) ? v >= 4 : v >= 5);
      if (!ok) return false;
      const k = `${e.d}:${e.league}:${e.home || e.title}:${e.away || ""}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  // Pick the best games across the whole week, capped at WEEK_CAP total and
  // PER_DAY_CAP per day. The best game from each day gets the first pass, so
  // one busy day can't crowd out a big Saturday. Remaining spots go to the
  // highest-priority games left. The result is shown in day order.
  const PER_DAY_CAP = 2;
  const WEEK_CAP = 8;
  const PER_LEAGUE_CAP = 2; // so bowl season or a full NBA night can't take over
  const rank = (a, b) => (stageRank(b) - stageRank(a)) || (personalScore(b) - personalScore(a)) || (b.verdict - a.verdict);
  const byDay = days.map(d => qualifying.filter(e => e.d === d).sort(rank));
  const picked = new Set();
  const count = pred => [...picked].filter(pred).length;
  const fits = e => count(x => x.d === e.d) < PER_DAY_CAP &&
    (followsTeam(e) || e.stageTier === "title" || count(x => x.league === e.league) < PER_LEAGUE_CAP);
  // Pass 1: one game per day (its best one that still fits the sport cap).
  byDay.forEach(list => {
    const e = list.find(fits);
    if (e && picked.size < WEEK_CAP) picked.add(e);
  });
  // Pass 2: fill the remaining spots with the best games left.
  for (const e of byDay.flat().sort(rank)) {
    if (picked.size >= WEEK_CAP) break;
    if (!picked.has(e) && fits(e)) picked.add(e);
  }
  const mins = t => {
    const m = /(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(t || "");
    return m ? (+m[1] % 12 + (/pm/i.test(m[3]) ? 12 : 0)) * 60 + +m[2] : -1;
  };
  const week = byDay.flatMap(list => list.filter(e => picked.has(e)).sort((a, b) => mins(a.time) - mins(b.time)));

  const brief = week.map(e =>
    `${e.d.slice(5)}: ${e.away ? `${e.away} at ${e.home}` : e.title} (${e.league}${e.stage ? `, ${e.stage}` : ""}, importance ${e.verdict}/5) — ${e.note}`
  ).join("\n");

  const dayName = iso => dayLabel(iso);

  const generate = async () => {
    // Never hand the model an empty slate — that's what produced the
    // "paste in the schedule" reply. Say it plainly instead.
    if (!week.length) {
      setText("It's a quiet week on the schedule — no marquee games are lined up in the next seven days. Check back in a day or two; things usually pick back up fast.");
      setState("done");
      return;
    }
    setState("loading");

    const prompt = `Below is this week's slate of notable games across every sport. In 1-2 SHORT, blunt sentences, tell a casual fan the single biggest thing going on this week — lead with whatever matters most (a major tournament underway, a playoff race, a marquee matchup). If it needs one clause of context for a non-fan (e.g. "the US Open — tennis's last Grand Slam of the year"), include it briefly. Do NOT list individual games or day names — a separate list already covers that. No hype clichés, no "get ready," no fluff. Do not invent anything not in the list below.

This week's games:
${brief}`;

    try {
      const res = await fetch("/api/claude", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: 200,
          messages: [{ role: "user", content: prompt }],
        }),
      });
      const data = await res.json();
      const out = (data.content || []).filter(b => b.type === "text").map(b => b.text).join("").trim();
      setText(out || "Couldn't generate a rundown right now.");
      setState("done");
    } catch (e) {
      setState("error");
    }
  };

  return (
    <div style={{
      background: "linear-gradient(135deg, #15202B 0%, #243240 100%)",
      borderRadius: 14, padding: "18px 20px", marginBottom: 20, color: "#fff",
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: state === "done" ? 12 : 4 }}>
        <span style={{ fontSize: 16 }}>✦</span>
        <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: "0.12em", color: "rgba(255,255,255,0.85)" }}>
          YOUR WEEK IN SPORTS
        </span>
      </div>

      {state === "idle" && (
        <>
          <p style={{ fontSize: 13, color: "rgba(255,255,255,0.7)", lineHeight: 1.55, margin: "0 0 14px" }}>
            Get a quick, personalized rundown of what's worth watching this week.
          </p>
          <button onClick={generate} style={{
            background: "#fff", color: C.ink, border: "none", borderRadius: 8,
            padding: "10px 18px", fontSize: 13, fontWeight: 800, cursor: "pointer", fontFamily: "inherit",
          }}>✦ Generate my rundown</button>
        </>
      )}

      {state === "loading" && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0" }}>
          <span style={{ width: 16, height: 16, border: "2px solid rgba(255,255,255,0.3)", borderTopColor: "#fff", borderRadius: "50%", animation: "spin 0.8s linear infinite", display: "inline-block" }} />
          <span style={{ fontSize: 13, color: "rgba(255,255,255,0.75)" }}>Reading this week's slate…</span>
        </div>
      )}

      {state === "done" && (
        <>
          <p style={{ fontSize: 14.5, color: "#fff", lineHeight: 1.7, margin: 0, fontWeight: 500 }}>{text}</p>

          {/* Bulleted game list */}
          <div style={{ marginTop: 16, paddingTop: 16, borderTop: "1px solid rgba(255,255,255,0.12)" }}>
            <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.1em", color: "rgba(255,255,255,0.5)", marginBottom: 10 }}>
              THIS WEEK'S GAMES
            </div>
            {week.map((e, i) => (
              <div key={i} style={{ display: "flex", alignItems: "baseline", gap: 10, marginBottom: 9 }}>
                <span style={{ flexShrink: 0, fontSize: 15, lineHeight: 1.5 }}>{SPORT_EMOJI[e.league] || "•"}</span>
                <div style={{ fontSize: 13, lineHeight: 1.5 }}>
                  <span style={{ color: "rgba(255,255,255,0.55)", fontWeight: 700 }}>{dayName(e.d)} · {e.time}</span>
                  <span style={{ color: "#fff", fontWeight: 600 }}> — {e.away ? `${e.away} at ${e.home}` : e.title}</span>
                  {e.stageTier === "title" && <span style={{ color: "#FFD54F", fontWeight: 800, fontSize: 12 }}> 🏆 {e.stage}</span>}
                  {e.stageTier === "playoff" && <span style={{ color: "#FFB199", fontWeight: 800, fontSize: 12 }}> · {e.stage}</span>}
                  <span style={{ color: "rgba(255,255,255,0.5)", fontSize: 12 }}> ({e.league}, 📺 {e.channel})</span>
                </div>
              </div>
            ))}
          </div>

          <button onClick={generate} style={{
            background: "none", border: "none", color: "rgba(255,255,255,0.55)", cursor: "pointer",
            fontSize: 12, fontWeight: 600, fontFamily: "inherit", padding: 0, marginTop: 8,
          }}>↻ Refresh</button>

          <RundownChat brief={brief} />
        </>
      )}

      {state === "error" && (
        <p style={{ fontSize: 13, color: "rgba(255,255,255,0.8)", margin: 0 }}>
          Couldn't reach the rundown service. <span onClick={generate} style={{ textDecoration: "underline", cursor: "pointer" }}>Try again</span>.
        </p>
      )}
    </div>
  );
}

/* Inline Q&A about this week's rundown — reuses the /api/claude proxy, scoped
   to the same game list shown above so answers stay grounded in real games. */
function RundownChat({ brief }) {
  const [messages, setMessages] = useState([
    { role: "bot", text: "Ask me anything about this week's slate — like \"why is Friday a big one?\" or \"when do the Sun play?\"" },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (text) => {
    const q = (text ?? input).trim();
    if (!q || busy) return;
    setInput("");
    const next = [...messages, { role: "user", text: q }];
    setMessages(next);
    setBusy(true);

    const prompt = `You are a friendly sports guide helping a casual fan understand this week's schedule. Answer their question in 2-4 warm, simple sentences, no jargon. Only reference games from the list below — never invent games, teams, or dates that aren't listed.

This week's games:
${brief || "(no notable games this week)"}

Question: ${q}`;

    try {
      const res = await fetch("/api/claude", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: 500,
          messages: [{ role: "user", content: prompt }],
        }),
      });
      const data = await res.json();
      const out = (data.content || []).filter(b => b.type === "text").map(b => b.text).join("").trim();
      setMessages([...next, { role: "bot", text: out || "Sorry, I couldn't answer that one." }]);
    } catch (e) {
      setMessages([...next, { role: "bot", text: "I couldn't reach the answer service just now. Try again in a moment." }]);
    }
    setBusy(false);
  };

  return (
    <div style={{ marginTop: 16, paddingTop: 16, borderTop: "1px solid rgba(255,255,255,0.12)" }}>
      <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.1em", color: "rgba(255,255,255,0.5)", marginBottom: 10 }}>
        ASK ABOUT THIS WEEK
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 12, maxHeight: 260, overflowY: "auto" }}>
        {messages.map((m, i) => (
          <div key={i} style={{
            alignSelf: m.role === "user" ? "flex-end" : "flex-start",
            maxWidth: "85%",
            background: m.role === "user" ? C.red : "rgba(255,255,255,0.1)",
            color: "#fff", padding: "9px 13px", borderRadius: 12,
            borderBottomRightRadius: m.role === "user" ? 3 : 12,
            borderBottomLeftRadius: m.role === "bot" ? 3 : 12,
            fontSize: 13, lineHeight: 1.55,
          }}>{m.text}</div>
        ))}
        {busy && (
          <div style={{ alignSelf: "flex-start", background: "rgba(255,255,255,0.1)", padding: "9px 13px", borderRadius: 12 }}>
            <span style={{ display: "inline-block", animation: "spin 0.8s linear infinite", width: 12, height: 12, border: "2px solid rgba(255,255,255,0.3)", borderTopColor: "#fff", borderRadius: "50%" }} />
          </div>
        )}
      </div>

      <div style={{ display: "flex", gap: 8 }}>
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === "Enter" && send()}
          placeholder="Ask a question…"
          style={{
            flex: 1, background: "rgba(255,255,255,0.12)", border: "1px solid rgba(255,255,255,0.2)",
            borderRadius: 8, padding: "10px 13px", color: "#fff", fontSize: 13.5, fontFamily: "inherit", outline: "none",
          }}
        />
        <button onClick={() => send()} disabled={busy} style={{
          background: "#fff", color: C.ink, border: "none", borderRadius: 8,
          padding: "0 16px", fontSize: 13.5, fontWeight: 800, cursor: busy ? "default" : "pointer",
          fontFamily: "inherit", opacity: busy ? 0.6 : 1,
        }}>Send</button>
      </div>
    </div>
  );
}

/* ─── SPORTS 101 TAB ──────────────────────────────────────── */

const SPORT_101 = [
  {
    league: "USO",
    headline: "Tennis & the US Open — one of the four majors",
    season: "Late Aug → early Sept · two weeks",
    progress: "Grand Slam in progress",
    sections: [
      { h: "What a Grand Slam is", b: "Tennis has four huge tournaments each year — the Australian Open, French Open, Wimbledon, and the US Open — called the 'Grand Slams' or 'majors.' They're the biggest stage in the sport, and winning one defines a career. The US Open is the last one of the year, played in New York in late summer." },
      { h: "How the tournament works", b: "It's a single-elimination bracket: 128 players start, lose once and you're out. Win and you advance to the next round. It goes Round 1 → Round 2 → Round 3 → Round 4 → Quarterfinals (8 left) → Semifinals (4 left) → the Final (last 2). Men and women each have their own separate draw and champion." },
      { h: "How a match is scored (the part that confuses everyone)", b: "Three layers stack up. You win POINTS to win a GAME, win games to win a SET, and win sets to win the MATCH. Game scoring is the quirky one — it goes 15, 30, 40, then game (and '40–40' is called 'deuce,' where you must win two points in a row). Win 6 games (by two) to take a set." },
      { h: "Best-of-3 vs best-of-5", b: "Women play best-of-3 sets (first to win 2 sets wins). Men play best-of-5 (first to 3) — which is why men's matches can run four or five hours. A close five-setter is the most dramatic thing in tennis." },
      { h: "'Seeds' and rankings", b: "Players carry a world ranking (No. 1, No. 2, and so on) based on results over the past year. The tournament uses those rankings to 'seed' the bracket — spreading the best players apart so they don't meet until late rounds. A low-ranked player beating a top seed early is a classic upset." },
      { h: "Why casual fans love it", b: "It's one-on-one with nowhere to hide — pure individual drama, no team to bail anyone out. Stars like Carlos Alcaraz, Jannik Sinner, Coco Gauff, and Aryna Sabalenka bring huge personalities. The US Open plays late into the night under lights in front of loud New York crowds, on ESPN and ABC." },
    ],
  },
  {
    league: "WCBB",
    headline: "Women's college basketball — where March Madness lives",
    season: "November → early April",
    progress: "Regular season",
    sections: [
      { h: "The basics", b: "Two teams of five, four 10-minute quarters. It's the same game as the WNBA with a few rule differences — and it's where future WNBA stars (Caitlin Clark, Paige Bueckers, JuJu Watkins) become household names." },
      { h: "Rankings, not standings", b: "There are more than 350 teams, so nobody follows a full table. Instead, sportswriters vote every week on the AP Top 25. A number next to a team's name ('No. 3 Texas') is its ranking." },
      { h: "Conference play", b: "Teams belong to conferences (the SEC, Big Ten, ACC, Big 12 and more). After non-conference games in November and December, they play their own conference from January on, then hold a conference tournament in early March." },
      { h: "March Madness", b: "On Selection Sunday, a committee picks 68 teams and seeds them 1 to 16 in four regions. It's single elimination — lose once and you're out — over three weekends, down to the Final Four in early April. Upsets are the whole point." },
      { h: "Why casual fans love it", b: "Every tournament game is win-or-go-home, the players are playing for their schools, and the stars are about to be the next WNBA draft class. Filling out a bracket makes every game matter to you." },
    ],
  },
  {
    league: "CFB",
    headline: "College football — the sport that runs on rankings",
    season: "Late Aug → January · ~12 games each",
    progress: "Season just kicked off",
    sections: [
      { h: "Why the rankings matter so much", b: "Teams only play about 12 games — far fewer than pro leagues — so there's no room to slip. A weekly poll of sportswriters (the AP Top 25) ranks the best teams, and where you sit in that poll shapes whether you get a shot at the title." },
      { h: "Conferences", b: "Schools are grouped into conferences (SEC, Big Ten, Big 12, ACC and others) and mostly play within their group. Each conference crowns a champion in early December, which is a big deal on its own." },
      { h: "The College Football Playoff", b: "The top 12 teams make a bracket that runs through December and January, ending with the National Championship game. Teams that miss the playoff play in 'bowl games' — standalone exhibition matchups with sponsor names." },
      { h: "Rivalries are the whole point", b: "Some matchups have been played for over a century and can define a season regardless of records — Ohio State–Michigan, Alabama–Auburn, Army–Navy. Late November is stacked with them." },
      { h: "Why casual fans love it", b: "Enormous crowds, marching bands, and genuine chaos — unranked teams knock off giants every single week. Saturdays in the fall are the whole ritual, and games are on ABC, ESPN, FOX, NBC and CBS." },
    ],
  },
  {
    league: "WVB",
    headline: "College volleyball — fast, loud, and growing quickly",
    season: "Late Aug → December",
    progress: "Season underway",
    sections: [
      { h: "How a match works", b: "Matches are best-of-five 'sets.' A set goes to 25 points (win by 2), but the deciding fifth set only goes to 15. So a final score looks like 3–1 — sets won, not points." },
      { h: "Scoring is simple", b: "Every rally ends in a point for one side, no matter who served. A team wins the rally by grounding the ball in the opponent's court or forcing an error." },
      { h: "The season shape", b: "Teams open with non-conference tournaments in late August, move into conference play in September, and build toward the NCAA Tournament in December — a 64-team bracket ending in the Final Four." },
      { h: "Powerhouse programs", b: "Nebraska, Wisconsin, Texas, Penn State and Stanford draw enormous crowds — Nebraska once filled a football stadium with over 92,000 fans for a volleyball match, a world record for a women's sporting event." },
      { h: "Why casual fans love it", b: "Rallies are quick and easy to follow with no rules knowledge required, matches take about two hours, and the atmosphere in the big arenas is genuinely electric. Most matches stream on ESPN+ with the big ones on ESPN2 or FOX." },
    ],
  },
  {
    league: "EPL",
    headline: "English soccer's top flight — the Premier League",
    season: "August → May · 38 games each",
    progress: "Season just kicking off",
    sections: [
      { h: "How the league works", b: "20 clubs each play 38 matches (everyone home and away). There are no playoffs — 3 points for a win, 1 for a draw, 0 for a loss, and whoever has the most points by May is champion." },
      { h: "Promotion & relegation", b: "The bottom 3 clubs get 'relegated' — dropped to the lower division — and 3 clubs come up to replace them. So even teams far from the title fight hard to avoid the drop." },
      { h: "European spots", b: "Finishing near the top (roughly the top 5) earns a place in next season's Champions League — Europe's biggest club competition, a huge payday and prestige." },
      { h: "No draft, no salary cap", b: "Unlike US leagues, clubs buy players from around the world during 'transfer windows' (summer and January). Rich clubs loading up on stars is a storyline all its own." },
      { h: "Why casual fans love it", b: "Fast end-to-end games, passionate crowds, global superstars, and fierce rivalries (Arsenal–Tottenham, Man United–Liverpool). Games are on US mornings via Peacock and USA Network." },
    ],
  },
  {
    league: "WNBA",
    headline: "Women's pro basketball — booming right now",
    season: "May → September · 44 games",
    progress: "Just getting started (about a fifth of the way in)",
    sections: [
      { h: "How the season works", b: "13 teams each play 44 games from May into September. There are no conferences for scheduling — everyone's ranked in one big standings table." },
      { h: "Making the playoffs", b: "The top 8 teams make the playoffs in September, seeded 1–8 by record. It's a bracket from there." },
      { h: "How series work", b: "First round is best-of-3. Semifinals and the Finals are best-of-5 — first to 3 wins advances. So a Finals can run anywhere from 3 to 5 games." },
      { h: "Why people are watching now", b: "Caitlin Clark (Indiana Fever) brought a huge new audience. Star players and rivalries are getting national TV slots they never had before." },
    ],
  },
  {
    league: "NBA",
    headline: "Men's pro basketball — at its championship climax",
    season: "October → June · 82 games",
    progress: "The Finals — essentially over for the season",
    sections: [
      { h: "How the season works", b: "30 teams split into two conferences (East and West), 82 games each from October to April." },
      { h: "Conferences & playoffs", b: "The top teams in each conference make the playoffs. The bracket runs separately in the East and West until one champion emerges from each side." },
      { h: "How series work", b: "Every playoff round is best-of-7 — first to 4 wins. The two conference champions meet in the Finals. Right now the Spurs lead that Finals 3–1, so one more win takes the title." },
      { h: "The phrase 'clinch'", b: "When a team can win the series with their next victory, they can 'clinch.' That's why Game 5 is a big deal — San Antonio can close it out." },
    ],
  },
  {
    league: "MLB",
    headline: "Pro baseball — the long summer grind",
    season: "April → October · 162 games",
    progress: "Mid-season (about 40% through)",
    sections: [
      { h: "How the season works", b: "30 teams, a marathon 162 games each. No single game matters much on its own — it's about the long haul. That's why June baseball is low-stakes." },
      { h: "Divisions & leagues", b: "Teams are split into the American League (AL) and National League (NL), each with three divisions (East, Central, West)." },
      { h: "Making the playoffs", b: "12 teams make it: division winners plus wild-card teams. The bracket builds to the World Series — a best-of-7 between the AL and NL champions." },
      { h: "When to start caring", b: "August and September, when the standings tighten and playoff races heat up. October is the payoff." },
    ],
  },
  {
    league: "NFL",
    headline: "Pro football — not in season yet",
    season: "September → February · 17 games",
    progress: "Off-season — nothing live until fall",
    sections: [
      { h: "How the season works", b: "32 teams, just 17 games each. Because the season is so short, every single game matters — unlike baseball." },
      { h: "Conferences & playoffs", b: "Two conferences: the AFC and NFC. Seven teams from each make the playoffs in January." },
      { h: "How the playoffs work", b: "Single elimination — lose once and you're out (no series). It builds to the Super Bowl, the AFC champion vs. the NFC champion. It's the biggest single sporting event in the U.S." },
      { h: "When it starts", b: "Preseason in August, regular season kicks off September 10. Set an alert for opening weekend." },
    ],
  },
  {
    league: "NHL",
    headline: "The NHL — fast, physical, and the hardest trophy to win",
    season: "October → June",
    progress: "Regular season underway",
    sections: [
      { h: "The basics", b: "Two teams of six (five skaters plus a goalie) try to shoot a puck into the other team's net. Games are three 20-minute periods. Players switch out every 45 seconds or so because skating that hard is exhausting — those quick 'line changes' happen on the fly, mid-play." },
      { h: "How the standings work", b: "Hockey uses points, not just wins: 2 points for a win, 1 for losing in overtime or a shootout, 0 for a regular loss. That's why records look like 23–4–3 (wins, losses, overtime losses). More points = higher in the table." },
      { h: "Overtime and shootouts", b: "Tied after three periods? Regular-season games go to a 5-minute, 3-on-3 overtime — wide open and chaotic. Still tied, it's a shootout: one-on-one breakaways against the goalie. In the playoffs there are no shootouts; they keep playing full periods until someone scores." },
      { h: "The playoffs", b: "Sixteen teams — eight per conference — make it. Every round is best-of-seven, and you have to win four rounds (16 games) to lift the Stanley Cup. It's widely considered the hardest championship in sports to win." },
      { h: "Why casual fans love it", b: "Momentum swings in seconds, goalies make impossible saves, and playoff overtime is pure tension — the next goal ends the game. Players famously grow 'playoff beards' and don't shave until they're knocked out." },
    ],
  },
  {
    league: "MLS",
    headline: "MLS — America's top soccer league, with playoffs",
    season: "Late February → December",
    progress: "MLS Cup Playoffs",
    sections: [
      { h: "The basics", b: "Major League Soccer has 30 clubs across the US and Canada, split into an Eastern and a Western Conference. Matches are two 45-minute halves; the clock never stops, and the referee adds a few minutes of 'stoppage time' at the end of each half." },
      { h: "How the standings work", b: "3 points for a win, 1 for a tie, 0 for a loss. Records read like 16–11–7 (wins, losses, ties). Teams are ranked by points within their conference." },
      { h: "The difference from European soccer", b: "In England's Premier League, whoever has the most points at the end is champion — no playoffs. MLS does it the American way: the top 9 in each conference make the MLS Cup Playoffs, so a team can get hot in the fall and win it all." },
      { h: "How the playoffs work", b: "A wild-card game, then a best-of-three first round, then single knockout games — the conference semifinals, conference finals, and the MLS Cup final in early December. Ties in knockout games go to extra time and then penalty kicks." },
      { h: "Why casual fans love it", b: "Lionel Messi plays for Inter Miami, the crowds and supporter sections are loud and colorful, and knockout games can be decided by a penalty shootout — one kick at a time, sudden death." },
    ],
  },
];

// When the hand-curated tabs (Sports 101, Events) were last reviewed.
const CONTENT_UPDATED = "August 26, 2026";

function UpdatedNote({ label }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 14, fontSize: 11, color: C.inkFaint, fontWeight: 600 }}>
      <span style={{ fontSize: 12 }}>🕒</span>
      {label} updated as of {CONTENT_UPDATED}
    </div>
  );
}

function Sports101Tab() {
  const today = todayKey();
  // Order by how far along each season is: deepest in-season first (playoff
  // races are what's urgent), then leagues that haven't started, soonest first.
  const ordered = SPORT_101
    .map(s => ({ s, st: seasonStatus(s.league, today) }))
    .sort((a, b) => (a.st ? a.st.sortKey : 9999) - (b.st ? b.st.sortKey : 9999));
  const [open, setOpen] = useState(() => (ordered[0] && ordered[0].s.league) || "WNBA");
  return (
    <div>
      <p style={{ fontSize: 13, color: C.inkDim, lineHeight: 1.6, marginBottom: 12 }}>
        New to a sport, or just fuzzy on how it all works? Here's the plain-English version — where each season stands right now, and how the playoffs and series actually work. Sports are listed by how far along their season is.
      </p>
      <UpdatedNote label="Season info" />
      {ordered.map(({ s, st }) => {
        const lc = LEAGUE_COLORS[s.league];
        const isOpen = open === s.league;
        return (
          <div key={s.league} style={{
            background: C.surface, borderRadius: 12, marginBottom: 10, overflow: "hidden",
            border: `1px solid ${isOpen ? lc : C.line}`,
          }}>
            <div onClick={() => setOpen(isOpen ? null : s.league)} style={{ cursor: "pointer" }}>
              {/* colored header */}
              <div style={{ background: lc, padding: "12px 16px", display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ fontSize: 13, fontWeight: 900, color: "#fff", letterSpacing: "0.04em" }}>{s.league}</span>
                <span style={{ fontSize: 12, color: "rgba(255,255,255,0.85)", fontWeight: 600 }}>{s.season}</span>
                <span style={{ marginLeft: "auto", color: "#fff", fontSize: 13, transform: isOpen ? "rotate(180deg)" : "none", transition: "transform 0.2s" }}>▾</span>
              </div>
              {/* progress bar + phase + what's next, all computed from dates */}
              <div style={{ padding: "13px 16px" }}>
                <div style={{ fontSize: 15, fontWeight: 800, color: C.ink, marginBottom: 8 }}>{s.headline}</div>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
                  <div style={{ flex: 1, height: 6, background: C.lineSoft, borderRadius: 3, overflow: "hidden" }}>
                    <div style={{ width: `${st ? st.pct : 0}%`, height: "100%", background: lc, borderRadius: 3, transition: "width 0.3s" }} />
                  </div>
                  <span style={{ fontSize: 11, fontWeight: 800, color: lc, whiteSpace: "nowrap" }}>{st ? st.phase : ""}</span>
                </div>
                {/* Next milestone with its date — so "what's coming" is concrete. */}
                {st && st.next && (
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: 4 }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: C.inkFaint, letterSpacing: "0.04em" }}>NEXT</span>
                    <span style={{ fontSize: 12, fontWeight: 700, color: C.ink }}>{st.next.label}</span>
                    <span style={{ fontSize: 12, color: C.inkDim }}>· {st.next.when}</span>
                    {st.daysToNext != null && (
                      <span style={{
                        fontSize: 10.5, fontWeight: 800, color: "#fff", background: lc,
                        borderRadius: 3, padding: "2px 6px",
                      }}>
                        {st.daysToNext === 0 ? "TODAY" : st.daysToNext < 14 ? `IN ${st.daysToNext}D` : `IN ${Math.round(st.daysToNext / 7)} WK`}
                      </span>
                    )}
                  </div>
                )}
                <div style={{ fontSize: 12, color: C.inkDim, lineHeight: 1.5 }}>{st ? st.detail : s.progress}</div>
              </div>
            </div>

            {isOpen && (
              <div style={{ padding: "4px 16px 16px", borderTop: `1px solid ${C.lineSoft}` }}>
                {s.sections.map((sec, i) => (
                  <div key={i} style={{ marginTop: 14 }}>
                    <div style={{ fontSize: 13, fontWeight: 800, color: C.ink, marginBottom: 4 }}>{sec.h}</div>
                    <p style={{ fontSize: 13, color: C.inkMid, lineHeight: 1.6, margin: 0 }}>{sec.b}</p>
                  </div>
                ))}
                {SPORT_101_LINKS[s.league] && (
                  <a href={SPORT_101_LINKS[s.league].url} target="_blank" rel="noopener noreferrer" style={{
                    display: "inline-flex", alignItems: "center", gap: 6, marginTop: 16,
                    background: lc, color: "#fff", padding: "9px 15px", borderRadius: 7,
                    fontSize: 12, fontWeight: 700, textDecoration: "none",
                  }}>{SPORT_101_LINKS[s.league].label} ↗</a>
                )}
              </div>
            )}
          </div>
        );
      })}

      <SportsChatbot />
    </div>
  );
}

/* AI chatbot to ask follow-up questions about any sport */
function SportsChatbot() {
  const [messages, setMessages] = useState([
    { role: "bot", text: "Hi! Ask me anything about how a sport works — rules, playoffs, what a term means, why a game matters. I'll keep it simple." },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);

  const suggestions = ["What's a triple-double?", "How does WNBA overtime work?", "Why do MLB seasons have so many games?"];

  const send = async (text) => {
    const q = (text ?? input).trim();
    if (!q || busy) return;
    setInput("");
    const next = [...messages, { role: "user", text: q }];
    setMessages(next);
    setBusy(true);

    const prompt = `You are a friendly sports explainer for a casual fan who follows the WNBA but doesn't know much about sports in general. Answer this question simply and warmly in 2-4 sentences, no jargon. If you must use a technical term, define it. Question: ${q}`;

    try {
      const res = await fetch("/api/claude", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: 1000,
          messages: [{ role: "user", content: prompt }],
        }),
      });
      const data = await res.json();
      const out = (data.content || []).filter(b => b.type === "text").map(b => b.text).join("").trim();
      setMessages([...next, { role: "bot", text: out || "Sorry, I couldn't answer that one." }]);
    } catch (e) {
      setMessages([...next, { role: "bot", text: "I couldn't reach the answer service just now. Try again in a moment." }]);
    }
    setBusy(false);
  };

  return (
    <div style={{ marginTop: 24, background: "linear-gradient(135deg, #15202B 0%, #243240 100%)", borderRadius: 14, padding: "18px 18px 20px", color: "#fff" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
        <span style={{ fontSize: 16 }}>💬</span>
        <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: "0.1em", color: "rgba(255,255,255,0.85)" }}>ASK ABOUT ANY SPORT</span>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 14, maxHeight: 320, overflowY: "auto" }}>
        {messages.map((m, i) => (
          <div key={i} style={{
            alignSelf: m.role === "user" ? "flex-end" : "flex-start",
            maxWidth: "85%",
            background: m.role === "user" ? C.red : "rgba(255,255,255,0.1)",
            color: "#fff", padding: "10px 14px", borderRadius: 12,
            borderBottomRightRadius: m.role === "user" ? 3 : 12,
            borderBottomLeftRadius: m.role === "bot" ? 3 : 12,
            fontSize: 13.5, lineHeight: 1.6,
          }}>{m.text}</div>
        ))}
        {busy && (
          <div style={{ alignSelf: "flex-start", background: "rgba(255,255,255,0.1)", padding: "10px 14px", borderRadius: 12, fontSize: 13 }}>
            <span style={{ display: "inline-block", animation: "spin 0.8s linear infinite", width: 12, height: 12, border: "2px solid rgba(255,255,255,0.3)", borderTopColor: "#fff", borderRadius: "50%" }} />
          </div>
        )}
      </div>

      {messages.length <= 1 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
          {suggestions.map(s => (
            <button key={s} onClick={() => send(s)} style={{
              background: "rgba(255,255,255,0.12)", color: "rgba(255,255,255,0.9)", border: "none",
              borderRadius: 14, padding: "6px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
            }}>{s}</button>
          ))}
        </div>
      )}

      <div style={{ display: "flex", gap: 8 }}>
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === "Enter" && send()}
          placeholder="Type a question…"
          style={{
            flex: 1, background: "rgba(255,255,255,0.12)", border: "1px solid rgba(255,255,255,0.2)",
            borderRadius: 8, padding: "11px 14px", color: "#fff", fontSize: 14, fontFamily: "inherit", outline: "none",
          }}
        />
        <button onClick={() => send()} disabled={busy} style={{
          background: "#fff", color: C.ink, border: "none", borderRadius: 8,
          padding: "0 18px", fontSize: 14, fontWeight: 800, cursor: busy ? "default" : "pointer",
          fontFamily: "inherit", opacity: busy ? 0.6 : 1,
        }}>Send</button>
      </div>
    </div>
  );
}

/* ─── EVENTS TAB ──────────────────────────────────────────── */
// Curated marquee events — the cultural moments a casual fan hears about.
// dateKey = when it happens (used to hide past events); span = display text.
const BIG_EVENTS = [
  { dateKey: "2026-08-21", league: "EPL", title: "Premier League Kicks Off", span: "Mid-to-late August", where: "England", tv: "Peacock / USA",
    note: "England's top soccer league is back for 2026-27 — 20 clubs, 38 games each, and the race for the title, Champions League spots, and survival begins." },
  { dateKey: "2026-07-19", league: "WC", title: "World Cup Final — Spain vs Argentina", span: "Sunday, July 19", where: "MetLife Stadium, NJ", tv: "Fox",
    note: "The whole planet watches this one. Spain chases their first title since 2010; Messi's Argentina tries to repeat as champions — the first team to do that since 1962." },
  { dateKey: "2026-07-25", league: "WNBA", title: "WNBA All-Star Game", span: "Saturday, July 25", where: "United Center, Chicago", tv: "ABC",
    note: "The league's biggest stars on one court — Team Clark/Wilson vs Team Bueckers/Stewart, drafted playground-style by legends Cynthia Cooper and Teresa Weatherspoon." },
  { dateKey: "2026-07-31", league: "MLB", title: "MLB Trade Deadline", span: "Friday, July 31", where: "", tv: "",
    note: "The last day teams can trade for help before the playoff push. Contenders load up, rebuilding teams sell — expect a frenzy of player movement and big headlines." },
  { dateKey: "2026-09-10", league: "NFL", title: "NFL Season Kickoff", span: "Thursday, September 10", where: "", tv: "NBC",
    note: "Football is back — the defending champs host the traditional Thursday night opener, and suddenly everyone's office has a fantasy league again." },
  { dateKey: "2026-09-13", league: "WNBA", title: "WNBA Playoffs Begin", span: "Mid-September", where: "", tv: "ESPN",
    note: "The top 8 teams enter a bracket for the championship. If you've followed Caitlin Clark and the Fever all season, this is what it's all been building toward." },
  { dateKey: "2026-10-01", league: "MLB", title: "MLB Postseason", span: "Early October", where: "", tv: "Fox / TBS",
    note: "Six months of baseball come down to October. Short series, packed stadiums, and the sport at its most dramatic — even casual fans get pulled in." },
  { dateKey: "2026-10-20", league: "NBA", title: "NBA Opening Night", span: "Late October", where: "", tv: "TNT / ESPN",
    note: "The Knicks begin their title defense. Opening night is a double-header showcase of the league's biggest stars." },
  { dateKey: "2026-12-15", league: "NBA", title: "NBA Cup Championship", span: "Mid-December", where: "Las Vegas", tv: "Prime Video",
    note: "The in-season tournament's title game — a real trophy and real prize money, played in Las Vegas a few days before Christmas." },
  { dateKey: "2027-01-25", league: "CFB", title: "College Football Playoff Championship", span: "Late January", where: "Allegiant Stadium, Las Vegas", tv: "ESPN",
    note: "The last game of the college season — two teams left from the 12-team playoff, one national champion." },
  { dateKey: "2027-02-14", league: "NFL", title: "Super Bowl LXI", span: "Sunday, February 14", where: "SoFi Stadium, Los Angeles", tv: "ABC / ESPN",
    note: "The biggest TV event in America, on Valentine's Day this time. Come for the game, stay for the halftime show and the commercials." },
  { dateKey: "2027-02-14", league: "NBA", title: "NBA All-Star Weekend", span: "Mid-February", where: "", tv: "",
    note: "Dunk contest, three-point shootout and the All-Star Game — the league's stars showing off for a weekend." },

  { dateKey: "2026-12-12", league: "MLS", title: "MLS Conference Finals", span: "Saturday, December 12", where: "", tv: "Apple TV",
    note: "Four teams left, two games, one spot in the MLS Cup final up for grabs on each side. Knockout soccer — a tie goes to extra time and penalties." },
  { dateKey: "2026-12-17", league: "WVB", title: "Volleyball Final Four", span: "Semifinals, then the title match that weekend", where: "Alamodome, San Antonio", tv: "ESPN",
    note: "The last four teams standing in the NCAA Tournament play for the national championship — huge crowds, and every match is win-or-go-home." },
  { dateKey: "2026-12-19", league: "MLS", title: "MLS Cup Final", span: "Mid-to-late December", where: "Home of the higher seed", tv: "Apple TV / Fox",
    note: "One match for the championship, hosted by whichever finalist had the better regular season." },
  { dateKey: "2026-12-26", league: "EPL", title: "Boxing Day in the Premier League", span: "Saturday, December 26", where: "England", tv: "Peacock / USA",
    note: "A British tradition: a full slate of matches the day after Christmas, then a packed holiday schedule — some teams play three games in a week." },
  { dateKey: "2027-01-01", league: "EPL", title: "January Transfer Window Opens", span: "All of January", where: "", tv: "",
    note: "Clubs can buy and sell players again for one month. Title contenders look for a final piece; teams fighting relegation spend to survive." },
  { dateKey: "2027-04-17", league: "NHL", title: "Stanley Cup Playoffs Begin", span: "Mid-April", where: "", tv: "ESPN / TNT",
    note: "Sixteen teams, four best-of-seven rounds, two months of overtime drama. Playoff hockey is the best time to start watching." },
  { dateKey: "2027-03-14", league: "WCBB", title: "Selection Sunday", span: "Mid-March", where: "", tv: "ESPN",
    note: "The 68-team March Madness bracket is revealed. Print one out — filling in a bracket is half the fun, even if you've never watched a game." },
  { dateKey: "2027-04-02", league: "WCBB", title: "Women's Final Four", span: "Early April", where: "", tv: "ESPN / ABC",
    note: "Four teams left from March Madness: semifinals Friday, the national championship on Sunday. Women's title games now outdraw the men's in some years." },
  { dateKey: "2027-08-30", league: "USO", title: "US Open Begins", span: "Late August – mid-September", where: "Flushing Meadows, New York", tv: "ESPN",
    note: "Tennis's last Grand Slam of the year — two weeks of night matches under the lights in Queens." },

  // Drafts — every league's yearly reset button.
  { kind: "draft", dateKey: "2027-04-13", league: "WNBA", title: "WNBA Draft", span: "Mid-April", where: "New York", tv: "ESPN",
    note: "College basketball's best go pro. The top picks are usually players you already watched in March Madness." },
  { kind: "draft", dateKey: "2027-04-22", league: "NFL", title: "NFL Draft", span: "Late April · 3 days", where: "Washington, D.C.", tv: "ESPN / ABC / NFL Network",
    note: "Three days, seven rounds, and hundreds of thousands of fans in person. Round 1 on Thursday night is the one everyone watches." },
  { kind: "draft", dateKey: "2027-06-24", league: "NBA", title: "NBA Draft", span: "Late June · 2 nights", where: "Brooklyn, NY", tv: "ABC / ESPN",
    note: "Only two rounds, so every pick matters — and draft night is when a lot of blockbuster trades happen too." },
  { kind: "draft", dateKey: "2027-06-25", league: "NHL", title: "NHL Draft", span: "Late June", where: "", tv: "ESPN / Sportsnet",
    note: "Mostly 18-year-olds, most of whom won't play in the NHL for a few years — but the No. 1 pick is often a franchise changer." },
  { kind: "draft", dateKey: "2027-07-11", league: "MLB", title: "MLB Draft", span: "Mid-July · All-Star week", where: "", tv: "MLB Network",
    note: "Held during All-Star week. Picks usually spend years in the minors, so it's a long game — but it's where future stars start." },

  // Ticket on-sales — when to get in line. Exact dates vary by team, so these
  // are the league-wide windows; the button links to the official ticket page.
  { kind: "tickets", dateKey: "2027-01-26", league: "MLB", title: "MLB Single-Game Tickets", span: "Late January – February", where: "Team by team", tv: "",
    note: "Most clubs put single-game tickets on sale in the weeks before spring training. Opening Day and rivalry games go first." },
  { kind: "tickets", dateKey: "2027-03-16", league: "WNBA", title: "WNBA Single-Game Tickets", span: "Spring, after the schedule drops", where: "Team by team", tv: "",
    note: "Demand has exploded — Fever, Liberty and Valkyries games sell out fast. Sign up for your team's presale to get a code." },
  { kind: "tickets", dateKey: "2027-05-13", league: "NFL", title: "NFL Schedule Release + Tickets", span: "Mid-May", where: "Team by team", tv: "NFL Network",
    note: "The full 2027 schedule comes out, and single-game tickets usually go on sale within days. Season-ticket waitlists are years long, so this is your shot." },
  { kind: "tickets", dateKey: "2027-08-31", league: "NBA", title: "NBA Single-Game Tickets", span: "Late August – September", where: "Team by team", tv: "",
    note: "Teams open single-game sales once the schedule is out. Opening night, Christmas Day and big-name visits sell out first." },
];

// Official ticket hubs for the "Find tickets" button on ticket on-sale events.
const TICKET_URL = {
  NFL: "https://www.nfl.com/tickets/", NBA: "https://www.nba.com/tickets", MLB: "https://www.mlb.com/tickets",
  WNBA: "https://www.wnba.com/tickets", NHL: "https://www.nhl.com/tickets", MLS: "https://www.mlssoccer.com/tickets/",
  CFB: "https://collegefootballplayoff.com/tickets", EPL: "https://www.premierleague.com/tickets",
};
const EVENT_KINDS = [
  { id: "ALL", label: "Everything" },
  { id: "draft", label: "📋 Drafts" },
  { id: "tickets", label: "🎟️ Tickets" },
  { id: "event", label: "🏆 Big games" },
];
const eventKind = e => (e.kind === "draft" || e.kind === "tickets") ? e.kind : "event";

function NewsTab() {
  const leagues = sortLeaguesByPriority(ALL_LEAGUES);
  const [league, setLeague] = useState(leagues[0]);
  const [articles, setArticles] = useState(null); // null = loading
  useEffect(() => {
    let cancelled = false;
    setArticles(null);
    fetch(`/api/news?league=${league}`)
      .then(r => r.json())
      .then(j => { if (!cancelled) setArticles(Array.isArray(j.articles) ? j.articles : []); })
      .catch(() => { if (!cancelled) setArticles([]); });
    return () => { cancelled = true; };
  }, [league]);

  const timeAgo = iso => {
    if (!iso) return "";
    const diff = (Date.now() - new Date(iso).getTime()) / 1000;
    if (diff < 3600) return `${Math.max(1, Math.round(diff / 60))}m ago`;
    if (diff < 86400) return `${Math.round(diff / 3600)}h ago`;
    return `${Math.round(diff / 86400)}d ago`;
  };

  const lc = LEAGUE_COLORS[league];
  // Featured "Top Story": ESPN's feed is ordered by their editorial prominence.
  // We skip video highlights and low-signal fantasy/betting/rankings content,
  // then prefer a real news story (HeadlineNews/Story) for the banner.
  const isJunk = a => /fantasy|betting|\bodds\b|\bpicks?\b|power rankings?|predictions?|mock draft|trade grades?|survivor|parlay|prop bet|waiver/i.test(a.headline || "");
  const substantive = articles ? articles.filter(a => a.type !== "Media" && !/\bhighlights?\b/i.test(a.headline || "") && !isJunk(a)) : [];
  const featured = substantive.find(a => a.type === "HeadlineNews" || a.type === "Story")
    || substantive[0] || (articles && articles[0]) || null;
  const rest = featured ? articles.filter(a => a !== featured) : [];
  return (
    <div>
      <div style={{ fontSize: 20, fontWeight: 900, color: C.ink, marginBottom: 6 }}>📰 Latest News</div>
      <p style={{ fontSize: 13, color: C.inkDim, lineHeight: 1.55, marginBottom: 14 }}>
        Headlines, injuries, and storylines — pulled live from ESPN. Tap any story to read the full article.
      </p>
      <LeagueDropdown leagues={leagues} value={league} onChange={setLeague} />

      {articles === null ? (
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: C.inkDim, padding: "10px 2px" }}>
          <span style={{ width: 14, height: 14, border: `2px solid ${C.line}`, borderTopColor: lc, borderRadius: "50%", animation: "spin 0.8s linear infinite", display: "inline-block" }} />
          Loading the latest…
        </div>
      ) : articles.length === 0 ? (
        <div style={{ fontSize: 13, color: C.inkFaint, padding: "10px 2px" }}>No news available right now — check back soon.</div>
      ) : (
        <>
          {/* Story of the day — the top headline, featured big */}
          <a href={featured.link} target="_blank" rel="noopener noreferrer" style={{
            display: "block", textDecoration: "none", background: C.surface,
            border: `1px solid ${C.line}`, borderRadius: 14, overflow: "hidden", marginBottom: 14,
          }}>
            {featured.image && <img src={featured.image} alt="" style={{ width: "100%", height: 190, objectFit: "cover", display: "block" }} loading="lazy" />}
            <div style={{ padding: "14px 16px" }}>
              <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.12em", color: lc, marginBottom: 8 }}>🔥 TOP STORY</div>
              <div style={{ fontSize: 17, fontWeight: 900, color: C.ink, lineHeight: 1.3, marginBottom: 6 }}>{featured.headline}</div>
              {featured.description && <div style={{ fontSize: 13, color: C.inkDim, lineHeight: 1.55, marginBottom: 8 }}>{featured.description}</div>}
              <div style={{ fontSize: 11, color: lc, fontWeight: 700 }}>
                {featured.type ? `${featured.type} · ` : ""}{timeAgo(featured.published)} · Read on ESPN ↗
              </div>
            </div>
          </a>

          {/* The rest */}
          {rest.map((a, i) => (
            <a key={i} href={a.link} target="_blank" rel="noopener noreferrer" style={{
              display: "flex", gap: 0, textDecoration: "none", background: C.surface,
              border: `1px solid ${C.line}`, borderRadius: 12, overflow: "hidden", marginBottom: 10,
            }}>
              {a.image
                ? <img src={a.image} alt="" style={{ width: 104, height: 104, objectFit: "cover", flexShrink: 0 }} loading="lazy" />
                : <div style={{ width: 6, background: lc, flexShrink: 0 }} />}
              <div style={{ flex: 1, minWidth: 0, padding: "12px 14px" }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: C.ink, lineHeight: 1.35, marginBottom: 5 }}>{a.headline}</div>
                {a.description && <div style={{ fontSize: 12.5, color: C.inkDim, lineHeight: 1.5, marginBottom: 6, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{a.description}</div>}
                <div style={{ fontSize: 11, color: lc, fontWeight: 700 }}>
                  {a.type ? `${a.type} · ` : ""}{timeAgo(a.published)} · Read on ESPN ↗
                </div>
              </div>
            </a>
          ))}
        </>
      )}
    </div>
  );
}

function EventsTab() {
  const today = todayKey();
  const [aiEvents, setAiEvents] = useState([]);
  const [filter, setFilter] = useState("ALL");
  const [kind, setKind] = useState("ALL");
  useEffect(() => {
    let cancelled = false;
    fetch("/api/ai?action=events")
      .then(r => r.json())
      .then(j => { if (!cancelled && Array.isArray(j.events)) setAiEvents(j.events); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // Merge curated + auto-refreshed, de-dupe by title, keep upcoming, sort by date.
  const seen = new Set();
  const merged = [...BIG_EVENTS, ...aiEvents]
    .filter(e => {
      if (!e.dateKey || e.dateKey < today) return false;
      const k = (e.title || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 24);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  const ofKind = merged.filter(e => kind === "ALL" || eventKind(e) === kind);
  const leaguesPresent = sortLeaguesByPriority(ALL_LEAGUES);
  const upcoming = ofKind.filter(e => filter === "ALL" || e.league === filter);

  // Days until an event, for the countdown chip.
  const daysUntil = dk => {
    const d = new Date(dk + "T12:00:00");
    return Math.max(0, Math.round((d.getTime() - Date.now()) / 86400000));
  };
  const countdown = dk => {
    const n = daysUntil(dk);
    if (n === 0) return "Today";
    if (n === 1) return "Tomorrow";
    if (n < 14) return `In ${n} days`;
    if (n < 60) return `In ${Math.round(n / 7)} weeks`;
    return `In ${Math.round(n / 30)} months`;
  };
  const fmtDate = dk => {
    try { return new Date(dk + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }); }
    catch { return ""; }
  };

  return (
    <div>
      <div style={{ fontSize: 20, fontWeight: 900, color: C.ink, marginBottom: 6 }}>📅 Big Events Coming Up</div>
      <p style={{ fontSize: 13, color: C.inkDim, lineHeight: 1.55, marginBottom: 14 }}>
        The marquee moments on the sports calendar — big games, drafts, and when tickets go on sale.
      </p>

      {/* Event type */}
      <div style={{ display: "flex", gap: 2, marginBottom: 12, background: C.lineSoft, borderRadius: 9, padding: 4, overflowX: "auto" }}>
        {EVENT_KINDS.map(k => (
          <button key={k.id} onClick={() => { setKind(k.id); setFilter("ALL"); }} style={{
            flex: "1 0 auto", padding: "8px 9px", borderRadius: 6, border: "none", cursor: "pointer", whiteSpace: "nowrap",
            background: kind === k.id ? C.surface : "transparent", color: kind === k.id ? C.ink : C.inkDim,
            fontSize: 12, fontWeight: 700, fontFamily: "inherit",
            boxShadow: kind === k.id ? "0 1px 4px rgba(20,32,43,0.1)" : "none",
          }}>{k.label}</button>
        ))}
      </div>

      <LeagueDropdown leagues={leaguesPresent} value={filter} onChange={setFilter} allLabel="All sports" />

      {upcoming.length === 0 && (
        <div style={{ background: C.surface, border: `1px solid ${C.line}`, borderRadius: 12, padding: "18px 18px", fontSize: 13, color: C.inkDim, lineHeight: 1.55 }}>
          Nothing on the calendar for {filter === "ALL" ? "this filter" : leagueLabel(filter)} yet — big dates get added as leagues announce them.
        </div>
      )}

      {upcoming.map((e, i) => {
        const lc = LEAGUE_COLORS[e.league] || C.red;
        const isNext = i === 0 && filter === "ALL" && kind === "ALL";
        const k = eventKind(e);
        return (
          <div key={`${e.title}-${e.dateKey}`} style={{
            background: isNext ? "#15202B" : C.surface,
            border: isNext ? "none" : `1px solid ${C.line}`,
            borderRadius: 12, padding: "16px 18px", marginBottom: 12,
            color: isNext ? "#fff" : C.ink,
          }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
              <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                {isNext && <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.12em", color: "rgba(255,255,255,0.6)" }}>⭐ UP NEXT</span>}
                {k !== "event" && (
                  <span style={{
                    fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", padding: "3px 8px", borderRadius: 4,
                    background: isNext ? "rgba(255,255,255,0.15)" : (k === "draft" ? "#EEF2FF" : "#FFF4E5"),
                    color: isNext ? "#fff" : (k === "draft" ? "#3B4BB8" : "#B45309"),
                  }}>{k === "draft" ? "📋 DRAFT" : "🎟️ TICKETS ON SALE"}</span>
                )}
              </span>
              <span style={{
                fontSize: 11, fontWeight: 800, padding: "3px 9px", borderRadius: 20,
                background: isNext ? "rgba(255,255,255,0.15)" : lc + "15",
                color: isNext ? "#fff" : lc,
              }}>⏱ {countdown(e.dateKey)}</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
              <span style={{ fontSize: 17 }}>{SPORT_EMOJI[e.league]}</span>
              <span style={{ fontSize: 15.5, fontWeight: 800 }}>{e.title}</span>
            </div>
            <div style={{ fontSize: 12, fontWeight: 700, color: isNext ? "rgba(255,255,255,0.75)" : lc, marginBottom: 8 }}>
              🗓 {fmtDate(e.dateKey)}{e.span ? ` · ${e.span}` : ""}{e.where ? ` · ${e.where}` : ""}
            </div>
            {e.note && (
              <p style={{ fontSize: 13, lineHeight: 1.6, margin: "0 0 12px", color: isNext ? "rgba(255,255,255,0.85)" : C.inkDim }}>
                {e.note}
              </p>
            )}
            {k === "tickets" && (
              <a href={TICKET_URL[e.league] || `https://www.google.com/search?q=${encodeURIComponent(`${e.league} tickets`)}`} target="_blank" rel="noopener noreferrer" style={{
                display: "inline-flex", alignItems: "center", gap: 6, textDecoration: "none",
                background: isNext ? "rgba(255,255,255,0.15)" : lc, color: "#fff",
                padding: "7px 13px", borderRadius: 7, fontSize: 12, fontWeight: 700,
              }}>🎟️ Find tickets ↗</a>
            )}
            {e.tv && k !== "tickets" && (
              <a href={netUrl(e.tv) || `https://www.google.com/search?q=${encodeURIComponent(`watch ${e.tv} live`)}`} target="_blank" rel="noopener noreferrer" style={{
                display: "inline-flex", alignItems: "center", gap: 6, textDecoration: "none",
                background: isNext ? "rgba(255,255,255,0.15)" : lc, color: "#fff",
                padding: "7px 13px", borderRadius: 7, fontSize: 12, fontWeight: 700,
              }}>▶ Watch on {e.tv}</a>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ─── STANDINGS / BRACKET TAB ─────────────────────────────── */

function SeriesBox({ s }) {
  const aWin = s.winner === "A";
  const bWin = s.winner === "B";
  const teamRow = (name, score, isWinner, isLoser) => (
    <div style={{
      display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 12px",
      background: isWinner ? "#15202B" : C.surface, opacity: isLoser ? 0.5 : 1,
    }}>
      <span style={{ fontSize: 13, fontWeight: isWinner ? 800 : 600, color: isWinner ? "#fff" : C.ink }}>{name}</span>
      <span style={{ fontSize: 15, fontWeight: 900, color: isWinner ? "#fff" : C.inkMid }}>{score}</span>
    </div>
  );
  return (
    <div style={{ border: `1px solid ${s.live ? C.red : C.line}`, borderRadius: 10, overflow: "hidden", marginBottom: 12 }}>
      <div style={{
        fontSize: 9, fontWeight: 800, letterSpacing: "0.1em", padding: "4px 12px",
        background: s.live ? C.red : C.lineSoft, color: s.live ? "#fff" : C.inkDim,
      }}>{s.live ? "● LIVE SERIES" : s.conf.toUpperCase()}</div>
      {teamRow(s.teamA, s.scoreA, aWin, bWin)}
      <div style={{ height: 1, background: C.line }} />
      {teamRow(s.teamB, s.scoreB, bWin, aWin)}
    </div>
  );
}

// Tiny status pill used by the standings playoff-race column.
function Chip({ bg, label, title }) {
  return (
    <span title={title} style={{
      fontSize: 8.5, fontWeight: 800, letterSpacing: "0.05em", color: "#fff",
      background: bg, borderRadius: 3, padding: "2px 5px", whiteSpace: "nowrap", flexShrink: 0,
    }}>{label}</span>
  );
}

// Standings are hand-maintained — bump this whenever you refresh the numbers.
const STANDINGS_UPDATED = "July 15, 2026 · 9:00 AM CT";

function StandingsTab() {
  const leagues = sortLeaguesByPriority(ALL_LEAGUES);
  const [view, setView] = useState(leagues[0]); // open on whatever's furthest into its season
  const [tennisTour, setTennisTour] = useState("atp"); // ATP (men) / WTA (women) sub-toggle for US Open rankings
  const lc = LEAGUE_COLORS[view];

  // Auto-refreshed WNBA + MLB standings (cached daily in Supabase; BallDontLie's
  // standings feed is paid-tier). Falls back to the built-in table below.
  const [liveStandings, setLiveStandings] = useState(null);
  const [liveUpdated, setLiveUpdated] = useState(null);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/standings")
      .then(r => r.json())
      .then(j => {
        if (cancelled || !j.data) return;
        // Feed real crest logos (esp. EPL) into the shared logo map.
        const pairs = [];
        Object.values(j.data).forEach(v => {
          if (Array.isArray(v)) v.forEach(r => r.logo && pairs.push([r.team, r.logo]));
          else if (v && typeof v === "object") Object.values(v).forEach(arr => Array.isArray(arr) && arr.forEach(r => r.logo && pairs.push([r.team, r.logo])));
        });
        registerLogos(pairs);
        setLiveStandings(j.data); setLiveUpdated(j.updated_at);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // For the tournament sports (FIBA / US Open), rankings alone don't answer the
  // question a new fan actually has — "when do they play next?" So when one of
  // those tabs is open, pull upcoming televised games and show them below the
  // table, paged (6 at a time) with Prev/Next. Only fetched for these leagues.
  const [upcoming, setUpcoming] = useState([]);
  const [upcomingPage, setUpcomingPage] = useState(0);
  const PAGE_SIZE = 6;
  useEffect(() => {
    if (view !== "FIBA" && view !== "USO") { setUpcoming([]); return; }
    let cancelled = false;
    setUpcomingPage(0);
    const today = todayKey();
    fetch(`/api/scores?league=${view}&start=${today}&end=${addDays(today, 14)}`)
      .then(r => r.json())
      .then(j => {
        if (cancelled) return;
        const games = (j.games || [])
          .filter(g => g.state !== "post")                 // still to come or live
          .filter(g => view !== "USO" || g.isNationalTv)    // US Open: televised only (huge draw)
          .sort((a, b) => (a.dateKey + a.time).localeCompare(b.dateKey + b.time));
        setUpcoming(games);
      })
      .catch(() => { if (!cancelled) setUpcoming([]); });
    return () => { cancelled = true; };
  }, [view]);

  // On the US Open, "upcoming" should follow whichever tour (Men/Women) is
  // selected above — clicking the ATP/WTA toggle should re-scope this list too.
  const upcomingFiltered = view === "USO"
    ? upcoming.filter(g => (g.tour || "").toLowerCase() === tennisTour)
    : upcoming;
  useEffect(() => { setUpcomingPage(0); }, [tennisTour]);
  const upcomingPageCount = Math.max(1, Math.ceil(upcomingFiltered.length / PAGE_SIZE));
  const upcomingShown = upcomingFiltered.slice(upcomingPage * PAGE_SIZE, upcomingPage * PAGE_SIZE + PAGE_SIZE);

  const base = STANDINGS[view];
  // Live data is either a single ranked array (WNBA) or an object of
  // conference → ranked array (MLB=AL/NL, NBA=East/West, NFL=AFC/NFC).
  // Tennis rankings live under separate atp/wta keys (not "uso"), selected by
  // the ATP/WTA sub-toggle; everything else keys off the league name directly.
  const liveData = liveStandings && (
    view === "USO" ? liveStandings[tennisTour] : liveStandings[view.toLowerCase()]
  );
  const liveIsTable = Array.isArray(liveData) && liveData.length > 0;
  const liveIsGrouped = liveData && !Array.isArray(liveData) && typeof liveData === "object" && Object.keys(liveData).length > 0;
  const hasLive = liveIsTable || liveIsGrouped;
  const s = liveIsTable ? { ...base, rows: liveData } : base;
  const updatedLabel = (hasLive && liveUpdated)
    ? new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(liveUpdated)) + " CT"
    : STANDINGS_UPDATED;

  const CONF_LABEL = { AL: "American League", NL: "National League", East: "Eastern Conference", West: "Western Conference", AFC: "AFC", NFC: "NFC" };
  const PLAYOFF_CUT = { WNBA: 8, MLB: 6, NBA: 8, NFL: 7, NHL: 8, MLS: 9 };
  const POINTS_TABLE = view === "NHL" || view === "MLS"; // ranked by points, W-L-OT/T record
  // Regular-season length, so we can work out how many games a team has left.
  const SEASON_GAMES = { WNBA: 44, NBA: 82, NFL: 17, MLB: 162 };

  // Work out each team's playoff situation from the standings we already have —
  // no extra API call. For a casual fan "how many more wins do they need?" is
  // the most concrete way to say whether a team's season is still alive, so we
  // compute a magic number (wins that would guarantee a spot) and flag teams
  // that are mathematically out.
  const computeRace = (rows, cut) => {
    const total = SEASON_GAMES[view];
    const race = {};
    if (!total || !cut || !rows || rows.length <= cut) return race;

    const played = t => (Number(t.w) || 0) + (Number(t.l) || 0);
    const left = t => Math.max(0, total - played(t));
    const maxWins = t => (Number(t.w) || 0) + left(t);

    // The team holding the last playoff spot, and the best team outside it.
    const holder = rows[cut - 1];
    const chaser = rows[cut];
    if (!holder || !chaser) return race;

    rows.forEach((t, i) => {
      const w = Number(t.w) || 0;
      const rem = left(t);
      const inSpot = i < cut;
      // Eliminated: even winning out can't catch the team in the last spot.
      const eliminated = !inSpot && maxWins(t) < (Number(holder.w) || 0);
      // Clinched: even if the best chaser wins out, they can't catch this team.
      const clinched = inSpot && w > maxWins(chaser);
      // Magic number — wins still needed to be mathematically safe.
      const target = inSpot ? maxWins(chaser) : (Number(holder.w) || 0);
      const magic = Math.max(0, Math.min(rem, target - w + 1));
      race[t.team] = { rem, eliminated, clinched, magic, inSpot };
    });
    return race;
  };

  // Compact playoff-race chip shown next to a team in the standings.
  const RaceChip = ({ r }) => {
    if (!r) return null;
    if (r.clinched)   return <Chip bg="#1F7A4D" label="CLINCHED" title="Guaranteed a playoff spot" />;
    if (r.eliminated) return <Chip bg="#9AA5B1" label="OUT" title="Mathematically eliminated from playoff contention" />;
    // A magic number is only honest for a team currently HOLDING a spot. For a
    // team chasing from outside, how many wins they need depends on results
    // they don't control, so we say they're in the hunt rather than inventing
    // a precise number.
    if (!r.inSpot) {
      return <Chip bg="#E8590C" label="IN THE HUNT" title={`Still alive for a playoff spot · ${r.rem} games left`} />;
    }
    // Early in a season every team is "50-something to clinch" — noise, not news.
    if (r.magic <= 0 || r.magic > 10) return null;
    return (
      <Chip
        bg={r.magic <= 3 ? "#C8102E" : "#1D5BBF"}
        label={`${r.magic} TO CLINCH`}
        title={`${r.magic} more win${r.magic === 1 ? "" : "s"} guarantees a playoff spot · ${r.rem} games left`}
      />
    );
  };

  // Shared table renderer — same layout as the loved WNBA table
  const renderTable = (rows, playoffCut, cols, footNote, race) => (
    <>
      <div style={{ background: C.surface, border: `1px solid ${C.line}`, borderRadius: 12, overflow: "hidden" }}>
        <div style={{ display: "flex", padding: "8px 14px", background: lc, fontSize: 10, fontWeight: 800, letterSpacing: "0.08em", color: "#fff" }}>
          <span style={{ width: 28 }}>#</span>
          <span style={{ flex: 1 }}>TEAM</span>
          {cols.map(c => <span key={c} style={{ width: 56, textAlign: "right" }}>{c}</span>)}
        </div>
        {rows.map((t, i) => {
          const inPlayoffs = t.rank <= playoffCut;
          const isCut = t.rank === playoffCut;
          const statCells = cols.map(c => {
            if (c === "W–L") return `${t.w}–${t.l}`;
            if (c === "REC") return `${t.w}–${t.l}–${t.otl != null ? t.otl : 0}`;
            if (c === "STRK") return t.streak;
            if (c === "GB")   return t.gb;
            if (c === "PTS")  return t.pts;
            if (c === "PLAYED") return t.played;
            return "";
          });
          return (
            <div key={t.team}>
              <div style={{
                display: "flex", alignItems: "center", padding: "11px 14px",
                background: inPlayoffs ? lc + "10" : C.surface,
                borderTop: i === 0 ? "none" : `1px solid ${C.lineSoft}`,
              }}>
                <span style={{ width: 28, fontSize: 14, fontWeight: 900, color: inPlayoffs ? lc : C.inkFaint }}>{t.rank}</span>
                <span style={{ flex: 1, display: "flex", alignItems: "center", gap: 7 }}>
                  <TeamLogo team={t.team} size={22} />
                  <span style={{ fontSize: 14, fontWeight: 700, color: C.ink }}>{t.team}</span>
                  {t.conf && <span style={{ fontSize: 9, fontWeight: 700, color: C.inkFaint, border: `1px solid ${C.line}`, borderRadius: 3, padding: "1px 4px" }}>{t.conf}</span>}
                  <RaceChip r={race && race[t.team]} />
                </span>
                {statCells.map((v, j) => {
                  const isStreak = cols[j] === "STRK";
                  return (
                    <span key={j} style={{
                      width: 56, textAlign: "right", fontSize: j === 0 ? 13 : 12,
                      fontWeight: 700,
                      color: isStreak
                        ? (v?.[0] === "W" ? "#1F7A4D" : "#C0392B")
                        : C.inkMid,
                    }}>{v}</span>
                  );
                })}
              </div>
              {isCut && (
                <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 14px", background: C.bg }}>
                  <div style={{ flex: 1, height: 0, borderTop: `2px dashed ${C.red}` }} />
                  <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: "0.08em", color: C.red }}>PLAYOFF CUT LINE</span>
                  <div style={{ flex: 1, height: 0, borderTop: `2px dashed ${C.red}` }} />
                </div>
              )}
            </div>
          );
        })}
      </div>
      {footNote && <div style={{ fontSize: 12, color: C.inkFaint, marginTop: 10, lineHeight: 1.5 }}>{footNote}</div>}
    </>
  );

  // AP-poll renderer for college (CFB / WVB): rank, movement since last week,
  // record, and first-place votes — the things the poll is actually about.
  const renderPoll = (rows, cut, footNote, isTennis) => (
    <>
      <div style={{ background: C.surface, border: `1px solid ${C.line}`, borderRadius: 12, overflow: "hidden" }}>
        <div style={{ display: "flex", padding: "8px 14px", background: lc, fontSize: 10, fontWeight: 800, letterSpacing: "0.08em", color: "#fff" }}>
          <span style={{ width: 28 }}>#</span>
          <span style={{ flex: 1 }}>{isTennis ? "PLAYER" : "TEAM"}</span>
          <span style={{ width: 44, textAlign: "right" }}>MOVE</span>
          <span style={{ width: 62, textAlign: "right" }}>{isTennis ? "POINTS" : "RECORD"}</span>
        </div>
        {rows.map((t, i) => {
          const inCut = cut > 0 && t.rank <= cut;
          const isCut = cut > 0 && t.rank === cut;
          // ESPN's trend is "+3" / "-2" / "-" relative to last week's poll.
          const mv = String(t.trend || "").trim();
          const up = mv.startsWith("+");
          const down = mv.startsWith("-") && mv.length > 1;
          return (
            <div key={t.team}>
              <div style={{
                display: "flex", alignItems: "center", padding: "11px 14px",
                background: inCut ? lc + "10" : C.surface,
                borderTop: i === 0 ? "none" : `1px solid ${C.lineSoft}`,
              }}>
                <span style={{ width: 28, fontSize: 14, fontWeight: 900, color: inCut ? lc : C.inkFaint }}>{t.rank}</span>
                <span style={{ flex: 1, display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                  {isTennis
                    ? <Headshot src={t.logo} name={t.team} size={26} lc={lc} />
                    : <TeamLogo team={t.team} size={22} />}
                  {isTennis && t.flag && <img src={t.flag} alt="" width={18} height={12} style={{ objectFit: "cover", borderRadius: 2, flexShrink: 0 }} />}
                  <span style={{ fontSize: 14, fontWeight: 700, color: C.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.team}</span>
                  {t.firstPlaceVotes > 0 && (
                    <span title={`${t.firstPlaceVotes} first-place votes`} style={{ fontSize: 9, fontWeight: 800, color: lc, border: `1px solid ${lc}55`, borderRadius: 3, padding: "1px 4px", flexShrink: 0 }}>
                      {t.firstPlaceVotes} 1st
                    </span>
                  )}
                </span>
                <span style={{ width: 44, textAlign: "right", fontSize: 12, fontWeight: 800, color: up ? "#1F7A4D" : down ? "#C0392B" : C.inkFaint }}>
                  {up ? `▲${mv.slice(1)}` : down ? `▼${mv.slice(1)}` : "–"}
                </span>
                <span style={{ width: 62, textAlign: "right", fontSize: 12.5, fontWeight: 700, color: C.inkMid }}>
                  {isTennis ? (t.points != null ? Number(t.points).toLocaleString() : "—") : (t.record || "—")}
                </span>
              </div>
              {isCut && (
                <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 14px", background: C.bg }}>
                  <div style={{ flex: 1, height: 0, borderTop: `2px dashed ${C.red}` }} />
                  <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: "0.08em", color: C.red }}>PLAYOFF CUT LINE</span>
                  <div style={{ flex: 1, height: 0, borderTop: `2px dashed ${C.red}` }} />
                </div>
              )}
            </div>
          );
        })}
      </div>
      {footNote && <div style={{ fontSize: 12, color: C.inkFaint, marginTop: 10, lineHeight: 1.5 }}>{footNote}</div>}
    </>
  );

  // Render conference-split standings (MLB / NBA / NFL): one table per group.
  const renderGrouped = (obj, cut, cols) => (
    <>
      {Object.keys(obj).map(k => (obj[k] && obj[k].length ? (
        <div key={k} style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: "0.06em", color: lc, marginBottom: 8 }}>{CONF_LABEL[k] || k}</div>
          {/* Each conference races for its own set of playoff spots. */}
          {renderTable(obj[k], cut, cols, null, computeRace(obj[k], cut))}
        </div>
      ) : null))}
    </>
  );

  // FIBA Women's World Cup: four groups (A/B/C/D) of national teams, each a
  // small W-L table with point differential. The top finishers advance, but
  // the exact number varies by round format, so we don't draw a cut line.
  const renderGroups = (obj) => (
    <>
      {Object.keys(obj).sort().map(g => (obj[g] && obj[g].length ? (
        <div key={g} style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: "0.06em", color: lc, marginBottom: 8 }}>GROUP {g}</div>
          <div style={{ background: C.surface, border: `1px solid ${C.line}`, borderRadius: 12, overflow: "hidden" }}>
            <div style={{ display: "flex", padding: "8px 14px", background: lc, fontSize: 10, fontWeight: 800, letterSpacing: "0.08em", color: "#fff" }}>
              <span style={{ width: 28 }}>#</span>
              <span style={{ flex: 1 }}>TEAM</span>
              <span style={{ width: 56, textAlign: "right" }}>W–L</span>
              <span style={{ width: 56, textAlign: "right" }}>DIFF</span>
            </div>
            {obj[g].map((t, i) => (
              <div key={t.team} style={{
                display: "flex", alignItems: "center", padding: "11px 14px",
                background: i < 2 ? lc + "10" : C.surface,
                borderTop: i === 0 ? "none" : `1px solid ${C.lineSoft}`,
              }}>
                <span style={{ width: 28, fontSize: 14, fontWeight: 900, color: i < 2 ? lc : C.inkFaint }}>{t.rank}</span>
                <span style={{ flex: 1, display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                  <TeamLogo team={t.team} size={22} />
                  <span style={{ fontSize: 14, fontWeight: 700, color: C.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.team}</span>
                </span>
                <span style={{ width: 56, textAlign: "right", fontSize: 13, fontWeight: 700, color: C.inkMid }}>{t.w}–{t.l}</span>
                <span style={{ width: 56, textAlign: "right", fontSize: 12.5, fontWeight: 700, color: t.diff > 0 ? "#1F7A4D" : t.diff < 0 ? "#C0392B" : C.inkMid }}>
                  {t.diff > 0 ? `+${t.diff}` : t.diff}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null))}
    </>
  );

  return (
    <div>
      <LeagueDropdown leagues={leagues} value={view} onChange={setView} />

      {/* Updated-as-of notice */}
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 12, fontSize: 11, color: C.inkFaint, fontWeight: 600 }}>
        <span style={{ fontSize: 12 }}>🕒</span>
        Standings updated as of {updatedLabel}
      </div>

      {/* Header */}
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 6 }}>
        <span style={{ fontSize: 20, fontWeight: 900, color: C.ink }}>{s.emoji} {s.label}</span>
        {hasLive && (seasonStatus(view, todayKey()) || {}).ended && (
          <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.08em", color: C.inkDim, background: C.lineSoft, borderRadius: 4, padding: "3px 7px", alignSelf: "center", whiteSpace: "nowrap" }}>FINAL · OFF-SEASON</span>
        )}
      </div>
      <p style={{ fontSize: 13, color: C.inkDim, lineHeight: 1.55, marginBottom: 14 }}>{s.blurb}</p>

      {/* What's next — season progression timeline, driven by real dates so the
          "you are here" dot moves on its own instead of being hand-maintained. */}
      {(() => {
        const st = seasonStatus(view, todayKey());
        if (!st) return null;
        return (
          <div style={{ background: C.surface, border: `1px solid ${C.line}`, borderRadius: 12, padding: "12px 14px", marginBottom: 18 }}>
            <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: C.inkFaint, marginBottom: 10 }}>
              WHAT'S NEXT
            </div>
            {st.milestones.map((m, i, arr) => {
              const isNext = st.next && m.date === st.next.date;
              const done = epochDay(m.date) <= epochDay(todayKey());
              return (
                <div key={m.date} style={{ display: "flex", alignItems: "flex-start", gap: 10, marginBottom: i === arr.length - 1 ? 0 : 9 }}>
                  <span style={{
                    width: 8, height: 8, borderRadius: "50%", flexShrink: 0, marginTop: 4,
                    background: isNext ? lc : done ? C.line : "transparent",
                    border: isNext || done ? "none" : `2px solid ${C.line}`,
                  }} />
                  <div style={{ flex: 1 }}>
                    <span style={{ fontSize: 12.5, fontWeight: 800, color: isNext ? lc : done ? C.inkFaint : C.ink }}>{m.label}</span>
                    <span style={{ fontSize: 12, color: C.inkFaint, marginLeft: 7 }}>{m.when}</span>
                    {isNext && st.daysToNext != null && (
                      <span style={{ fontSize: 11, color: lc, fontWeight: 700, marginLeft: 7 }}>
                        · {st.daysToNext === 0 ? "today" : `in ${st.daysToNext} day${st.daysToNext === 1 ? "" : "s"}`}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        );
      })()}

      {/* Upcoming matches — for tournament sports, "when do they play next?" is
          the real question rankings can't answer. Paged, and on the US Open it
          follows whichever tour (Men/Women) is selected above. */}
      {(view === "FIBA" || view === "USO") && upcomingFiltered.length > 0 && (
        <div style={{ background: C.surface, border: `1px solid ${C.line}`, borderRadius: 12, padding: "12px 14px", marginBottom: 18 }}>
          <div style={{ display: "flex", alignItems: "center", marginBottom: 10 }}>
            <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: C.inkFaint }}>
              {view === "USO" ? "NEXT ON TV" : "UPCOMING GAMES"}
            </div>
            {upcomingPageCount > 1 && (
              <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 10.5, color: C.inkFaint, fontWeight: 700 }}>{upcomingPage + 1} / {upcomingPageCount}</span>
                <button onClick={() => setUpcomingPage(p => Math.max(0, p - 1))} disabled={upcomingPage === 0} style={{
                  width: 22, height: 22, borderRadius: 6, border: `1px solid ${C.line}`, background: C.bg, fontFamily: "inherit",
                  color: upcomingPage === 0 ? C.line : C.inkDim, cursor: upcomingPage === 0 ? "default" : "pointer", fontSize: 12, lineHeight: "20px", padding: 0,
                }}>‹</button>
                <button onClick={() => setUpcomingPage(p => Math.min(upcomingPageCount - 1, p + 1))} disabled={upcomingPage >= upcomingPageCount - 1} style={{
                  width: 22, height: 22, borderRadius: 6, border: `1px solid ${C.line}`, background: C.bg, fontFamily: "inherit",
                  color: upcomingPage >= upcomingPageCount - 1 ? C.line : C.inkDim, cursor: upcomingPage >= upcomingPageCount - 1 ? "default" : "pointer", fontSize: 12, lineHeight: "20px", padding: 0,
                }}>›</button>
              </div>
            )}
          </div>
          {upcomingShown.map((g, i) => {
            const isLive = g.state === "in";
            return (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 0", borderTop: i === 0 ? "none" : `1px solid ${C.lineSoft}` }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: C.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {g.away} <span style={{ color: C.inkFaint, fontWeight: 400 }}>vs</span> {g.home}
                  </div>
                  <div style={{ fontSize: 11, color: C.inkFaint }}>
                    {fmtDayLabel(g.dateKey)} · {g.time}{g.round ? ` · ${g.round}` : ""}{g.network ? ` · ${g.network}` : ""}
                  </div>
                </div>
                {isLive
                  ? <span style={{ fontSize: 9, fontWeight: 800, color: "#fff", background: C.red, borderRadius: 3, padding: "2px 6px", flexShrink: 0 }}>LIVE</span>
                  : <VerdictDot level={g.verdict} />}
              </div>
            );
          })}
        </div>
      )}

      {/* NBA: last season's championship bracket — only when we have no live standings */}
      {view === "NBA" && !hasLive && (
        <>
          {NBA_BRACKET.rounds.map(round => (
            <div key={round.name} style={{ marginBottom: 22 }}>
              <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.1em", color: C.inkFaint, marginBottom: 10 }}>
                {round.name.toUpperCase()} · best-of-7
              </div>
              {round.series.map((sr, i) => <SeriesBox key={i} s={sr} />)}
            </div>
          ))}
          <div style={{ background: "#15202B", borderRadius: 12, padding: "16px 18px", color: "#fff" }}>
            <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 6 }}>🏆 2026 NBA Champions</div>
            <p style={{ fontSize: 13, color: "rgba(255,255,255,0.8)", lineHeight: 1.6, margin: 0 }}>
              The New York Knicks beat the San Antonio Spurs 4–1 to win the championship — their first title in over 50 years. The season is now over; next season tips off in October.
            </p>
          </div>
        </>
      )}

      {/* Off-season leagues: status card (only when we have no live standings) */}
      {s.status && !hasLive && (
        <div style={{ background: C.surface, border: `1px solid ${C.line}`, borderRadius: 12, padding: "22px 20px" }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: C.ink, marginBottom: 6 }}>{s.status}</div>
          <div style={{ fontSize: 13, color: C.inkDim, lineHeight: 1.6, marginBottom: 14 }}>{s.blurb}</div>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8, background: lc + "15", border: `1px solid ${lc}40`, borderRadius: 8, padding: "9px 14px" }}>
            <span style={{ fontSize: 16 }}>{s.emoji}</span>
            <span style={{ fontSize: 13, fontWeight: 700, color: lc }}>{s.next}</span>
          </div>
        </div>
      )}

      {/* Playoff race summary — the "so what" before the numbers. */}
      {(() => {
        if (!liveIsTable || !PLAYOFF_CUT[view] || !SEASON_GAMES[view]) return null;
        const race = computeRace(liveData, PLAYOFF_CUT[view]);
        const vals = Object.entries(race);
        if (!vals.length) return null;
        const clinched = vals.filter(([, r]) => r.clinched).length;
        const out = vals.filter(([, r]) => r.eliminated).length;
        const alive = vals.length - clinched - out;
        const closest = vals
          .filter(([, r]) => !r.clinched && !r.eliminated && r.inSpot && r.magic > 0)
          .sort((a, b) => a[1].magic - b[1].magic)[0];
        const anyRem = vals[0][1].rem;
        return (
          <div style={{ background: C.surface, border: `1px solid ${C.line}`, borderRadius: 12, padding: "12px 14px", marginBottom: 18 }}>
            <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: C.inkFaint, marginBottom: 8 }}>
              PLAYOFF RACE
            </div>
            <div style={{ display: "flex", gap: 18, flexWrap: "wrap", marginBottom: 8 }}>
              {[["Clinched", clinched, "#1F7A4D"], ["Still alive", alive, lc], ["Eliminated", out, "#9AA5B1"]].map(([l, n, c]) => (
                <div key={l}>
                  <div style={{ fontSize: 19, fontWeight: 900, color: c }}>{n}</div>
                  <div style={{ fontSize: 11, color: C.inkFaint, fontWeight: 600 }}>{l}</div>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 12.5, color: C.inkDim, lineHeight: 1.55 }}>
              {PLAYOFF_CUT[view]} teams make the playoffs
              {anyRem > 0 ? ` · about ${anyRem} games left in the season` : ""}
              {closest ? `. ${closest[0]} is closest to locking in a spot — ${closest[1].magic} more win${closest[1].magic === 1 ? "" : "s"} does it.` : "."}
            </div>
          </div>
        );
      })()}

      {/* Tennis ATP/WTA sub-toggle — the US Open "standings" is two rankings. */}
      {view === "USO" && (
        <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
          {[["atp", "Men (ATP)"], ["wta", "Women (WTA)"]].map(([id, lbl]) => (
            <button key={id} onClick={() => setTennisTour(id)} style={{
              flex: 1, padding: "9px 12px", borderRadius: 9, cursor: "pointer", fontFamily: "inherit",
              fontSize: 13, fontWeight: 800,
              background: tennisTour === id ? lc : C.surface,
              color: tennisTour === id ? "#fff" : C.inkDim,
              border: `1px solid ${tennisTour === id ? lc : C.line}`,
            }}>{lbl}</button>
          ))}
        </div>
      )}

      {/* Standings tables — grouped (MLB/NBA/NFL/FIBA), single (WNBA live), or curated */}
      {(liveIsGrouped && view === "FIBA") ? (
        <>
          {renderGroups(liveData)}
          <div style={{ fontSize: 12, color: C.inkFaint, marginTop: 2, lineHeight: 1.5 }}>
            Four groups of four. The top teams from each group advance to the knockout rounds. DIFF = total points scored minus points allowed.
          </div>
        </>
      ) : liveIsGrouped ? (
        <>
          {renderGrouped(liveData, PLAYOFF_CUT[view] || 0, POINTS_TABLE ? ["REC", "PTS"] : ["W–L", "GB"])}
          <div style={{ fontSize: 12, color: C.inkFaint, marginTop: 2, lineHeight: 1.5 }}>
            {view === "MLB"
              ? "All 30 teams, split by league (AL / NL). Green = in a playoff spot. GB = games behind the league leader."
              : view === "NHL"
                ? "Green = in a playoff spot. REC = wins–losses–overtime losses. PTS = 2 per win, 1 per overtime loss."
                : view === "MLS"
                  ? "Green = in a playoff spot. REC = wins–losses–ties. PTS = 3 per win, 1 per tie."
                  : "Green = in a playoff spot. GB = games behind the conference leader."}
          </div>
        </>
      ) : (liveIsTable && s.isPoll) ? (
        renderPoll(liveData, s.playoffCut,
          view === "WCBB"
            ? "Voted on weekly by sportswriters. ▲▼ shows movement since last week. The top 16 host the first two rounds of the NCAA Tournament."
            : view === "CFB"
            ? "Voted on weekly by sportswriters. ▲▼ shows movement since last week. The top 12 make the College Football Playoff."
            : view === "WVB"
              ? "Voted on weekly by coaches and writers. ▲▼ shows movement since last week. The top teams host NCAA Tournament matches in December."
              : "Official world ranking based on points earned at tournaments over the past year. ▲▼ shows movement since the last update.",
          s.isTennis)
      ) : liveIsTable ? (
        renderTable(liveData, PLAYOFF_CUT[view] || 0,
          view === "EPL" ? ["PTS", "PLAYED"] : ["W–L", "GB"],
          view === "WNBA" ? "Green = currently in the playoffs. GB = games behind the leader. The tag next to each team shows how many more wins would guarantee a playoff spot — tap and hold for detail."
            : view === "EPL" ? "Ranked by points (3 for a win, 1 for a draw). The top clubs qualify for the Champions League." : null,
          computeRace(liveData, PLAYOFF_CUT[view] || 0))
      ) : (s.isPoll || s.isGroups) ? (
        <div style={{ background: C.surface, border: `1px solid ${C.line}`, borderRadius: 12, padding: "22px 20px" }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: C.ink, marginBottom: 6 }}>
            {s.isGroups ? "Tournament hasn't started yet" : s.isTennis ? "Rankings loading" : "Poll not out yet"}
          </div>
          <div style={{ fontSize: 13, color: C.inkDim, lineHeight: 1.6 }}>
            {s.isGroups
              ? "The FIBA Women's World Cup group standings appear here once the tournament is underway (September 4–14)."
              : s.isTennis
                ? "The latest ATP and WTA world rankings load here. Check back shortly."
                : "This poll refreshes once a week during the season. Check back after this week's games."}
          </div>
        </div>
      ) : (
        s.rows && renderTable(
          s.rows, s.playoffCut, s.cols,
          view === "MLS" ? "PTS = points (3 for a win, 1 for a draw). Eastern Conference shown." : null
        )
      )}
    </div>
  );
}

/* ─── PLAYERS TAB ─────────────────────────────────────────── */

// Real player headshots/photos for marquee stars (Wikimedia Commons —
// hotlink-friendly). Falls back to the initials avatar if any fail to load.
const PLAYER_PHOTO = {
  "Lionel Messi": "https://upload.wikimedia.org/wikipedia/commons/thumb/b/b4/Lionel-Messi-Argentina-2022-FIFA-World-Cup_%28cropped%29.jpg/240px-Lionel-Messi-Argentina-2022-FIFA-World-Cup_%28cropped%29.jpg",
  "Kylian Mbappé": "https://upload.wikimedia.org/wikipedia/commons/thumb/b/bd/Kylian_Mbapp%C3%A9_2018_%28cropped%29.jpg/240px-Kylian_Mbapp%C3%A9_2018_%28cropped%29.jpg",
  "Cristiano Ronaldo": "https://upload.wikimedia.org/wikipedia/commons/thumb/8/8c/Cristiano_Ronaldo_2018.jpg/240px-Cristiano_Ronaldo_2018.jpg",
  "Jude Bellingham": "https://upload.wikimedia.org/wikipedia/commons/thumb/0/0e/Jude_Bellingham_2023_%28cropped%29.jpg/240px-Jude_Bellingham_2023_%28cropped%29.jpg",
  "Christian Pulisic": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/93/Christian_Pulisic_2019_%28cropped%29.jpg/240px-Christian_Pulisic_2019_%28cropped%29.jpg",
  "Vinícius Júnior": "https://upload.wikimedia.org/wikipedia/commons/thumb/4/4a/Vinicius_Junior_2021.jpg/240px-Vinicius_Junior_2021.jpg",
};

function PlayerAvatar({ name, team, size = 56, photo: photoProp }) {
  const c = teamColor(team);
  const initials = name.split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase();
  const photo = photoProp || PLAYER_PHOTO[name];
  const [failed, setFailed] = useState(false);

  const fallbackAvatar = (
    <div style={{
      width: size, height: size, borderRadius: "50%", flexShrink: 0,
      background: `linear-gradient(135deg, ${c} 0%, ${c}AA 100%)`,
      display: "flex", alignItems: "center", justifyContent: "center",
      fontSize: size * 0.32, fontWeight: 900, color: "#fff",
      border: `2px solid ${c}55`,
    }}>{initials}</div>
  );

  if (!photo || failed) return fallbackAvatar;

  return (
    <div style={{
      width: size, height: size, borderRadius: "50%", flexShrink: 0,
      overflow: "hidden", border: `2px solid ${c}55`, background: c,
    }}>
      <img
        src={photo}
        alt={name}
        width={size}
        height={size}
        loading="lazy"
        onError={() => setFailed(true)}
        style={{ width: size, height: size, objectFit: "cover", objectPosition: "top center" }}
      />
    </div>
  );
}

// Module-level cache so each headshot is fetched once and shared everywhere
// (overview, team views, roster rows, detail modal) — instant on revisit.
const HEADSHOT_CACHE = {};

// An avatar that self-fetches the player's real headshot (falls back to
// initials). Pass `seed` to skip the fetch when a URL is already known.
function PhotoAvatar({ name, team, league, size, seed }) {
  const cacheKey = `${league}:${team}:${name}`;
  const [photo, setPhoto] = useState(seed || HEADSHOT_CACHE[cacheKey]);
  useEffect(() => {
    if (seed) { setPhoto(seed); return; }
    if (HEADSHOT_CACHE[cacheKey]) { setPhoto(HEADSHOT_CACHE[cacheKey]); return; }
    if (!league || !team || !name) return;
    let cancelled = false;
    fetch(`/api/headshot?league=${encodeURIComponent(league)}&team=${encodeURIComponent(team)}&name=${encodeURIComponent(name)}`)
      .then(r => r.json())
      .then(async j => {
        if (j && j.headshot) { HEADSHOT_CACHE[cacheKey] = j.headshot; if (!cancelled) setPhoto(j.headshot); return; }
        // ESPN has no headshot (common for EPL) → fall back to a Wikipedia photo.
        const w = await fetchWiki(name, league);
        if (w && w.thumbnail) { HEADSHOT_CACHE[cacheKey] = w.thumbnail; if (!cancelled) setPhoto(w.thumbnail); }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [name, team, league, seed, cacheKey]);
  return <PlayerAvatar name={name} team={team} size={size} photo={photo} />;
}

function StarPlayerCard({ p, lc, league }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{
      background: C.surface, border: `1px solid ${C.line}`,
      borderLeft: `4px solid ${teamColor(p.team)}`, borderRadius: 10, overflow: "hidden",
    }}>
      <div style={{ display: "flex", gap: 14, alignItems: "flex-start", padding: "14px 16px" }}>
        <PhotoAvatar name={p.name} team={p.team} league={league} size={54} seed={p.photo} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 3, flexWrap: "wrap" }}>
            <span style={{ fontSize: 16, fontWeight: 800, color: C.ink }}>{p.name}</span>
            <TeamLogo team={p.team} size={18} />
            <span style={{ fontSize: 12, color: teamColor(p.team), fontWeight: 700 }}>{p.team}</span>
            <span style={{ fontSize: 10, color: C.inkFaint, fontWeight: 600, border: `1px solid ${C.line}`, borderRadius: 3, padding: "1px 6px" }}>{p.pos}</span>
          </div>
          <p style={{ fontSize: 13, color: C.inkMid, lineHeight: 1.6, margin: "0 0 8px" }}>{p.note}</p>

          {/* quick stat strip */}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
            {p.stats.map(([label, val]) => (
              <div key={label} style={{ background: lc + "12", borderRadius: 6, padding: "4px 10px", textAlign: "center" }}>
                <div style={{ fontSize: 14, fontWeight: 900, color: lc, lineHeight: 1 }}>{val}</div>
                <div style={{ fontSize: 9, fontWeight: 700, color: C.inkFaint, letterSpacing: "0.04em" }}>{label}</div>
              </div>
            ))}
          </div>

          <button onClick={() => setOpen(!open)} style={{
            background: "none", border: "none", cursor: "pointer", padding: 0,
            fontSize: 12, fontWeight: 700, color: lc, fontFamily: "inherit",
          }}>{open ? "Show less ▴" : "See more ▾"}</button>
        </div>
      </div>

      {open && (
        <div style={{ padding: "0 16px 16px 16px", borderTop: `1px solid ${C.lineSoft}`, paddingTop: 14 }}>
          <div style={{ fontSize: 12, color: C.inkDim, marginBottom: 10 }}>
            <span style={{ fontWeight: 700, color: C.ink }}>In the league since:</span> {p.debut}
          </div>
          <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.08em", color: C.inkFaint, marginBottom: 8 }}>GOOD TO KNOW</div>
          {p.facts.map((f, i) => (
            <div key={i} style={{ display: "flex", gap: 9, marginBottom: 7 }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: lc, flexShrink: 0, marginTop: 6 }} />
              <span style={{ fontSize: 13, color: C.inkMid, lineHeight: 1.5 }}>{f}</span>
            </div>
          ))}
          <a href={p.link} target="_blank" rel="noopener noreferrer" style={{
            display: "inline-flex", alignItems: "center", gap: 6, marginTop: 8,
            background: lc, color: "#fff", padding: "8px 14px", borderRadius: 6,
            fontSize: 12, fontWeight: 700, textDecoration: "none",
          }}>Read full profile ↗</a>
        </div>
      )}
    </div>
  );
}

// A roster player's headshot with a graceful initials fallback.
function Headshot({ src, name, size, lc }) {
  const [failed, setFailed] = useState(false);
  const initials = (name || "?").split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase();
  if (!src || failed) {
    return (
      <div style={{ width: size, height: size, borderRadius: "50%", flexShrink: 0, background: lc, color: "#fff",
        display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.36, fontWeight: 800 }}>{initials}</div>
    );
  }
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", flexShrink: 0, overflow: "hidden", border: `2px solid ${lc}55`, background: lc }}>
      <img src={src} alt={name} width={size} height={size} loading="lazy" onError={() => setFailed(true)}
        style={{ width: size, height: size, objectFit: "cover", objectPosition: "top center" }} />
    </div>
  );
}

// Look up a short Wikipedia summary + article link for a player.
const WIKI_TERM = { WNBA: "basketball", NBA: "basketball", MLB: "baseball", NFL: "football", NHL: "hockey" };
async function fetchWiki(name, league) {
  const searchUrl = `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(name)}`;
  try {
    const term = WIKI_TERM[league] || "";
    const s = await fetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(`${name} ${term}`)}&srlimit=1&format=json&origin=*`).then(r => r.json());
    const title = s && s.query && s.query.search && s.query.search[0] && s.query.search[0].title;
    if (!title) return { extract: "", url: searchUrl, thumbnail: "" };
    const sum = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`).then(r => r.json());
    return {
      extract: sum.extract || "",
      url: (sum.content_urls && sum.content_urls.desktop && sum.content_urls.desktop.page) || `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`,
      thumbnail: (sum.thumbnail && sum.thumbnail.source) || (sum.originalimage && sum.originalimage.source) || "",
    };
  } catch {
    return { extract: "", url: searchUrl, thumbnail: "" };
  }
}

// Coach avatar — ESPN has no coach photos, so pull one from Wikipedia.
// Cached per coach so a list of them doesn't refire the same lookups on every
// render, and so a photo already fetched elsewhere shows instantly.
const COACH_PHOTO_CACHE = {};
function CoachAvatar({ name, team, league, lc, size = 34 }) {
  const [photo, setPhoto] = useState(() => COACH_PHOTO_CACHE[name] || "");
  useEffect(() => {
    if (COACH_PHOTO_CACHE[name]) { setPhoto(COACH_PHOTO_CACHE[name]); return; }
    let cancelled = false;
    fetchWiki(name, league).then(w => {
      if (w && w.thumbnail) {
        COACH_PHOTO_CACHE[name] = w.thumbnail;
        if (!cancelled) setPhoto(w.thumbnail);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [name, league]);
  return <Headshot src={photo} name={name} size={size} lc={lc} />;
}

// One roster player row: tap "see more" to read a Wikipedia blurb + open the article.
// One roster row — tapping opens the shared player detail modal (same rich
// layout as clicking any other player).
function RosterPlayerRow({ p, lc, league, team, first, onSelect }) {
  return (
    <div onClick={() => onSelect && onSelect({ name: p.name, team, pos: p.pos, headshot: p.headshot, league })}
      style={{ borderTop: first ? "none" : `1px solid ${C.lineSoft}`, display: "flex", alignItems: "center", gap: 11, padding: "10px 14px", cursor: "pointer" }}>
      <Headshot src={p.headshot} name={p.name} size={36} lc={lc} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: C.ink }}>{p.name}{p.jersey ? <span style={{ color: C.inkFaint, fontWeight: 600 }}>{` · #${p.jersey}`}</span> : ""}</div>
        <div style={{ fontSize: 11, color: C.inkFaint }}>{[p.pos, p.age ? `Age ${p.age}` : ""].filter(Boolean).join(" · ")}</div>
      </div>
      <span style={{ fontSize: 11, fontWeight: 700, color: lc, flexShrink: 0 }}>see more ›</span>
    </div>
  );
}

// Full roster (from /api/players) with headshots; each row opens the detail modal.
function ApiRosterList({ players, lc, league, team, onSelect }) {
  return (
    <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 10, overflow: "hidden" }}>
      {players.map((p, i) => <RosterPlayerRow key={`${p.name}-${i}`} p={p} lc={lc} league={league} team={team} first={i === 0} onSelect={onSelect} />)}
    </div>
  );
}

// Highlighted "player to watch" for teams without a curated star.
// AI-sourced star card for leagues without curated data (EPL): headshot, bio,
// bullet facts, and a Wikipedia link — mirrors the curated StarPlayerCard.
function AiStarCard({ p, lc, league }) {
  const [open, setOpen] = useState(false);
  const [wiki, setWiki] = useState(null);
  const [loading, setLoading] = useState(false);
  const toggle = async () => {
    const willOpen = !open;
    setOpen(willOpen);
    if (willOpen && !wiki && !loading) { setLoading(true); setWiki(await fetchWiki(p.name, league)); setLoading(false); }
  };
  return (
    <div style={{ background: C.surface, border: `1px solid ${C.line}`, borderLeft: `4px solid ${lc}`, borderRadius: 10, padding: "14px 16px" }}>
      <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
        <PhotoAvatar name={p.name} team={p.team} league={league} size={54} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 3, flexWrap: "wrap" }}>
            <span style={{ fontSize: 16, fontWeight: 800, color: C.ink }}>{p.name}</span>
            <TeamLogo team={p.team} size={18} />
            <span style={{ fontSize: 12, color: lc, fontWeight: 700 }}>{p.team}</span>
            {p.pos && <span style={{ fontSize: 10, color: C.inkFaint, fontWeight: 600, border: `1px solid ${C.line}`, borderRadius: 3, padding: "1px 6px" }}>{p.pos}</span>}
          </div>
          {p.blurb && <p style={{ fontSize: 13, color: C.inkMid, lineHeight: 1.6, margin: "0 0 8px" }}>{p.blurb}</p>}
          {p.facts && p.facts.length > 0 && (
            <div style={{ marginBottom: 6 }}>
              {p.facts.map((f, i) => (
                <div key={i} style={{ display: "flex", gap: 9, marginBottom: 5 }}>
                  <span style={{ width: 6, height: 6, borderRadius: "50%", background: lc, flexShrink: 0, marginTop: 6 }} />
                  <span style={{ fontSize: 12.5, color: C.inkMid, lineHeight: 1.5 }}>{f}</span>
                </div>
              ))}
            </div>
          )}
          <button onClick={toggle} style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 12, fontWeight: 700, color: lc, fontFamily: "inherit" }}>{open ? "less ▴" : "read more ▾"}</button>
          {open && (
            <div style={{ marginTop: 8 }}>
              {loading ? <div style={{ fontSize: 12, color: C.inkDim }}>Looking them up…</div> : (
                <>
                  {wiki && wiki.extract && <p style={{ fontSize: 12.5, color: C.inkMid, lineHeight: 1.55, margin: "0 0 9px" }}>{wiki.extract}</p>}
                  <a href={(wiki && wiki.url) || `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(p.name)}`} target="_blank" rel="noopener noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 5, background: lc, color: "#fff", padding: "6px 12px", borderRadius: 6, fontSize: 12, fontWeight: 700, textDecoration: "none" }}>Read on Wikipedia ↗</a>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function FeaturedPlayerCard({ name, blurb, photo, league, lc }) {
  const [open, setOpen] = useState(false);
  const [wiki, setWiki] = useState(null);
  const [loading, setLoading] = useState(false);
  const toggle = async () => {
    const willOpen = !open;
    setOpen(willOpen);
    if (willOpen && !wiki && !loading) {
      setLoading(true);
      setWiki(await fetchWiki(name, league));
      setLoading(false);
    }
  };
  return (
    <div style={{ background: C.surface, border: `1px solid ${C.line}`, borderLeft: `4px solid ${lc}`, borderRadius: 10, padding: "14px 16px", marginBottom: 20 }}>
      <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
        <Headshot src={photo} name={name} size={54} lc={lc} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: C.ink, marginBottom: 3 }}>{name}</div>
          {blurb && <p style={{ fontSize: 13, color: C.inkMid, lineHeight: 1.55, margin: "0 0 8px" }}>{blurb}</p>}
          <button onClick={toggle} style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 12, fontWeight: 700, color: lc, fontFamily: "inherit" }}>{open ? "less ▴" : "see more ▾"}</button>
          {open && (
            <div style={{ marginTop: 9 }}>
              {loading ? <div style={{ fontSize: 12, color: C.inkDim }}>Looking them up…</div> : (
                <>
                  {wiki && wiki.extract && <p style={{ fontSize: 12.5, color: C.inkMid, lineHeight: 1.55, margin: "0 0 9px" }}>{wiki.extract}</p>}
                  <a href={(wiki && wiki.url) || `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(name)}`} target="_blank" rel="noopener noreferrer" style={{
                    display: "inline-flex", alignItems: "center", gap: 5, background: lc, color: "#fff",
                    padding: "6px 12px", borderRadius: 6, fontSize: 12, fontWeight: 700, textDecoration: "none",
                  }}>Read on Wikipedia ↗</a>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Player detail modal: real bio + bullet facts (from /api/player-info) + a
// Wikipedia link and headshot. Replaces the old "full bio coming soon" stub.
function PlayerDetailModal({ player, onClose }) {
  const lc = LEAGUE_COLORS[player.league] || C.red;
  const [info, setInfo] = useState(null); // null = loading; {blurb, facts}
  const [wiki, setWiki] = useState(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/ai?action=player-info&league=${encodeURIComponent(player.league)}&team=${encodeURIComponent(player.team)}&name=${encodeURIComponent(player.name)}`)
      .then(r => r.json())
      .then(j => { if (!cancelled) setInfo(j && j.ok ? { blurb: j.blurb, facts: j.facts || [] } : { blurb: "", facts: [] }); })
      .catch(() => { if (!cancelled) setInfo({ blurb: "", facts: [] }); });
    fetchWiki(player.name, player.league).then(w => { if (!cancelled) setWiki(w); });
    return () => { cancelled = true; };
  }, [player.name, player.team, player.league]);

  const blurb = (info && info.blurb) || player.note || "";
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(20,32,43,0.55)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 200 }} onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{ background: C.surface, borderRadius: "16px 16px 0 0", padding: "24px 22px 36px", width: "100%", maxWidth: 600, maxHeight: "85vh", overflowY: "auto", boxShadow: "0 -8px 32px rgba(20,32,43,0.2)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 14 }}>
          <PhotoAvatar name={player.name} team={player.team} league={player.league} size={52} seed={player.headshot || (player.isCoach && wiki ? (wiki.thumbnail || undefined) : undefined)} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 18, fontWeight: 900, color: C.ink }}>{player.name}</div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 3 }}>
              <TeamLogo team={player.team} size={18} />
              <span style={{ fontSize: 13, color: lc, fontWeight: 700 }}>{player.team}</span>
              {player.pos && <span style={{ fontSize: 11, color: C.inkFaint, border: `1px solid ${C.line}`, borderRadius: 3, padding: "1px 6px" }}>{player.pos}</span>}
            </div>
          </div>
          <button onClick={onClose} style={{ background: "none", border: "none", fontSize: 22, color: C.inkFaint, cursor: "pointer" }}>×</button>
        </div>

        {info === null ? (
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: C.inkDim, padding: "6px 0" }}>
            <span style={{ width: 14, height: 14, border: `2px solid ${C.line}`, borderTopColor: lc, borderRadius: "50%", animation: "spin 0.8s linear infinite", display: "inline-block" }} />
            Reading up on {player.name.split(" ")[0]}…
          </div>
        ) : (
          <>
            {blurb && <p style={{ fontSize: 13.5, color: C.inkMid, lineHeight: 1.65, margin: "0 0 14px" }}>{blurb}</p>}
            {info.facts && info.facts.length > 0 && (
              <>
                <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: C.inkFaint, marginBottom: 8 }}>GOOD TO KNOW</div>
                <div style={{ marginBottom: 14 }}>
                  {info.facts.map((f, i) => (
                    <div key={i} style={{ display: "flex", gap: 9, marginBottom: 7 }}>
                      <span style={{ width: 6, height: 6, borderRadius: "50%", background: lc, flexShrink: 0, marginTop: 6 }} />
                      <span style={{ fontSize: 13, color: C.inkMid, lineHeight: 1.5 }}>{f}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
            <a href={(wiki && wiki.url) || `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(player.name)}`} target="_blank" rel="noopener noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 6, background: lc, color: "#fff", padding: "9px 15px", borderRadius: 7, fontSize: 12.5, fontWeight: 700, textDecoration: "none" }}>Read on Wikipedia ↗</a>
          </>
        )}
      </div>
    </div>
  );
}

function PlayersTab({ target }) {
  const leagues = sortLeaguesByPriority(ALL_LEAGUES);
  // null = home screen (all leagues collapsed/expanded), string = drilled into a league
  const [openLeague, setOpenLeague] = useState(leagues[0]); // most in-season league pre-expanded
  const [teamFilter, setTeamFilter] = useState("ALL");
  const [selectedPlayer, setSelectedPlayer] = useState(null); // for detail overlay
  const [teamsByLeague, setTeamsByLeague] = useState({}); // full team lists from the API
  const [teamRoster, setTeamRoster] = useState({ league: null, team: null, loading: false, players: [] });
  const [leagueStars, setLeagueStars] = useState({}); // AI-picked stars for leagues without curated data (e.g. EPL)

  // For a league with no curated stars, fetch a few notable players to feature.
  useEffect(() => {
    if (!openLeague) return;
    const curated = (PLAYERS[openLeague] && PLAYERS[openLeague].stars) || [];
    if (curated.length || leagueStars[openLeague]) return;
    let cancelled = false;
    fetch(`/api/ai?action=league-stars&league=${encodeURIComponent(openLeague)}`)
      .then(r => r.json())
      .then(j => { if (!cancelled && j && j.ok && Array.isArray(j.stars)) setLeagueStars(m => ({ ...m, [openLeague]: j.stars })); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [openLeague, leagueStars]);

  // A "Learn about this team →" deep-link from a game card: open that league and
  // filter to the team (the roster loads from the API, so any team works now).
  useEffect(() => {
    if (!target || !target.league) return;
    setOpenLeague(target.league);
    setTeamFilter(target.team || "ALL");
  }, [target]);

  // Prefetch every league's team list on mount so the collapsed headers show
  // real team counts (and logos register) before you open a league.
  useEffect(() => {
    let cancelled = false;
    leagues.forEach(lg => {
      if (teamsByLeague[lg]) return;
      fetch(`/api/players?league=${encodeURIComponent(lg)}`)
        .then(r => r.json())
        .then(j => {
          if (cancelled) return;
          const teams = Array.isArray(j.teams) ? j.teams : [];
          registerLogos(teams.map(t => [t.name, t.logo]));
          setTeamsByLeague(m => ({ ...m, [lg]: teams }));
        })
        .catch(() => {});
    });
    return () => { cancelled = true; };
  }, []); // once on mount

  // A notable "player to watch" for the selected team when we have no curated
  // star for it (AI-picked, cached server-side).
  const [featured, setFeatured] = useState({ team: null, player: null });
  useEffect(() => {
    if (!openLeague || teamFilter === "ALL") { setFeatured({ team: null, player: null }); return; }
    const curatedStars = (PLAYERS[openLeague] && PLAYERS[openLeague].stars || []).filter(p => p.team === teamFilter);
    if (curatedStars.length) { setFeatured({ team: teamFilter, player: null }); return; }
    let cancelled = false;
    fetch(`/api/ai?action=team-star&league=${encodeURIComponent(openLeague)}&team=${encodeURIComponent(teamFilter)}`)
      .then(r => r.json())
      .then(j => { if (!cancelled && j && j.ok && j.name) setFeatured({ team: teamFilter, player: { name: j.name, blurb: j.blurb || "" } }); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [openLeague, teamFilter]);

  // "The Scoop" — fun public storylines for the selected team.
  const [scoop, setScoop] = useState({ team: null, bullets: [] });
  useEffect(() => {
    if (!openLeague || teamFilter === "ALL") { setScoop({ team: null, bullets: [] }); return; }
    let cancelled = false;
    fetch(`/api/ai?action=scoop&league=${encodeURIComponent(openLeague)}&team=${encodeURIComponent(teamFilter)}`)
      .then(r => r.json())
      .then(j => { if (!cancelled && j && j.ok && Array.isArray(j.bullets)) setScoop({ team: teamFilter, bullets: j.bullets }); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [openLeague, teamFilter]);

  // Fetch the selected team's full roster.
  useEffect(() => {
    if (!openLeague || teamFilter === "ALL") return;
    const teams = teamsByLeague[openLeague] || [];
    const t = teams.find(x => x.name === teamFilter);
    if (!t) return; // team list not loaded yet, or no match
    let cancelled = false;
    setTeamRoster({ league: openLeague, team: teamFilter, loading: true, players: [], coach: null });
    fetch(`/api/players?league=${encodeURIComponent(openLeague)}&team=${encodeURIComponent(t.id)}`)
      .then(r => r.json())
      .then(j => { if (!cancelled) setTeamRoster({ league: openLeague, team: teamFilter, loading: false, players: Array.isArray(j.players) ? j.players : [], coach: j.coach || null }); })
      .catch(() => { if (!cancelled) setTeamRoster({ league: openLeague, team: teamFilter, loading: false, players: [], coach: null }); });
    return () => { cancelled = true; };
  }, [openLeague, teamFilter, teamsByLeague]);

  const drillInto = (lg) => {
    setOpenLeague(lg === openLeague ? null : lg);
    setTeamFilter("ALL");
  };

  return (
    <div>
      <p style={{ fontSize: 13, color: C.inkDim, lineHeight: 1.6, marginBottom: 18 }}>
        The names worth knowing. Tap a league to explore teams and players.
      </p>

      {leagues.map(lg => {
        const lc = LEAGUE_COLORS[lg];
        const isOpen = openLeague === lg;
        const data = PLAYERS[lg] || NO_CURATED_PLAYERS; // no hand-picked list → AI-picked stars + API rosters
        const apiTeams = teamsByLeague[lg];
        const allTeams = (apiTeams && apiTeams.length)
          ? apiTeams.map(t => t.name).sort()
          : [...new Set([...data.stars.map(p => p.team), ...data.roster.map(p => p.team)])].sort();
        const stars = data.stars.filter(p => teamFilter === "ALL" || p.team === teamFilter);
        const roster = data.roster.filter(p => teamFilter === "ALL" || p.team === teamFilter);
        const coaches = data.coaches.filter(c => teamFilter === "ALL" || c.team === teamFilter);
        // Match a star to a real headshot from the loaded roster.
        const rosterHeadshot = (nm) => {
          if (teamRoster.team !== teamFilter || !teamRoster.players.length) return undefined;
          const n = nm.toLowerCase();
          const hit = teamRoster.players.find(p => {
            const pn = p.name.toLowerCase();
            return pn === n || pn.includes(n) || n.includes(pn);
          });
          return hit ? hit.headshot : undefined;
        };
        const starsWithPhotos = stars.map(p => ({ ...p, photo: rosterHeadshot(p.name) }));
        const showFeatured = teamFilter !== "ALL" && stars.length === 0 &&
          featured.team === teamFilter && featured.player;

        return (
          <div key={lg} style={{
            background: C.surface, borderRadius: 12, marginBottom: 10, overflow: "hidden",
            border: `1px solid ${isOpen ? lc : C.line}`,
            boxShadow: isOpen ? `0 2px 12px ${lc}18` : "0 1px 4px rgba(20,32,43,0.04)",
          }}>
            {/* League header — always visible, click to expand */}
            <div onClick={() => drillInto(lg)} style={{
              display: "flex", alignItems: "center", gap: 12, padding: "14px 16px",
              cursor: "pointer", background: isOpen ? lc : C.surface,
              transition: "background 0.2s",
            }}>
              <span style={{ fontSize: 22 }}>{SPORT_EMOJI[lg]}</span>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 15, fontWeight: 900, color: isOpen ? "#fff" : C.ink, letterSpacing: "0.02em" }}>{leagueLabel(lg)}</div>
                <div style={{ fontSize: 11, color: isOpen ? "rgba(255,255,255,0.75)" : C.inkFaint, fontWeight: 600 }}>
                  {LEAGUE_SPORT[lg]}
                  {(() => { const fp = data.stars.length || (leagueStars[lg] ? leagueStars[lg].length : 0); return fp ? ` · ${fp} featured players` : ""; })()}
                  {allTeams.length ? ` · ${allTeams.length} teams` : ""}
                </div>
              </div>
              {/* Star previews — show 3 avatar monograms on the collapsed row */}
              {!isOpen && (
                <div style={{ display: "flex", gap: -4 }}>
                  {data.stars.slice(0, 3).map(p => (
                    <div key={p.name} style={{ marginLeft: -6 }}>
                      <PhotoAvatar name={p.name} team={p.team} league={lg} size={28} />
                    </div>
                  ))}
                </div>
              )}
              <span style={{
                color: isOpen ? "#fff" : C.inkFaint, fontSize: 13,
                transform: isOpen ? "rotate(180deg)" : "none", transition: "transform 0.2s",
              }}>▾</span>
            </div>

            {isOpen && (
              <div style={{ padding: "14px 16px 18px" }}>
                {/* Team picker — same dropdown style as the home filters */}
                <div style={{ display: "flex", maxWidth: 360, marginBottom: 16 }}>
                  <FilterDropdown label="TEAM" value={teamFilter} accent={lc} minWidth={260} onChange={setTeamFilter}
                    options={[
                      { value: "ALL", label: "All teams", icon: <span style={{ fontSize: 17, lineHeight: 1 }}>👥</span> },
                      ...(apiTeams && apiTeams.length ? apiTeams.map(t => t.name) : allTeams)
                        .map(n => ({ value: n, label: n, icon: <TeamLogo team={n} size={24} /> })),
                    ]} />
                </div>

                {/* Leagues with no curated stars (e.g. EPL) → AI-picked stars + browse teams */}
                {teamFilter === "ALL" && data.stars.length === 0 && (leagueStars[lg] && leagueStars[lg].length > 0) && (
                  <>
                    <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: C.inkFaint, marginBottom: 10 }}>⭐ STARS TO WATCH</div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 20 }}>
                      {leagueStars[lg].map(p => <AiStarCard key={p.name} p={p} lc={lc} league={lg} />)}
                    </div>
                  </>
                )}

                {/* The Scoop — fun public storylines for the selected team */}
                {teamFilter !== "ALL" && scoop.team === teamFilter && scoop.bullets.length > 0 && (
                  <div style={{ background: lc + "0E", border: `1px solid ${lc}33`, borderRadius: 10, padding: "12px 14px", marginBottom: 18 }}>
                    <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: lc, marginBottom: 8 }}>🍵 THE SCOOP</div>
                    {scoop.bullets.map((b, i) => (
                      <div key={i} style={{ display: "flex", gap: 9, marginBottom: i === scoop.bullets.length - 1 ? 0 : 7 }}>
                        <span style={{ width: 6, height: 6, borderRadius: "50%", background: lc, flexShrink: 0, marginTop: 6 }} />
                        <span style={{ fontSize: 13, color: C.inkMid, lineHeight: 1.5 }}>{b}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Stars (curated, now with real headshots when a team is loaded) */}
                {starsWithPhotos.length > 0 && (
                  <>
                    <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: C.inkFaint, marginBottom: 10 }}>⭐ STARS TO WATCH</div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 20 }}>
                      {starsWithPhotos.map(p => <StarPlayerCard key={p.name} p={p} lc={lc} league={lg} />)}
                    </div>
                  </>
                )}

                {/* No curated star for this team → always highlight a notable
                    "player to watch" (loads then appears). */}
                {teamFilter !== "ALL" && stars.length === 0 && (
                  <>
                    <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: C.inkFaint, marginBottom: 10 }}>⭐ PLAYER TO WATCH</div>
                    {featured.team === teamFilter && featured.player ? (
                      <FeaturedPlayerCard name={featured.player.name} blurb={featured.player.blurb} photo={rosterHeadshot(featured.player.name)} league={lg} lc={lc} />
                    ) : (
                      <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: C.inkDim, marginBottom: 20 }}>
                        <span style={{ width: 13, height: 13, border: `2px solid ${C.line}`, borderTopColor: lc, borderRadius: "50%", animation: "spin 0.8s linear infinite", display: "inline-block" }} />
                        Finding a player to watch…
                      </div>
                    )}
                  </>
                )}

                {/* Live head coach (from the API) when a team is selected */}
                {teamFilter !== "ALL" && teamRoster.team === teamFilter && teamRoster.coach && (
                  <>
                    <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: C.inkFaint, marginBottom: 10 }}>🎯 HEAD COACH</div>
                    <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 10, marginBottom: 20 }}>
                      <div onClick={() => setSelectedPlayer({ name: teamRoster.coach.name, team: teamFilter, pos: "Head Coach", league: lg, isCoach: true })}
                        style={{ display: "flex", alignItems: "center", gap: 11, padding: "12px 14px", cursor: "pointer" }}>
                        <CoachAvatar name={teamRoster.coach.name} team={teamFilter} league={lg} lc={lc} />
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 14, fontWeight: 700, color: C.ink }}>{teamRoster.coach.name}</div>
                          <div style={{ fontSize: 11, color: C.inkFaint }}>
                            Head Coach{teamRoster.coach.experience ? ` · ${teamRoster.coach.experience} yrs experience` : ""}
                          </div>
                        </div>
                        <span style={{ fontSize: 11, fontWeight: 700, color: lc }}>see more ›</span>
                      </div>
                    </div>
                  </>
                )}

                {/* Curated coaches (shown on the All-Teams overview) */}
                {teamFilter === "ALL" && coaches.length > 0 && (
                  <>
                    <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: C.inkFaint, marginBottom: 10 }}>🎯 COACHES</div>
                    <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 10, overflow: "hidden", marginBottom: 20 }}>
                      {coaches.map((c, i) => (
                        <div key={c.name} onClick={() => setSelectedPlayer({ name: c.name, team: c.team, pos: c.role || "Coach", league: lg, isCoach: true })}
                          style={{ display: "flex", alignItems: "center", gap: 11, padding: "11px 14px", borderTop: i === 0 ? "none" : `1px solid ${C.lineSoft}`, cursor: "pointer" }}>
                          {/* The coach's own photo, not the team crest — the row is
                              about the person, and the team name sits right below. */}
                          <CoachAvatar name={c.name} team={c.team} league={lg} lc={lc} size={32} />
                          <div style={{ flex: 1 }}>
                            <div style={{ fontSize: 13, fontWeight: 700, color: C.ink }}>{c.name}</div>
                            <div style={{ fontSize: 11, color: C.inkFaint }}>{c.team}</div>
                          </div>
                          <span style={{ fontSize: 10, color: C.inkDim, fontWeight: 700, background: C.lineSoft, borderRadius: 4, padding: "3px 8px" }}>{c.role}</span>
                          <span style={{ fontSize: 11, fontWeight: 700, color: lc }}>›</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {/* Full roster: when a specific team is picked, pull every player
                    (with headshots) from the API. "All Teams" keeps curated names. */}
                {teamFilter !== "ALL" ? (
                  <>
                    <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: C.inkFaint, marginBottom: 10 }}>👥 FULL ROSTER</div>
                    {teamRoster.team === teamFilter && teamRoster.loading ? (
                      <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: C.inkDim, padding: "8px 2px" }}>
                        <span style={{ width: 13, height: 13, border: `2px solid ${C.line}`, borderTopColor: lc, borderRadius: "50%", animation: "spin 0.8s linear infinite", display: "inline-block" }} />
                        Loading the full roster…
                      </div>
                    ) : (teamRoster.team === teamFilter && teamRoster.players.length) ? (
                      <ApiRosterList players={teamRoster.players} lc={lc} league={lg} team={teamFilter} onSelect={setSelectedPlayer} />
                    ) : (
                      <div style={{ fontSize: 12.5, color: C.inkFaint, padding: "6px 2px" }}>Roster isn't available for this team right now.</div>
                    )}
                  </>
                ) : roster.length > 0 && (
                  <>
                    <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: C.inkFaint, marginBottom: 10 }}>👥 MORE ROSTER NAMES</div>
                    <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 10, overflow: "hidden" }}>
                      {roster.map((p, i) => (
                        <div key={p.name} style={{
                          display: "flex", alignItems: "center", gap: 11, padding: "10px 14px",
                          borderTop: i === 0 ? "none" : `1px solid ${C.lineSoft}`,
                          cursor: "pointer",
                        }} onClick={() => setSelectedPlayer({ ...p, league: lg })}>
                          <PhotoAvatar name={p.name} team={p.team} league={lg} size={30} />
                          <div style={{ flex: 1 }}>
                            <div style={{ fontSize: 13, fontWeight: 700, color: C.ink }}>{p.name}</div>
                            <div style={{ fontSize: 11, color: C.inkFaint }}>{p.team}</div>
                          </div>
                          <span style={{ fontSize: 10, color: C.inkDim, fontWeight: 600, border: `1px solid ${C.line}`, borderRadius: 3, padding: "2px 7px" }}>{p.pos}</span>
                          <span style={{ fontSize: 11, color: C.inkFaint }}>›</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}

      {/* Player detail overlay — tapping a roster player shows what we know */}
      {selectedPlayer && <PlayerDetailModal player={selectedPlayer} onClose={() => setSelectedPlayer(null)} />}
    </div>
  );
}

/* ─── FEEDBACK ─────────────────────────────────────────────── */

/* ─── ADMIN: FEEDBACK VIEWER ──────────────────────────────── */
// Hidden page reached at /?admin — password-gated list of all feedback.
function AdminFeedback() {
  const [key, setKey] = useState(() => load("kyg-admin-key", ""));
  const [input, setInput] = useState("");
  const [rows, setRows] = useState(null);
  const [state, setState] = useState("idle"); // idle|loading|ok|denied|error
  const [err, setErr] = useState("");

  const fetchFeedback = async (k) => {
    setState("loading");
    setErr("");
    try {
      const res = await fetch(`/api/feedback-list?key=${encodeURIComponent(k)}`);
      if (res.status === 401) { setState("denied"); return; }
      if (!res.ok) { setErr(await res.text().catch(() => "")); setState("error"); return; }
      const j = await res.json();
      setRows(j.data || []);
      save("kyg-admin-key", k);
      setKey(k);
      setState("ok");
    } catch (e) {
      setErr(String(e)); setState("error");
    }
  };

  useEffect(() => { if (key) fetchFeedback(key); /* eslint-disable-next-line */ }, []);

  const fmt = iso => { try { return new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago" }); } catch { return iso; } };

  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.ink, fontFamily: "-apple-system, 'Segoe UI', Roboto, sans-serif" }}>
      <div style={{ maxWidth: 680, margin: "0 auto", padding: "28px 18px 80px" }}>
        <div style={{ fontSize: 22, fontWeight: 900, marginBottom: 4 }}>📬 Feedback</div>
        <div style={{ fontSize: 13, color: C.inkDim, marginBottom: 20 }}>Admin view — all submissions, newest first.</div>

        {state !== "ok" && (
          <div style={{ background: C.surface, border: `1px solid ${C.line}`, borderRadius: 12, padding: 18, maxWidth: 360 }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: C.inkFaint, letterSpacing: "0.06em", marginBottom: 8 }}>ADMIN PASSWORD</div>
            <input type="password" value={input} onChange={e => setInput(e.target.value)}
              onKeyDown={e => e.key === "Enter" && fetchFeedback(input)}
              placeholder="Enter password"
              style={{ width: "100%", padding: "11px 14px", borderRadius: 9, border: `1px solid ${C.line}`, fontSize: 14, fontFamily: "inherit", boxSizing: "border-box", marginBottom: 12 }} />
            <button onClick={() => fetchFeedback(input)} disabled={state === "loading" || !input} style={{
              width: "100%", background: input ? C.red : C.line, color: "#fff", border: "none",
              borderRadius: 9, padding: "11px", fontSize: 14, fontWeight: 800,
              cursor: input ? "pointer" : "default", fontFamily: "inherit",
            }}>{state === "loading" ? "Checking…" : "View feedback"}</button>
            {state === "denied" && <div style={{ fontSize: 12.5, color: C.red, marginTop: 10 }}>Wrong password.</div>}
            {state === "error" && <div style={{ fontSize: 12.5, color: C.red, marginTop: 10, wordBreak: "break-word" }}>Error: {err || "unknown"}</div>}
          </div>
        )}

        {state === "ok" && rows && (
          <>
            <div style={{ fontSize: 12, color: C.inkFaint, marginBottom: 14 }}>{rows.length} submission{rows.length !== 1 ? "s" : ""}</div>
            {rows.length === 0 && <div style={{ color: C.inkDim, fontSize: 14 }}>No feedback yet.</div>}
            {rows.map((r, i) => (
              <div key={r.id || i} style={{ background: C.surface, border: `1px solid ${C.line}`, borderRadius: 11, padding: "14px 16px", marginBottom: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 11, fontWeight: 800, color: C.red, background: C.redSoft, borderRadius: 999, padding: "3px 10px" }}>{r.kind || "—"}</span>
                  <span style={{ fontSize: 11, color: C.inkFaint }}>{fmt(r.created_at)}</span>
                </div>
                <div style={{ fontSize: 14, color: C.ink, lineHeight: 1.55, whiteSpace: "pre-wrap" }}>{r.message}</div>
              </div>
            ))}
            <button onClick={() => { save("kyg-admin-key", ""); setKey(""); setRows(null); setState("idle"); setInput(""); }} style={{
              background: "none", border: "none", color: C.inkFaint, cursor: "pointer",
              fontSize: 12, fontWeight: 700, fontFamily: "inherit", padding: "8px 0", marginTop: 4,
            }}>Sign out</button>
          </>
        )}
      </div>
    </div>
  );
}

function FeedbackTab() {
  const [kind, setKind] = useState("Idea / feature");
  const [msg, setMsg] = useState("");
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);

  const submit = async () => {
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, message: msg }),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || "Failed to send");
      }
      setSent(true);
    } catch (e) {
      setError("Error: " + e.message);
    } finally {
      setSending(false);
    }
  };

  const kinds = ["Idea / feature", "Incorrect info", "Bug / something broke", "Just saying hi"];

  return (
    <div>
      <div style={{ fontSize: 22, fontWeight: 900, color: C.ink, marginBottom: 6, letterSpacing: "-0.01em" }}>
        Submit your feedback
      </div>
      <p style={{ fontSize: 14, color: C.inkMid, lineHeight: 1.65, marginBottom: 22 }}>
        Have feedback for our developers (me) or an idea for a new feature? Spot incorrect information? Disagree that Angel Reese is the greatest rebounder in all of basketball history? Help make this app a slam dunk and further achieve our mission to educate other poor, helpless novice sports fans like our founder who just wants to know when Caitlin Clark is playing or if a casual pickup game of World Cup soccer is going on or not.
      </p>

      <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.08em", color: C.inkFaint, marginBottom: 8 }}>
        WHAT'S THIS ABOUT?
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 18 }}>
        {kinds.map(k => (
          <button key={k} onClick={() => setKind(k)} style={{
            padding: "8px 14px", borderRadius: 999, cursor: "pointer", fontFamily: "inherit",
            fontSize: 12.5, fontWeight: 700,
            border: `1px solid ${kind === k ? C.red : C.line}`,
            background: kind === k ? C.redSoft : C.surface,
            color: kind === k ? C.red : C.inkMid,
          }}>{k}</button>
        ))}
      </div>

      <textarea
        value={msg}
        onChange={e => setMsg(e.target.value)}
        placeholder="Tell us what's on your mind…"
        rows={6}
        style={{
          width: "100%", padding: "14px 16px", borderRadius: 12, border: `1px solid ${C.line}`,
          fontSize: 14, fontFamily: "inherit", color: C.ink, background: C.surface,
          resize: "vertical", lineHeight: 1.5, marginBottom: 16, boxSizing: "border-box",
        }}
      />

      <button onClick={submit} disabled={!msg.trim() || sending} style={{
        width: "100%", background: msg.trim() && !sending ? C.red : C.line, color: "#fff", border: "none",
        borderRadius: 10, padding: "13px", fontSize: 14, fontWeight: 800,
        cursor: msg.trim() && !sending ? "pointer" : "default", fontFamily: "inherit",
      }}>{sending ? "Sending…" : "Send feedback →"}</button>

      {sent && (
        <p style={{ fontSize: 13, color: C.inkMid, textAlign: "center", marginTop: 14, lineHeight: 1.5 }}>
          Got it — thanks for helping make the app better! 🙏
        </p>
      )}
      {error && (
        <p style={{ fontSize: 13, color: C.red, textAlign: "center", marginTop: 14 }}>
          {error}
        </p>
      )}
    </div>
  );
}

/* ─── DAILY RUNDOWN POP-UP ─────────────────────────────────────
   Greets the user once per day with an AI rundown of today's notable
   games. Auto-generates on open. X dismisses into the normal app, and
   it won't show again until the next calendar day (tracked in storage).
   ──────────────────────────────────────────────────────────────── */

function DailyRundownModal({ liveEvents, stars, onClose }) {
  const [state, setState] = useState("loading"); // loading | done | error
  const [text, setText] = useState("");
  const today = todayKey();

  // Today's notable games — curated + live, importance-sorted. Recomputed
  // each render so the modal sees liveEvents once it actually loads (the
  // useEffect below waits for liveEvents to be non-null before prompting).
  const merged = mergeDayEvents(today, liveEvents);
  const followsLeague = lg => (stars?.leagues || []).includes(lg);
  const followsTeam = g => (stars?.teams || []).some(t => t.league === g.league && (g.home === t.name || g.away === t.name));
  const games = merged
    .slice()
    // Verdict is the base filter, but a followed league/team ALWAYS surfaces —
    // if the user follows the WNBA, a 3/5 WNBA game beats a 4/5 baseball game
    // they don't care about.
    .filter(e => (e.verdict || 0) >= 4 || followsLeague(e.league) || followsTeam(e))
    .sort((a, b) => {
      const aPersonal = followsTeam(a) ? 2 : followsLeague(a.league) ? 1 : 0;
      const bPersonal = followsTeam(b) ? 2 : followsLeague(b.league) ? 1 : 0;
      return (bPersonal - aPersonal) || ((b.verdict || 0) - (a.verdict || 0));
    });

  useEffect(() => {
    // Wait until liveEvents actually finishes loading — running earlier
    // handed the model an empty list, so it always answered "quiet day."
    if (!liveEvents) return;
    let cancelled = false;
    const run = async () => {
      const list = games.slice(0, 12);
      const brief = list.map(e =>
        `${e.away ? `${e.away} at ${e.home}` : (e.title || "")} (${e.league}, ${e.verdict || 3}/5)${e.time ? ` @ ${e.time}` : ""}`
      ).join("\n");
      const follows = [
        ...(stars?.leagues || []),
        ...(stars?.teams || []).map(t => t.name),
      ].join(", ");
      const followLine = follows ? `The reader follows: ${follows}.` : "";

      const prompt = `Below is today's sports slate across every sport. ${followLine}

Write 1-2 SHORT, blunt sentences telling a casual fan what's actually worth watching today. Lead with the top thing — a big tournament round underway (US Open, FIBA), a followed team playing, or a marquee matchup. Skip anything that's just a regular-season baseball game unless it's genuinely notable.

If there really is nothing on, say so plainly in one sentence. Do NOT list every game — a separate list handles that. No hype, no "get ready," no fluff. Do not invent games not listed.

Today:
${brief || "(no games)"}`;

      try {
        const res = await fetch("/api/claude", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "claude-sonnet-4-20250514",
            max_tokens: 200,
            messages: [{ role: "user", content: prompt }],
          }),
        });
        const data = await res.json();
        const out = (data.content || []).filter(b => b.type === "text").map(b => b.text).join("").trim();
        if (cancelled) return;
        setText(out || "Here's what's on today.");
        setState("done");
      } catch (e) {
        if (!cancelled) setState("error");
      }
    };
    run();
    return () => { cancelled = true; };
  }, [liveEvents]);

  const dotColor = v => v >= 5 ? "#FF5A5A" : v === 4 ? "#FFA94D" : "#6BA4FF";

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed", inset: 0, zIndex: 1000,
        background: "rgba(10,16,22,0.55)", backdropFilter: "blur(3px)",
        display: "flex", alignItems: "center", justifyContent: "center", padding: 18,
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: "100%", maxWidth: 440, maxHeight: "85vh", overflowY: "auto",
          background: "linear-gradient(135deg, #15202B 0%, #243240 100%)",
          borderRadius: 18, padding: "22px 22px 24px", color: "#fff",
          boxShadow: "0 20px 60px rgba(0,0,0,0.4)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", marginBottom: 14 }}>
          <span style={{ fontSize: 17, marginRight: 8 }}>✦</span>
          <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: "0.12em", color: "rgba(255,255,255,0.85)" }}>
            YOUR SPORTS TODAY · {monthName(today).toUpperCase()} {dayNum(today)}
          </span>
          <button onClick={onClose} style={{
            marginLeft: "auto", background: "rgba(255,255,255,0.1)", border: "none",
            color: "rgba(255,255,255,0.7)", width: 30, height: 30, borderRadius: 8,
            fontSize: 17, cursor: "pointer", fontFamily: "inherit", lineHeight: 1,
            display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
          }}>×</button>
        </div>

        {state === "loading" && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0 16px" }}>
            <span style={{ width: 16, height: 16, border: "2px solid rgba(255,255,255,0.3)", borderTopColor: "#fff", borderRadius: "50%", animation: "spin 0.8s linear infinite", display: "inline-block" }} />
            <span style={{ fontSize: 13, color: "rgba(255,255,255,0.75)" }}>Catching you up on today…</span>
          </div>
        )}

        {state === "error" && (
          <p style={{ fontSize: 14, color: "rgba(255,255,255,0.8)", lineHeight: 1.6, margin: "0 0 4px" }}>
            Couldn't load today's rundown right now — but the games are below. Tap the X to jump into the app.
          </p>
        )}

        {state === "done" && (
          <p style={{ fontSize: 15, color: "#fff", lineHeight: 1.7, margin: "0 0 4px", fontWeight: 500 }}>{text}</p>
        )}

        {(state === "done" || state === "error") && games.length > 0 && (
          <div style={{ marginTop: 16, paddingTop: 16, borderTop: "1px solid rgba(255,255,255,0.12)" }}>
            <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.1em", color: "rgba(255,255,255,0.5)", marginBottom: 12 }}>
              TODAY'S GAMES
            </div>
            {games.slice(0, 8).map((e, i) => (
              <div key={i} style={{ display: "flex", alignItems: "baseline", gap: 10, marginBottom: 10 }}>
                <span style={{ width: 7, height: 7, borderRadius: "50%", flexShrink: 0, marginTop: 5, background: dotColor(e.verdict || 3) }} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: "#fff" }}>
                    {SPORT_EMOJI[e.league]} {e.away ? `${e.away} at ${e.home}` : e.title}
                  </div>
                  <div style={{ fontSize: 12, color: "rgba(255,255,255,0.55)", marginTop: 1 }}>
                    {e.time}{e.channel ? ` · ${e.channel}` : ""}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        <button onClick={onClose} style={{
          width: "100%", marginTop: 18, background: "#fff", color: C.ink, border: "none",
          borderRadius: 10, padding: "12px", fontSize: 14, fontWeight: 800, cursor: "pointer",
          fontFamily: "inherit",
        }}>Enter the app →</button>
      </div>
    </div>
  );
}

/* ─── MAIN ────────────────────────────────────────────────── */

export default function App() {
  const [tab, setTab] = useState("today");
  const [playerTarget, setPlayerTarget] = useState(null); // {league, team} deep-link from a game card
  // Wire the module-level nav bridge so game cards can jump to the Players tab.
  useEffect(() => {
    NAV_VIEW_TEAM = (league, team) => { setPlayerTarget({ league, team, _t: Date.now() }); setTab("players"); };
    return () => { NAV_VIEW_TEAM = null; };
  }, []);
  const [stars, setStars] = useState(() => load("kyg-stars-v5", { leagues: ["WNBA"], teams: [] }));
  const [gameAlerts, setGameAlerts] = useState(() => load("kyg-galerts-v3", []));
  const [calAlerts, setCalAlerts] = useState(() => load("kyg-calerts-v2", []));
  // Details for each belled game (id → game), so the server can send a push
  // 30 minutes before it starts and list it in the morning-of reminder.
  const [alertGames, setAlertGames] = useState(() => load("kyg-alert-games-v1", {}));
  // Defaults merged under saved prefs so newly added settings start on for existing users.
  const [prefs, setPrefs] = useState(() => ({ titleSoon: true, mustWatch: true, weeklyBig: true, morning: true, ...load("kyg-prefs-v3", {}) }));
  const [filters, setFilters] = useState({ sport: "ALL", team: "ALL", city: "ALL" });
  const [user, setUser] = useState(() => load("kyg-user", null));
  const [showLogin, setShowLogin] = useState(false);
  const [toast, setToast] = useState(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const updateAvailable = useUpdateChecker();

  // Hidden admin feedback viewer at /?admin
  const adminMode = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("admin");

  // Deep link from a push notification: /?league=&home=&away= opens that game.
  const [focusGame, setFocusGame] = useState(() => {
    if (typeof window === "undefined") return null;
    const p = new URLSearchParams(window.location.search);
    const league = p.get("league"), home = p.get("home"), away = p.get("away");
    return league && home && away ? { league, home, away } : null;
  });

  // Daily rundown pop-up: show every time the app opens/reloads —
  // unless we arrived via a notification deep-link to a specific game.
  const [showRundown, setShowRundown] = useState(() => {
    if (typeof window === "undefined") return true;
    return !new URLSearchParams(window.location.search).get("home");
  });
  const dismissRundown = () => setShowRundown(false);

  const flash = m => { setToast(m); setTimeout(() => setToast(null), 2300); };
  const prefChange = (k, v) => setPrefs(p => { const n = { ...p, [k]: v }; save("kyg-prefs-v3", n); return n; });
  const toggleLeague = id => setStars(p => { const has = p.leagues?.includes(id); const n = { ...p, leagues: has ? p.leagues.filter(l=>l!==id) : [...(p.leagues||[]), id] }; save("kyg-stars-v5", n); flash(has?`Unfollowed ${id}`:`Following ${id}`); return n; });
  const toggleTeam = (lg, t) => setStars(p => { const ex = (p.teams||[]).some(x=>x.name===t.name&&x.league===lg); const n = { ...p, teams: ex ? p.teams.filter(x=>!(x.name===t.name&&x.league===lg)) : [...(p.teams||[]), {...t, league:lg}] }; save("kyg-stars-v5", n); flash(ex?`Unfollowed ${t.name}`:`Following ${t.name}`); return n; });
  const [pushOn, setPushOn] = useState(null); // null = still checking
  useEffect(() => { getPushSubscription().then(sub => setPushOn(!!sub)).catch(() => {}); }, [tab]);
  const rememberGame = (id, game, on) => setAlertGames(p => {
    const n = { ...p };
    if (on && game) n[id] = alertInfo(game, id);
    else delete n[id];
    save("kyg-alert-games-v1", n);
    return n;
  });
  const bellToast = had => had ? "Alert removed"
    : pushOn ? "🔔 We'll ping you 30 min before it starts"
    : "🔔 Saved. Turn on notifications in Alerts to get a push";
  const toggleGameAlert = (id, game) => setGameAlerts(p => { const had = p.includes(id); const n = had?p.filter(x=>x!==id):[...p,id]; save("kyg-galerts-v3", n); rememberGame(id, game, !had); flash(bellToast(had)); return n; });
  const toggleCalAlert = (id, game) => setCalAlerts(p => { const had = p.includes(id); const n = had?p.filter(x=>x!==id):[...p,id]; save("kyg-calerts-v2", n); rememberGame(id, game, !had); flash(bellToast(had)); return n; });
  const removeAlert = id => {
    setGameAlerts(p => { const n = p.filter(x => x !== id); save("kyg-galerts-v3", n); return n; });
    setCalAlerts(p => { const n = p.filter(x => x !== id); save("kyg-calerts-v2", n); return n; });
    rememberGame(id, null, false);
  };
  // What the server sees: prefs plus the upcoming belled games.
  const todayForAlerts = todayKey();
  const bellGames = Object.values(alertGames).filter(g => g.dateKey && g.dateKey >= todayForAlerts);
  const pushPrefs = { ...prefs, bellGames };
  const pushSyncKey = JSON.stringify([pushPrefs, stars]);
  useEffect(() => {
    if (!pushOn) return;
    const t = setTimeout(() => {
      getPushSubscription().then(sub => { if (sub) savePushSubscription(sub, pushPrefs, stars).catch(() => {}); });
    }, 800);
    return () => clearTimeout(t);
  }, [pushSyncKey, pushOn]); // eslint-disable-line react-hooks/exhaustive-deps
  const handleLogin = u => { save("kyg-user", u); setUser(u); flash(`Welcome, ${u.name}!`); };
  const handleLogout = () => { save("kyg-user", null); setUser(null); flash("Signed out"); };

  // Apply filters
  const matches = g =>
    (filters.sport === "ALL" || g.league === filters.sport) &&
    (filters.team === "ALL" || g.home === filters.team || g.away === filters.team) &&
    (filters.city === "ALL" || g.city === filters.city || teamCity(g.home) === filters.city || teamCity(g.away) === filters.city);

  // Live schedule for today (WNBA + MLB). World Cup stays curated.
  const { liveEvents: appLiveEvents, status: appLiveStatus } = useLiveSchedule();
  const networkFor = useBroadcasts();
  const todayK = todayKey();
  const liveToday = (appLiveEvents && appLiveEvents[todayK]) ? appLiveEvents[todayK] : [];

  // Curated games for today (with verdicts, blurbs, featured flags)
  const curatedToday = GAMES.filter(g => g.dateKey === todayK);

  // Curated World Cup games for today from CAL_EVENTS — a fallback for dates the
  // auto-refreshed WC cache hasn't covered. Converted to the Today game shape.
  const curatedWCToday = (CAL_EVENTS[todayK] || [])
    .filter(e => e.league === "WC")
    .map(e => ({
      id: `wc-${e.homeAbbr || e.home}-${e.awayAbbr || e.away}`,
      league: "WC", city: e.home,
      home: e.home, homeAbbr: e.homeAbbr, away: e.away, awayAbbr: e.awayAbbr,
      time: e.time, day: "Today", dateKey: todayK,
      status: "upcoming", verdict: e.verdict || 3,
      tagline: `${e.away} vs ${e.home} · World Cup`, summary: e.note || "",
      channel: e.channel || "", channelUrl: "",
    }));

  // Keys already represented by a curated entry (so live/cached data doesn't double them).
  const curatedKeys = new Set([
    ...curatedToday.map(g => `${g.league}:${g.homeAbbr || g.home}:${g.awayAbbr || g.away}`),
    ...curatedWCToday.map(g => `${g.league}:${g.home}:${g.away}`),
  ]);

  // Live + cached games not already covered by a curated entry → fill the slate
  const liveExtras = liveToday
    .filter(e => !curatedKeys.has(`${e.league}:${e.homeAbbr || e.home}:${e.awayAbbr || e.away}`))
    .map(e => ({
      id: `live-${e.league}-${e.homeAbbr || e.home}-${e.awayAbbr || e.away}`,
      league: e.league, city: e.home, // city best-effort
      home: e.home, homeAbbr: e.homeAbbr, away: e.away, awayAbbr: e.awayAbbr,
      time: e.time, day: "Today", dateKey: e.dateKey,
      status: e.status || "upcoming", score: e.score || null, clock: e.clock || "",
      verdict: e.verdict || 3,
      // Carry the rating rationale and records through, or the Today cards show
      // a verdict badge with no explanation behind it.
      verdictWhy: e.verdictWhy || [],
      homeRecord: e.homeRecord || "", awayRecord: e.awayRecord || "",
      homeRank: e.homeRank, awayRank: e.awayRank, atWord: e.atWord,
      tagline: e.tagline || "", summary: e.summary || e.note || "",
      channel: e.channel || "", channelUrl: "",
      round: e.round || "", resultText: e.resultText || "", tour: e.tour || "", setScore: e.setScore || "",
      stage: e.stage || "", stageTier: e.stageTier || "",
      fromApi: true,
    }));

  // Attach tonight's real broadcast network (from ESPN via /api/broadcasts) to
  // today's games — powers the "Watch on <network>" buttons. ESPN is live and
  // accurate, so it takes priority over any hand-curated channel; we clear the
  // curated URL so the network→watch-page map resolves the link.
  const allToday = [...GAMES, ...curatedWCToday, ...liveExtras].map(g => {
    if (g.dateKey !== todayK) return g;
    const net = networkFor(g);
    return net ? { ...g, channel: net, channelUrl: "" } : g;
  });
  const visible = allToday.filter(matches);
  let hero = visible.find(g => g.featured && g.dateKey === todayK);
  // Must-watch games lead even within "happening now" — a live US Open
  // semifinal shouldn't be buried under a stack of live baseball.
  const live = visible.filter(g => g.status === "live" && g.dateKey === todayK)
    .sort((a,b) => (stageRank(b)-stageRank(a)) || (b.verdict-a.verdict) || (sportPriority(a.league)-sportPriority(b.league)));
  const todayNonHero = visible.filter(g => g.dateKey === todayK && g !== hero && g.status !== "live");

  // If no curated Editor's Pick exists for today, promote the highest-verdict
  // game (live or curated) so the Today tab always has a hero.
  if (!hero) {
    // Tie-break by season priority: when two games rate the same verdict, the
    // league that's furthest into its season/tournament right now (e.g. a US
    // Open semifinal) should win the hero slot over an early-season league
    // (e.g. Week 1 college volleyball), not whichever happened to load first.
    const candidates = visible
      .filter(g => g.dateKey === todayK && g.status !== "live")
      .sort((a,b) => (stageRank(b) - stageRank(a)) || (b.verdict - a.verdict) || (sportPriority(a.league) - sportPriority(b.league)));
    hero = candidates[0] || null;
  }
  // Notification deep-link: if we arrived via /?league=&home=&away=, make that
  // game the hero so the user lands right on it (with watch buttons).
  if (focusGame) {
    const fg = visible.find(g =>
      g.dateKey === todayK && g.league === focusGame.league &&
      g.home === focusGame.home && g.away === focusGame.away);
    if (fg) hero = fg;
  }
  // Volleyball is already trimmed to televised-only where liveEvents is built
  // (useLiveSchedule), so no extra filtering is needed here.
  const restPool = visible.filter(g => g.dateKey === todayK && g !== hero && g.status !== "live");
  // "Notable" = curated highlights (real blurbs) or any high-importance game.
  // Everything else (filler live games, low-stakes) goes to the condensed,
  // expandable "every other game" section so every game is still accounted for.
  const isNotable = g => g.verdict >= 4 || (!g.fromApi && g.verdict >= 3);
  const rest = restPool.filter(isNotable).sort((a,b)=>(stageRank(b)-stageRank(a)) || (b.verdict-a.verdict) || (sportPriority(a.league)-sportPriority(b.league)));
  const otherGames = restPool.filter(g => !isNotable(g)).sort((a,b)=>(b.verdict-a.verdict) || (sportPriority(a.league)-sportPriority(b.league)));

  const starCount = (stars.leagues?.length||0) + (stars.teams?.length||0);
  const alertCount = gameAlerts.length + calAlerts.length;

  const TABS = [
    { id: "today", label: "Today" },
    { id: "calendar", label: "Calendar" },
    { id: "alerts", label: `Alerts${alertCount?` · ${alertCount}`:""}` },
    { id: "news", label: "News" },
    { id: "events", label: "Events" },
    { id: "standings", label: "Standings" },
    { id: "players", label: "Players" },
    { id: "101", label: "Sports 101" },
    { id: "edit", label: "Follow ★" },
    { id: "feedback", label: "Feedback" },
  ];

  if (adminMode) return <AdminFeedback />;

  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.ink, fontFamily: "-apple-system, 'Segoe UI', Roboto, sans-serif" }}>
      <style>{`
        @keyframes pulse { 0%,100%{opacity:1;transform:scale(1)} 50%{opacity:0.4;transform:scale(0.85)} }
        @keyframes spin { to { transform: rotate(360deg); } }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        button:hover { filter: brightness(0.97); }
        a:hover { opacity: 0.9; }
        input:focus { border-color: ${C.red} !important; }
        ::-webkit-scrollbar { height: 0; }
        @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
      `}</style>

      <UpdateBanner
        visible={updateAvailable && !updateDismissed}
        onRefresh={() => window.location.reload()}
        onDismiss={() => setUpdateDismissed(true)}
      />

      {showRundown && (
        <DailyRundownModal liveEvents={appLiveEvents} stars={stars} onClose={dismissRundown} />
      )}

      <header style={{ background: C.red, position: "sticky", top: 0, zIndex: 100, boxShadow: "0 2px 10px rgba(200,16,46,0.2)" }}>
        <div style={{ maxWidth: 760, margin: "0 auto", padding: "0 18px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, paddingTop: 13, paddingBottom: 9 }}>
            <div>
              <div style={{ fontSize: 21, fontWeight: 900, color: "#fff", letterSpacing: "-0.03em", lineHeight: 1 }}>KNOW YOUR GAME</div>
              <div style={{ fontSize: 10, fontWeight: 600, color: "rgba(255,255,255,0.75)", letterSpacing: "0.12em", marginTop: 2 }}>SPORTS FOR THE REST OF US</div>
            </div>
            {live.length > 0 && (
              <button
                onClick={() => {
                  // Jump to the "Happening now" list on Today. Switch tabs first,
                  // then scroll once the Today content has rendered.
                  setTab("today");
                  setTimeout(() => document.getElementById("live-now")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
                }}
                aria-label={`See ${live.length} live game${live.length === 1 ? "" : "s"}`}
                style={{ display: "flex", alignItems: "center", gap: 6, background: "rgba(0,0,0,0.2)", border: "none", borderRadius: 20, padding: "4px 12px", cursor: "pointer", fontFamily: "inherit" }}>
                <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#fff", animation: "pulse 1.4s infinite" }} />
                <span style={{ fontSize: 11, fontWeight: 800, color: "#fff", letterSpacing: "0.08em", whiteSpace: "nowrap" }}>{live.length} LIVE ›</span>
              </button>
            )}
            <div style={{ marginLeft: "auto" }}>
              {user ? (
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={{ width: 32, height: 32, borderRadius: "50%", background: "rgba(255,255,255,0.25)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 800, color: "#fff" }}>{user.name?.[0]?.toUpperCase()}</div>
                  <button onClick={handleLogout} style={{ background: "transparent", border: "1px solid rgba(255,255,255,0.4)", color: "#fff", borderRadius: 6, padding: "5px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Sign out</button>
                </div>
              ) : (
                <button onClick={() => setShowLogin(true)} style={{ background: "#fff", color: C.red, border: "none", borderRadius: 6, padding: "7px 16px", fontSize: 13, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>Sign in</button>
              )}
            </div>
          </div>
          <nav style={{ display: "flex", overflowX: "auto" }}>
            {TABS.map(t => (
              <button key={t.id} onClick={() => setTab(t.id)} style={{
                padding: "10px 16px 11px", background: "none", border: "none", cursor: "pointer",
                fontSize: 13, fontWeight: 700, fontFamily: "inherit",
                color: tab === t.id ? "#fff" : "rgba(255,255,255,0.62)",
                borderBottom: tab === t.id ? "3px solid #fff" : "3px solid transparent", whiteSpace: "nowrap",
              }}>{t.label}</button>
            ))}
          </nav>
        </div>
      </header>

      <main style={{ maxWidth: 760, margin: "0 auto", padding: "22px 18px 80px" }}>
        {tab === "today" && (
          <>
            {pushOn === false && <AlertsNudge onGo={() => { setTab("alerts"); window.scrollTo(0, 0); }} />}
            <WeekRundown liveEvents={appLiveEvents} stars={stars} />
            <FilterBar filters={filters} setFilters={setFilters} games={allToday.filter(g => g.dateKey === todayK)} />
            {appLiveStatus === "done" && (
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 14, fontSize: 11, color: C.inkFaint, fontWeight: 600 }}>
                <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#21A35A", display: "inline-block", flexShrink: 0 }} />
                Live schedule connected
              </div>
            )}
            {/* The header's LIVE button scrolls here. If the featured game is
                live, land on it; otherwise land on the "Happening now" list. */}
            {hero?.status === "live" && <div id="live-now" style={{ scrollMarginTop: 150 }} />}
            {hero && <HeroCard game={hero} alertOn={gameAlerts.includes(hero.id)} onAlert={toggleGameAlert} />}
            {live.length > 0 && (
              <div id={hero?.status === "live" ? undefined : "live-now"} style={{ marginBottom: 22, scrollMarginTop: 150 }}>
                <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.12em", color: C.red, marginBottom: 12 }}>● HAPPENING NOW</div>
                {live.map(g => <GameCard key={g.id} game={g} alertOn={gameAlerts.includes(g.id)} onAlert={toggleGameAlert} compact />)}
              </div>
            )}
            <div>
              {(hero || live.length > 0) && <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.12em", color: C.inkFaint, marginBottom: 12 }}>REST OF THE SLATE</div>}
              {rest.length ? rest.map(g => <GameCard key={g.id} game={g} alertOn={gameAlerts.includes(g.id)} onAlert={toggleGameAlert} compact />)
                : !hero && live.length === 0 && otherGames.length === 0 && (
                  <div style={{ background: C.surface, border: `1px solid ${C.line}`, borderRadius: 10, padding: 32, textAlign: "center", color: C.inkDim, fontSize: 14 }}>
                    No games match your filters. <span onClick={() => setFilters({sport:"ALL",team:"ALL",city:"ALL"})} style={{ color: C.red, fontWeight: 700, cursor: "pointer" }}>Clear filters</span>
                  </div>
                )}
            </div>

            {/* Every other game today — condensed, tap any row to expand */}
            {otherGames.length > 0 && (
              <div style={{ marginTop: 24 }}>
                <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.12em", color: C.inkFaint, marginBottom: 4 }}>
                  EVERY OTHER GAME TODAY
                </div>
                <div style={{ fontSize: 12, color: C.inkFaint, marginBottom: 12 }}>
                  The full slate — tap any game to see details and where to watch.
                </div>
                <div style={{ background: C.surface, border: `1px solid ${C.line}`, borderRadius: 10, overflow: "hidden" }}>
                  {otherGames.map((g, i) => (
                    <ExpandableOtherGame key={g.id} game={g} first={i === 0}
                      alertOn={gameAlerts.includes(g.id)} onAlert={toggleGameAlert} />
                  ))}
                </div>
              </div>
            )}

            <RatingKey />

            <InstallPrompt compact />
          </>
        )}
        {tab === "calendar" && <CalendarTab alerts={calAlerts} onAlert={toggleCalAlert} />}
        {tab === "news" && <NewsTab />}
        {tab === "events" && <EventsTab />}
        {tab === "standings" && <StandingsTab />}
        {tab === "players" && <PlayersTab target={playerTarget} />}
        {tab === "alerts" && <AlertsTab prefs={prefs} pushPrefs={pushPrefs} onPrefChange={prefChange} gameAlerts={gameAlerts} calAlerts={calAlerts} stars={stars} alertGames={alertGames} onRemoveAlert={removeAlert} onPushChange={setPushOn} />}
        {tab === "edit" && <EditTab stars={stars} onToggleLeague={toggleLeague} onToggleTeam={toggleTeam} />}
        {tab === "101" && <Sports101Tab />}
        {tab === "feedback" && <FeedbackTab />}
      </main>

      {showLogin && <LoginModal onClose={() => setShowLogin(false)} onLogin={handleLogin} />}
      {toast && (
        <div style={{ position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)", background: C.ink, color: "#fff", borderRadius: 8, padding: "11px 22px", fontSize: 13, fontWeight: 600, boxShadow: "0 10px 40px rgba(20,32,43,0.25)", whiteSpace: "nowrap", zIndex: 300 }}>{toast}</div>
      )}
    </div>
  );
}
