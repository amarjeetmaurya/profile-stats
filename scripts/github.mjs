const ENDPOINT = 'https://api.github.com/graphql';

export const query = `query ProfileStats($login: String!, $from: DateTime!, $yearStart: DateTime!, $to: DateTime!, $cursor: String) {
  user(login: $login) {
    login
    pullRequests { totalCount }
    yearly: contributionsCollection(from: $yearStart, to: $to) {
      contributionCalendar { totalContributions }
    }
    recent: contributionsCollection(from: $from, to: $to) {
      contributionCalendar { weeks { contributionDays { date contributionCount } } }
    }
    repositories(first: 100, after: $cursor, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false) {
      pageInfo { hasNextPage endCursor }
      nodes {
        name
        stargazerCount
        languages(first: 100, orderBy: {field: SIZE, direction: DESC}) {
          pageInfo { hasNextPage }
          edges { size node { name } }
        }
      }
    }
  }
}`;

function count(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`Invalid ${label} from GitHub.`);
  return value;
}

export function currentStreak(days, today) {
  // Ignore today's unfinished day if it has no contributions. All dates are UTC.
  const dates = new Map(days.map(day => [day.date, count(day.contributionCount, 'daily contribution count')]));
  let date = new Date(`${today}T00:00:00Z`);
  if (!dates.get(today)) date.setUTCDate(date.getUTCDate() - 1);
  let streak = 0;
  while ((dates.get(date.toISOString().slice(0, 10)) ?? 0) > 0) {
    streak++;
    date.setUTCDate(date.getUTCDate() - 1);
  }
  return { days: streak, capped: streak > 0 && !dates.has(date.toISOString().slice(0, 10)) };
}

export function longestStreak(days) {
  const dates = new Map(days.map(day => [day.date, count(day.contributionCount, 'daily contribution count')]));
  let longest = 0;
  let run = 0;
  let previousTime;
  for (const [date, contributions] of [...dates].sort(([a], [b]) => a.localeCompare(b))) {
    const time = Date.parse(`${date}T00:00:00Z`);
    if (contributions > 0) {
      run = previousTime !== undefined && time - previousTime === 86_400_000 ? run + 1 : 1;
      longest = Math.max(longest, run);
      previousTime = time;
    } else {
      run = 0;
      previousTime = undefined;
    }
  }
  return longest;
}

export function summarize(user, repositories, now) {
  const languages = new Map();
  let stars = 0;
  for (const repo of repositories) {
    stars += count(repo.stargazerCount, 'stars');
    if (repo.languages.pageInfo.hasNextPage) throw new Error(`More than 100 languages in ${repo.name}; refusing incomplete totals.`);
    for (const edge of repo.languages.edges) {
      if (typeof edge.node.name !== 'string') throw new Error('Invalid language name.');
      const bytes = count(edge.size, 'language bytes');
      if (bytes) languages.set(edge.node.name, (languages.get(edge.node.name) ?? 0) + bytes);
    }
  }
  const ranked = [...languages].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const days = user.recent.contributionCalendar.weeks.flatMap(week => week.contributionDays);
  return {
    username: user.login,
    contributions: count(user.yearly.contributionCalendar.totalContributions, 'yearly contributions'),
    stars,
    pullRequests: count(user.pullRequests.totalCount, 'pull requests'),
    streak: currentStreak(days, now.toISOString().slice(0, 10)),
    peakStreak: longestStreak(days),
    languages: ranked.map(([name, bytes]) => ({ name, bytes })),
    updatedAt: now.toISOString(),
    year: now.getUTCFullYear()
  };
}

export async function fetchStats(username, token, { now = new Date(), fetchImpl = fetch } = {}) {
  if (!token) throw new Error('Set GH_TOKEN or GITHUB_TOKEN. For an offline preview, run npm run demo.');
  // Stay strictly inside GitHub's one-year contributionsCollection limit.
  const from = new Date(now);
  from.setUTCDate(from.getUTCDate() - 364);
  from.setUTCHours(0, 0, 0, 0);
  const variables = {
    login: username,
    from: from.toISOString(),
    yearStart: `${now.getUTCFullYear()}-01-01T00:00:00Z`,
    to: now.toISOString(),
    cursor: null
  };
  let profile;
  const repositories = [];
  const cursors = new Set();
  do {
    const response = await fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/vnd.github+json',
        'User-Agent': 'profile-stats'
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(30_000)
    });
    if (!response.ok) throw new Error(`GitHub API returned HTTP ${response.status}. Check token access and rate limits.`);
    const result = await response.json();
    // Do not log API response bodies: they can include unexpected sensitive data.
    if (result.errors?.length) throw new Error('GitHub GraphQL query failed. Check username, token access, and API limits.');
    const user = result.data?.user;
    if (!user) throw new Error('GitHub user was not found.');
    profile ??= user;
    repositories.push(...user.repositories.nodes);
    if (!user.repositories.pageInfo.hasNextPage) break;
    const cursor = user.repositories.pageInfo.endCursor;
    if (!cursor || cursors.has(cursor)) throw new Error('Invalid GitHub pagination cursor.');
    cursors.add(cursor);
    variables.cursor = cursor;
  } while (true);
  return summarize(profile, repositories, now);
}
