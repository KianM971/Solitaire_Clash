#!/usr/bin/env bash
# Decides what CI has to do for the server. Writes two answers to $GITHUB_OUTPUT:
#   test    whether its image and database have to be tested
#   deploy  whether main has something for the server that is not online yet
#
# A deploy ends the running matches, so a change to the app must not cause one.
set -euo pipefail

# What goes into the image, and how it is run.
server=(apps/server packages package.json pnpm-lock.yaml pnpm-workspace.yaml .dockerignore)

changed_since() {
  ! git diff --quiet --no-renames "$1" HEAD -- "${@:2}"
}

test=false
deploy=false
if [[ $GITHUB_EVENT_NAME == pull_request ]]; then
  # HEAD is the pull request merged into its base, which is the first parent.
  if changed_since HEAD^1 "${server[@]}" .github .node-version; then test=true; fi
else
  test=true
  # Comparing with the last deploy and not with the last push finds everything, also if a run was
  # skipped. If that deploy failed, nobody knows what is online, so there must be a new one, even if
  # the code is the same as before.
  newest=$(gh api "repos/$GITHUB_REPOSITORY/deployments?environment=production&per_page=1" \
    --jq '.[] | "\(.id) \(.sha)"')
  sha=""
  if [[ -n $newest ]]; then
    worked=$(gh api "repos/$GITHUB_REPOSITORY/deployments/${newest% *}/statuses" \
      --jq 'any(.[]; .state == "success")')
    if [[ $worked == true ]]; then sha=${newest#* }; fi
  fi
  echo "Online: ${sha:-unknown}"
  if [[ -z $sha ]] || ! git cat-file -e "$sha^{commit}" ||
    changed_since "$sha" "${server[@]}" ':(exclude)*.md' ':(exclude)*.test.ts'; then
    deploy=true
  fi
fi
echo "test=$test deploy=$deploy"
printf 'test=%s\ndeploy=%s\n' "$test" "$deploy" >>"$GITHUB_OUTPUT"
