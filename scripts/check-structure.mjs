#!/usr/bin/env node
// 雛形の決まりごとを機械で確かめる。依存パッケージはない。
// `claude plugin validate` が見ない、このリポジトリ独自の決まりを見る。
//
// 使い方: node scripts/check-structure.mjs

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

// 常に会話に入る説明文の合計文字数の上限。
// disable-model-invocation: true のスキルは数えない（説明文が会話に入らないため）。
const ALWAYS_LOADED_BUDGET = 400;
// ルーターの SKILL.md の行数の上限。目次は短く保つ。
const ROUTER_MAX_LINES = 60;
const PLAYBOOK_SECTIONS = ["## 手順", "## 完了の条件", "## 返答"];
const FALLBACK_PLAYBOOK = "plan-first";

const errors = [];
const fail = (msg) => errors.push(msg);
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

function frontmatter(path) {
	const text = readFileSync(path, "utf8");
	const m = text.match(/^---\n([\s\S]*?)\n---\n/);
	if (!m) return null;
	const fields = {};
	for (const line of m[1].split("\n")) {
		const kv = line.match(/^([\w-]+):\s*(.*)$/);
		if (kv) fields[kv[1]] = kv[2].replace(/^"(.*)"$/, "$1");
	}
	return fields;
}

const listDirs = (p) =>
	existsSync(p)
		? readdirSync(p, { withFileTypes: true })
				.filter((d) => d.isDirectory())
				.map((d) => d.name)
		: [];

const marketplace = readJson(join(root, ".claude-plugin/marketplace.json"));

for (const entry of marketplace.plugins) {
	const pluginDir = join(root, entry.source);
	const manifest = readJson(join(pluginDir, ".claude-plugin/plugin.json"));
	const where = `plugins/${entry.name}`;

	// 1. マーケットプレイスの名前と plugin.json の名前が同じ。
	if (manifest.name !== entry.name) {
		fail(`${where}: marketplace の name "${entry.name}" と plugin.json の name "${manifest.name}" が違う`);
	}

	let alwaysLoaded = 0;
	const skillsDir = join(pluginDir, "skills");
	const skills = listDirs(skillsDir);

	// 2. 各スキルに SKILL.md があり、name がフォルダ名と同じで、description がある。
	for (const skill of skills) {
		const file = join(skillsDir, skill, "SKILL.md");
		if (!existsSync(file)) {
			fail(`${where}/skills/${skill}: SKILL.md がない`);
			continue;
		}
		const fm = frontmatter(file);
		if (!fm) {
			fail(`${where}/skills/${skill}/SKILL.md: frontmatter がない`);
			continue;
		}
		if (fm.name !== skill) fail(`${where}/skills/${skill}: name "${fm.name}" がフォルダ名と違う`);
		if (!fm.description) fail(`${where}/skills/${skill}: description が空`);
		if (fm["disable-model-invocation"] !== "true") alwaysLoaded += (fm.description ?? "").length;

		// 3. 原則のスキルは、説明文を会話に入れない。
		if (skill.startsWith("principle-") && fm["disable-model-invocation"] !== "true") {
			fail(`${where}/skills/${skill}: 原則には disable-model-invocation: true を付ける`);
		}
	}

	// サブエージェントの説明文は常に会話に入る。
	for (const file of existsSync(join(pluginDir, "agents")) ? readdirSync(join(pluginDir, "agents")) : []) {
		const fm = frontmatter(join(pluginDir, "agents", file));
		alwaysLoaded += (fm?.description ?? "").length;
	}

	// 4. 常に会話に入る説明文が上限を超えない。
	console.log(`${where}: 常に会話に入る説明文 ${alwaysLoaded} 文字（上限 ${ALWAYS_LOADED_BUDGET}）`);
	if (alwaysLoaded > ALWAYS_LOADED_BUDGET) {
		fail(`${where}: 常に会話に入る説明文が ${alwaysLoaded} 文字で、上限 ${ALWAYS_LOADED_BUDGET} を超えた`);
	}

	// ここから先はルーターを持つプラグインだけを見る。
	const routerDir = join(skillsDir, "router");
	if (!existsSync(routerDir)) continue;

	// 5. ルーターの SKILL.md が短い。
	const routerLines = readFileSync(join(routerDir, "SKILL.md"), "utf8").split("\n").length;
	if (routerLines > ROUTER_MAX_LINES) {
		fail(`${where}/skills/router/SKILL.md: ${routerLines} 行で、上限 ${ROUTER_MAX_LINES} 行を超えた`);
	}

	// 6. ルーティング表とプレイブックのファイルが一対一で対応する。
	const playbookDir = join(routerDir, "playbooks");
	const playbookFiles = readdirSync(playbookDir)
		.filter((f) => f.endsWith(".md"))
		.map((f) => f.replace(/\.md$/, ""));
	const routed = readFileSync(join(routerDir, "routes.tsv"), "utf8")
		.split("\n")
		.filter((l) => l && !l.startsWith("#"))
		.map((l) => l.split("\t")[0]);

	for (const name of routed) {
		if (!playbookFiles.includes(name)) fail(`${where}: routes.tsv の "${name}" に対応する playbooks/${name}.md がない`);
	}
	for (const name of playbookFiles) {
		if (name !== FALLBACK_PLAYBOOK && !routed.includes(name)) {
			fail(`${where}: playbooks/${name}.md が routes.tsv にない（@${name} でしか選べない）`);
		}
	}
	if (!playbookFiles.includes(FALLBACK_PLAYBOOK)) fail(`${where}: playbooks/${FALLBACK_PLAYBOOK}.md がない`);

	// 7. プレイブックに決まった見出しがあり、名前を挙げた原則が存在する。
	const usedPrinciples = new Set();
	for (const name of playbookFiles) {
		const text = readFileSync(join(playbookDir, `${name}.md`), "utf8");
		for (const section of PLAYBOOK_SECTIONS) {
			if (!text.includes(`\n${section}\n`)) fail(`${where}: playbooks/${name}.md に「${section}」がない`);
		}
		for (const m of text.matchAll(/原則: ([a-z0-9-]+)/g)) {
			usedPrinciples.add(m[1]);
			if (!skills.includes(`principle-${m[1]}`)) {
				fail(`${where}: playbooks/${name}.md が挙げた原則 principle-${m[1]} がない`);
			}
		}
	}

	// 8. どのプレイブックからも使われない原則を置かない。
	for (const skill of skills.filter((s) => s.startsWith("principle-"))) {
		if (!usedPrinciples.has(skill.replace(/^principle-/, ""))) {
			fail(`${where}/skills/${skill}: どのプレイブックからも使われていない`);
		}
	}
}

if (errors.length > 0) {
	for (const e of errors) console.error(`NG: ${e}`);
	process.exit(1);
}
console.log("OK: 構成の決まりをすべて満たしている");
