/**
 * Admin customisation (admin bundle only: no schema, database or API effect).
 *
 * Boolos branding: logos, favicon, brand colours (light and dark), login wording, and a slow purple gradient
 * behind a glass login card with a small "Built and supported by Surge" line.
 * The login styling only applies on /admin/auth/* pages (see brandPages below), so the rest of the admin is
 * untouched. The signed-in admin gets one addition: a light and dark switch.
 *
 * Also registers the "product" and "catalogue" custom fields (the pickers for shop products and for ERP collections and
 * categories) and adds the search preview to the
 * editor's side panel for entries with SEO fields.
 *
 * Strapi's login markup has no stable class names; the selectors below were checked against Strapi 5.57.0.
 */

import boolosMark from './extensions/boolos-mark.svg';
import surgeLogo from './extensions/surge-logo.svg?raw';
import poppinsMedium from './extensions/co-poppins-500.woff2';
import SearchPreview from './components/SearchPreview.jsx';

/* Boolos deep purple (#55066b, the shop's accent) as Strapi's primary scale. */
const boolosLight = {
  primary100: '#f2e6f5',
  primary200: '#ce90df',
  primary500: '#6e2382',
  primary600: '#55066b',
  primary700: '#3d044d',
  buttonPrimary500: '#55066b',
  buttonPrimary600: '#3d044d',
};
const boolosDark = {
  primary100: '#211428',
  primary200: '#341e3f',
  primary500: '#a865bb',
  primary600: '#c185d1',
  primary700: '#e2c2eb',
  buttonPrimary500: '#55066b',
  buttonPrimary600: '#3d044d',
};

/* The login card. The sign-in and forgot-password pages wrap it in <main id="main-content">; the register page (the
   first admin, and editors who were invited) doesn't, so its card is the box that holds the form. */
const CARD = ':is(#main-content > div:has(form), #strapi > div > div > div:has(> form))';

