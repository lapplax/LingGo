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
  test "$ref" = "v$(node -p "require('./package.deps.json').version")"
  node scripts/check-consumer.mjs
)
node scripts/check-upgrade.mjs
echo "Verified $ref ($commit) [fresh install + addons + M0.6 legacy upgrade & rollback]"
