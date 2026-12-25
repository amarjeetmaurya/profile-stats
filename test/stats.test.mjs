import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fetchStats, currentStreak, longestStreak, summarize } from '../scripts/github.mjs';
import { escapeXml, renderSvg, renderHero } from '../scripts/render.mjs';

const fixture = JSON.parse(await readFile(new URL('./fixture.json', import.meta.url), 'utf8'));
const profiles = Object.fromEntries(await Promise.all(['dark', 'light'].map(async theme => [
  theme, await readFile(new URL(`../assets/profile-${theme}.svg`, import.meta.url), 'utf8')
])));
const day = (date, contributionCount) => ({ date, contributionCount });
const repo = (stars, languages) => ({
  name: 'example', stargazerCount: stars,
  languages: { pageInfo: { hasNextPage: false }, edges: languages.map(([name, size]) => ({ size, node: { name } })) }
});
function profile(nodes = [], hasNextPage = false, endCursor = null) {
  return {
    login: 'amarjeetmaurya',
    pullRequests: { totalCount: 12 },
    yearly: { contributionCalendar: { totalContributions: 456 } },
    recent: { contributionCalendar: { weeks: [{ contributionDays: [
      day('2026-12-20', 0), day('2026-12-21', 1), day('2026-12-22', 3), day('2026-12-23', 4), day('2026-12-24', 0)
    ] }] } },
    repositories: { nodes, pageInfo: { hasNextPage, endCursor } }
  };
}

test('streak tolerates an unfinished today and stops at a missing or empty day', () => {
  assert.deepEqual(currentStreak([day('2026-12-21', 0), day('2026-12-22', 2), day('2026-12-23', 1), day('2026-12-24', 0)], '2026-12-24'), { days: 2, capped: false });
  assert.deepEqual(currentStreak([day('2026-12-23', 0), day('2026-12-24', 1)], '2026-12-24'), { days: 1, capped: false });
  assert.deepEqual(currentStreak([day('2026-12-23', 0), day('2026-12-24', 0)], '2026-12-24'), { days: 0, capped: false });
  assert.deepEqual(currentStreak([day('2026-12-23', 2), day('2026-12-24', 1)], '2026-12-24'), { days: 2, capped: true });
});

test('combines byte totals across repositories instead of averaging percentages', () => {
  const repositories = [repo(40, [['TypeScript', 7000], ['JavaScript', 2000]]), repo(5, [['TypeScript', 200], ['JavaScript', 800]])];
  const result = summarize(profile(), repositories, new Date(fixture.updatedAt));
  assert.deepEqual(result, fixture);
});

test('peak finds an earlier longer run, separates missing dates, and handles no activity', () => {
  assert.equal(longestStreak([]), 0);
  assert.equal(longestStreak([day('2026-12-01', 0)]), 0);
  assert.equal(longestStreak([
    day('2026-12-01', 1), day('2026-12-02', 2), day('2026-12-03', 3),
    day('2026-12-04', 0), day('2026-12-05', 1)
  ]), 3);
  assert.equal(longestStreak([day('2026-12-03', 1), day('2026-12-01', 1)]), 1);
  assert.equal(longestStreak([day('2026-12-31', 1), day('2027-01-01', 1)]), 2);
});

test('streak and peak share one row with two monochrome flames and unchanged dimensions', () => {
  const stats = { ...fixture, streak: { days: 43, capped: false }, peakStreak: 54 };
  for (const theme of ['dark', 'light']) {
    const svg = renderSvg(stats, theme);
    assert.match(svg, /width="300" height="182" viewBox="0 0 300 182"/);
    assert.match(svg, /x="18" y="125" class="label">Streak/);
    assert.match(svg, /x="160" y="125" class="label">Peak/);
    assert.match(svg, />43d<\/text>/);
    assert.match(svg, />54d<\/text>/);
    assert.equal((svg.match(/translate\((120|268) 113\)/g) ?? []).length, 2);
    assert.doesNotMatch(svg, /🔥/);
  }
});

