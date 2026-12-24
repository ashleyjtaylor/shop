import { describe, expect, it } from 'vitest';
import { checkPush } from './check-branch.ts';

const SHA = '1'.repeat(40);
const NO_SHA = '0'.repeat(40);

const push = (ref: string) => `refs/heads/local ${SHA} ${ref} ${NO_SHA}\n`;
const remove = (ref: string) => `(delete) ${NO_SHA} ${ref} ${SHA}\n`;

describe('checkPush', () => {
  it.each(['feature/SHOP-17', 'fix/SHOP-2'])('should allow %s', (branch) => {
    expect(checkPush(push(`refs/heads/${branch}`))).toEqual([]);
  });

  it.each([
    'my-branch',
    '17-git-hooks',
    'feature/SHOP-',
    'feature/SHOP-0',
    'feature/SHOP-17-git-hooks',
    'feature/shop-17',
    'chore/SHOP-17',
  ])('should reject %s', (branch) => {
    expect(checkPush(push(`refs/heads/${branch}`))).toEqual([
      `Branch '${branch}' must be named feature/SHOP-<issue> or fix/SHOP-<issue>.`,
    ]);
  });

  it('should reject pushing to main or deleting it', () => {
    const error = "Don't push to main. Open a pull request instead.";
    expect(checkPush(push('refs/heads/main'))).toEqual([error]);
    expect(checkPush(remove('refs/heads/main'))).toEqual([error]);
  });

  it('should allow deleting a branch with any name', () => {
    expect(checkPush(remove('refs/heads/my-branch'))).toEqual([]);
  });

  it('should ignore tags', () => {
    expect(checkPush(push('refs/tags/v1'))).toEqual([]);
  });

  it('should check every branch in the push', () => {
    const input =
      push('refs/heads/feature/SHOP-1') +
      push('refs/heads/main') +
      push('refs/heads/my-branch');
    expect(checkPush(input)).toHaveLength(2);
  });

  it('should allow a push with nothing to update', () => {
    expect(checkPush('')).toEqual([]);
  });
});
