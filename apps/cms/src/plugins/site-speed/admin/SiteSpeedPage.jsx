/*
 * The Site speed page: Google PageSpeed Insights (Lighthouse) for the shop's pages, on mobile and desktop. Checks are
 * grouped by day (Damitha, 5 Nov: one card per page piled up): each day shows its average scores; opening it lists
 * the pages checked that day; a page opens its full card (gauges, Core Web Vitals, what to improve, trend, past runs).
 * Runs older than 90 days are deleted. Also "Run now" (pick the pages for this check) and the daily pages. The data
 * comes from the plugin's admin routes.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Badge, Box, Button, Checkbox, Flex, Grid, Link, Loader, Modal, SingleSelect, SingleSelectOption, Table, Tbody, Td, Th,
  Thead, Tr, Typography,
} from '@strapi/design-system';
import { Layouts, Page, useFetchClient, useNotification, useRBAC } from '@strapi/strapi/admin';
import { band, clsText, groupByDay, ms, rate, vitalGroups, when } from './ratings.mjs';

const RUN_PERMISSION = [{ action: 'plugin::site-speed.run', subject: null }];
const errorText = (err) => err?.response?.data?.message ?? err?.response?.data?.error?.message ?? err?.message ?? 'Something went wrong.';

/* Lighthouse's own colours for the gauge arcs; the number uses the admin's theme colours so it reads in dark mode. */
const ARC = { good: '#0cce6b', mid: '#ffa400', bad: '#ff4e42' };
const INK = { good: 'success600', mid: 'warning600', bad: 'danger600' };

