export function escapeXml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]);
}

const languageLabels = new Map([
  ['TypeScript', 'TS'], ['JavaScript', 'JS'], ['Python', 'PY'],
  ['Ruby', 'RB'], ['Rust', 'RS'], ['Golang', 'Go'],
  ['Shell', 'SH'], ['PowerShell', 'PS'], ['Kotlin', 'KT'],
  ['Jupyter Notebook', 'IPYNB'], ['Objective-C', 'Obj-C'],
  ['Dockerfile', 'Docker']
]);

function formatLanguages(languages) {
  const selected = languages.slice(0, 3);
  const total = languages.reduce((sum, { bytes }) => sum + bytes, 0);
  if (!selected.length || !total) return 'No code yet';
  const groupTsJs = selected.some(({ name }) => name === 'TypeScript')
    && selected.some(({ name }) => name === 'JavaScript');
  const labels = [];
  for (const { name } of selected) {
    const label = groupTsJs && (name === 'TypeScript' || name === 'JavaScript')
      ? 'TS/JS' : languageLabels.get(name) ?? name;
    if (!labels.includes(label)) labels.push(label);
  }
  const percent = Math.round(selected.reduce((sum, { bytes }) => sum + bytes, 0) / total * 100);
  return `${labels.join(' · ')} (${percent}%)`;
}

export function renderSvg(stats, theme = 'dark', demo = false) {
  const colors = theme === 'dark'
    ? { text: '#e6edf3', muted: '#8b949e', line: '#30363d' }
    : { text: '#1f2328', muted: '#57606a', line: '#d0d7de' };
  const number = value => new Intl.NumberFormat('en-US').format(value);
  const language = formatLanguages(stats.languages);
  const flame = x => `<g transform="translate(${x} 113) scale(.583333)" fill="none" stroke="${colors.muted}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3c1 5 6 6 6 12a6 6 0 0 1-12 0c0-3 2-5 3-6 0 3 1 4 2 4 2-3 2-6 1-10Z"/></g>`;
  const rows = [
    [`Contributions (${stats.year})`, number(stats.contributions), 59],
    ['Stars', number(stats.stars), 81],
    ['Pull requests', number(stats.pullRequests), 103],
    ['Streak', `${number(stats.streak.days)}${stats.streak.capped ? '+' : ''}d`, 125],
    ['Top language', language, 147]
  ];
  const date = stats.updatedAt.slice(0, 10);
  const description = `Public GitHub stats for ${stats.username}. Total contributions in ${stats.year} from January 1 to the latest refresh; stars and languages from owned public non-fork repositories; authored pull requests; current streak ${stats.streak.days} days, peak streak ${stats.peakStreak} days in the fetched past-year window, using UTC dates. Updated ${stats.updatedAt}.${demo ? ' SAMPLE DATA, not live stats.' : ''}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="182" viewBox="0 0 300 182" fill="none" role="img" aria-labelledby="title description">
  <title id="title">${demo ? 'Sample ' : ''}GitHub metrics — ${escapeXml(stats.username)}</title>
  <desc id="description">${escapeXml(description)}</desc>
  <style>
    text { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace; font-size: 12px; }
    .label { fill: ${colors.muted}; }
    .value { fill: ${colors.text}; font-weight: 600; }
    .small { fill: ${colors.muted}; font-size: 10px; }
  </style>
  <g transform="translate(18 16) scale(.583333)" stroke="${colors.muted}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18 M7 16v-4 M12 16V7 M17 16v-7"/></g>
  <text x="38" y="28" class="value">${demo ? 'sample metrics' : 'github metrics'}</text>
  <path d="M18 37H282" stroke="${colors.line}"/>
${rows.map(([label, value, y]) => label === 'Streak'
    ? `  <text x="18" y="${y}" class="label">Streak</text>
  <text x="114" y="${y}" text-anchor="end" class="value">${escapeXml(value)}</text>
  ${flame(120)}
  <path d="M148 114V128" stroke="${colors.line}"/>
  <text x="160" y="${y}" class="label">Peak</text>
  <text x="262" y="${y}" text-anchor="end" class="value">${number(stats.peakStreak)}d</text>
  ${flame(268)}`
    : `  <text x="18" y="${y}" class="label">${escapeXml(label)}</text>\n  <text x="282" y="${y}" text-anchor="end" class="value"${value.length > 18 ? ' textLength="128" lengthAdjust="spacingAndGlyphs"' : ''}>${escapeXml(value)}</text>`).join('\n')}
  <path d="M18 159H282" stroke="${colors.line}"/>
  <text x="18" y="176" class="small">${demo ? 'PREVIEW ONLY · ' : 'Updated '}${date} UTC</text>
</svg>
`;
}

