#!/usr/bin/env bash
# やりたいことの文から、使うプレイブックを1つ決める。
# 同じ入力からは必ず同じプレイブックを選ぶ。モデルの判断は使わない。
#
# 使い方:
#   route.sh "ログイン画面のバグを直したい"
#   echo "ログイン画面のバグを直したい" | route.sh
#   route.sh "@docs README を見直したい"   # 先頭の @名前 で直接指定する
#
# 出力（3行）:
#   playbook=<名前>
#   matched=<当たったキーワード。直接指定は @、当たりなしは none>
#   path=<プレイブックの絶対パス>
set -euo pipefail

skill_dir="$(cd "$(dirname "$0")/.." && pwd)"
routes="$skill_dir/routes.tsv"
playbooks="$skill_dir/playbooks"
fallback="plan-first"

if [ "$#" -gt 0 ]; then
	goal="$*"
else
	goal="$(cat)"
fi

# 英字だけを小文字にする。LC_ALL=C にすると日本語のバイト列はそのまま残る。
goal_lc="$(printf '%s' "$goal" | LC_ALL=C tr 'A-Z' 'a-z')"

emit() {
	local name="$1" matched="$2"
	local file="$playbooks/$name.md"
	if [ ! -f "$file" ]; then
		echo "route.sh: プレイブックがありません: $file" >&2
		exit 1
	fi
	printf 'playbook=%s\nmatched=%s\npath=%s\n' "$name" "$matched" "$file"
	exit 0
}

# 1. 先頭の「@名前」で直接指定されたら、それを使う。
trimmed="${goal_lc#"${goal_lc%%[![:space:]]*}"}"
case "$trimmed" in
	@*)
		name="${trimmed#@}"
		name="${name%%[[:space:]]*}"
		emit "$name" "@"
		;;
esac

# 2. ルーティング表を上から調べ、最初に当たった行を使う。
while IFS=$'\t' read -r name keywords || [ -n "$name" ]; do
	case "$name" in '' | '#'*) continue ;; esac
	IFS=',' read -r -a list <<<"$keywords"
	for kw in "${list[@]}"; do
		[ -z "$kw" ] && continue
		case "$goal_lc" in
			*"$kw"*) emit "$name" "$kw" ;;
		esac
	done
done <"$routes"

# 3. どれにも当たらなければ、計画から始めるプレイブックにする。
emit "$fallback" "none"
