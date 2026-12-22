#!/usr/bin/env bash
# Suite produit complète en quatre parties parallèles, puis le total et les échecs.
cd "$(dirname "$0")/../.." || exit 1
[ -d /opt/node24/bin ] && export PATH="/opt/node24/bin:$PATH"
results=.local/logs/product
mkdir -p "$results"
for part in 0 1 2 3; do
  ls tests/product/*.test.mjs | awk -v part="$part" 'NR % 4 == part' | xargs node --test --test-reporter=tap > "$results/$part.tap" 2>&1 &
done
wait
grep -hE '^# (tests|pass|fail|cancelled|skipped)' "$results"/*.tap | awk '{total[$2] += $3} END {for (name in total) print name, total[name]}'
failures=$(grep -hE '^ *not ok|test\.mjs:[0-9]+:[0-9]+\)' "$results"/*.tap | cut -c1-200)
[ -z "$failures" ] || { echo "$failures"; exit 1; }
