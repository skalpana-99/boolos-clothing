import { readFileSync } from 'node:fs';
import { siteConfigSchema, type SiteConfig } from './schema.ts';
import { secretShapedValues } from './secrets.ts';

export { siteConfigSchema, ENVIRONMENTS, ADAPTERS, SERVICE_IDS, type SiteConfig, type EnvironmentName } from './schema.ts';
export { secretShapedValues } from './secrets.ts';
export { formatMoney } from './money.ts';

export class SiteConfigError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`The site settings file has ${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
    this.name = 'SiteConfigError';
    this.problems = problems;
  }
}

/** Check a parsed settings object. Throws SiteConfigError listing every problem. */
export function parseSiteConfig(raw: unknown): SiteConfig {
  const secrets = secretShapedValues(raw).map((s) => `${s.path}: looks like ${s.why}. Secrets go in environment variables, not this file.`);
  const result = siteConfigSchema.safeParse(raw);
  const problems = [
    ...secrets,
    ...(result.success ? [] : result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)),
  ];
  if (problems.length || !result.success) throw new SiteConfigError(problems);
  return result.data;
}

/** Read and check a settings file from disk. */
export function loadSiteConfig(file: string): SiteConfig {
  const text = readFileSync(file, 'utf8').replace(/^﻿/, '');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new SiteConfigError([`${file} is not valid JSON: ${(err as Error).message}`]);
  }
  return parseSiteConfig(raw);
}
