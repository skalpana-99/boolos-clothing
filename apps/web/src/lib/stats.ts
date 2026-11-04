/*
 * Simple counters for alerts: how many responses, how many 404s and server errors since the server started.
 * No shopper data, no URLs: just numbers. Read by the dashboard's monitor at /healthz/stats with the STATS_TOKEN secret.
 */
export const stats = {
  startedAt: new Date().toISOString(),
  requests: 0,
  notFound: 0,
  serverErrors: 0,
};

export function count(status: number) {
  stats.requests += 1;
  if (status === 404) stats.notFound += 1;
  else if (status >= 500) stats.serverErrors += 1;
}
