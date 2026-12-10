'use strict';

/**
 * Activity log page: filterable, paginated history of content changes, with
 * a CSV export of whatever the filters currently select. Written with
 * React.createElement — no JSX — like the other in-repo plugins, so the admin
 * bundler needs no syntax plugins for .js files.
 */
import * as React from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useFetchClient, useRBAC } from '@strapi/strapi/admin';
import {
  Main, Box, Flex, Typography, Button, Badge, Loader,
  Table, Thead, Tbody, Tr, Th, Td,
  TextInput, SingleSelect, SingleSelectOption,
} from '@strapi/design-system';

const h = React.createElement;
const PAGE_SIZE = 25;
const ALL = '__all__';

const ACTION_LABEL = {
  create: 'Created', update: 'Updated', delete: 'Deleted', publish: 'Published',
  unpublish: 'Unpublished', discardDraft: 'Discarded draft', clone: 'Duplicated', upload: 'Uploaded',
};
const ACTION_TONE = {
  create: ['success100', 'success700'], upload: ['success100', 'success700'],
  publish: ['primary100', 'primary700'], clone: ['primary100', 'primary700'],
  update: ['neutral150', 'neutral700'],
  unpublish: ['warning100', 'warning700'], discardDraft: ['warning100', 'warning700'],
  delete: ['danger100', 'danger700'],
};
const ACTOR_TYPES = [['admin', 'Admin users'], ['api-token', 'API tokens'], ['user', 'End users'], ['system', 'System']];
const EMPTY_FILTERS = { from: '', to: '', action: '', contentType: '', actorType: '', actor: '', q: '' };

function ActionBadge({ action }) {
  const [bg, fg] = ACTION_TONE[action] ?? ['neutral150', 'neutral700'];
  return h(Badge, { backgroundColor: bg, textColor: fg }, ACTION_LABEL[action] ?? action);
}

function Filters({ filters, setFilter, options, onReset }) {
  const select = (key, label, items) =>
    h(Box, { minWidth: '180px' },
      h(SingleSelect, {
        'aria-label': label,
        placeholder: label,
        value: filters[key] || ALL,
        onChange: (v) => setFilter(key, v === ALL ? '' : String(v)),
        size: 'S',
      },
      h(SingleSelectOption, { value: ALL }, `All ${label.toLowerCase()}`),
      ...items.map(([value, text]) => h(SingleSelectOption, { key: value, value }, text))));

  return h(Flex, { gap: 2, wrap: 'wrap', alignItems: 'flex-end', paddingBottom: 4 },
    h(Box, null,
      h(Typography, { variant: 'pi', textColor: 'neutral600' }, 'From'),
      h(TextInput, { type: 'date', 'aria-label': 'From date', size: 'S', value: filters.from,
        onChange: (e) => setFilter('from', e.target.value) })),
    h(Box, null,
      h(Typography, { variant: 'pi', textColor: 'neutral600' }, 'To'),
      h(TextInput, { type: 'date', 'aria-label': 'To date', size: 'S', value: filters.to,
        onChange: (e) => setFilter('to', e.target.value) })),
    select('action', 'Actions', options.actions.map((a) => [a, ACTION_LABEL[a] ?? a])),
    select('contentType', 'Content types', options.contentTypes.map((t) => [t.uid, t.name])),
    select('actorType', 'Account types', ACTOR_TYPES),
    h(Box, { minWidth: '200px' },
      h(TextInput, { 'aria-label': 'Account name or email', placeholder: 'Account name or email', size: 'S',
        value: filters.actor, onChange: (e) => setFilter('actor', e.target.value) })),
    h(Box, { minWidth: '200px' },
      h(TextInput, { 'aria-label': 'Entry title or document id', placeholder: 'Entry title or document ID', size: 'S',
        value: filters.q, onChange: (e) => setFilter('q', e.target.value) })),
    h(Button, { variant: 'tertiary', size: 'S', onClick: onReset }, 'Reset'),
  );
}

const CHANGE_MARK = {
  added: ['+', 'success600'], set: ['+', 'success600'],
  removed: ['−', 'danger600'], cleared: ['−', 'danger600'],
  changed: ['~', 'neutral600'], edited: ['~', 'neutral600'],
  moved: ['↕', 'primary600'],
};
const COLLAPSED = 4;

/** The readable change list; long lists collapse behind "show all". */
function Changes({ row }) {
  const [open, setOpen] = React.useState(false);
  const list = Array.isArray(row.changes) ? row.changes : [];
  if (!list.length) {
    // Entries from before change lists existed carry field names only.
    const names = Array.isArray(row.changedFields) && row.changedFields.length ? row.changedFields.join(', ') : '—';
    return h(Typography, { variant: 'pi', textColor: 'neutral600' }, names);
  }
  const shown = open ? list : list.slice(0, COLLAPSED);
  return h(Box, { style: { whiteSpace: 'normal', minWidth: '260px', maxWidth: '460px' } },
    ...shown.map((c, i) => {
      const [mark, color] = CHANGE_MARK[c.kind] ?? ['•', 'neutral600'];
      return h(Flex, { key: i, gap: 1, alignItems: 'flex-start' },
        h(Typography, { variant: 'pi', fontWeight: 'bold', textColor: color, style: { minWidth: '10px' } }, mark),
        h(Typography, { variant: 'pi', textColor: 'neutral700' }, c.text));
    }),
    list.length > COLLAPSED
      ? h(Button, { variant: 'ghost', size: 'S', onClick: () => setOpen(!open) },
          open ? 'Show less' : `Show all ${list.length}`)
      : null);
}

