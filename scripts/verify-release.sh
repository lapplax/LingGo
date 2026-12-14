#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
ref="${1:?请提供本地版本标签}"
git check-ref-format "refs/tags/$ref"
commit=$(git rev-parse --verify "refs/tags/$ref^{commit}")
stage=$(mktemp -d)
trap 'node -e "require(\"node:fs\").rmSync(process.argv[1],{recursive:true,force:true})" "$stage"' EXIT
git archive --format=tar "$commit" | tar -xf - -C "$stage"
cd "$stage"
test "$ref" = "v$(node -p "require('./package.deps.json').version")"
node scripts/check-consumer.mjs
echo "Verified $ref ($commit)"
