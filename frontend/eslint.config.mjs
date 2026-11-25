import next from 'eslint-config-next';

const config = [
  ...next,
  { ignores: ['.next.nosync/**', 'e2e/**', 'coverage/**'] },
  {
    // Images here are short-lived signed storage URLs (pet photos) or clinic-uploaded logos. Routing them through the
    // next/image optimizer would cache private photos server-side beyond their signature lifetime, so a plain <img>
    // (sized by its container) is intentional.
    rules: { '@next/next/no-img-element': 'off' },
  },
];
export default config;
