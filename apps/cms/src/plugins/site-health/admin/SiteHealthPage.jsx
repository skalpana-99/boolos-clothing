/* Site health: the setup checks, each with its result in plain words and what to do about it. Runs on opening. */

import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Box, Button, Flex, Loader, Typography } from '@strapi/design-system';
import { Layouts, Page, useFetchClient } from '@strapi/strapi/admin';

const BADGE = { pass: ['success', 'OK'], warn: ['warning', 'Check'], fail: ['danger', 'Problem'] };

export default function SiteHealthPage() {
  const { get } = useFetchClient();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);

  const run = useCallback(async () => {
    setRunning(true);
    setError('');
    try {
      setData((await get('/site-health/checks')).data);
    } catch (err) {
      setError(err?.message ?? String(err));
    } finally {
      setRunning(false);
    }
  }, [get]);

  useEffect(() => { run(); }, [run]);

  const counts = (data?.checks ?? []).reduce((n, c) => ({ ...n, [c.status]: (n[c.status] ?? 0) + 1 }), {});
  return (
    <Page.Main>
      <Page.Title>Site health</Page.Title>
      <Layouts.Header
        title="Site health"
        subtitle="Checks of the CMS setup: database, settings, photo storage, emails, the website refresh and the website. Nothing is saved and no email is sent."
        primaryAction={<Button onClick={run} loading={running}>Run again</Button>}
      />
      <Layouts.Content>
        <Flex direction="column" alignItems="stretch" gap={4}>
          {error && <Alert variant="danger" closeLabel="Close" title="The checks could not run">{error}</Alert>}
          {!data && !error && <Loader>Running the checks</Loader>}
          {data && (
            <Typography textColor="neutral600">
              {`${counts.pass ?? 0} OK, ${counts.warn ?? 0} to check, ${counts.fail ?? 0} problems. Checked ${new Date(data.ranAt).toLocaleString()}.`}
            </Typography>
          )}
          {data?.checks.map((c) => {
            const [variant, label] = BADGE[c.status] ?? ['neutral', c.status];
            return (
              <Box key={c.name} background="neutral0" padding={5} shadow="tableShadow" hasRadius>
                <Flex justifyContent="space-between" alignItems="flex-start" gap={4}>
                  <Flex direction="column" alignItems="flex-start" gap={1}>
                    <Typography variant="delta" tag="h2">{c.name}</Typography>
                    <Typography variant="pi" textColor="neutral500">{c.verifies}</Typography>
                  </Flex>
                  <Badge variant={variant}>{label}</Badge>
                </Flex>
                <Box paddingTop={3}><Typography tag="p">{c.message}</Typography></Box>
                {c.remedy && <Box paddingTop={1}><Typography tag="p" textColor="neutral600">{`What to do: ${c.remedy}`}</Typography></Box>}
              </Box>
            );
          })}
        </Flex>
      </Layouts.Content>
    </Page.Main>
  );
}
