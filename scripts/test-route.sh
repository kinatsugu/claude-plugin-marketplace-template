#!/usr/bin/env bash
# tests/route-cases.tsv のすべての入力で route.sh を動かし、期待どおりのプレイブックが選ばれるかを確かめる。
# 各ケースを2回動かし、2回の出力が同じであることも確かめる。
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
route="$root/plugins/flow/skills/router/scripts/route.sh"
cases="$root/tests/route-cases.tsv"
pass=0
fail=0

while IFS=$'\t' read -r input expected || [ -n "$input" ]; do
	case "$input" in '' | '#'*) continue ;; esac
	first="$(bash "$route" "$input")"
	second="$(printf '%s' "$input" | bash "$route")"
	got="$(printf '%s\n' "$first" | sed -n 's/^playbook=//p')"
	if [ "$got" = "$expected" ] && [ "$first" = "$second" ]; then
		pass=$((pass + 1))
	else
		fail=$((fail + 1))
		echo "NG: \"$input\" → $got（期待: $expected）"
	fi
done <"$cases"

echo "route: $pass 件成功、$fail 件失敗"
[ "$fail" -eq 0 ]
