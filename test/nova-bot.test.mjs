// Runs the NOVA bot's behaviour tests (test/nova-bot/*.test.tsx) with `claude plugin test`.
// That command only runs tests inside the plugin, and the tests must not ship with it, so
// this copies plugin/ and the tests into a temporary directory, as scripts/eval.mjs does.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { pluginDir, root } from "./helpers.mjs";

const probe = spawnSync("claude", ["--version"], { encoding: "utf8" });
const claudeMissing = probe.error?.code === "ENOENT";

test(
  "the NOVA bot passes its behaviour tests",
  { skip: claudeMissing && "Claude Code CLI not on PATH - install it to run this check (CI does)" },
  () => {
    const work = mkdtempSync(join(tmpdir(), "nova-bot-test-"));
    try {
      const plugin = join(work, "nova");
      cpSync(pluginDir, plugin, { recursive: true });
      cpSync(join(root, "test", "nova-bot"), join(plugin, "test"), { recursive: true });
      // From the temporary directory: claude refuses to run in an untrusted folder (CI's checkout).
      const run = spawnSync("claude", ["plugin", "test", plugin], { cwd: work, encoding: "utf8" });
      assert.equal(run.status, 0, `claude plugin test failed:\n${run.stdout}${run.stderr}`);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  },
);
