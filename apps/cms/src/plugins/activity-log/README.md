# activity-log

Who changed what, and when. Every create, update, delete, publish,
unpublish, discard-draft and duplicate on a type editors can see in the
Content Manager is recorded with the account behind it — an admin user, an
API token, an end user, or "System" for writes with no request (bootstrap).
Media Library uploads, edits and deletions are recorded too.

Each entry keeps the time, the account (name + email at the time), the
action, the content type, the entry's title and document id, and — for
updates — a readable list of what changed:

```
− Sections: removed Rich Text
+ Sections: added Cta Banner “Join us”
~ Sections › Hero “Welcome back” › Heading: changed
+ Sections › Faq “Questions” › Items: added Faq Item “How?”
↕ Sections: reordered
− Category: unlinked “Engineering”
+ Category: linked “Announcements”
```

Sections and repeatable items are compared at any nesting depth and named by
component type plus their title (title / name / label / heading / question…);
relations and media by the linked entry's title or the file name. Other
fields are reported by name only — set, changed or cleared. Field values are
never copied: a log of values would be a second, less protected copy of the
content. Items are paired by row id, then by identical content, so an
unchanged section is never reported as removed and re-added.

- **Admin page:** *Activity log* in the main menu. Filter by date range,
  action, content type, account type, account, or entry; the CSV export
  takes the same filters.
- **Permissions:** `Read activity log` and `Export activity log` under
  Settings → Roles → Plugins. Super Admin has both; export is separate
  because a CSV leaves the CMS.
- **Retention:** entries older than `ACTIVITY_LOG_RETENTION_DAYS` (default
  90) are pruned at boot and every 24h.
- **Not recorded:** reads; admin-user, role and settings changes (Strapi's
  own admin, not content); writes that bypass the document service with raw
  `strapi.db.query` (e.g. the redirects plugin's hit counter, by design).
- The log itself is hidden from the Content Manager and the Content-Type
  Builder, so history cannot be edited from there.

Optional by definition (spec §11.1): `PLUGIN_ACTIVITY_LOG=false` turns it
off and nothing else changes. The plugin imports no app code (QG-05).