const AUTH_STYLE = `
@font-face {
  font-family: "Boolos UI"; font-weight: 500; font-style: normal; font-display: swap;
  src: url("${poppinsMedium}") format("woff2");
}
/* The purple gradient sits on a fixed layer behind the page (body::before),
   larger than the screen so it can drift without showing an edge. */
html[data-co-auth] body { background-color: #21072a; }
html[data-co-auth] body::before {
  content: ""; position: fixed; inset: -25%; z-index: 0; pointer-events: none;
  background-image:
    radial-gradient(60% 45% at 18% 82%, rgba(18, 16, 20, 0.9) 0%, rgba(18, 16, 20, 0) 60%),
    radial-gradient(45% 40% at 82% 18%, rgba(206, 144, 223, 0.65) 0%, rgba(206, 144, 223, 0) 60%),
    radial-gradient(40% 35% at 60% 62%, rgba(85, 6, 107, 0.9) 0%, rgba(85, 6, 107, 0) 62%),
    radial-gradient(30% 28% at 32% 30%, rgba(168, 101, 187, 0.45) 0%, rgba(168, 101, 187, 0) 70%),
    linear-gradient(140deg, #121014 0%, #3d044d 38%, #55066b 70%, #8e45a3 100%);
  animation: co-drift 15s ease-in-out infinite alternate;
  will-change: transform;
}
@keyframes co-drift {
  0%   { transform: translate3d(0, 0, 0) rotate(0deg) scale(1); }
  35%  { transform: translate3d(-6%, 4%, 0) rotate(6deg) scale(1.06); }
  70%  { transform: translate3d(5%, -5%, 0) rotate(-5deg) scale(1.1); }
  100% { transform: translate3d(-3%, -2%, 0) rotate(3deg) scale(1.03); }
}
@media (prefers-reduced-motion: reduce) {
  html[data-co-auth] body::before { animation: none; }
}
html[data-co-auth] #strapi { position: relative; z-index: 1; background: transparent; }

/* The card in the middle of the screen. Strapi's auth layout is a <header> (room for the language picker, hidden
   below) and a content box with a fixed top padding. The page becomes a full-height column, the top row leaves the
   flow, and the content box centres the card. The bottom padding keeps it clear of the "Built and supported by
   Surge" line; on a short screen the page scrolls instead of overlapping. */
html[data-co-auth] #strapi > div:has(form) {
  position: relative; min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column;
}
html[data-co-auth] #strapi > div:has(form) > header { position: absolute; top: 0; right: 0; }
html[data-co-auth] #strapi > div:has(form) > div:has(form) {
  flex: 1 0 auto; display: flex; flex-direction: column; justify-content: center;
  padding-top: 32px !important; padding-bottom: 72px !important;
}

/* Glass login card: only the box that holds the form. */
html[data-co-auth] ${CARD} {
  background: rgba(20, 25, 27, 0.36) !important;
  -webkit-backdrop-filter: blur(10px) saturate(140%);
  backdrop-filter: blur(10px) saturate(140%);
  border: 0;
  box-shadow: 0 24px 60px rgba(10, 13, 14, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.18);
}
/* Glass inputs: Strapi draws each field as a wrapper box (border and background) around the input. */
html[data-co-auth] ${CARD} div:has(> input:is([type="email"], [type="password"], [type="text"])) {
  background: rgba(255, 255, 255, 0.1) !important;
  border: 1px solid rgba(255, 255, 255, 0.24) !important;
  border-radius: 8px !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background-color 0.15s ease;
}
html[data-co-auth] ${CARD} div:has(> input:is([type="email"], [type="password"], [type="text"])):hover { border-color: rgba(255, 255, 255, 0.4) !important; }
html[data-co-auth] ${CARD} div:has(> input:is([type="email"], [type="password"], [type="text"]):focus) {
  background: rgba(255, 255, 255, 0.16) !important;
  border-color: #c4d0d4 !important;
  box-shadow: 0 0 0 3px rgba(167, 182, 188, 0.35);
}
html[data-co-auth] ${CARD} div:has(> input:is([type="email"], [type="password"], [type="text"])[aria-invalid="true"]) { border-color: #ffb3ab !important; }
html[data-co-auth] ${CARD} input:is([type="email"], [type="password"], [type="text"]) {
  background: transparent !important;
  color: #ffffff !important;
  caret-color: #ffffff;
}
html[data-co-auth] ${CARD} input:is([type="email"], [type="password"], [type="text"])::placeholder { color: rgba(255, 255, 255, 0.55) !important; }
/* Browser autofill paints its own background; cover it with the glass tint. */
html[data-co-auth] ${CARD} input:-webkit-autofill {
  -webkit-text-fill-color: #ffffff;
  -webkit-box-shadow: 0 0 0 1000px rgba(52, 63, 67, 0.96) inset;
  transition: background-color 9999s ease-out;
}
html[data-co-auth] ${CARD} div:has(> input:is([type="email"], [type="password"], [type="text"])) button svg,
html[data-co-auth] ${CARD} div:has(> input:is([type="email"], [type="password"], [type="text"])) button svg path { fill: rgba(255, 255, 255, 0.75) !important; }
/* Glass checkbox, light steel when ticked. */
html[data-co-auth] ${CARD} [role="checkbox"] {
  background: rgba(255, 255, 255, 0.1) !important;
  border: 1px solid rgba(255, 255, 255, 0.35) !important;
}
html[data-co-auth] ${CARD} [role="checkbox"][data-state="checked"],
html[data-co-auth] ${CARD} [role="checkbox"][aria-checked="true"] {
  background: #c4d0d4 !important; border-color: #c4d0d4 !important;
}
html[data-co-auth] ${CARD} [role="checkbox"] svg path { fill: #1b1f21 !important; }
/* Light text on the glass; field errors keep their red, and the button keeps its own colours. */
html[data-co-auth] ${CARD} :is(h1, h2, p, span, label):not([id$="-error"]):not(button *) {
  color: rgba(255, 255, 255, 0.95) !important;
}
html[data-co-auth] ${CARD} :is(h1, h2) + p,
html[data-co-auth] ${CARD} :is(h1, h2) + * p { color: rgba(255, 255, 255, 0.8) !important; }
html[data-co-auth] ${CARD} [id$="-error"] { color: #ffb3ab !important; }
/* Login button: the website's button (black, white uppercase Poppins Medium, square corners). */
html[data-co-auth] ${CARD} button[type="submit"] {
  height: 50px; border-radius: 0 !important;
  background: #000000 !important; border: 1px solid #000000 !important;
  transition: background-color 0.2s ease, border-color 0.2s ease;
}
html[data-co-auth] ${CARD} button[type="submit"] * {
  color: #ffffff !important;
  font-family: "Boolos UI", Manrope, "Segoe UI", sans-serif !important;
  font-size: 13px !important; font-weight: 500 !important; letter-spacing: 0.12em; text-transform: uppercase;
}
html[data-co-auth] ${CARD} button[type="submit"]:hover { background: #272727 !important; border-color: #272727 !important; }
html[data-co-auth] ${CARD} button[type="submit"]:focus-visible { outline: 2px solid #ffffff; outline-offset: 3px; }

html[data-co-auth] ${CARD} a,
html[data-co-auth] ${CARD} a *,
html[data-co-auth] a[href*="forgot-password"],
html[data-co-auth] a[href*="forgot-password"] *,
html[data-co-auth] a[href*="/auth/login"],
html[data-co-auth] a[href*="/auth/login"] * { color: rgba(255, 255, 255, 0.92) !important; }
#co-built-by {
  position: fixed; left: 0; right: 0; bottom: 0; z-index: 2;
  padding: 14px max(16px, env(safe-area-inset-left, 0px)) calc(14px + env(safe-area-inset-bottom, 0px));
  display: flex; align-items: center; justify-content: center; gap: 8px;
  font: 500 12px/1 system-ui, -apple-system, "Segoe UI", sans-serif; letter-spacing: 0.04em;
  color: rgba(255, 255, 255, 0.78); pointer-events: none;
}
#co-built-by svg { height: 14px; width: auto; }
@media (min-width: 768px) {
  #co-built-by svg { position: relative; top: 3px; right: 5px; }
}
#co-built-by svg path { fill: currentColor; }
/* English only: hide the language picker on the login pages (its row is taken out of the flow above, so the card centres). */
html[data-co-auth] div:has(> [role="combobox"][aria-label="Select interface language"]) { visibility: hidden !important; pointer-events: none; }

/* Light and dark switch, signed-in pages only. Phones and tablets: floating at the bottom right. From 1080px (where
   Strapi shows its side menu): in the side menu, just above the profile button. */
#co-theme-toggle {
  position: fixed; z-index: 200; /* above Strapi's menu (100), under its overlays and dialogs (300+) */
  right: max(16px, env(safe-area-inset-right, 0px)); bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  width: 40px; height: 40px; padding: 0; border-radius: 50%; cursor: pointer;
  display: grid; place-items: center;
  background: #ffffff; border: 1px solid #dcdce4; color: #55066b;
  box-shadow: 0 2px 8px rgba(33, 33, 52, 0.12);
  transition: background-color 0.15s ease, border-color 0.15s ease;
}
#co-theme-toggle:hover { background: #f2e6f5; border-color: #6e2382; }
#co-theme-toggle:focus-visible { outline: 2px solid #6e2382; outline-offset: 2px; }
#co-theme-toggle svg { width: 18px; height: 18px; }
html[data-co-theme="dark"] #co-theme-toggle { background: #212134; border-color: #4a4a6a; color: #e2c2eb; box-shadow: none; }
html[data-co-theme="dark"] #co-theme-toggle:hover { background: #341e3f; border-color: #a865bb; }
@media (min-width: 1080px) {
  #co-theme-toggle { right: auto; left: max(8px, env(safe-area-inset-left, 0px)); bottom: calc(72px + env(safe-area-inset-bottom, 0px)); box-shadow: none; }
}
`;

