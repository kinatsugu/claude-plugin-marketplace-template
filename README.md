# kinatsugu-plugins

Claude Code のプラグインマーケットプレイスの雛形です。ルーター、プレイブック、原則、サブエージェントの4つの部品に分けています。中身はサンプルです。

この雛形がねらうことは2つです。

- コンテキストを節約します。会話に常に入る文字を減らし、手順書は必要になったときに1つだけ読み込みます。
- 振る舞いを決定論的にします。同じ依頼からはいつも同じ手順書が選ばれます。選ぶのはモデルではなくスクリプトです。

## 試す

Claude Code が入っているターミナルで、次のコマンドを順に実行します。

```bash
claude plugin marketplace add kinatsugu/claude-plugin-marketplace-template
claude plugin install flow@kinatsugu-plugins
```

Claude Code のセッションで、やりたいことを1行で渡します。

```text
/flow:router ログイン画面のバグを直したい
```

Claude は最初に `playbook=bug-fix（matched=バグ）` と答え、バグ修正の手順書のとおりに作業を進めます。

## 構成

```text
.
├── .claude-plugin/marketplace.json   マーケットプレイスの目録
├── plugins/flow/                     サンプルのプラグイン
│   ├── .claude-plugin/plugin.json
│   ├── skills/
│   │   ├── router/                   ルーター（入り口）
│   │   │   ├── SKILL.md              目次。手順書の選び方だけを書く
│   │   │   ├── routes.tsv            ルーティング表（キーワード → 手順書）
│   │   │   ├── scripts/route.sh      ルーティング表を引くスクリプト
│   │   │   ├── playbooks/*.md        プレイブック（作業の種類ごとの手順書）
│   │   │   └── worker.md             サブエージェントが守る決まり
│   │   └── principle-*/SKILL.md      原則（手順の中で名前が出たら読む）
│   └── agents/worker.md              サブエージェントの定義
├── scripts/
│   ├── check-structure.mjs           雛形の決まりを確かめる
│   └── test-route.sh                 ルーティングのテスト
└── tests/route-cases.tsv             ルーティングのテストケース
```

4つの部品の役割は次のとおりです。

| 部品 | 役割 | 会話に入るとき |
| --- | --- | --- |
| ルーター | 依頼を受け取り、スクリプトでプレイブックを1つ選ぶ | `/flow:router` を呼んだとき |
| プレイブック | 作業の種類ごとの手順と、完了の条件 | ルーターが選んだ1つだけ |
| 原則 | 判断の基準（小さく変える、動くことを示す など） | 手順に `原則: <名前>` が出たとき |
| サブエージェント | 大きな調査を別の会話で行い、要約だけを返す | 手順で任せたとき |

## 1つの依頼の流れ

```mermaid
sequenceDiagram
	participant U as ユーザー
	participant C as Claude
	participant S as route.sh
	participant P as プレイブック
	U->>C: /flow:router ログイン画面のバグを直したい
	C->>S: 依頼の文を渡す
	S-->>C: playbook=bug-fix, path=.../bug-fix.md
	C->>P: bug-fix.md だけを読む
	C->>C: 手順を TodoWrite に写し、上から進める
	C-->>U: playbook=bug-fix と、手順書の「返答」の形の報告
```

## コンテキストを節約するしくみ

- ルーターと原則の説明文は会話に入れません。ルーターと原則には `disable-model-invocation: true` を付けています。この設定のスキルは、説明文が会話に入りません。本文が入るのは呼ばれたときだけです。
- 目次と中身を分けています。ルーターの `SKILL.md` には選び方だけを書き、手順はプレイブックのファイルに分けています。読むのは選ばれた1つだけです。
- ルーティング表は会話に入れず、スクリプトが読みます。Claude が受け取るのは、選ばれた手順書の名前とパスの3行だけです。
- 大きな調査は会話の外に出します。ファイルをたくさん読む作業はサブエージェントに任せ、結論と根拠の場所だけを受け取ります。

`claude plugin details flow` で見積もると、このプラグインが毎回の会話に足す量は約95トークンです。ルーターの本文（約220トークン）は呼んだときだけ入ります。

## 振る舞いを決定論的にするしくみ

- 手順書を選ぶのはスクリプトです。`route.sh` はルーティング表を上の行から調べ、最初に当たった行の手順書を選びます。どの行にも当たらなければ `plan-first` を選びます。同じ入力からはいつも同じ結果になります。
- 依頼の先頭に `@docs` のように書くと、その手順書を選びます。
- Claude は手順書の手順を TodoWrite にそのまま写し、足さずに上から進めます。飛ばすときは理由を返答に書きます。
- 完了はコマンドで判定します。各手順書の「完了の条件」は成功か失敗かが分かるコマンドかテストで書いています。
- 雛形の決まりは CI で機械的に確かめます。動かすのは次の3つです。

| コマンド | 確かめること |
| --- | --- |
| `claude plugin validate .` | マーケットプレイスとプラグインの形式 |
| `node scripts/check-structure.mjs` | ルーティング表と手順書が一対一で対応すること、手順書に決まった見出しがあること、原則が実在すること、常に会話に入る説明文が400文字以内であること など |
| `bash scripts/test-route.sh` | テストケースの入力で期待どおりの手順書が選ばれ、2回動かしても同じ結果になること |

決定論的なのは「どの手順書を選ぶか」と「どの手順で進めるか」までです。各手順の中でモデルが書くコードや文章は、毎回同じにはなりません。

## 自分用に変える

手順書を1つ足す手順は次のとおりです。

1. `plugins/flow/skills/router/playbooks/<名前>.md` を作り、`## 手順`、`## 完了の条件`、`## 返答` の3つの見出しを書く。
2. `routes.tsv` に `<名前><TAB><キーワード>,<キーワード>` の行を足す。上の行が優先されるので、置く位置に気をつける。
3. `tests/route-cases.tsv` に、その手順書が選ばれるはずの入力を足す。
4. `bash scripts/test-route.sh` と `node scripts/check-structure.mjs` を動かし、両方が成功することを確かめる。

マーケットプレイスにプラグインを足すときは、`plugins/` にフォルダを作り、`.claude-plugin/marketplace.json` の `plugins` に1行足します。

## 制限

- キーワードは部分一致で調べます。たとえば `fix` は `prefix` にも当たります。誤って当たるときは、キーワードを長くするか `@名前` で指定してください。
- この環境では Claude にログインできないため、実際のセッションでの動作は確かめていません。確かめたのは、`claude plugin validate`、`claude plugin install`、`claude plugin details` と、上の2つのスクリプトです。

## ライセンス

MIT
