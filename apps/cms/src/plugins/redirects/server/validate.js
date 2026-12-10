'use strict';

/*
 * Save-time checks for pattern (regex) redirects, from the company template's security fixes (1f7bb2e). The website runs
 * `^${from}$` against every visitor's path and fills `to` with the visitor's own text ($1), so a bad pattern can freeze
 * the website (catastrophic backtracking, "ReDoS") and a bad target can send visitors to another site. The website
 * guards itself as well (apps/web/src/lib/redirects.ts); refusing here is what tells the editor why.
 */
const { Worker } = require('node:worker_threads');
const { errors } = require('@strapi/utils');

const MAX_PATTERN = 200; // the website ignores longer patterns
const LOOKAROUND = /\(\?<?[=!]/;
const BACKREFERENCE = /\\(?:[1-9]|k<)/;
// A group that repeats and holds a repeat itself: (a+)+, ([a-z0-9]+-?)+, (\w*)*. A quick first check with a clear
// message; redos-detector (below) then catches the rest, like (.*)-(.*).
const NESTED_REPEAT = /\((?:[^()\\]|\\.)*[+*}](?:[^()\\]|\\.)*\)[+*{]/;
const REPLACEMENT_TOKEN = /\$(\$|\d{1,2}|&|`|'|<[^>]*>)/g; // `$$` is a literal `$`
const PROBE = 'zprobez';
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const CONTROL_CHAR = /[\u0000-\u001f\u007f]/;

// As in the company template: the checker's limits, and its own time and memory limits.
const REDOS_OPTIONS = { maxScore: 10, maxSteps: 5000 };
const CHECK_LIMITS = { timeoutMs: 1000, maxOldGenerationSizeMb: 128 };

const refuse = (message) => { throw new errors.ValidationError(message); };

/** The checker's side of the worker: one verdict per message. */
const CHECKER = `
const { parentPort, workerData } = require('node:worker_threads');
const { isSafePattern } = require(workerData.detector);
parentPort.on('message', (source) => {
  let safe = false;
  try { safe = isSafePattern(source, workerData.options).safe; } catch { /* unreadable to the checker */ }
  parentPort.postMessage(safe);
});`;
let checker = null;
let checks = Promise.resolve();
const warn = (m) => (globalThis.strapi?.log ?? console).warn(m);

/*
 * redos-detector off the main thread (company template), so no pattern an editor types can freeze Strapi or run its
 * memory out while the check runs. One check at a time; past the time or memory limit the worker is stopped and the
 * pattern counts as unsafe.
 */
function isSafeInWorker(source) {
  const run = checks.then(() => new Promise((resolve) => {
    let w;
    try {
      w = checker ?? new Worker(CHECKER, {
        eval: true,
        workerData: { detector: require.resolve('redos-detector'), options: REDOS_OPTIONS },
        resourceLimits: { maxOldGenerationSizeMb: CHECK_LIMITS.maxOldGenerationSizeMb },
      });
    } catch (err) {
      warn(`[redirects] pattern checker did not start, pattern counted as unsafe: ${err}`);
      resolve(false);
      return;
    }
    if (w !== checker) {
      checker = w;
      w.unref();
      w.on('error', () => {}).once('exit', () => { if (checker === w) checker = null; });
    }
    const done = (safe, failure) => {
      clearTimeout(timer);
      w.off('message', onMessage).off('error', onError).off('exit', onExit);
      if (failure) {
        if (checker === w) checker = null;
        void w.terminate();
        warn(`[redirects] pattern check ${failure}, pattern counted as unsafe`);
      }
      resolve(safe);
    };
    const onMessage = (safe) => done(safe === true);
    const onError = (err) => done(false, `failed (${err.code ?? err.message})`);
    const onExit = () => done(false, 'stopped');
    const timer = setTimeout(() => done(false, `took over ${CHECK_LIMITS.timeoutMs} ms`), CHECK_LIMITS.timeoutMs);
    w.on('message', onMessage).on('error', onError).on('exit', onExit);
    w.postMessage(source);
  }));
  checks = run;
  return run;
}

async function checkPattern(from) {
  if (typeof from !== 'string') return; // `required` is the schema's job
  if (from.length > MAX_PATTERN) refuse(`A pattern "from" can be at most ${MAX_PATTERN} characters.`);
  if (!from.startsWith('/')) refuse('A pattern "from" must start with "/": it is matched against the whole address, e.g. /old/(.*)');
  const source = `^${from}$`;
  try { new RegExp(source); } catch (err) { refuse(`"from" is not a valid pattern: ${err.message}`); }
  if (LOOKAROUND.test(source)) refuse('A redirect pattern cannot use a lookahead or lookbehind, (?=…), (?!…), (?<=…) or (?<!…): the website cannot check that one is safe. Match the text directly instead.');
  if (BACKREFERENCE.test(source)) refuse('A redirect pattern cannot use a backreference such as \\1 or \\k<name>: the website cannot check that one is safe. $1 belongs in "to".');
  if (NESTED_REPEAT.test(source)) refuse('This pattern could let a visitor freeze the website: a group that repeats holds another repeat, like ([a-z0-9]+-?)+. Match one path segment with ([^/]+) instead, or split it into several redirects.');
  if (!(await isSafeInWorker(source))) refuse('This pattern could let a visitor freeze the website: it can match the same address in more than one way, or is too complex to check. Match one path segment with ([^/]+) instead of (.*), never repeat a group that itself repeats, or split it into several redirects.');
}

/*
 * A group inside the domain lets the visitor pick the destination: `https://new.example$1` becomes
 * `https://new.example.evil.com`. An absolute `to` is parsed the way a browser parses it, with every group replaced by
 * a probe, so `https:///$1` (browsers skip the extra slashes) is caught too. `/$1` is fine: the website skips a path
 * that would give `//evil.com`.
 */
function checkTarget(to) {
  if (typeof to !== 'string') return;
  if (CONTROL_CHAR.test(to)) refuse('"to" cannot contain a tab, line break or other control character: browsers delete them, so "/<tab>/$1" turns into "//$1", another site\'s address.');
  if (!HAS_SCHEME.test(to)) {
    if (!to.startsWith('/')) refuse('A pattern "to" must be a path on this site that starts with "/", e.g. /new/$1, or a full https:// address.');
    if (to.startsWith('//') || to.includes('\\')) refuse('A pattern "to" cannot start with "//" or contain a backslash: browsers read those as another site\'s address. Use a path such as /new/$1, or a full https:// address.');
    return;
  }
  if (!/^https?:\/\//i.test(to)) refuse('A pattern "to" that is not a path on this site must be a full web address starting with https://, e.g. https://new.example/$1.');
  let url;
  try { url = new URL(to.replace(REPLACEMENT_TOKEN, (t) => (t === '$$' ? '$' : PROBE))); } catch {
    refuse('"to" is not a valid web address. Write https://, a fixed domain, then the path, e.g. https://new.example/$1.');
  }
  if ([url.hostname, url.username, url.password].some((part) => part.includes(PROBE))) {
    refuse('The domain in "to" cannot contain $1 or any other group: the visitor\'s address would choose which site they are sent to. Put a fixed domain and then "/", e.g. https://new.example/$1.');
  }
}

/** Checks a write that touches the rule (never the hit counter's { hits, lastHitAt } updates, which must not fail on
 *  an old row). On update the request carries only what changed; the rest comes from the stored row. */
async function validateRedirect(event) {
  const data = event.params?.data ?? {};
  const fields = ['from', 'to', 'isRegex'];
  if (fields.every((f) => data[f] === undefined)) return;
  const missing = fields.filter((f) => data[f] === undefined);
  const stored = event.action === 'beforeUpdate' && missing.length && event.params.where
    ? await strapi.db.query('plugin::redirects.redirect').findOne({ where: event.params.where, select: missing })
    : null;
  const row = Object.fromEntries(fields.map((f) => [f, data[f] !== undefined ? data[f] : stored?.[f]]));
  if (!row.isRegex) return;
  await checkPattern(row.from);
  checkTarget(row.to);
}

module.exports = { checkPattern, checkTarget, validateRedirect };
