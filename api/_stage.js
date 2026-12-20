// api/_stage.js — IMPORT HELPER, not an endpoint.
// Works out what's at stake in an ESPN game: a title game, a playoff game, a
// bowl, or nothing special. Shared by /api/scores (card banners) and _push.js
// (playoff alerts) so both agree on what counts as "big".

// Title games. "national championship" covers CFP, March Madness and volleyball.
export const TITLE_RE = /world series|super bowl|nba finals|wnba finals|stanley cup final|mls cup(?! playoffs)|national championship|cup - championship|volleyball championship - (championship|final)/i;
// Non-postseason games that still count: in-season cup knockouts, conference title games.
export const BIG_REGULAR_RE = /cup - (championship|semifinal|quarterfinal)|conference championship|championship game/i;

// "World Series - Game 6" → "World Series · Game 6". Names the league when the
// round alone is ambiguous ("Eastern Conference Playoffs" could be any sport).
export function stageName(league, headline) {
  const stage = (headline || `${league} Playoffs`)
    .replace(/NCAA Women's Volleyball Championship/i, 'NCAA Volleyball')
    .replace(/NCAA Women's Basketball Championship/i, 'March Madness')
    .replace(/\s+-\s+/g, ' · ');
  const selfNamed = stage.includes(league) || TITLE_RE.test(stage) || /\b(AFC|NFC|CFP)\b|volleyball|march madness|bowl/i.test(stage);
  return selfNamed ? stage : `${league} ${stage}`;
}

// The event's own label: ESPN's note headline, or (MLS, which has no notes)
// the season slug, e.g. "eastern-conference-playoffs---final".
export function rawHeadline(ev, comp) {
  const slug = (ev.season && ev.season.slug) || '';
  const slugTitle = /playoff|final|cup/i.test(slug)
    ? slug.split('---').map(p => p.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase())).join(' - ')
    : '';
  let headline = ((comp.notes || [])[0] || {}).headline || slugTitle;
  // ESPN labels every NCAA round "… Championship - <Round>" except, for some
  // sports (volleyball), the final itself, which is just "… Championship".
  if (/^NCAA .*Championship$/i.test(headline.trim())) headline = `${headline.trim()} - National Championship`;
  return { headline, slugTitle };
}

// → { tier: 'title' | 'playoff' | 'bowl' | '', stage, headline, postseason }
export function classifyStage(league, ev, comp) {
  const { headline, slugTitle } = rawHeadline(ev, comp);
  const postseason = (ev.season && ev.season.type === 3) || (comp.series && comp.series.type === 'playoff') || !!slugTitle;
  let tier = '';
  if (TITLE_RE.test(headline)) tier = 'title';
  else if (league === 'CFB' && postseason) tier = /playoff|cfp/i.test(headline) ? 'playoff' : 'bowl';
  else if (league === 'WCBB' && postseason) tier = /ncaa women's (basketball )?championship|final four/i.test(headline) ? 'playoff' : '';
  else if (postseason || BIG_REGULAR_RE.test(headline)) tier = 'playoff';
  return { tier, stage: tier ? stageName(league, headline) : '', headline, postseason };
}