test('uses calendar total contributions rather than the commits-only total', () => {
  const user = profile();
  user.yearly.totalCommitContributions = 161;
  const result = summarize(user, [], new Date(fixture.updatedAt));
  assert.equal(result.contributions, 456);
  assert.equal('commits' in result, false);
  for (const theme of ['dark', 'light']) {
    const svg = renderSvg(result, theme);
    assert.match(svg, /Contributions \(2026\)/);
    assert.match(svg, />456<\/text>/);
    assert.doesNotMatch(svg, /Commits \(YTD\)/);
  }
});

test('resets the annual counter on New Year while preserving the current streak', async () => {
  const requests = [];
  const calendar = [day('2026-12-29', 0), day('2026-12-30', 2), day('2026-12-31', 3), day('2027-01-01', 0)];
  async function run(now, total) {
    return fetchStats('amarjeetmaurya', 'test-token', {
      now: new Date(now),
      fetchImpl: async (_url, options) => {
        requests.push(JSON.parse(options.body));
        const user = profile();
        user.yearly.contributionCalendar.totalContributions = total;
        user.recent.contributionCalendar.weeks = [{ contributionDays: calendar.filter(day => day.date <= now.slice(0, 10)) }];
        return { ok: true, json: async () => ({ data: { user } }) };
      }
    });
  }
  const december = await run('2026-12-31T23:59:59Z', 456);
  const january = await run('2027-01-01T00:00:01Z', 0);
  assert.equal(december.year, 2026);
  assert.equal(december.contributions, 456);
  assert.equal(january.year, 2027);
  assert.equal(january.contributions, 0);
  assert.deepEqual(december.streak, { days: 2, capped: false });
  assert.deepEqual(january.streak, december.streak);
  assert.equal(january.peakStreak, december.peakStreak);
  assert.equal(requests[0].variables.yearStart, '2026-01-01T00:00:00Z');
  assert.equal(requests[1].variables.yearStart, '2027-01-01T00:00:00Z');
  assert.equal(requests[1].variables.to, '2027-01-01T00:00:01.000Z');
  assert.ok(requests[1].variables.from.startsWith('2026-'));
  assert.match(renderSvg(january), /Contributions \(2027\)/);
});

test('rejects invalid annual totals instead of publishing misleading numbers', () => {
  const user = profile();
  user.yearly.contributionCalendar.totalContributions = -1;
  assert.throws(() => summarize(user, [], new Date(fixture.updatedAt)), /Invalid yearly contributions/);
});

test('handles users with no repositories or language data', () => {
  const result = summarize(profile(), [], new Date(fixture.updatedAt));
  assert.equal(result.stars, 0);
  assert.deepEqual(result.languages, []);
  assert.match(renderSvg(result), /No code yet/);
});

test('rejects incomplete or invalid repository data', () => {
  const bad = repo(1, [['JS', 10]]);
  bad.languages.pageInfo.hasNextPage = true;
  assert.throws(() => summarize(profile(), [bad], new Date()), /incomplete/);
  assert.throws(() => summarize(profile(), [repo(-1, [])], new Date()), /Invalid stars/);
});

test('fetches all repository pages and requests only owned public non-forks', async () => {
  const requests = [];
  const pages = [profile([repo(40, [['TypeScript', 7200]])], true, 'next'), profile([repo(5, [['JavaScript', 2800]])])];
  const result = await fetchStats('amarjeetmaurya', 'test-token', {
    now: new Date(fixture.updatedAt),
    fetchImpl: async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return { ok: true, json: async () => ({ data: { user: pages.shift() } }) };
    }
  });
  assert.deepEqual(result, fixture);
  assert.equal(requests[0].variables.cursor, null);
  assert.equal(requests[1].variables.cursor, 'next');
  assert.match(requests[0].query, /privacy: PUBLIC, isFork: false/);
  assert.match(requests[0].query, /ownerAffiliations: OWNER/);
  assert.equal(requests[0].variables.yearStart, '2026-01-01T00:00:00Z');
});

