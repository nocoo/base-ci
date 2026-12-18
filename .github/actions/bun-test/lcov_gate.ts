import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";

export interface FileCoverage {
	file: string;
	lf: number;
	lh: number;
	fnf: number;
	fnh: number;
	brf: number;
	brh: number;
	hasBranch: boolean;
}

export interface LcovSummary {
	files: FileCoverage[];
	lf: number;
	lh: number;
	fnf: number;
	fnh: number;
	brf: number;
	brh: number;
	hasBranch: boolean;
	linesPct: number;
	functionsPct: number;
	branchesPct: number | null;
}

export interface GateOptions {
	lcovPath: string;
	baseDir?: string;
	minLines?: number;
	minFunctions?: number;
	minBranches?: number | null;
	sourceGlobs?: string[];
	excludeGlobs?: string[];
}

export interface GateResult {
	ok: boolean;
	summary: LcovSummary;
	missingFiles: string[];
	errors: string[];
	markdown: string;
}

function normPath(p: string): string {
	return p.split(sep).join("/").replace(/^\.\//, "");
}

export function parseLcov(text: string): LcovSummary {
	const files: FileCoverage[] = [];
	let cur: FileCoverage | null = null;
	for (const rawLine of text.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (line.startsWith("SF:")) {
			cur = {
				file: normPath(line.slice(3)),
				lf: 0,
				lh: 0,
				fnf: 0,
				fnh: 0,
				brf: 0,
				brh: 0,
				hasBranch: false,
			};
		} else if (cur && line.startsWith("LF:")) {
			cur.lf = Number(line.slice(3)) || 0;
		} else if (cur && line.startsWith("LH:")) {
			cur.lh = Number(line.slice(3)) || 0;
		} else if (cur && line.startsWith("FNF:")) {
			cur.fnf = Number(line.slice(4)) || 0;
		} else if (cur && line.startsWith("FNH:")) {
			cur.fnh = Number(line.slice(4)) || 0;
		} else if (cur && line.startsWith("BRF:")) {
			cur.brf = Number(line.slice(4)) || 0;
			cur.hasBranch = true;
		} else if (cur && line.startsWith("BRH:")) {
			cur.brh = Number(line.slice(4)) || 0;
			cur.hasBranch = true;
		} else if (line === "end_of_record" && cur) {
			files.push(cur);
			cur = null;
		}
	}
	const totals = files.reduce(
		(acc, f) => {
			acc.lf += f.lf;
			acc.lh += f.lh;
			acc.fnf += f.fnf;
			acc.fnh += f.fnh;
			acc.brf += f.brf;
			acc.brh += f.brh;
			acc.hasBranch = acc.hasBranch || f.hasBranch;
			return acc;
		},
		{ lf: 0, lh: 0, fnf: 0, fnh: 0, brf: 0, brh: 0, hasBranch: false },
	);
	const pct = (hit: number, found: number) =>
		found === 0 ? 0 : (hit / found) * 100;
	return {
		files,
		...totals,
		linesPct: pct(totals.lh, totals.lf),
		functionsPct: pct(totals.fnh, totals.fnf),
		branchesPct: totals.hasBranch ? pct(totals.brh, totals.brf) : null,
	};
}

function expandGlobs(baseDir: string, patterns: string[]): Set<string> {
	const result = new Set<string>();
	for (const pattern of patterns) {
		const glob = new Bun.Glob(pattern);
		for (const match of glob.scanSync({ cwd: baseDir, onlyFiles: true })) {
			result.add(normPath(match));
		}
	}
	return result;
}

export function splitList(raw: string | undefined): string[] {
	return (raw ?? "")
		.split(/[\n,]+/)
		.map((s) => s.trim())
		.filter(Boolean);
}

export function evaluateLcovGate(options: GateOptions): GateResult {
	const baseDir = resolve(options.baseDir ?? ".");
	const lcovFile = resolve(baseDir, options.lcovPath);
	const minLines = options.minLines ?? 90;
	const minFunctions = options.minFunctions ?? 90;
	const minBranches = options.minBranches ?? null;
	const errors: string[] = [];

	if (!existsSync(lcovFile)) {
		return {
			ok: false,
			summary: parseLcov(""),
			missingFiles: [],
			errors: [`Missing lcov report: ${options.lcovPath}`],
			markdown: `### L1 Coverage Gate (FAILED)\n\nMissing lcov report: \`${options.lcovPath}\`\n`,
		};
	}

	const summary = parseLcov(readFileSync(lcovFile, "utf8"));
	if (summary.files.length === 0) {
		errors.push("LCOV report contains zero file records");
	}
	if (minLines > 0 && (summary.lf === 0 || summary.linesPct < minLines)) {
		errors.push(
			`Aggregate line coverage ${summary.linesPct.toFixed(2)}% (${summary.lh}/${summary.lf}) is below ${minLines}%`,
		);
	}
	if (
		minFunctions > 0 &&
		(summary.fnf === 0 || summary.functionsPct < minFunctions)
	) {
		errors.push(
			`Aggregate function coverage ${summary.functionsPct.toFixed(2)}% (${summary.fnh}/${summary.fnf}) is below ${minFunctions}%`,
		);
	}
	if (minBranches !== null && minBranches > 0) {
		if (!summary.hasBranch || summary.brf === 0) {
			errors.push(
				`Branch threshold ${minBranches}% requested, but lcov report has no BRF/BRH branch records`,
			);
		} else if (
			summary.branchesPct !== null &&
			summary.branchesPct < minBranches
		) {
			errors.push(
				`Aggregate branch coverage ${summary.branchesPct.toFixed(2)}% (${summary.brh}/${summary.brf}) is below ${minBranches}%`,
			);
		}
	}

	const missingFiles: string[] = [];
	const sourceGlobs = options.sourceGlobs ?? [];
	if (sourceGlobs.length > 0) {
		const cwd = resolve(".");
		const covered = new Set(
			summary.files.map((f) => {
				const fromBase = resolve(baseDir, f.file);
				const fromCwd = resolve(cwd, f.file);
				const abs = existsSync(fromBase)
					? fromBase
					: existsSync(fromCwd)
						? fromCwd
						: fromBase;
				const rel = normPath(relative(baseDir, abs));
				return !rel.startsWith("..") ? rel : f.file;
			}),
		);
		const included = expandGlobs(baseDir, sourceGlobs);
		const excluded =
			(options.excludeGlobs ?? []).length > 0
				? expandGlobs(baseDir, options.excludeGlobs ?? [])
				: new Set<string>();
		for (const file of [...included].sort()) {
			if (!excluded.has(file) && !covered.has(file)) {
				missingFiles.push(file);
			}
		}
		if (missingFiles.length > 0) {
			errors.push(
				`Unimported source files missing from coverage (${missingFiles.length}): ${missingFiles.slice(0, 10).join(", ")}`,
			);
		}
	}

	const branchCell =
		summary.branchesPct === null
			? "N/A (no BRF/BRH)"
			: `${summary.branchesPct.toFixed(2)}% (${summary.brh}/${summary.brf})`;
	const rows = [
		"### L1 Coverage Gate (Bun LCOV)",
		"",
		"| Metric | Actual | Threshold | Status |",
		"| --- | --- | --- | --- |",
		`| Lines | ${summary.linesPct.toFixed(2)}% (${summary.lh}/${summary.lf}) | >= ${minLines}% | ${summary.lf > 0 && summary.linesPct >= minLines ? "PASS" : "FAIL"} |`,
		`| Functions | ${summary.functionsPct.toFixed(2)}% (${summary.fnh}/${summary.fnf}) | >= ${minFunctions}% | ${summary.fnf > 0 && summary.functionsPct >= minFunctions ? "PASS" : "FAIL"} |`,
		`| Branches | ${branchCell} | ${minBranches === null ? "—" : `>= ${minBranches}%`} | ${minBranches === null || (summary.branchesPct !== null && summary.branchesPct >= minBranches) ? "PASS" : "FAIL"} |`,
		`| Unimported files | ${missingFiles.length} | 0 | ${missingFiles.length === 0 ? "PASS" : "FAIL"} |`,
		"",
	];
	if (missingFiles.length > 0) {
		rows.push(
			`Missing files: ${missingFiles.map((f) => `\`${f}\``).join(", ")}`,
			"",
		);
	}

	return {
		ok: errors.length === 0,
		summary,
		missingFiles,
		errors,
		markdown: rows.join("\n"),
	};
}

export function runCli(
	env: Record<string, string | undefined> = process.env,
): number {
	const rawBranch = (env.IN_MIN_BRANCHES ?? "").trim();
	const result = evaluateLcovGate({
		lcovPath: (env.IN_LCOV_PATH ?? "coverage/lcov.info").trim(),
		baseDir: (env.IN_BASE_DIR ?? ".").trim() || ".",
		minLines: Number(env.IN_MIN_LINES ?? "90"),
		minFunctions: Number(env.IN_MIN_FUNCTIONS ?? "90"),
		minBranches: rawBranch ? Number(rawBranch) : null,
		sourceGlobs: splitList(env.IN_SOURCE_GLOBS),
		excludeGlobs: splitList(env.IN_EXCLUDE_GLOBS),
	});
	console.log(result.markdown);
	const summaryFile = (env.GITHUB_STEP_SUMMARY ?? "").trim();
	if (summaryFile) {
		appendFileSync(summaryFile, result.markdown, "utf8");
	}
	if (!result.ok) {
		for (const err of result.errors) {
			console.error(`::error::${err}`);
		}
		return 1;
	}
	return 0;
}

if (import.meta.main) {
	process.exit(runCli());
}
