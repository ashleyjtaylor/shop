// Pre-push hook: checks the branches being pushed (ADR 0020).
import { readFileSync } from "node:fs";

const BRANCH_NAME = /^(feature|fix)\/SHOP-[1-9]\d*$/;
const BRANCH_REF = "refs/heads/";

/**
 * Returns a message for each branch that can't be pushed.
 *
 * Git sends one line per ref: `<local ref> <local sha> <remote ref> <remote sha>`.
 */
export function checkPush(input: string): string[] {
  const errors: string[] = [];

  for (const line of input.split("\n")) {
    const [, localSha, remoteRef] = line.trim().split(" ");
    // Skips blank lines, and refs that aren't branches, such as tags.
    if (!localSha || !remoteRef?.startsWith(BRANCH_REF)) continue;

    const branch = remoteRef.slice(BRANCH_REF.length);
    // Git sends an all-zero sha when a branch is being deleted.
    const isDelete = /^0+$/.test(localSha);

    if (branch === "main") {
      errors.push("Don't push to main. Open a pull request instead.");
    } else if (!isDelete && !BRANCH_NAME.test(branch)) {
      errors.push(
        `Branch '${branch}' must be named feature/SHOP-<issue> or fix/SHOP-<issue>.`,
      );
    }
  }

  return errors;
}

if (import.meta.main) {
  const errors = checkPush(readFileSync(0, "utf8"));
  for (const error of errors) console.error(error);
  if (errors.length > 0) process.exitCode = 1;
}
