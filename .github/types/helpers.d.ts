interface Console {
  log(...data: unknown[]): void;
  error(...data: unknown[]): void;
}
declare const console: Console;

interface Process {
  readonly env: Record<string, string | undefined>;
  readonly argv: string[];
  exitCode?: number | string | null;
  exit(code?: number): never;
}
declare const process: Process;

interface ImportMeta {
  readonly main: boolean;
  readonly url: string;
}

declare namespace Bun {
  class Glob {
    constructor(pattern: string);
    scanSync(options?: {
      cwd?: string;
      onlyFiles?: boolean;
    }): IterableIterator<string>;
  }
}

declare module "node:fs" {
  export function appendFileSync(
    path: string,
    data: string,
    encoding?: string,
  ): void;
  export function existsSync(path: string): boolean;
  export function readFileSync(path: string, encoding: "utf8"): string;
  export function mkdtempSync(prefix: string): string;
  export function mkdirSync(
    path: string,
    options?: { recursive?: boolean },
  ): string | undefined;
  export function rmSync(
    path: string,
    options?: { recursive?: boolean; force?: boolean },
  ): void;
  export function writeFileSync(
    path: string,
    data: string,
    encoding?: string,
  ): void;
}

declare module "node:os" {
  export function tmpdir(): string;
}

declare module "node:path" {
  export const sep: string;
  export function join(...paths: string[]): string;
  export function relative(from: string, to: string): string;
  export function resolve(...paths: string[]): string;
}

declare module "bun:test" {
  interface Matchers<T> {
    toBe(expected: T): void;
    toBeNull(): void;
    toEqual(expected: unknown): void;
    toContain(expected: string): void;
  }
  export function describe(label: string, fn: () => void): void;
  export function test(label: string, fn: () => void): void;
  export function expect<T>(actual: T): Matchers<T>;
}
