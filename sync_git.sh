#!/usr/bin/env bash
set -euo pipefail

# Fast-forward all local branches to their tracking remotes.
# Usage: ./sync_git.sh [remote]

REMOTE=${1:-origin}

info() { printf '==> %s\n' "$*"; }
warn() { printf '!!  %s\n' "$*" >&2; }

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  warn "Not inside a git repository."
  exit 1
fi

if ! git show-ref --verify --quiet "refs/remotes/${REMOTE}/HEAD" && ! git remote get-url "$REMOTE" >/dev/null 2>&1; then
  warn "Remote '$REMOTE' does not exist."
  exit 1
fi

if [[ -n $(git status --porcelain) ]]; then
  warn "Working tree is dirty; please commit or stash changes first."
  exit 1
fi

current_branch=$(git symbolic-ref --quiet --short HEAD || true)

info "Fetching from $REMOTE (prune + tags)" 
git fetch "$REMOTE" --prune --tags

updated=0
skipped=0
conflicted=0

while IFS= read -r line; do
  branch=${line%% *}
  upstream=${line#* }

  if [[ -z $upstream || $upstream == "(null)" ]]; then
    ((skipped++))
    continue
  fi

  # Only consider branches tracking the chosen remote.
  case "$upstream" in
    ${REMOTE}/*) ;;
    *) ((skipped++)); continue ;;
  esac

  local_sha=$(git rev-parse "$branch")
  upstream_sha=$(git rev-parse "$upstream")
  base_sha=$(git merge-base "$branch" "$upstream")

  if [[ $local_sha == $upstream_sha ]]; then
    info "${branch} already up to date with ${upstream}."
    continue
  fi

  if [[ $base_sha == $local_sha ]]; then
    if [[ $branch == "$current_branch" ]]; then
      info "Fast-forwarding checked-out branch ${branch} -> ${upstream}."
      git merge --ff-only "$upstream"
    else
      info "Fast-forwarding ${branch} -> ${upstream}."
      git update-ref "refs/heads/${branch}" "$upstream_sha"
    fi
    ((updated++))
  else
    warn "${branch} has diverged from ${upstream}; manual resolution needed."
    ((conflicted++))
  fi

done < <(git for-each-ref --format='%(refname:short) %(upstream:short)' refs/heads/)

info "Pruning gone branches on $REMOTE."
git remote prune "$REMOTE" || true

info "Done. Updated: ${updated}, skipped: ${skipped}, diverged: ${conflicted}."
