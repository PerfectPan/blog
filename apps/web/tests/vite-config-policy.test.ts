import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkViteConfigPolicy } from "@perfectpan/lint-config/vite-config-policy";
import { describe, expect, it } from "vite-plus/test";

const REPO_ROOT = resolve(fileURLToPath(new URL("../../..", import.meta.url)));

describe("vite.config.ts lint/fmt policy", () => {
  it("keeps root and workspace vite configs compliant with the shared lint/fmt baseline", async () => {
    const result = await checkViteConfigPolicy({
      root: REPO_ROOT,
      configs: {
        "vite.config.ts": {
          fmt: true,
          lint: {
            allowOverrides: [
              {
                files: ["**/src/components/ui/**/*.tsx"],
                rules: ["react/no-multi-comp"],
                reason: "shadcn-generated UI primitives export a family of related components from one file by design."
              }
            ]
          }
        }
      }
    });

    expect(result.problems).toEqual([]);
    expect(result.configs).toContain("vite.config.ts");
    expect(result.configs).toContain("apps/web/vite.config.ts");
  });
});
