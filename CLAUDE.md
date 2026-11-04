# House rules for AI agents working in this repo (Surge Cloud site)

This file is read by Claude Code and similar agents at the start of every session. People should follow it too.

## Never
- Never deploy to **live**. Changes go local → staging → live, and only a person signs off the live deploy.
- Never push, merge or open anything in the cloud unless the dev asked for exactly that in this session.
- Never put secrets (keys, passwords, tokens) in code, commits, docs or chat. Secrets live in `.env` (git-ignored) locally
  and in Railway variables when deployed. `site.config.json` lists secrets by NAME only.
- Never call the ERP from anywhere except `packages/ports`. Pages and components use the ports functions.
- Never download or install a package, image, CLI, skill or plugin that is not already in the lockfile without the dev's OK.
- Never edit `reference/` copies of other repos, if present. Read them only.
- Never run the mock adapter, the mock gateway or the connector harness in a live environment.
- Never sign off a live deploy, not even "to test it". Only a person signs off (the site generator refuses agent sessions).

## Always
- **Ask when a request is unclear.** Do not guess product decisions (prices, wording, what a merchant wants). Write the
  question down and wait.
- **Every change is a pull request** (or, before GitHub exists, a commit on a branch the dev reviews). Small, one purpose each.
- Run the tests and QA before saying something works: `pnpm test`, `node scripts/qa.mjs <site url>`.
- Put a component in `packages/ui` once two sites use it. Components use brand-kit tokens only, never fixed colours.
- Money is whole minor units (cents) with a currency code. Never floats.
- Write in plain words in docs and messages; explain a technical term the first time.
- Record decisions in `docs/decisions.md` (date, decision, why, what it affects) when the repo has one.

## Where things are
- `apps/web`: the shop (Astro). `apps/cms`: the CMS (Strapi). `packages/ports`: the only ERP code. `packages/ui`: shared
  components and brand kits. `site.config.json`: this site's settings. `.railway/railway.ts`: generated Railway template
  (change `site.config.json` or the site generator's `infra/`, never this file by hand).
- Tickets for this site come from the Surge Cloud dashboard (its MCP server). Pick one up there; do not invent work.
