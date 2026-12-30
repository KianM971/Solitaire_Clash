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

# The commit of the last deploy that worked, or nothing. Comparing with that one and not with the
# last push finds everything, also if a deploy failed or a run was skipped.
last_deployed() {
  local id sha worked
  while read -r id sha; do
    worked=$(gh api "repos/$GITHUB_REPOSITORY/deployments/$id/statuses" \
      --jq 'any(.[]; .state == "success")')
    if [[ $worked == true ]]; then
      echo "$sha"
      return
    fi
  done <<<"$1"
}

test=false
deploy=false
if [[ $GITHUB_EVENT_NAME == pull_request ]]; then
  # HEAD is the pull request merged into its base, which is the first parent.
  if changed_since HEAD^1 "${server[@]}" .github .node-version; then test=true; fi
else
  test=true
  deployments=$(gh api "repos/$GITHUB_REPOSITORY/deployments?environment=production&per_page=30" \
    --jq '.[] | "\(.id) \(.sha)"')
  sha=""
  if [[ -n $deployments ]]; then sha=$(last_deployed "$deployments"); fi
  echo "Last deploy: ${sha:-none}"
  if [[ -z $sha ]] || ! git cat-file -e "$sha^{commit}" ||
    changed_since "$sha" "${server[@]}" ':(exclude)*.md' ':(exclude)*.test.ts'; then
    deploy=true
  fi
fi
echo "test=$test deploy=$deploy"
printf 'test=%s\ndeploy=%s\n' "$test" "$deploy" >>"$GITHUB_OUTPUT"
