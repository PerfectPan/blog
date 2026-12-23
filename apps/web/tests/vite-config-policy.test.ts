import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';

const REPO_ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));

const ALLOWED_SHADCN_RULES = new Set([
  'shadcn/no-arbitrary-values',
  'shadcn/no-raw-colors',
  'shadcn/no-unknown-classes',
  'shadcn/require-static-classes'
]);

const DOCUMENTED_FMT_IGNORES = [
  '**/routeTree.gen.ts',
  '**/*.md',
  '**/*.html',
  '**/*.yml',
  '**/*.yaml',
  'docs/reports/**'
];

const DOCUMENTED_UI_OVERRIDE = {
  // shadcn-generated UI primitives export a family of related components from one file by design.
  files: ['**/src/components/ui/**/*.tsx'],
  plugins: ['react'],
  rules: { 'react/no-multi-comp': 'off' }
};

const DOCUMENTED_LINT_IGNORES = [
  '**/dist/**',
  '**/.wrangler/**',
  '**/routeTree.gen.ts',
  '**/worker-configuration.d.ts',
  'test-results/**',
  'public/**'
];

const EXPECTED_LINT_KEYS = [
  'categories',
  'ignorePatterns',
  'jsPlugins',
  'options',
  'overrides',
  'plugins',
  'rules',
  'settings'
];

const WORKSPACE_VITE_CONFIG = /^vite\.config\.(?:ts|mts|cts|js|mjs|cjs)$/;
const STANDALONE_TOOL_CONFIG =
  /^(?:\.oxlintrc(?:\.jsonc?)?|oxlint\.config\.[cm]?[jt]s|\.oxfmtrc(?:\.jsonc?)?|oxfmt\.config\.[cm]?[jt]s)$/;
const COMMENT_OR_STRING = /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
const FORBIDDEN_LOCAL_BLOCK =
  /(?:^|[,{;]\s*)(?:['"]?(?:lint|fmt)['"]?\s*:|(?:lint|fmt)\b\s*[,}]|\[\s*['"](?:lint|fmt)['"]\s*\]\s*[:=])|\.\s*(?:lint|fmt)\s*=/m;

function stripComments(source: string): string {
  return source.replace(COMMENT_OR_STRING, (token) => (token.startsWith('/') ? '' : token));
}

function listWorkspaceDirs(): string[] {
  const dirs = [REPO_ROOT];
  for (const parent of ['apps', 'packages']) {
    const dir = join(REPO_ROOT, parent);
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      continue;
    }
    for (const entry of entries) {
      dirs.push(join(dir, entry));
    }
  }
  return dirs.sort();
}

function findWorkspaceViteConfigs(): string[] {
  const found: string[] = [];
  for (const dir of listWorkspaceDirs()) {
    if (dir === REPO_ROOT) {
      continue;
    }
    let files: string[];
    try {
      files = readdirSync(dir);
    } catch {
      continue;
    }
    for (const file of files) {
      if (WORKSPACE_VITE_CONFIG.test(file)) {
        found.push(join(dir, file));
      }
    }
  }
  return found.sort();
}

function isErrorRule(config: unknown): boolean {
  return config === 'error' || (Array.isArray(config) && config[0] === 'error');
}

describe('vite.config.ts lint/fmt policy', () => {
  it('keeps the shared lint and fmt baseline unmodified in root vite.config.ts', async () => {
    const { defineLint, fmt: sharedFmt } = await import('@perfectpan/lint-config/vite-plus');
    // Snapshot before importing root vite.config.ts so in-place mutation cannot hide drift.
    const expectedFmt = structuredClone(sharedFmt) as Record<string, unknown>;
    const expectedLint = structuredClone(defineLint()) as {
      categories: Record<string, unknown>;
      plugins: string[];
      options: Record<string, unknown>;
      jsPlugins: unknown[];
      rules: Record<string, unknown>;
      overrides: unknown[];
    };

    const { default: rootConfig } = (await import('../../../vite.config.ts')) as {
      default: {
        fmt?: Record<string, unknown>;
        lint?: Record<string, unknown> & {
          categories?: Record<string, unknown>;
          plugins?: string[];
          options?: Record<string, unknown>;
          jsPlugins?: unknown[];
          rules?: Record<string, unknown>;
          overrides?: unknown[];
          ignorePatterns?: string[];
        };
      };
    };

    expect(rootConfig.fmt).toEqual({
      ...expectedFmt,
      singleQuote: true,
      jsxSingleQuote: true,
      ignorePatterns: DOCUMENTED_FMT_IGNORES
    });

    const lint = rootConfig.lint;
    expect(lint).toBeDefined();
    expect(Object.keys(lint ?? {}).sort()).toEqual(EXPECTED_LINT_KEYS);
    expect(lint?.categories).toEqual(expectedLint.categories);
    expect(lint?.plugins).toEqual(expectedLint.plugins);
    expect(lint?.options).toEqual(expectedLint.options);

    const jsPlugins = lint?.jsPlugins ?? [];
    expect(jsPlugins.slice(0, expectedLint.jsPlugins.length)).toEqual(expectedLint.jsPlugins);
    expect(jsPlugins.slice(expectedLint.jsPlugins.length)).toEqual(['@shadcn/lint']);

    const rules = lint?.rules ?? {};
    for (const [ruleName, ruleConfig] of Object.entries(expectedLint.rules)) {
      expect(rules[ruleName]).toEqual(ruleConfig);
    }
    const extraRules = Object.keys(rules).filter((name) => !(name in expectedLint.rules));
    const invalidExtras = extraRules.filter((name) => !ALLOWED_SHADCN_RULES.has(name) || !isErrorRule(rules[name]));
    expect(invalidExtras).toEqual([]);

    const overrides = lint?.overrides ?? [];
    expect(overrides.slice(0, expectedLint.overrides.length)).toEqual(expectedLint.overrides);
    expect(overrides.slice(expectedLint.overrides.length)).toEqual([DOCUMENTED_UI_OVERRIDE]);

    expect(lint?.ignorePatterns).toEqual(DOCUMENTED_LINT_IGNORES);
  });

  it('keeps workspace vite configs and directories free of local lint/fmt overrides', () => {
    const configPaths = findWorkspaceViteConfigs();
    expect(configPaths).toContain(join(REPO_ROOT, 'apps/web/vite.config.ts'));

    const violations: string[] = [];
    for (const configPath of configPaths) {
      const code = stripComments(readFileSync(configPath, 'utf8'));
      if (/['"]@perfectpan\/lint-config(?:\/[^'"]*)?['"]/.test(code)) {
        violations.push(`${configPath}: imports @perfectpan/lint-config`);
      }
      if (FORBIDDEN_LOCAL_BLOCK.test(code)) {
        violations.push(`${configPath}: defines local lint/fmt block`);
      }
    }
    for (const dir of listWorkspaceDirs()) {
      let files: string[];
      try {
        files = readdirSync(dir);
      } catch {
        continue;
      }
      for (const file of files) {
        if (STANDALONE_TOOL_CONFIG.test(file)) {
          violations.push(`${join(dir, file)}: standalone oxlint/oxfmt config not allowed`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