let adminApp = null;

const SUN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>';

/* The light and dark switch. Strapi keeps the theme in its admin store ("light", "dark" or "system") and saves it in
   the browser; Profile > Interface mode sets the same value. The store exists once the admin has rendered, after
   bootstrap, so it's looked up on use. */
function createThemeToggle(app) {
  const button = document.createElement('button');
  button.id = 'co-theme-toggle';
  button.type = 'button';
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
  const shown = () => {
    const theme = app?.store?.getState().admin_app?.theme?.currentTheme ?? localStorage.getItem('STRAPI_THEME') ?? 'system';
    if (theme === 'light' || theme === 'dark') return theme;
    return systemDark.matches ? 'dark' : 'light';
  };
  let subscribed = false;
  const render = () => {
    if (!subscribed && app?.store) {
      app.store.subscribe(render); // also follows a change made in Profile
      subscribed = true;
    }
    const dark = shown() === 'dark';
    document.documentElement.setAttribute('data-co-theme', dark ? 'dark' : 'light');
    button.innerHTML = dark ? SUN_ICON : MOON_ICON;
    const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
    button.setAttribute('aria-label', label);
    button.title = label;
  };
  button.addEventListener('click', () => {
    app?.store?.dispatch({ type: 'admin/setAppTheme', payload: shown() === 'dark' ? 'light' : 'dark' });
    render();
  });
  systemDark.addEventListener('change', render);
  return { button, render };
}

