#!/bin/sh
# Checks the branches being pushed (ADR 0020). Git sends one line per ref:
#   <local ref> <local sha> <remote ref> <remote sha>
status=0

while read -r _ local_sha remote_ref _; do
  branch=${remote_ref#refs/heads/}
  # Not a branch, for example a tag.
  [ "$branch" = "$remote_ref" ] && continue

  if [ "$branch" = main ]; then
    echo "Don't push to main. Open a pull request instead." >&2
    status=1
    continue
  fi

  # An all-zero sha means the branch is being deleted.
  case $local_sha in *[!0]*) ;; *) continue ;; esac

  if ! printf '%s\n' "$branch" | grep -Eq '^(feature|fix)/SHOP-[1-9][0-9]*$'; then
    echo "Branch '$branch' must be named feature/SHOP-<issue> or fix/SHOP-<issue>." >&2
    status=1
  fi
done

exit $status
