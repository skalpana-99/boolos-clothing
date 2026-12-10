'use strict';

/*
 * Comfort Outlet's admin words and layout (read by ./index.js, the reusable engine). Change wording and field order
 * here; it is written into the admin every time Strapi starts. Naming: short and plain, as WordPress does
 * (Title, Slug, Featured image, Alt text, SEO); help under a field only where it saves a question.
 */

/* Help that repeats on many screens. */
const LINK = 'A page on this site, such as /collections/sale, or a full URL.';
const ALT = 'Describes the image for screen readers and search engines.';
const SLUG = 'The last part of the URL. Set once when first saved; it cannot be changed afterwards.';

module.exports = {
  types: {
    'api::page.page': {
      mainField: 'title',
      list: ['title', 'slug', 'updatedAt'],
      fields: {
        title: { label: 'Title', help: 'Shown in the browser tab and search results unless SEO says otherwise.' },
        slug: { label: 'Slug', help: `${SLUG} The page opens at /pages/<slug>.` },
        heading: { label: 'Page heading', help: 'Optional. Used when no header block sets one; defaults to the title.' },
        blocks: { label: 'Content', help: 'The sections of the page, top to bottom. Add, drag to reorder or remove.' },
        seo: { label: 'SEO' },
      },
      layout: [['title', 'slug'], ['heading'], ['blocks'], ['seo']],
    },
    'api::policy.policy': {
      mainField: 'title',
      list: ['title', 'slug', 'updatedAt'],
      fields: {
        title: { label: 'Title' },
        slug: { label: 'Slug', help: `${SLUG} The policy opens at /policies/<slug>.` },
        intro: { label: 'Introduction' },
        draftNote: { label: 'Draft notice', help: 'Shown at the top while the wording is being reviewed. Clear it once final.' },
        sections: { label: 'Sections' },
        helpCard: { label: 'Show help box' },
        seo: { label: 'SEO' },
      },
      layout: [['title', 'slug'], ['intro'], ['draftNote'], ['sections'], ['helpCard'], ['seo']],
    },
    'api::product-content.product-content': {
      mainField: 'productName',
      list: ['productName', 'title', 'handle', 'updatedAt'],
      fields: {
        storefrontUid: { label: 'Product', help: 'Choose the product. Its title, slug and images are filled in from the ERP.' },
        productName: { label: 'Product title', help: 'From the ERP. Shown to shoppers unless a display title is set.', editable: false },
        handle: { label: 'Slug', help: 'From the ERP. The product opens at /products/<slug>.', editable: false },
        title: { label: 'Display title', help: 'Optional. Replaces the product title on the website (product page, listings, cart and orders).' },
        tagline: { label: 'Short description', help: 'One line shown under the title.' },
        longDescription: { label: 'Description' },
        gallery: { label: 'Product gallery', help: 'ERP images are added automatically. Reorder, hide or upload your own.' },
        facts: { label: 'Specifications', help: 'Label and value pairs, for example Fabric: 100% cotton.' },
        featureTiles: { label: 'Highlights' },
        preOrderNote: { label: 'Pre-order message', help: 'Shown when the product can be ordered before it is in stock.' },
        seo: { label: 'SEO' },
      },
      layout: [['storefrontUid'], ['productName', 'handle'], ['title'], ['tagline'], ['gallery'], ['longDescription'], ['facts'], ['featureTiles'], ['preOrderNote'], ['seo']],
    },
    'api::collection-setting.collection-setting': {
      mainField: 'title',
      fields: {
        collection: { label: 'Collection', help: 'Choose the ERP collection these settings apply to.' },
        title: { label: 'Display title', help: 'Optional. Replaces the ERP collection name on the website.' },
        intro: { label: 'Introduction' },
        trail: { label: 'Breadcrumb', help: 'Optional. Leave empty for the automatic one.' },
        deal: { label: 'Featured deal' },
        defaultSort: { label: 'Default sort' },
        extraFilters: {
          label: 'Extra filters',
          help: 'Adds Brand, Men / Women and Discount filters. They work from the product data in the ERP, so set it up there: '
            + 'Brand shows when the products have more than one brand; Men / Women needs products tagged "men" or "women"; '
            + 'Discount compares the original price with the sale price. A filter with no data is hidden.',
        },
        barLabel: { label: 'Info bar title' },
        barText: { label: 'Info bar text' },
        barFacts: { label: 'Info bar facts' },
        tabsLabel: { label: 'Category tabs title' },
        categoryTabs: { label: 'Category tabs' },
        seo: { label: 'SEO' },
      },
      layout: [['collection', 'title'], ['intro'], ['trail'], ['deal', 'defaultSort'], ['extraFilters'], ['tabsLabel'], ['categoryTabs'], ['barLabel'], ['barText'], ['barFacts'], ['seo']],
    },
    'api::category-setting.category-setting': {
      mainField: 'name',
      fields: {
        category: { label: 'Category', help: 'Choose the ERP category these settings apply to.' },
        name: { label: 'Display name', help: 'Optional. Replaces the ERP category name on the website.' },
        tileImage: { label: 'Tile image' },
        tileImageAlt: { label: 'Tile image alt text', help: ALT },
      },
      layout: [['category', 'name'], ['tileImage'], ['tileImageAlt']],
    },
    'api::site-setting.site-setting': {
      fields: {
        siteName: { label: 'Site name' },
        tagline: { label: 'Tagline' },
        whatsapp: { label: 'WhatsApp number', help: 'With the country code, for example +94 77 123 4567. Used by every WhatsApp button.' },
        phone: { label: 'Phone number' },
        logo: { label: 'Logo' },
      },
      layout: [['siteName', 'tagline'], ['whatsapp', 'phone'], ['logo']],
    },
    'api::announcement.announcement': {
      fields: {
        enabled: { label: 'Show announcement bar' },
        label: { label: 'Accessible label', help: 'Read out by screen readers.' },
        messages: { label: 'Messages', help: 'Scroll across the top of every page, in this order.' },
      },
      layout: [['enabled', 'label'], ['messages']],
    },
    'api::navigation.navigation': {
      fields: {
        menu: { label: 'Main menu' },
        phoneMenuTitle: { label: 'Mobile menu title' },
        phoneLinks: { label: 'Mobile menu links' },
        searchPlaceholder: { label: 'Search placeholder' },
        searchLabel: { label: 'Search accessible label' },
        accountLabel: { label: 'Account label' },
        cartLabel: { label: 'Cart label' },
      },
      layout: [['menu'], ['phoneMenuTitle'], ['phoneLinks'], ['searchPlaceholder', 'searchLabel'], ['accountLabel', 'cartLabel']],
    },
    'api::footer.footer': {
      fields: {
        serviceLinks: { label: 'Service links' },
        blurb: { label: 'About text' },
        columns: { label: 'Menu columns' },
        visitTitle: { label: 'Store heading' },
        address: { label: 'Store address' },
        email: { label: 'Email' },
        hours: { label: 'Opening hours' },
        legal: { label: 'Copyright line' },
      },
      layout: [['serviceLinks'], ['blurb'], ['columns'], ['visitTitle'], ['address', 'email'], ['hours'], ['legal']],
    },
    'api::brand-setting.brand-setting': {
      fields: Object.fromEntries(Object.entries({
        text: 'Text', background: 'Background', muted: 'Muted text', border: 'Borders', accent: 'Buttons', accentText: 'Button text',
        sale: 'Sale', sand: 'Sand', steel: 'Steel', inkSoft: 'Dark grey', onDark: 'Text on dark',
      }).map(([k, label]) => [k, { label }])),
      swatches: { label: 'Product colour swatches', help: 'The dot for each product colour on product pages and in the Colour filter. Use the colour name exactly as in the ERP (for example Navy). A colour not listed shows an empty dot.' },
    },
    'api::help-card.help-card': {
      fields: { linkLabel: { label: 'Link label' }, linkHref: { label: 'Link', help: LINK } },
    },
  },
  components: {
    'shared.seo': {
      fields: {
        metaTitle: { label: 'Meta title', help: 'About 60 characters. Defaults to the title.' },
        metaDescription: { label: 'Meta description', help: 'About 150 characters, shown under the title in search results.' },
      },
    },
    'shared.image-ref': { fields: { file: { label: 'Image' }, alt: { label: 'Alt text', help: ALT } } },
    'shared.gallery-item': {
      fields: {
        source: { label: 'Source' },
        erpImage: { label: 'ERP image' },
        file: { label: 'Uploaded image' },
        alt: { label: 'Alt text', help: ALT },
        hidden: { label: 'Hidden' },
      },
    },
    'shared.link': { fields: { label: { label: 'Label' }, href: { label: 'Link', help: LINK } } },
    'shared.extra-link': { fields: { label: { label: 'Label' }, href: { label: 'Link', help: LINK }, external: { label: 'Open in new tab' } } },
    'shared.service-link': { fields: { label: { label: 'Label' }, sublabel: { label: 'Subtitle' }, href: { label: 'Link', help: LINK }, external: { label: 'Open in new tab' } } },
    'shared.quick-link': { fields: { label: { label: 'Label' }, sublabel: { label: 'Subtitle' }, href: { label: 'Link', help: LINK }, highlighted: { label: 'Highlight' } } },
    'shared.menu-item': {
      fields: {
        label: { label: 'Label' },
        labelColour: { label: 'Label colour' },
        badge: { label: 'Badge', help: 'Optional short tag, for example "50% off".' },
        badgeColour: { label: 'Badge colour' },
        href: { label: 'Link', help: LINK },
        links: { label: 'Submenu links', help: 'Leave empty for a single link.' },
      },
    },
    'shared.announcement-message': { fields: { text: { label: 'Message' }, href: { label: 'Link', help: `Optional. ${LINK}` } } },
    'shared.banner': {
      fields: {
        eyebrow: { label: 'Small heading', help: 'Optional line above the headline.' },
        headline: { label: 'Headline' },
        body: { label: 'Text' },
        ctaLabel: { label: 'Button label' },
        href: { label: 'Button link', help: LINK },
        tone: { label: 'Colour' },
        secondLineSameColour: { label: 'Second line in the same colour' },
      },
    },
    'shared.category-tile': { fields: { category: { label: 'Category' }, name: { label: 'Display name' }, image: { label: 'Image' }, imageAlt: { label: 'Alt text', help: ALT }, href: { label: 'Link', help: `Optional. ${LINK}` }, tone: { label: 'Colour' } } },
    'shared.feature-tile': { fields: { title: { label: 'Label' }, image: { label: 'Image' }, lucide: { label: 'Icon', help: 'Used when no image is set.' } } },
    'shared.fact': { fields: { label: { label: 'Label' }, value: { label: 'Value' } } },
    'shared.swatch': { fields: { name: { label: 'Colour name', help: 'As in the ERP, for example Navy.' }, hex: { label: 'Colour' } } },
    'shared.colour': { fields: { brand: { label: 'Brand colour' }, hex: { label: 'Custom colour' } } },
    'blocks.product-grid': {
      fields: {
        heading: { label: 'Heading' },
        choose: { label: 'Product source', help: 'Selected: the products you pick. Automatic: from a collection or category, using the filters below.' },
        products: { label: 'Selected products' },
        collection: { label: 'Collection' },
        category: { label: 'Category' },
        onSaleOnly: { label: 'On sale only' },
        minDiscountPercent: { label: 'Minimum discount (%)' },
        sort: { label: 'Sort by' },
        limit: { label: 'Number of products' },
        viewAllLabel: { label: 'View all label' },
        viewAllHref: { label: 'View all link', help: LINK },
      },
      layout: [['heading'], ['choose'], ['products'], ['collection', 'category'], ['onSaleOnly', 'minDiscountPercent'], ['sort', 'limit'], ['viewAllLabel', 'viewAllHref']],
    },
    'blocks.banners': { fields: { label: { label: 'Accessible label' }, banners: { label: 'Banners' }, stackOnPhones: { label: 'Stack on mobile' } } },
    'blocks.page-header': {
      fields: {
        intro: { label: 'Introduction' },
        breadcrumb: { label: 'Show breadcrumb' },
        breadcrumbLabel: { label: 'Breadcrumb label' },
        rule: { label: 'Show divider' },
        sizeTableLinks: { label: 'Size table links' },
        linksLabel: { label: 'Links heading' },
        showDealCount: { label: 'Show deal count' },
      },
    },
    'blocks.category-tiles': { fields: { viewAllLabel: { label: 'View all label' }, viewAllHref: { label: 'View all link', help: LINK } } },
    'blocks.wide-image': { fields: { image: { label: 'Image' }, alt: { label: 'Alt text', help: ALT } } },
  },
};
