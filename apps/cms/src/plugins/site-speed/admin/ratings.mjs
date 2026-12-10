/* Score bands and Core Web Vitals ratings for the Site speed page (plain functions, so the tests can check them). */

/** Lighthouse's own bands: 0-49 red, 50-89 amber, 90-100 green. */
export const band = (s) => (s >= 90 ? 'good' : s >= 50 ? 'mid' : 'bad');

/** Google's thresholds: good up to the first value, poor above the second. */
export const THRESHOLDS = {
  lcp: [2500, 4000], inp: [200, 500], cls: [0.1, 0.25], fcp: [1800, 3000], ttfb: [800, 1800], tbt: [200, 600], si: [3400, 5800],
};

export function rate(metric, v) {
  const [good, poor] = THRESHOLDS[metric];
  return v <= good ? 'good' : v <= poor ? 'ni' : 'poor';
}

export const ms = (v) => (v === null || v === undefined ? '–' : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);
export const clsText = (v) => (v === null || v === undefined ? '–' : Number(v).toFixed(3).replace(/0+$/, '').replace(/\.$/, '') || '0');
export const when = (v) => new Date(v).toISOString().slice(0, 16).replace('T', ' ');

/**
 * The vitals to show for a run: real visitors when Google has the data (page or whole site), otherwise the lab run's.
 * Each group is { label, items: [{ name, metric, value }] }.
 */
export function vitalGroups(row) {
  const f = row.field_data;
  if (f && (f.metrics.lcp || f.metrics.inp || f.metrics.cls)) {
    return [
      {
        label: `Core Web Vitals, real visitors, last 28 days${f.scope === 'origin' ? ' (whole site)' : ''}`,
        items: [
          { name: 'LCP', metric: 'lcp', value: f.metrics.lcp?.percentile },
          { name: 'INP', metric: 'inp', value: f.metrics.inp?.percentile },
          { name: 'CLS', metric: 'cls', value: f.metrics.cls?.percentile },
        ],
      },
      {
        label: 'Lab test',
        items: [
          { name: 'FCP', metric: 'fcp', value: row.fcp_ms },
          { name: 'LCP', metric: 'lcp', value: row.lcp_ms },
          { name: 'TBT', metric: 'tbt', value: row.tbt_ms },
          { name: 'Speed index', metric: 'si', value: row.si_ms },
        ],
      },
    ];
  }
  return [
    {
      label: 'Core Web Vitals, lab test (not enough real-visitor data from Google yet)',
      items: [
        { name: 'LCP (lab)', metric: 'lcp', value: row.lcp_ms },
        { name: 'TBT (lab)', metric: 'tbt', value: row.tbt_ms },
        { name: 'CLS (lab)', metric: 'cls', value: row.cls },
        { name: 'FCP', metric: 'fcp', value: row.fcp_ms },
        { name: 'Speed index', metric: 'si', value: row.si_ms },
        { name: 'Server response', metric: 'ttfb', value: row.ttfb_ms },
      ],
    },
  ];
}

const SCORES = ['performance', 'accessibility', 'best_practices', 'seo'];
const average = (rows, key) => {
  const v = rows.map((r) => r[key]).filter((n) => typeof n === 'number');
  return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
};

/**
 * The runs grouped by day (UTC), newest first: per day the pages checked (each page's last run that day on mobile
 * and on desktop), the average scores per device, and how many checks failed.
 */
export function groupByDay(rows) {
  const days = new Map();
  for (const r of rows) {
    const key = new Date(r.fetched_at).toISOString().slice(0, 10);
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(r);
  }
  return [...days.entries()]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([day, list]) => {
      const pages = new Map();
      for (const r of [...list].sort((a, b) => new Date(b.fetched_at) - new Date(a.fetched_at))) {
        const p = pages.get(r.url) ?? { url: r.url, mobile: null, desktop: null };
        if (!p[r.strategy]) p[r.strategy] = r;
        pages.set(r.url, p);
      }
      const ok = (s) => [...pages.values()].map((p) => p[s]).filter((r) => r && !r.error);
      const avg = (s) => Object.fromEntries(SCORES.map((k) => [k, average(ok(s), k)]));
      return {
        day,
        pages: [...pages.values()].sort((a, b) => (a.url < b.url ? -1 : 1)),
        average: { mobile: avg('mobile'), desktop: avg('desktop') },
        failed: [...pages.values()].flatMap((p) => [p.mobile, p.desktop]).filter((r) => r?.error).length,
      };
    });
}