export function renderHero(profileSvg, metricsSvg, { views = null, theme = 'dark' } = {}) {
  const dimensions = 'width="560" height="182" viewBox="0 0 560 182"';
  if (!profileSvg.includes(dimensions) || !profileSvg.trimEnd().endsWith('</svg>')) {
    throw new Error('Profile template must be a 560 × 182 SVG.');
  }
  if (!metricsSvg.startsWith('<svg ') || !metricsSvg.trimEnd().endsWith('</svg>')) {
    throw new Error('Metrics must be an SVG.');
  }
  // Inline the metrics into one SVG: external SVG image references do not work
  // reliably in GitHub embeds, and separate HTML images can wrap independently.
  const profile = profileSvg.replace(dimensions, 'width="860" height="182" viewBox="0 0 860 182"').trimEnd();
  const metrics = metricsSvg.replace('<svg ', '<svg x="560" y="0" ');
  let viewsPill = '';
  if (Number.isSafeInteger(views) && views >= 0) {
    const formatted = new Intl.NumberFormat('en-US').format(views);
    const labelW = 22;
    const countW = Math.max(36, Math.round(formatted.length * 5.8 + 12));
    viewsPill = `  <g shape-rendering="crispEdges">
    <rect x="26" y="163" width="${labelW}" height="18" fill="#555555" />
    <rect x="${26 + labelW}" y="163" width="${countW}" height="18" fill="#52525b" />
  </g>
  <g transform="translate(31 166) scale(0.5)" fill="none" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></g>
  <text x="${26 + labelW + countW / 2}" y="175.2" text-anchor="middle" style="font-family: Verdana, Geneva, 'DejaVu Sans', sans-serif; font-size: 9.5px; fill: #ffffff;">${formatted}</text>\n`;
  }
  return `${profile.slice(0, -6)}\n${viewsPill}${metrics}\n</svg>\n`;
}

export function renderIndex(stats, demo = false) {
  const name = escapeXml(stats.username);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name} · GitHub metrics</title>
<style>body{font:16px system-ui;max-width:720px;margin:60px auto;padding:0 24px;background:#181a1b;color:#e6edf3}a{color:#9acaff}section{display:flex;flex-wrap:wrap;gap:16px}.light{background:#fff;border-radius:8px}code{overflow-wrap:anywhere}small{color:#8b949e}</style></head>
<body><h1>${name} · GitHub metrics</h1>${demo ? '<p>Sample data for local preview. These are not live statistics.</p>' : ''}
<section><img src="metrics-dark.svg" width="300" height="182" alt="GitHub metrics, dark theme"><img class="light" src="metrics-light.svg" width="300" height="182" alt="GitHub metrics, light theme"></section>
<p><a href="metrics-dark.svg">Dark SVG</a> · <a href="metrics-light.svg">Light SVG</a> · <a href="stats.json">Public data</a></p>
<h2>Desktop profile hero</h2>
<picture><source media="(prefers-color-scheme: dark)" srcset="hero-dark.svg"><img src="hero-light.svg" width="860" style="max-width:100%;height:auto" alt="Amarjeet's profile and GitHub metrics in one row"></picture>
<p><a href="hero-dark.svg">Dark hero SVG</a> · <a href="hero-light.svg">Light hero SVG</a></p>
<h2>Mobile profile hero</h2>
<picture><source media="(prefers-color-scheme: dark)" srcset="hero-mobile-dark.svg"><img src="hero-mobile-light.svg" width="470" style="max-width:100%;height:auto" alt="Amarjeet's mobile profile without GitHub metrics"></picture>
<p><a href="hero-mobile-dark.svg">Dark mobile SVG</a> · <a href="hero-mobile-light.svg">Light mobile SVG</a></p>
<p><small>Updated ${escapeXml(stats.updatedAt)}. Nightly refresh; API and image caches can delay updates.</small></p>
<p>Contributions: January 1 through the latest refresh in the displayed year, resetting on the first refresh of each new year. Streaks continue across year boundaries. Stars and languages: owned public non-fork repositories. Pull requests: authored public PRs. Streak: current GitHub contribution streak in UTC, allowing today to remain unfinished; a + means the available history limits the result. Peak: longest streak within the fetched past-year window, not an all-time record. Both values use d for days. Top language lists up to three languages ranked by code bytes, grouping TypeScript and JavaScript as TS/JS when both are selected. The percentage is the displayed languages' combined share of all repository code bytes, not coding time.</p>
</body></html>\n`;
}