function Row({ row }) {
  const when = new Date(row.occurredAt);
  return h(Tr, null,
    h(Td, null, h(Typography, { textColor: 'neutral800', title: when.toISOString() }, when.toLocaleString())),
    h(Td, null,
      h(Flex, { direction: 'column', alignItems: 'flex-start' },
        h(Typography, { textColor: 'neutral800' }, row.actorName ?? '—'),
        row.actorEmail ? h(Typography, { variant: 'pi', textColor: 'neutral500' }, row.actorEmail) : null)),
    h(Td, null, h(ActionBadge, { action: row.action })),
    h(Td, null, h(Typography, { textColor: 'neutral800' }, row.contentTypeName ?? row.contentType ?? '—')),
    h(Td, null,
      row.editPath
        ? h(RouterLink, { to: row.editPath }, h(Typography, { textColor: 'primary600' }, row.entryTitle || row.targetDocumentId))
        : h(Typography, { textColor: 'neutral800' }, row.entryTitle || row.targetDocumentId || '—')),
    h(Td, null, h(Changes, { row })),
  );
}

export default function ActivityLogPage() {
  const { get } = useFetchClient();
  const { allowedActions } = useRBAC({ export: [{ action: 'plugin::activity-log.export', subject: null }] });
  const [filters, setFilters] = React.useState(EMPTY_FILTERS);
  const [applied, setApplied] = React.useState(EMPTY_FILTERS);
  const [page, setPage] = React.useState(1);
  const [data, setData] = React.useState(null);
  const [options, setOptions] = React.useState({ actions: [], contentTypes: [] });
  const [loading, setLoading] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const [error, setError] = React.useState(null);

  // Typing in a text filter waits for a pause before querying.
  React.useEffect(() => {
    const t = setTimeout(() => { setApplied(filters); setPage(1); }, 350);
    return () => clearTimeout(t);
  }, [filters]);

  const params = React.useMemo(() => {
    const p = {};
    for (const [k, v] of Object.entries(applied)) if (v) p[k] = v;
    return p;
  }, [applied]);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await get('/activity-log/entries', { params: { ...params, page, pageSize: PAGE_SIZE } });
        if (!cancelled) setData(res.data);
      } catch (err) {
        if (!cancelled) setError(String(err?.message ?? err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [get, params, page]);

  React.useEffect(() => {
    get('/activity-log/filters').then((res) => setOptions(res.data)).catch(() => {});
  }, [get]);

  const exportCsv = async () => {
    setExporting(true);
    setError(null);
    try {
      const res = await get('/activity-log/export', { params, responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `activity-log-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(`Export failed: ${String(err?.message ?? err)}`);
    } finally {
      setExporting(false);
    }
  };

  const rows = data?.results ?? [];
  const pg = data?.pagination;

  return h(Main, null,
    h(Box, { padding: 8 },
      h(Flex, { justifyContent: 'space-between', alignItems: 'flex-start', paddingBottom: 6, gap: 4 },
        h(Box, null,
          h(Typography, { variant: 'alpha', tag: 'h1' }, 'Activity log'),
          h(Box, { paddingTop: 1 },
            h(Typography, { textColor: 'neutral600' },
              `Who changed what, and when. Entries are kept for ${data?.retentionDays ?? 90} days.`))),
        allowedActions.canExport
          ? h(Button, { onClick: exportCsv, loading: exporting, variant: 'secondary' },
              pg?.total ? `Export ${pg.total} as CSV` : 'Export CSV')
          : null),
      h(Filters, {
        filters, options,
        setFilter: (k, v) => setFilters((f) => ({ ...f, [k]: v })),
        onReset: () => setFilters(EMPTY_FILTERS),
      }),
      error
        ? h(Box, { padding: 4, background: 'danger100', hasRadius: true, marginBottom: 4 },
            h(Typography, { textColor: 'danger700' }, error))
        : null,
      !data && loading
        ? h(Flex, { justifyContent: 'center', padding: 8 }, h(Loader, null, 'Loading activity…'))
        : rows.length === 0
          ? h(Box, { padding: 8, background: 'neutral0', hasRadius: true, shadow: 'tableShadow' },
              h(Typography, { textColor: 'neutral600' }, 'No activity matches these filters.'))
          : h(Table, { colCount: 6, rowCount: rows.length + 1 },
              h(Thead, null, h(Tr, null,
                ...['When', 'Account', 'Action', 'Content type', 'Entry', 'What changed'].map((t) =>
                  h(Th, { key: t }, h(Typography, { variant: 'sigma', textColor: 'neutral600' }, t))))),
              h(Tbody, null, ...rows.map((r) => h(Row, { key: r.id, row: r })))),
      pg && pg.pageCount > 1
        ? h(Flex, { justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 },
            h(Typography, { variant: 'pi', textColor: 'neutral600' },
              `Page ${pg.page} of ${pg.pageCount} · ${pg.total} entries`),
            h(Flex, { gap: 2 },
              h(Button, { variant: 'tertiary', size: 'S', disabled: pg.page <= 1 || loading, onClick: () => setPage(pg.page - 1) }, 'Previous'),
              h(Button, { variant: 'tertiary', size: 'S', disabled: pg.page >= pg.pageCount || loading, onClick: () => setPage(pg.page + 1) }, 'Next')))
        : null,
    ));
}
