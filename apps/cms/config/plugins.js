module.exports = ({ env }) => ({
  'users-permissions': {
    config: { jwtSecret: env('JWT_SECRET') },
  },
  // Google PageSpeed Insights scores in the admin (Site speed). Settings: SITE_SPEED_MODE, PSI_API_KEY.
  'site-speed': { enabled: true, resolve: './src/plugins/site-speed' },
  // From the company template (headless-template-astro-strapi 9668064). Redirects: editors list old addresses and
  // where they go now; the website follows them and counts hits. Activity log: who changed what, kept 90 days
  // (ACTIVITY_LOG_RETENTION_DAYS), with a CSV export. See each plugin's README.
  redirects: { enabled: true, resolve: './src/plugins/redirects' },
  'activity-log': {
    enabled: true,
    resolve: './src/plugins/activity-log',
    config: { retentionDays: Number(env('ACTIVITY_LOG_RETENTION_DAYS', '')) || 90 },
  },
  // Checks of the CMS setup (database, settings, photo storage, emails, website refresh, website), from the company
  // template's site-health plugin: only the six checks that fit this CMS.
  'site-health': { enabled: true, resolve: './src/plugins/site-health' },
  // Strapi's own colour picker (@strapi/plugin-color-picker): the Brand colours fields. Values are checked as #RRGGBB
  // on save (schema regex) and again by the website before they reach its CSS.
  'color-picker': { enabled: true },
  // Strapi's own emails (staff forgot-password and the like; customers get theirs from the ERP), as in the company
  // template: Resend over SMTP once RESEND_API_KEY is set. Without it nothing is sent: each email is written to the log
  // as JSON, and Site health says emails are not set up.
  email: {
    config: {
      provider: 'nodemailer',
      providerOptions: env('RESEND_API_KEY', '')
        ? { host: 'smtp.resend.com', port: 465, secure: true, auth: { user: 'resend', pass: env('RESEND_API_KEY') } }
        : { jsonTransport: true },
      settings: {
        defaultFrom: env('EMAIL_FROM', 'noreply@example.com'),
        defaultReplyTo: env('EMAIL_REPLY_TO', env('EMAIL_FROM', 'noreply@example.com')),
      },
    },
  },
  // The pickers' list of shop products, collections and categories, for signed-in admins only.
  'shop-products': { enabled: true, resolve: './src/plugins/shop-products' },
  // Uploads go to a bucket when its settings are present: it is private, so Strapi hands out signed links, each valid
  // for 7 days (S3's most). Otherwise they stay in public/uploads: locally, or on Railway on a volume mounted there
  // (staging since 3 Dec 2026, as on Dose of Island), which keeps permanent links that the admin can preview.
  // Limits (as in the company template): MAX_UPLOAD_MB (default 25), and files that run code when opened are refused,
  // judged by their content as well as their name. SVG drawings are cleaned on upload (DOMPurify, in
  // src/middlewares/upload-content-check.js) and stored cleaned.
  upload: {
    config: {
      sizeLimit: (Number(env('MAX_UPLOAD_MB', '')) || 25) * 1024 * 1024,
      security: { deniedTypes: ['text/html', 'application/xhtml+xml', 'application/xml', 'text/xml'] },
      ...(env('S3_BUCKET')
        ? {
            provider: 'aws-s3',
            providerOptions: {
              s3Options: {
                endpoint: env('S3_ENDPOINT'),
                region: env('S3_REGION', 'auto'),
                forcePathStyle: env.bool('S3_FORCE_PATH_STYLE', false),
                credentials: { accessKeyId: env('S3_ACCESS_KEY_ID'), secretAccessKey: env('S3_SECRET_ACCESS_KEY') },
                params: { Bucket: env('S3_BUCKET'), ACL: 'private', signedUrlExpires: 7 * 24 * 60 * 60 },
              },
            },
          }
        : {}),
    },
  },
});
