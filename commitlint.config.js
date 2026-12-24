// <type>[(scope)][!]: SHOP-<issue>: <description> (ADR 0015)
const HEADER = /^[a-z]+(\([^()]+\))?!?: SHOP-[1-9]\d*: \S/;

export default {
  extends: ['@commitlint/config-conventional'],
  plugins: [
    {
      rules: {
        'ticket-number': ({ header }) => [
          HEADER.test(header ?? ''),
          "message must look like 'feat: SHOP-123: add login'",
        ],
      },
    },
  ],
  rules: {
    'ticket-number': [2, 'always'],
    // The subject always starts with "SHOP-", which confuses the case check.
    'subject-case': [0],
    // Long links are fine.
    'body-max-line-length': [0],
    'footer-max-line-length': [0],
  },
};