test('does not convert API failures into misleading zero metrics', async () => {
  await assert.rejects(fetchStats('user', ''), /Set GH_TOKEN/);
  await assert.rejects(fetchStats('user', 'token', { fetchImpl: async () => ({ ok: false, status: 403 }) }), /HTTP 403/);
  await assert.rejects(fetchStats('user', 'token', { fetchImpl: async () => ({ ok: true, json: async () => ({ errors: [{ message: 'secret response' }] }) }) }), /GraphQL query failed/);
  await assert.rejects(fetchStats('user', 'token', { fetchImpl: async () => ({ ok: true, json: async () => ({ data: { user: null } }) }) }), /not found/);
});

test('rejects a repeating pagination cursor instead of looping forever', async () => {
  await assert.rejects(fetchStats('user', 'token', {
    fetchImpl: async () => ({ ok: true, json: async () => ({ data: { user: profile([], true, 'same') } }) })
  }), /pagination cursor/);
});

test('escapes API text and visibly identifies sample data', () => {
  assert.equal(escapeXml('<&"\''), '&lt;&amp;&quot;&apos;');
  const malicious = { ...fixture, languages: [{ name: '<script>&', bytes: 10 }] };
  for (const theme of ['dark', 'light']) {
    const svg = renderSvg(malicious, theme, true);
    assert.ok(!svg.includes('<script>'));
    assert.match(svg, /&lt;script&gt;&amp;/);
    assert.match(svg, /PREVIEW ONLY/);
    assert.ok(!svg.includes('test-token'));
  }
});

test('groups TS/JS within the top three and shows their combined share with the third language', () => {
  const stats = { ...fixture, languages: [
    { name: 'TypeScript', bytes: 400 },
    { name: 'JavaScript', bytes: 250 },
    { name: 'C++', bytes: 150 },
    { name: 'Ruby', bytes: 100 },
    { name: 'Python', bytes: 100 }
  ] };
  for (const theme of ['dark', 'light']) {
    const svg = renderSvg(stats, theme);
    assert.match(svg, />Top language<\/text>/);
    assert.match(svg, />TS\/JS · C\+\+ \(80%\)<\/text>/);
    assert.doesNotMatch(svg, /TypeScript|JavaScript|Ruby|72%/);
    assert.match(renderSvg(fixture, theme), />TS\/JS \(100%\)<\/text>/);
  }
});

test('does not invent the TS/JS group when only one language is selected', () => {
  const stats = { ...fixture, languages: [
    { name: 'TypeScript', bytes: 500 },
    { name: 'Python', bytes: 300 },
    { name: 'C++', bytes: 100 },
    { name: 'JavaScript', bytes: 100 }
  ] };
  assert.match(renderSvg(stats), />TS · PY · C\+\+ \(90%\)<\/text>/);
  assert.match(renderSvg({ ...stats, languages: [{ name: 'Python', bytes: 50 }] }), />PY \(100%\)<\/text>/);
});

test('desktop hero holds all three columns in one scalable image', () => {
  for (const theme of ['dark', 'light']) {
    const hero = renderHero(profiles[theme], renderSvg(fixture, theme));
    assert.match(hero, /width="860" height="182" viewBox="0 0 860 182"/);
    assert.match(hero, /<svg x="560" y="0"/);
    assert.match(hero, /TS\s*·\s*Node\s*·\s*React\s*·\s*Postgres/);
    assert.match(hero, /GenAI · DevOps/);
    assert.match(hero, />Contributions \(2026\)<\/text>/);
    assert.match(hero, />Peak<\/text>/);
    assert.equal((hero.match(/github metrics/g) ?? []).length, 1);
    assert.doesNotMatch(hero, /href="https?:\/\//);
  }
  assert.throws(() => renderHero('<svg></svg>', renderSvg(fixture)), /560 × 182/);
});
