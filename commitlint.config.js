// <type>[(scope)][!]: SHOP-<issue>: <description> (ADR 0015)
const HEADER = /^[a-z]+(\([^()]+\))?!?: SHOP-[1-9]\d*: \S/

// Set only when CI checks a pull request title.
const prAuthor = process.env.PR_AUTHOR

export default {
  extends: ['@commitlint/config-conventional'],
  // Git writes its own messages for merges and reverts, but a PR title is always ours.
  defaultIgnores: !prAuthor,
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
    // Renovate's pull requests have no ticket.
    'ticket-number': [prAuthor === 'renovate[bot]' ? 0 : 2, 'always'],
    // The subject always starts with "SHOP-", which confuses the case check.
    'subject-case': [0],
    // Long links are fine.
    'body-max-line-length': [0],
    'footer-max-line-length': [0],
  },
}
