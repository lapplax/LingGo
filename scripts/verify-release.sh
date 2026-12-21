#!/usr/bin/env bash
set -euo pipefail
repo_root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$repo_root"
ref="${1:?请提供本地版本标签}"
git check-ref-format "refs/tags/$ref"
commit=$(git rev-parse --verify "refs/tags/$ref^{commit}")
stage=$(mktemp -d)
trap 'node -e "require(\"node:fs\").rmSync(process.argv[1],{recursive:true,force:true})" "$stage"' EXIT
git archive --format=tar "$commit" | tar -xf - -C "$stage"
(
  cd "$stage"
  for file in package.deps.json registry.json; do
    version=$(node -p "require('./$file').version")
    if [[ "$ref" != "v$version" ]]; then
      echo "$file 版本 v$version 与标签 $ref 不一致" >&2
      exit 1
    fi
  done
  node --test scripts/*.test.mjs
  node scripts/check-consumer.mjs
  LINGGO_HISTORY_REPO="$repo_root" node scripts/check-upgrade.mjs
)
echo "Verified $ref ($commit) [fresh install + addons + M0.6 legacy upgrade & rollback]"
