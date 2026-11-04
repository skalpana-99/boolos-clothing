/*
 * Copy for the account pages (sign in, create account, reset password, the signed-in page), from the approved design
 * (demo content/account.json, account-reset.json and client-strings.json). It moves to Strapi in the CMS step.
 * The design's sign-in failure, reset confirmation and signed-in page texts were never captured; the ones marked
 * "not in the design" below are plain stand-ins for the client to confirm.
 */
import { LIMITS } from '@surge/ports';

const PASSWORD_MIN = LIMITS.PASSWORD_MIN_LENGTH;

export const account = {
  seo: { title: 'Account', description: 'Sign in or create an account to see your orders and use saved addresses at checkout.' },
  title: 'Account',
  // DN-15: sign-in is by email for now (mobile sign-in is off in the ports); the design said "mobile number or email".
  intro: 'Sign in with your email to see your orders and use saved addresses at checkout.',
  guest: { before: 'Ordered as a guest?', link: 'Track your order', href: '/pages/track-order', after: 'with your order number and mobile.' },
  tabs: { label: 'Account', signin: 'Sign in', register: 'Create account' },

  signin: {
    login: 'Email', // the design had "Mobile number or email"; email only for now (DN-15)
    password: 'Password',
    submit: 'Sign in',
    pending: 'Signing in…',
    forgot: { label: 'Forgot your password?', href: '/account/reset' },
  },

  // Sign-up (DN-15): email, mobile, first name, last name, password, confirm password, the consent tick, "Sign up".
  register: {
    intro: 'Save your addresses and see your orders in one place. You can still check out as a guest any time.',
    // The design has "Email (optional)". Sign-in and reset links go by email, so email is required here.
    email: 'Email',
    emailHint: "We'll send a link to confirm it.", // stand-in, client to confirm
    mobile: 'Mobile number',
    mobilePlaceholder: '077 123 4567',
    mobileHint: 'For order updates.', // the design said "Used to sign in and for order updates."; email-only sign-in for now
    firstName: 'First name', // stand-in, client to confirm (the design had one "Full name")
    lastName: 'Last name', // stand-in, client to confirm
    password: 'Password',
    passwordHint: `At least ${PASSWORD_MIN} characters.`,
    confirmPassword: 'Confirm password', // stand-in, client to confirm
    // The consent tick (DC, DN-15: what sites usually have). Sent with `consentVersion`; change the version whenever the
    // wording changes, so each account keeps which wording it agreed to.
    consent: {
      before: 'I agree to the ',
      terms: { label: 'Terms and Conditions', href: '/policies/terms-of-service' },
      middle: ' and the ',
      privacy: { label: 'Privacy Policy', href: '/policies/privacy-policy' },
      after: '',
    },
    consentVersion: '2026-11-02',
    submit: 'Sign up',
    pending: 'Signing up…',
    // After "Sign up", whether or not the email already had an account (DC, 3 Nov: never reveal it). Stand-in, client to confirm.
    sent: (email: string) => `Check your email. We've sent a link to ${email} to finish signing up.`,
    devLink: 'Demo shop: no email is sent. Open the link we would have emailed:',
    devLinkOpen: 'Open the link',
  },

  // Email confirmation (DN-15). Stand-ins, client to confirm (the whole block).
  verify: {
    seo: { title: 'Confirm your email', description: 'Confirm the email on your account.' },
    title: 'Confirm your email',
    done: 'Thank you. Your email is confirmed.',
    // Opened in a browser not signed in to the account: its password is asked for. Stand-ins, client to confirm.
    passwordIntro: 'Enter your password to confirm your email.',
    password: 'Password',
    confirm: 'Confirm email',
    confirming: 'Confirming…',
    dead: 'This confirmation link has run out or was already used. Sign in and ask for a new one.',
    missing: 'Open the link from the email we sent you to confirm your email.',
    back: { label: 'Go to your account', href: '/account' },
    pendingTitle: 'Email not confirmed yet',
    pending: (email: string) => `We've sent a link to ${email}. Open it to confirm your email.`,
    checkoutNote: 'Confirm your email to check out with your account.',
    resend: 'Send the link again',
    resending: 'Sending…',
    resent: "We've sent a new link. It works once, for 24 hours.",
    limit: 'We have sent several links in the last hour. Check your inbox, or try again in an hour.',
    devLink: 'Demo shop: no email is sent. Open your confirmation link:',
    devLinkOpen: 'Confirm email',
  },

  reset: {
    seo: { title: 'Reset password', description: 'Get a link to set a new password for your account.' },
    title: 'Reset your password',
    intro: "Enter the email on your account and we'll send you a link to set a new password.", // design: "mobile number or email"
    login: 'Email',
    submit: 'Send reset link',
    pending: 'Sending…',
    back: { label: 'Back to sign in', href: '/account/login' },
    // Not in the design (never captured): the confirmation, the new-password step and a dead link.
    sent: "If an account exists, we've sent a link to its email address. The link works once, for 30 minutes.",
    devLink: 'Demo shop: no email is sent. Open your reset link:',
    newTitle: 'Set a new password',
    newIntro: 'Choose a new password for your account. You will be signed in straight away.',
    newPassword: 'New password',
    newSubmit: 'Save password',
    newPending: 'Saving…',
    again: 'Ask for a new link',
  },

  // Account setup (DN-16): the link every guest order's new account gets, to set its password. Not in the design: the
  // whole block is a stand-in, client to confirm (the consent tick is the sign-up one, register.consent above).
  setup: {
    seo: { title: 'Set your password', description: 'Set a password for the account we made with your order.' },
    title: 'Set your password',
    intro: "We've made an account for you so you can follow your orders. Choose a password to finish it.",
    password: 'New password',
    confirmPassword: 'Confirm password',
    submit: 'Set password',
    pending: 'Saving…',
    // A dead or missing link: "Forgot password" sends a new one (DC, 3 Nov: no separate resend). Stand-ins, client to confirm.
    dead: 'This link has run out or was already used. Ask for a new one with "Forgot password", using the email you ordered with.',
    missing: 'Open the link from the email we sent with your order. Lost it? Ask for a new one with "Forgot password".',
    forgot: { label: 'Forgot password', href: '/account/reset' },
    back: { label: 'Back to sign in', href: '/account/login' },
  },

  // The signed-in page. Field labels from the design's profile forms; the rest is not in the design.
  dashboard: {
    ready: 'Your account is ready.', // after "Set password" (DN-16); stand-in, client to confirm
    greeting: (name: string) => `Hello, ${name}.`,
    intro: 'Your orders and the details on your account.',
    orders: { heading: 'Your orders', empty: 'No orders yet. Orders you place while signed in will show here.', track: { label: 'Track an order', href: '/pages/track-order' } },
    profile: { heading: 'Your details', name: 'Full name', email: 'Email', mobile: 'Mobile number', edit: { label: 'Edit profile', href: '/account/profile' } },
    // Stand-in, client to confirm.
    roles: { shipping: 'Shipping address', billing: 'Billing address', same: 'Used for shipping and billing.' },
    // Stand-in, client to confirm (the design's dashboard was never captured).
    addresses: {
      heading: 'Addresses',
      empty: 'No saved addresses yet. Save one to fill in checkout faster.',
      count: (n: number) => `${n} saved ${n === 1 ? 'address' : 'addresses'}.`,
      manage: { label: 'Manage addresses', href: '/account/addresses' },
    },
    signOut: 'Sign out',
  },

  // Edit profile (/account/profile). Field labels and buttons from the design's profile_forms; "stand-in" lines are
  // not in the design (the client to confirm). The design said "To change your number, WhatsApp us."; the brief (E30)
  // asks for profile updates, so the number changes here with the current password instead.
  profile: {
    seo: { title: 'Edit profile', description: 'Change the name, email and mobile number on your account.' },
    title: 'Edit profile',
    intro: 'Change the details on your account.', // stand-in, client to confirm
    back: { label: 'Back to account', href: '/account' },
    firstName: 'First name', // as at sign-up (DN-15)
    lastName: 'Last name',
    email: 'Email', // the design has "Email (optional)"; reset links go by email, so it stays required (as at sign-up)
    mobile: 'Mobile number',
    mobilePlaceholder: '077 123 4567',
    mobileHint: 'For order updates.',
    emailChangeHint: "A new email needs confirming: we'll send a link to it.", // stand-in, client to confirm
    currentPassword: 'Current password', // stand-in, client to confirm
    currentPasswordHint: 'Needed to change your email or mobile number.', // stand-in, client to confirm
    submit: 'Save profile',
    pending: 'Saving…',
    saved: 'Your profile is saved.', // stand-in, client to confirm
    password: {
      // stand-in, client to confirm (the whole block)
      heading: 'Change password',
      current: 'Current password',
      next: 'New password',
      nextHint: `At least ${PASSWORD_MIN} characters.`,
      submit: 'Change password',
      pending: 'Saving…',
      saved: 'Your password is changed.',
    },
  },

  // Saved addresses (/account/addresses). Field labels and buttons from the design's profile_forms; "stand-in" lines
  // are not in the design (the client to confirm).
  addresses: {
    seo: { title: 'Addresses', description: 'The delivery addresses saved on your account.' },
    title: 'Addresses',
    intro: 'Your default address is filled in at checkout. You can keep up to 10.', // stand-in, client to confirm
    back: { label: 'Back to account', href: '/account' },
    empty: 'No saved addresses yet.', // stand-in, client to confirm
    defaultBadge: 'Default', // stand-in, client to confirm
    // Each role has its own default (DN-15). Stand-ins, client to confirm.
    shippingBadge: 'Default shipping',
    billingBadge: 'Default billing',
    useForShipping: 'Use for shipping',
    useForBilling: 'Use for billing',
    edit: 'Edit', // stand-in, client to confirm
    remove: 'Delete', // stand-in, client to confirm
    removeConfirm: 'Delete this address?', // stand-in, client to confirm
    removeYes: 'Yes, delete', // stand-in, client to confirm
    makeDefault: 'Make default', // stand-in, client to confirm
    add: 'Add an address',
    editTitle: 'Edit address', // stand-in, client to confirm
    full: 'You have 10 saved addresses. Delete one to add another.', // stand-in, client to confirm
    label: 'Label',
    labelHint: 'For example Home or Office.',
    name: 'Full name', // from the checkout labels
    phone: 'Mobile number', // from the checkout labels
    phonePlaceholder: '077 123 4567',
    street: 'Street address',
    line2: 'Apartment, landmark (optional)',
    city: 'Town / city',
    district: 'District',
    districtPlaceholder: 'Choose…',
    makeDefaultField: 'Use as my default shipping and billing address', // stand-in, client to confirm
    submit: 'Save address',
    pending: 'Saving…',
    cancel: 'Cancel',
    saved: { added: 'Address saved.', updated: 'Address updated.', removed: 'Address deleted.', default: 'Default address changed.' }, // stand-in
    needBoth: 'Add a billing and a shipping address before you check out (one address can be both).', // stand-in
  },

  // Saved addresses at checkout (signed-in shoppers). "Saved addresses" and "New address" are the design's
  // checkout strings; the rest is a stand-in, client to confirm.
  checkout: {
    savedLabel: 'Use a saved address',
    savedAria: 'Saved addresses',
    newAddress: 'New address',
    use: 'Use this address',
    save: 'Save this address to my account',
    // Billing and shipping (DN-15). Stand-ins, client to confirm.
    billingHeading: 'Billing address',
    shippingHeading: 'Shipping address',
    sameAsBilling: 'Shipping address is the same as billing', // checked by default; still open with DC
    savedBilling: 'Use a saved billing address',
    savedShipping: 'Use a saved shipping address',
    savedToAccount: 'Addresses you add here are saved to your account.',
  },

  /** Inline field errors (the server checks every field; not in the design). */
  errors: {
    login: 'Please enter your email.',
    password: 'Please enter your password.',
    name: 'Please enter your name.',
    firstName: 'Please enter your first name.',
    lastName: 'Please enter your last name.',
    confirmPassword: 'The passwords do not match.',
    consent: 'Please tick the box to agree to the Terms and Conditions and the Privacy Policy.',
    mobile: 'Please enter a mobile number like 077 123 4567.',
    email: 'Please enter a valid email address.',
    newPassword: `Use at least ${PASSWORD_MIN} characters.`,
    // stand-in, client to confirm (below)
    currentPassword: 'Please enter your current password.',
    wrongPassword: 'That password is not right.',
    line1: 'Enter the street address.', // from the checkout errors
    city: 'Enter the town or city.', // from the checkout errors
    district: 'Choose a district.', // from the checkout errors
    label: 'Keep the label under 40 characters.',
  },
};
