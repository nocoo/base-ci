import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluateLcovGate, parseLcov, runCli, splitList } from "./lcov_gate";

function withTemp(fn: (dir: string) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "lcov-gate-"));
	try {
		fn(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

describe("parseLcov", () => {
	test("aggregates line, function, and optional branch totals", () => {
		const raw = [
			"TN:",
			"SF:src/a.ts",
			"FNF:4",
			"FNH:4",
			"LF:10",
			"LH:10",
			"end_of_record",
			"TN:",
			"SF:src/b.ts",
			"FNF:6",
			"FNH:5",
			"LF:10",
			"LH:8",
			"end_of_record",
		].join("\n");
		const s = parseLcov(raw);
		expect(s.linesPct).toBe(90);
		expect(s.functionsPct).toBe(90);
		expect(s.hasBranch).toBe(false);
		expect(s.branchesPct).toBeNull();
	});
});

describe("evaluateLcovGate", () => {
	test("passes aggregate threshold even when one file is below 90%", () => {
		withTemp((dir) => {
			mkdirSync(join(dir, "src"), { recursive: true });
			writeFileSync(join(dir, "src/a.ts"), "export const a = 1;");
			writeFileSync(join(dir, "src/b.ts"), "export const b = 2;");
			writeFileSync(
				join(dir, "lcov.info"),
				[
					"SF:src/a.ts",
					"FNF:10",
					"FNH:10",
					"LF:10",
					"LH:10",
					"end_of_record",
					"SF:src/b.ts",
					"FNF:10",
					"FNH:8",
					"LF:10",
					"LH:8",
					"end_of_record",
				].join("\n"),
			);
			const res = evaluateLcovGate({
				lcovPath: "lcov.info",
				baseDir: dir,
				minLines: 90,
				minFunctions: 90,
				sourceGlobs: ["src/**/*.ts"],
			});
			expect(res.ok).toBe(true);
			expect(res.missingFiles).toEqual([]);
		});
	});

	test("fails when lcov is missing or empty", () => {
		withTemp((dir) => {
			expect(
				evaluateLcovGate({ lcovPath: "missing.info", baseDir: dir }).ok,
			).toBe(false);
			writeFileSync(join(dir, "empty.info"), "");
			expect(
				evaluateLcovGate({ lcovPath: "empty.info", baseDir: dir }).ok,
			).toBe(false);
		});
	});

	test("fails closed when minBranches is set and BRF/BRH are missing", () => {
		withTemp((dir) => {
			writeFileSync(
				join(dir, "lcov.info"),
				"SF:a.ts\nFNF:1\nFNH:1\nLF:1\nLH:1\nend_of_record\n",
			);
			const res = evaluateLcovGate({
				lcovPath: "lcov.info",
				baseDir: dir,
				minLines: 90,
				minFunctions: 90,
				minBranches: 85,
			});
			expect(res.ok).toBe(false);
			expect(res.errors[0]).toContain("BRF/BRH");
		});
	});

	test("detects unimported source files minus excludeGlobs", () => {
		withTemp((dir) => {
			mkdirSync(join(dir, "src"), { recursive: true });
			writeFileSync(join(dir, "src/a.ts"), "export const a = 1;");
			writeFileSync(join(dir, "src/orphan.ts"), "export const o = 2;");
			writeFileSync(join(dir, "src/types.ts"), "export type T = string;");
			writeFileSync(
				join(dir, "lcov.info"),
				"SF:src/a.ts\nFNF:1\nFNH:1\nLF:1\nLH:1\nend_of_record\n",
			);
			const res = evaluateLcovGate({
				lcovPath: "lcov.info",
				baseDir: dir,
				sourceGlobs: ["src/**/*.ts"],
				excludeGlobs: ["src/types.ts"],
			});
			expect(res.ok).toBe(false);
			expect(res.missingFiles).toEqual(["src/orphan.ts"]);
		});
	});

	test("enforces BRF/BRH branch thresholds when present", () => {
		withTemp((dir) => {
			writeFileSync(
				join(dir, "lcov.info"),
				"SF:a.ts\nFNF:2\nFNH:2\nLF:10\nLH:10\nBRF:10\nBRH:8\nend_of_record\n",
			);
			const fail = evaluateLcovGate({
				lcovPath: "lcov.info",
				baseDir: dir,
				minLines: 90,
				minFunctions: 90,
				minBranches: 85,
			});
			expect(fail.ok).toBe(false);
			expect(fail.errors[0]).toContain("branch coverage");
			const pass = evaluateLcovGate({
				lcovPath: "lcov.info",
				baseDir: dir,
				minLines: 90,
				minFunctions: 90,
				minBranches: 80,
			});
			expect(pass.ok).toBe(true);
		});
	});

	test("splitList trims comma and newline entries", () => {
		expect(splitList("src/**/*.ts, lib/*.ts\n\n  pkg/**/*.ts ")).toEqual([
			"src/**/*.ts",
			"lib/*.ts",
			"pkg/**/*.ts",
		]);
		expect(splitList(undefined)).toEqual([]);
	});

	test("runCli returns 0 on pass and 1 on fail and writes summary", () => {
		withTemp((dir) => {
			const lcov = join(dir, "lcov.info");
			const summary = join(dir, "summary.md");
			writeFileSync(
				lcov,
				"SF:a.ts\nFNF:1\nFNH:1\nLF:10\nLH:10\nend_of_record\n",
			);
			expect(
				runCli({
					IN_LCOV_PATH: lcov,
					IN_BASE_DIR: dir,
					IN_MIN_LINES: "90",
					IN_MIN_FUNCTIONS: "90",
					IN_MIN_BRANCHES: "",
					IN_SOURCE_GLOBS: "",
					GITHUB_STEP_SUMMARY: summary,
				}),
			).toBe(0);
			expect(
				runCli({
					IN_LCOV_PATH: lcov,
					IN_BASE_DIR: dir,
					IN_MIN_LINES: "90",
					IN_MIN_FUNCTIONS: "90",
					IN_MIN_BRANCHES: "85",
					IN_SOURCE_GLOBS: "",
					GITHUB_STEP_SUMMARY: "",
				}),
			).toBe(1);
		});
	});
});
