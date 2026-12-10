/**
 * Search preview in the editor's side panel (from the company template's seo plugin, the one part we didn't have):
 * how Google shows the entry, from the live form values (unsaved edits included), with the title and description
 * lengths. Only for entries with the SEO component (pages and Product stories); renders nothing anywhere else.
 * The title follows the shop's rule in apps/web/src/layouts/Shop.astro: "<title> | <site name>".
 */
import * as React from 'react';
import { useFetchClient, unstable_useContentManagerContext as useContentManager } from '@strapi/strapi/admin';
import { Box, Flex, Typography } from '@strapi/design-system';

const TITLE_AIM = 60;
const DESCRIPTION_AIM = 155; // as the SEO component's own hint says

/** The page title the shop prints, or '' when there's no title yet. */
function shopTitle(title, siteName) {
  const t = (title ?? '').trim();
  if (!t) return '';
  return siteName && t !== siteName ? `${t} | ${siteName}` : t;
}

export default function SearchPreview() {
  let cm = null;
  try { cm = useContentManager(); } catch { /* not an edit view */ }
  const values = cm?.form?.values;
  const hasSeo = Boolean(values && typeof values === 'object' && 'seo' in values);
  const { get } = useFetchClient();
  const [siteName, setSiteName] = React.useState('');

  React.useEffect(() => {
    if (!hasSeo) return undefined;
    let alive = true;
    get('/content-manager/single-types/api::site-setting.site-setting')
      .then(({ data }) => { if (alive) setSiteName(data?.data?.siteName ?? ''); })
      .catch(() => {});
    return () => { alive = false; };
  }, [get, hasSeo]);

  if (!hasSeo) return null;
  const seo = values.seo ?? {};
  // A Product story's own name comes from the shop (ERP), so without a meta title the preview says so.
  const ownTitle = seo.metaTitle || values.title || '';
  const title = shopTitle(ownTitle, siteName) || (values.storefrontUid ? `(the product's name) | ${siteName}` : '(no title yet)');
  const description = seo.metaDescription || '';
  const warn = (n, aim) => (n > aim ? 'warning600' : 'neutral500');

  return (
    <Box background="neutral0" hasRadius shadow="tableShadow" padding={4} marginTop={4} width="100%">
      <Typography variant="sigma" textColor="neutral600">Search preview</Typography>
      <Box padding={3} marginTop={2} background="neutral100" hasRadius>
        <Typography tag="div" textColor="neutral500" style={{ fontSize: '12px' }}>{siteName || 'Your shop'}</Typography>
        <Typography tag="div" textColor="primary600" style={{ fontSize: '15px', lineHeight: 1.3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</Typography>
        <Typography tag="div" textColor="neutral700" style={{ fontSize: '12.5px', lineHeight: 1.45, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
          {description || '(no description yet: search engines will pick some text from the page)'}
        </Typography>
      </Box>
      <Flex gap={3} paddingTop={2}>
        <Typography variant="pi" textColor={warn(ownTitle.length, TITLE_AIM)}>Title {ownTitle.length}/{TITLE_AIM}</Typography>
        <Typography variant="pi" textColor={warn(description.length, DESCRIPTION_AIM)}>Description {description.length}/{DESCRIPTION_AIM}</Typography>
      </Flex>
    </Box>
  );
}
