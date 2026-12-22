// @vitest-environment node

import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { PATTERNS, checkEvent, commitMessageText, findPrivateLinks, installHooks } from "./private-links.mjs";

const SCRIPT = fileURLToPath(new URL("./private-links.mjs", import.meta.url));
// Links are assembled at run time so this file itself passes the secret scan.
const link = (host, rest) => `https://${host}/${rest}`;
const SESSION = link("claude.ai", "code/session_abc123");

const dirs = [];
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function repo() {
  const dir = mkdtempSync(path.join(tmpdir(), "private-links-"));
  dirs.push(dir);
  // Ignore the developer's git config, and the GIT_* variables a hook would pass down.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  const run = (...args) => execFileSync("git", args, { cwd: dir, env, encoding: "utf8" }).trim();
  run("init", "-q", "--template=");
  const commit = (message) => {
    run("-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=none",
      "commit", "-q", "--allow-empty", "-m", message);
    return run("rev-parse", "HEAD");
  };
  return { dir, run, commit };
}

describe("findPrivateLinks", () => {
  it.each([
    ["private-link-claude", "claude.ai", ["code/session_1", "chat/1", "share/1", "artifact/1", "project/1", "code/artifact/1"]],
    ["private-link-chatgpt", "chatgpt.com", ["codex/tasks/1", "c/1", "s/1", "share/1", "g/g-p-1/c/1"]],
    ["private-link-openai-chat", "chat.openai.com", ["c/1", "share/1"]],
    ["private-link-convex-dashboard", "dashboard.convex.dev", ["t/team", "d/some-deployment-1"]],
  ])("blocks %s", (id, host, paths) => {
    for (const rest of paths) expect(findPrivateLinks(`See ${link(host, rest)}.`), rest).toEqual([id]);
    expect(findPrivateLinks(link(host, paths[0]).toUpperCase())).toEqual([id]);
  });

  it("allows public links", () => {
    for (const text of [
      "🤖 Generated with [Claude Code](https://claude.com/claude-code)",
      'const URL = "https://dashboard.convex.dev";',
      link("dashboard.convex.dev", ""),
      "https://claude.ai",
      "claude.ai",
      link("claude.ai", "code/…"),
      link("code.claude.com", "docs/en/settings"),
      link("chatgpt.com", "codex"),
      link("chatgpt.com", ""),
      "https://chatgpt.com",
    ]) expect(findPrivateLinks(text), text).toEqual([]);
  });

  it("is mirrored in .gitleaks.toml", () => {
    const toml = readFileSync(new URL("../.gitleaks.toml", import.meta.url), "utf8");
    const rules = [...toml.matchAll(/^id = "(private-link-[^"]+)"\n.*\nregex = '''\(\?i\)(.*)'''$/gm)];
    expect(rules.map(([, id, source]) => ({ id, source }))).toEqual(PATTERNS);
  });
});

describe("commit-msg", () => {
  const hook = (message) => {
    const file = path.join(repo().dir, "MSG");
    writeFileSync(file, message);
    return spawnSync("node", [SCRIPT, "commit-msg", file], { encoding: "utf8" });
  };

  it("rejects a link, naming the field and pattern but not the link", () => {
    const result = hook(`fix: A\n\nClaude-Session: ${SESSION}\n`);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("commit message: private-link-claude");
    expect(result.stderr).not.toContain("session_abc123");
  });

  it("accepts a clean message", () => {
    expect(hook("fix: A\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n").status).toBe(0);
  });

  it("ignores the verbose diff but not comment-like lines", () => {
    expect(commitMessageText(`fix: A\n# ------------------------ >8 ------------------------\n# Do not modify or remove the line above.\n-${SESSION}\n`)).toBe("fix: A\n");
    expect(hook(`fix: A\n\n# ${SESSION}\n`).status).toBe(1);
  });
});

describe("checkEvent", () => {
  const { dir, commit } = repo();
  const old = commit(`old: ${SESSION}`);
  const clean = commit("fix: Clean");
  const bad = commit(`fix: B\n\n${SESSION}`);
  const pr = (base, head, title = "t", body = null) =>
    checkEvent("pull_request", { pull_request: { title, body, base: { sha: base }, head: { sha: head } } }, dir);

  it("judges the PR title, description and only the new commits", () => {
    expect(pr(old, clean)).toEqual([]);
    expect(pr(old, bad, SESSION, SESSION)).toEqual([
      "PR title: private-link-claude",
      "PR description: private-link-claude",
      `commit ${bad.slice(0, 10)} message: private-link-claude`,
    ]);
  });

  it("judges only the pushed commits, and skips a new branch", () => {
    expect(checkEvent("push", { before: old, after: clean }, dir)).toEqual([]);
    expect(checkEvent("push", { before: clean, after: bad }, dir)).toHaveLength(1);
    expect(checkEvent("push", { before: "0".repeat(40), after: bad }, dir)).toEqual([]);
  });

  it("fails when it cannot read the range", () => {
    expect(() => checkEvent("push", { before: "f".repeat(40), after: bad }, dir)).toThrow();
    expect(() => checkEvent("workflow_dispatch", {}, dir)).toThrow();
  });
});

describe("installHooks", () => {
  it("sets core.hooksPath once", () => {
    const { dir, run } = repo();
    // Overrides any global core.hooksPath on this machine.
    run("config", "core.hooksPath", path.join(dir, ".git", "hooks"));
    expect(installHooks(dir)).toBe("installed");
    expect(run("config", "core.hooksPath")).toBe(".githooks");
    expect(installHooks(dir)).toBe("already installed");
  });

  it("leaves custom hooks alone", () => {
    const { dir, run } = repo();
    run("config", "core.hooksPath", "my-hooks");
    expect(installHooks(dir)).toMatch(/^NOT installed/);
    expect(run("config", "core.hooksPath")).toBe("my-hooks");
  });

  it("leaves hooks already in the default folder alone", () => {
    const { dir, run } = repo();
    run("config", "core.hooksPath", path.join(dir, ".git", "hooks"));
    mkdirSync(path.join(dir, ".git", "hooks"));
    writeFileSync(path.join(dir, ".git", "hooks", "pre-commit"), "#!/bin/sh\n");
    expect(installHooks(dir)).toMatch(/^NOT installed/);
    expect(run("config", "core.hooksPath")).not.toBe(".githooks");
  });

  it("leaves hooks already in .git/hooks alone when the hooks path is unset", () => {
    const { dir, run } = repo();
    // An empty value overrides any global core.hooksPath and reads as unset.
    run("config", "core.hooksPath", "");
    mkdirSync(path.join(dir, ".git", "hooks"));
    writeFileSync(path.join(dir, ".git", "hooks", "pre-push.sample"), "#!/bin/sh\n");
    writeFileSync(path.join(dir, ".git", "hooks", "pre-push"), "#!/bin/sh\n");
    expect(installHooks(dir)).toMatch(/^NOT installed/);
    expect(run("config", "core.hooksPath")).toBe("");
  });
});