/** A round score gauge, like Lighthouse's. */
function Gauge({ value, label, size = 56 }) {
  const r = size / 2 - (size >= 80 ? 7 : 5);
  const stroke = size >= 80 ? 8 : 5;
  const circ = 2 * Math.PI * r;
  const c = size / 2;
  const b = value === null ? null : band(value);
  return (
    <Flex direction="column" alignItems="center" gap={1}>
      <Box color={b ? INK[b] : 'neutral500'}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${label} ${value ?? 'no score'}${value === null ? '' : ' out of 100'}`}>
          <circle cx={c} cy={c} r={r} fill="none" stroke="currentColor" strokeOpacity="0.15" strokeWidth={stroke} />
          {value !== null && (
            <circle cx={c} cy={c} r={r} fill="none" stroke={ARC[b]} strokeWidth={stroke} strokeLinecap="round"
              strokeDasharray={`${(circ * Math.max(0, Math.min(100, value))) / 100} ${circ}`} transform={`rotate(-90 ${c} ${c})`} />
          )}
          <text x={c} y={c} textAnchor="middle" dominantBaseline="central" fontSize={size >= 80 ? 26 : 16} fontWeight="600" fill="currentColor">{value ?? '–'}</text>
        </svg>
      </Box>
      <Typography variant="pi" textColor="neutral600">{label}</Typography>
    </Flex>
  );
}

const RATING = { good: ['success', 'Good'], ni: ['warning', 'Needs improvement'], poor: ['danger', 'Poor'] };

function Vital({ name, metric, value }) {
  const known = value !== null && value !== undefined;
  const [variant, text] = known ? RATING[rate(metric, Number(value))] : [];
  return (
    <Box background="neutral100" padding={3} hasRadius>
      <Typography variant="pi" textColor="neutral600">{name}</Typography>
      <Typography variant="beta" tag="p">{known ? (metric === 'cls' ? clsText(value) : ms(value)) : '–'}</Typography>
      {known && <Badge variant={variant}>{text}</Badge>}
    </Box>
  );
}

const Label = ({ children }) => (
  <Box paddingTop={4} paddingBottom={2}><Typography variant="sigma" textColor="neutral600">{children}</Typography></Box>
);

function Device({ label, row, onReport }) {
  if (!row) {
    return (
      <Box padding={4} borderColor="neutral200" hasRadius>
        <Typography variant="sigma" textColor="neutral600">{label}</Typography>
        <Typography tag="p" textColor="neutral600">No result yet.</Typography>
      </Box>
    );
  }
  const audits = (row.failed_audits ?? []).slice(0, 6);
  return (
    <Box padding={4} borderColor="neutral200" hasRadius>
      <Typography variant="sigma" textColor="neutral600">{label}</Typography>
      <Typography tag="p" variant="pi" textColor="neutral600">
        Checked {when(row.fetched_at)} UTC · {row.source}{row.lighthouse_version ? ` · Lighthouse ${row.lighthouse_version}` : ''}
        {row.has_report && <> · <ReportLink id={row.id} onReport={onReport}>Full report</ReportLink></>}
      </Typography>
      <Flex gap={4} alignItems="flex-end" wrap="wrap" paddingTop={3}>
        <Gauge value={row.performance} label="Performance" size={92} />
        <Gauge value={row.accessibility} label="Accessibility" />
        <Gauge value={row.best_practices} label="Best practices" />
        <Gauge value={row.seo} label="SEO" />
      </Flex>
      {vitalGroups(row).map((g) => (
        <div key={g.label}>
          <Label>{g.label}</Label>
          <Grid.Root gap={2} gridCols={12}>
            {g.items.map((v) => <Grid.Item key={v.name} col={4} s={6} xs={12} direction="column" alignItems="stretch"><Vital {...v} /></Grid.Item>)}
          </Grid.Root>
        </div>
      ))}
      {audits.length > 0 && (
        <Box paddingTop={3}>
          <details>
            <summary><Typography variant="omega" textColor="primary600">To improve ({audits.length})</Typography></summary>
            <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
              {audits.map((a) => (
                <li key={a.id} style={{ margin: '4px 0' }}>
                  <Typography variant="omega">{a.title}</Typography>
                  {a.displayValue && <Typography variant="pi" textColor="neutral600"> {a.displayValue}</Typography>}
                  {a.category && <> <Badge size="S">{a.category}</Badge></>}
                </li>
              ))}
            </ul>
          </details>
        </Box>
      )}
    </Box>
  );
}

/** Performance score over time, mobile solid and desktop dashed. */
function Trend({ rows }) {
  const ok = rows.filter((r) => r.performance !== null).sort((a, b) => +new Date(a.fetched_at) - +new Date(b.fetched_at));
  if (ok.length < 2) return <Typography tag="p" textColor="neutral600">The trend appears after a second check.</Typography>;
  const W = 760, H = 190, L = 34, R = 12, T = 12, B = 26;
  const t0 = +new Date(ok[0].fetched_at);
  const t1 = Math.max(+new Date(ok[ok.length - 1].fetched_at), t0 + 1);
  const x = (d) => L + ((+new Date(d) - t0) / (t1 - t0)) * (W - L - R);
  const y = (s) => T + (1 - s / 100) * (H - T - B);
  const series = (s, colour, dash) => {
    const pts = ok.filter((r) => r.strategy === s);
    return (
      <g key={s}>
        {pts.length > 1 && <polyline fill="none" stroke={colour} strokeWidth="2" strokeDasharray={dash} points={pts.map((r) => `${x(r.fetched_at).toFixed(1)},${y(r.performance).toFixed(1)}`).join(' ')} />}
        {pts.map((r) => (
          <circle key={r.id} cx={x(r.fetched_at)} cy={y(r.performance)} r="3" fill={colour}>
            <title>{`${s} ${r.performance} · ${when(r.fetched_at)} UTC${r.note ? ` · ${r.note}` : ''}`}</title>
          </circle>
        ))}
      </g>
    );
  };
  const day = (d) => new Date(d).toISOString().slice(5, 10);
  return (
    <Box color="neutral600">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Performance score over time" style={{ width: '100%', maxWidth: W, height: 'auto', display: 'block' }}>
        {[0, 50, 90, 100].map((s) => (
          <g key={s}>
            <line x1={L} x2={W - R} y1={y(s)} y2={y(s)} stroke="currentColor" strokeOpacity="0.2" />
            <text x={L - 6} y={y(s) + 3} textAnchor="end" fontSize="10" fill="currentColor">{s}</text>
          </g>
        ))}
        <text x={L} y={H - 6} fontSize="10" fill="currentColor">{day(ok[0].fetched_at)}</text>
        <text x={W - R} y={H - 6} fontSize="10" fill="currentColor" textAnchor="end">{day(ok[ok.length - 1].fetched_at)}</text>
        {series('desktop', '#9aa5b1', '5 4')}
        {series('mobile', '#5b8bb8')}
      </svg>
      <Flex gap={4}>
        <Typography variant="pi" textColor="neutral600"><span style={{ display: 'inline-block', width: 18, borderTop: '2px solid #5b8bb8', verticalAlign: 'middle', marginRight: 5 }} />Mobile</Typography>
        <Typography variant="pi" textColor="neutral600"><span style={{ display: 'inline-block', width: 18, borderTop: '2px dashed #9aa5b1', verticalAlign: 'middle', marginRight: 5 }} />Desktop</Typography>
      </Flex>
    </Box>
  );
}

const Score = ({ v }) => (v === null ? '–' : <Typography fontWeight="bold" textColor={INK[band(v)]}>{v}</Typography>);

/** Opens a run's full report in a new tab, through a one-time link (a new tab doesn't carry the admin login). */
function ReportLink({ id, onReport, children }) {
  return (
    <Link href="#" onClick={(e) => { e.preventDefault(); onReport(id); }}>{children}</Link>
  );
}

function History({ rows, onReport }) {
  const head = ['Checked (UTC)', 'Device', 'Perf', 'A11y', 'Best pr.', 'SEO', 'LCP', 'CLS', 'Source', 'Note', 'Report', ''];
  return (
    <Table colCount={head.length} rowCount={rows.length + 1}>
      <Thead><Tr>{head.map((h, i) => <Th key={i}><Typography variant="sigma">{h}</Typography></Th>)}</Tr></Thead>
      <Tbody>
        {rows.map((r) => (
          <Tr key={r.id}>
            <Td><Typography>{when(r.fetched_at)}</Typography></Td>
            <Td><Typography>{r.strategy}</Typography></Td>
            {r.error ? (
              <><Td><Badge variant="danger">failed</Badge></Td><Td /><Td /><Td /><Td /><Td /></>
            ) : (
              <>
                <Td><Score v={r.performance} /></Td><Td><Score v={r.accessibility} /></Td>
                <Td><Score v={r.best_practices} /></Td><Td><Score v={r.seo} /></Td>
                <Td><Typography>{ms(r.lcp_ms)}</Typography></Td><Td><Typography>{clsText(r.cls)}</Typography></Td>
              </>
            )}
            <Td><Badge>{r.source}</Badge></Td>
            <Td style={{ whiteSpace: 'normal', minWidth: 240 }}><Typography>{r.error ?? r.note ?? ''}</Typography></Td>
            <Td>
              {r.has_report ? <ReportLink id={r.id} onReport={onReport}>Report</ReportLink>
                : r.error ? null : <Typography textColor="neutral600">not kept</Typography>}
            </Td>
            <Td>
              {r.report_url && <Link href={r.report_url} isExternal title="Runs a new check on pagespeed.web.dev">New check</Link>}
            </Td>
          </Tr>
        ))}
      </Tbody>
    </Table>
  );
}

const AVERAGES = [['performance', 'Perf'], ['accessibility', 'A11y'], ['best_practices', 'Best pr.'], ['seo', 'SEO']];
const monthName = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
const longDay = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const path = (url) => { try { return new URL(url).pathname; } catch { return url; } };

/** One device's four average scores for a day, as small gauges. */
function DayScores({ label, scores }) {
  return (
    <Flex direction="column" alignItems="flex-start" gap={2}>
      <Typography variant="sigma" textColor="neutral600">{label}</Typography>
      <Flex gap={3}>{AVERAGES.map(([k, name]) => <Gauge key={k} value={scores[k]} label={name} size={44} />)}</Flex>
    </Flex>
  );
}

/** A day's pages: each page's scores on both devices, and a button to its full card. */
function DayPages({ day, onOpen }) {
  const head = ['Page', 'Mobile perf', 'A11y', 'Best pr.', 'SEO', 'Desktop perf', 'A11y', 'Best pr.', 'SEO', ''];
  const cells = (r) => (r?.error ? [<Td key="f" colSpan={4}><Badge variant="danger">failed</Badge></Td>]
    : AVERAGES.map(([k]) => <Td key={k}>{r ? <Score v={r[k]} /> : '–'}</Td>));
  return (
    <Table colCount={head.length} rowCount={day.pages.length + 1}>
      <Thead><Tr>{head.map((h, i) => <Th key={i}><Typography variant="sigma">{h}</Typography></Th>)}</Tr></Thead>
      <Tbody>
        {day.pages.map((p) => (
          <Tr key={p.url}>
            <Td><Typography>{path(p.url)}</Typography></Td>
            {cells(p.mobile)}
            {cells(p.desktop)}
            <Td><Button variant="tertiary" size="S" onClick={() => onOpen(p.url)}>Full report</Button></Td>
          </Tr>
        ))}
      </Tbody>
    </Table>
  );
}

/** A tick list of the shop's pages with select all and none. */
function PageChecklist({ pages, chosen, setChosen }) {
  const toggle = (u, on) => setChosen(on ? [...new Set([...chosen, u])] : chosen.filter((x) => x !== u));
  return (
    <Flex direction="column" alignItems="stretch" gap={2}>
      <Flex gap={2}>
        <Button variant="tertiary" size="S" onClick={() => setChosen([...pages])}>Select all</Button>
        <Button variant="tertiary" size="S" onClick={() => setChosen([])}>None</Button>
        <Typography variant="pi" textColor="neutral600">{chosen.filter((u) => pages.includes(u)).length} of {pages.length} chosen</Typography>
      </Flex>
      <Box style={{ maxHeight: 320, overflowY: 'auto' }}>
        <Flex direction="column" alignItems="flex-start" gap={1}>
          {pages.map((u) => (
            <Checkbox key={u} checked={chosen.includes(u)} onCheckedChange={(v) => toggle(u, v === true)}>{u}</Checkbox>
          ))}
        </Flex>
      </Box>
    </Flex>
  );
}

const SiteSpeedPage = () => {
  const { get, post, put } = useFetchClient();
  const { toggleNotification } = useNotification();
  const { allowedActions } = useRBAC(RUN_PERMISSION);
  const canRun = allowedActions.canRun;
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(null);
  const [sitemap, setSitemap] = useState(null);
  const [daily, setDaily] = useState([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [thisRun, setThisRun] = useState([]);
  const [busy, setBusy] = useState(false);
  const [openDay, setOpenDay] = useState(null);
  const [openPage, setOpenPage] = useState(null);
  const [dailyOpen, setDailyOpen] = useState(false);
  const [month, setMonth] = useState('all');

  const load = useCallback(async () => {
    try {
      const { data: d } = await get('/site-speed/overview');
      setData(d);
      setDaily(d.settings.pages);
    } catch (err) {
      setFailed(errorText(err));
    }
  }, [get]);
  useEffect(() => {
    load();
    get('/site-speed/pages').then(({ data: d }) => setSitemap(d)).catch((err) => setSitemap({ pages: [], problem: errorText(err) }));
  }, [load, get]);

  const notify = (type, message) => toggleNotification({ type, message });

  const openReport = async (id) => {
    // Opened before the request, so the browser treats it as the click's own tab and doesn't block it.
    const tab = window.open('', '_blank');
    try {
      const { data: d } = await post(`/site-speed/reports/${id}/token`);
      if (tab) {
        tab.opener = null;
        tab.location.href = `${window.strapi.backendURL}${d.path}`;
      }
    } catch (err) {
      tab?.close();
      notify('danger', errorText(err));
    }
  };

  const startRun = async () => {
    setBusy(true);
    try {
      await post('/site-speed/run', { pages: thisRun });
      setDialogOpen(false);
      notify('success', 'Check started: each page is checked on mobile, then desktop. Refresh in a minute or two.');
      load();
    } catch (err) {
      notify('warning', errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const saveDaily = async () => {
    setBusy(true);
    try {
      const { data: d } = await put('/site-speed/settings', { pages: daily });
      setDaily(d.pages);
      notify('success', `Daily pages saved (${d.pages.length}).`);
    } catch (err) {
      notify('danger', errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (failed) return <Page.Error />;
  if (!data) return <Page.Loading />;

  const refusal = data.refusal && data.refusal !== 'running' ? data.messages[data.refusal] : null;
  const days = groupByDay(data.rows);
  const months = [...new Set(days.map((d) => d.day.slice(0, 7)))];
  const shownDays = month === 'all' ? days : days.filter((d) => d.day.startsWith(month));
  const pageRows = openPage ? data.rows.filter((r) => r.url === openPage) : [];
  const latest = (s) => pageRows.find((r) => r.strategy === s && !r.error);
  const sitemapPages = sitemap?.pages ?? [];

  return (
    <Page.Main>
      <Page.Title>Site speed</Page.Title>
      <Layouts.Header
        title="Site speed"
        subtitle={`Google PageSpeed Insights (Lighthouse) for the shop's pages, on mobile and desktop. ${
          data.mode === 'on' ? `The daily pages are checked automatically every ${data.intervalHours} hours.` : 'Automatic checks are switched off.'
        } Only page addresses are sent to Google; no customer data.`}
        primaryAction={
          <Flex gap={2}>
            {data.running && <Badge variant="warning">running</Badge>}
            <Button disabled={!canRun || Boolean(data.refusal)} onClick={() => { setThisRun(daily); setDialogOpen(true); }}>Run now</Button>
          </Flex>
        }
      />
      <Layouts.Content>
        <Flex direction="column" alignItems="stretch" gap={6}>
          {refusal && <Alert variant="default" closeLabel="Close" title="Run now">{refusal}</Alert>}
          {!data.rows.length && (
            <Box background="neutral0" padding={6} shadow="tableShadow" hasRadius>
              <Typography variant="delta" tag="h2">No results yet</Typography>
              <Typography tag="p" textColor="neutral600">
                To switch it on, set SITE_SPEED_MODE=on and PSI_API_KEY (a Google PageSpeed Insights API key) on the CMS and restart it,
                then tick the daily pages below. SITE_SPEED_INTERVAL_HOURS is optional (default 24).
              </Typography>
            </Box>
          )}
          <Box background="neutral0" padding={6} shadow="tableShadow" hasRadius tag="section">
            <Flex justifyContent="space-between" alignItems="flex-start" gap={6} wrap="wrap">
              <Flex direction="column" alignItems="flex-start" gap={1}>
                <Typography variant="delta" tag="h2">Daily pages</Typography>
                <Typography textColor="neutral600">
                  {daily.length} of {sitemapPages.length || daily.length} pages are checked by the scheduled check, from the shop's sitemap. With none ticked, it doesn't run.
                </Typography>
              </Flex>
              <Button variant="secondary" onClick={() => setDailyOpen(!dailyOpen)} aria-expanded={dailyOpen}>{dailyOpen ? 'Hide' : 'Choose pages'}</Button>
            </Flex>
            {dailyOpen && (
              <Box paddingTop={4}>
                {!sitemap ? <Loader small>Loading the shop's pages</Loader> : (
                  <Flex direction="column" alignItems="stretch" gap={3}>
                    {sitemap.problem && <Alert variant="warning" closeLabel="Close" title="Pages">{sitemap.problem}</Alert>}
                    <PageChecklist pages={sitemapPages} chosen={daily} setChosen={setDaily} />
                    <Box><Button onClick={saveDaily} disabled={!canRun || busy} loading={busy}>Save</Button></Box>
                  </Flex>
                )}
              </Box>
            )}
          </Box>
          {months.length > 1 && (
            <Flex gap={3} alignItems="center">
              <Typography variant="sigma" textColor="neutral600" id="month-label">Month</Typography>
              <Box minWidth="220px">
                <SingleSelect aria-labelledby="month-label" value={month} onChange={(v) => { setMonth(String(v)); setOpenDay(null); }}>
                  <SingleSelectOption value="all">All months</SingleSelectOption>
                  {months.map((m) => <SingleSelectOption key={m} value={m}>{monthName(m)}</SingleSelectOption>)}
                </SingleSelect>
              </Box>
            </Flex>
          )}
          {shownDays.map((day) => {
            const open = openDay === day.day;
            return (
              <Box key={day.day} background="neutral0" padding={6} shadow="tableShadow" hasRadius tag="section">
                <Flex justifyContent="space-between" alignItems="flex-start" gap={6} wrap="wrap">
                  <Flex direction="column" alignItems="flex-start" gap={1}>
                    <Typography variant="delta" tag="h2">{longDay(day.day)}</Typography>
                    <Typography textColor="neutral600">
                      {day.pages.length} {day.pages.length === 1 ? 'page' : 'pages'} checked{day.failed ? `, ${day.failed} failed` : ''} (UTC day). Average scores:
                    </Typography>
                  </Flex>
                  <Button variant="secondary" onClick={() => setOpenDay(open ? null : day.day)} aria-expanded={open}>
                    {open ? 'Hide pages' : 'Show pages'}
                  </Button>
                </Flex>
                <Flex gap={8} paddingTop={4} wrap="wrap">
                  <DayScores label="Mobile" scores={day.average.mobile} />
                  <DayScores label="Desktop" scores={day.average.desktop} />
                </Flex>
                {open && <Box paddingTop={5}><DayPages day={day} onOpen={setOpenPage} /></Box>}
              </Box>
            );
          })}
        </Flex>
      </Layouts.Content>

      <Modal.Root open={Boolean(openPage)} onOpenChange={(o) => !o && setOpenPage(null)}>
        <Modal.Content style={{ width: 'min(1100px, 95vw)', maxWidth: 'none' }}>
          <Modal.Header><Modal.Title>{openPage}</Modal.Title></Modal.Header>
          <Modal.Body>
            <Grid.Root gap={4} gridCols={2}>
              <Grid.Item col={1} xs={2} direction="column" alignItems="stretch"><Device label="Mobile" row={latest('mobile')} onReport={openReport} /></Grid.Item>
              <Grid.Item col={1} xs={2} direction="column" alignItems="stretch"><Device label="Desktop" row={latest('desktop')} onReport={openReport} /></Grid.Item>
            </Grid.Root>
            <Label>Performance over time</Label>
            <Trend rows={pageRows} />
            <Label>Past runs ({pageRows.length})</Label>
            <History rows={pageRows} onReport={openReport} />
          </Modal.Body>
          <Modal.Footer>
            <Modal.Close><Button variant="tertiary">Close</Button></Modal.Close>
            <Link href={openPage ?? '#'} isExternal>Open the page</Link>
          </Modal.Footer>
        </Modal.Content>
      </Modal.Root>

      <Modal.Root open={dialogOpen} onOpenChange={setDialogOpen}>
        <Modal.Content>
          <Modal.Header><Modal.Title>Which pages to check now?</Modal.Title></Modal.Header>
          <Modal.Body>
            <Typography tag="p" textColor="neutral600">Each page is checked on mobile, then desktop, about a minute per page.</Typography>
            <Box paddingTop={4}>
              {sitemap?.problem && <Box paddingBottom={3}><Alert variant="warning" closeLabel="Close" title="Pages">{sitemap.problem}</Alert></Box>}
              <PageChecklist pages={[...new Set([...sitemapPages, ...daily])]} chosen={thisRun} setChosen={setThisRun} />
            </Box>
          </Modal.Body>
          <Modal.Footer>
            <Modal.Close><Button variant="tertiary">Cancel</Button></Modal.Close>
            <Button onClick={startRun} disabled={busy} loading={busy}>Start check</Button>
          </Modal.Footer>
        </Modal.Content>
      </Modal.Root>
    </Page.Main>
  );
};

export default SiteSpeedPage;