/* Mark the login pages (/admin/auth/*) so AUTH_STYLE applies only there, add the "Built and supported by Surge" line
   there, and the light and dark switch everywhere else. Re-checked on every route change, since the admin is a
   single-page app. */
function brandPages(app) {
  if (typeof document === 'undefined') return;
  const style = document.createElement('style');
  style.id = 'co-auth-style';
  style.textContent = AUTH_STYLE;
  document.head.appendChild(style);

  const builtBy = document.createElement('div');
  builtBy.id = 'co-built-by';
  builtBy.setAttribute('aria-label', 'Built and supported by Surge');
  builtBy.innerHTML = `<span>Built and supported by</span>${surgeLogo}`;
  builtBy.querySelector('svg')?.setAttribute('aria-hidden', 'true');
  const toggle = createThemeToggle(app);

  const sync = () => {
    const onAuth = /\/auth(\/|$)/.test(window.location.pathname);
    document.documentElement.toggleAttribute('data-co-auth', onAuth);
    if (onAuth && !builtBy.isConnected) document.body.appendChild(builtBy);
    if (!onAuth && builtBy.isConnected) builtBy.remove();
    if (!onAuth && !toggle.button.isConnected) document.body.appendChild(toggle.button);
    if (onAuth && toggle.button.isConnected) toggle.button.remove();
    toggle.render();
  };
  for (const method of ['pushState', 'replaceState']) {
    const original = history[method].bind(history);
    history[method] = (...args) => {
      const result = original(...args);
      sync();
      return result;
    };
  }
  window.addEventListener('popstate', sync);
  sync();
}

/*
 * Sidebar order (as in the company template): Strapi sorts the Content Manager sidebar by each type's displayName, so
 * the names carry a number ("01. Products", one sequence for collections and one for single types) and this map
 * shows editors the name without it. To reorder, change the number in the type's schema.json and rebuild the admin.
 */
const ORDER_PREFIX = /^\d+\.\s+/;
const sidebarLabels = Object.fromEntries(
  Object.values(import.meta.glob('../api/*/content-types/*/schema.json', { eager: true, import: 'info' }))
    .map(({ displayName }) => displayName)
    .concat('06. Redirects') // the redirects plugin's type (its schema is in the plugin's server code)
    .filter((name) => ORDER_PREFIX.test(name))
    .map((name) => [name, name.replace(ORDER_PREFIX, '')]),
);

export default {
  config: {
    locales: [],
    auth: { logo: boolosMark },
    menu: { logo: boolosMark },
    head: { favicon: boolosMark },
    theme: {
      light: { colors: boolosLight },
      dark: { colors: boolosDark },
    },
    tutorials: false,
    notifications: { releases: false },
    translations: {
      en: {
        ...sidebarLabels,
        'Auth.form.welcome.title': 'Welcome to Boolos',
        'Auth.form.welcome.subtitle': 'Sign in to the Boolos admin',
      },
    },
  },
  // register() is given the admin app itself (bootstrap() only gets helpers); its store is read later by the light
  // and dark switch.
  register(app) {
    adminApp = app;
    app.customFields.register({
      name: 'product',
      type: 'string',
      intlLabel: { id: 'co.product.label', defaultMessage: 'Product' },
      intlDescription: { id: 'co.product.description', defaultMessage: 'The shop product this story belongs to' },
      components: { Input: async () => import('./components/ProductPicker.jsx') },
    });
    app.customFields.register({
      name: 'catalogue',
      type: 'string',
      intlLabel: { id: 'co.catalogue.label', defaultMessage: 'Shop collection or category' },
      intlDescription: { id: 'co.catalogue.description', defaultMessage: 'A collection or category from the ERP' },
      components: { Input: async () => import('./components/CataloguePicker.jsx') },
    });
  },
  bootstrap(app) {
    brandPages(adminApp);
    app.getPlugin('content-manager')?.injectComponent?.('editView', 'right-links', { name: 'co-search-preview', Component: SearchPreview });
  },
};
