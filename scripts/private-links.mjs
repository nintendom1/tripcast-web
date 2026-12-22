// Blocks links to private AI sessions and dashboards in commit messages and PR text.
// Files are scanned by gitleaks: .gitleaks.toml mirrors PATTERNS (private-links.test.mjs checks that).
//   node scripts/private-links.mjs commit-msg <file>   local hook
//   node scripts/private-links.mjs ci                  GitHub Actions, judges only the event's new material
//   node scripts/private-links.mjs install             points core.hooksPath at .githooks
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

// Case-insensitive. Each needs an id character after the slash, so prose such as "claude.ai/share/…" passes.
// Written to be valid both in JavaScript and in gitleaks (RE2).
export const PATTERNS = [
  { id: "private-link-claude", source: "claude\\.ai/(?:code|chat|share|artifact|project)/[a-z0-9_-]" },
  { id: "private-link-chatgpt", source: "chatgpt\\.com/(?:codex|c|s|share|g/g-p-[a-z0-9_-]+/c)/[a-z0-9_-]" },
  { id: "private-link-openai-chat", source: "chat\\.openai\\.com/(?:c|share)/[a-z0-9_-]" },
  { id: "private-link-convex-dashboard", source: "dashboard\\.convex\\.dev/[a-z0-9_-]" },
];

/** Ids of the patterns found in `text`. The matched text is never returned, so it cannot be echoed. */
export function findPrivateLinks(text) {
  return PATTERNS.filter(({ source }) => new RegExp(source, "i").test(text ?? "")).map(({ id }) => id);
}

const problems = (fields) => fields.flatMap(([field, text]) => findPrivateLinks(text).map((id) => `${field}: ${id}`));

const git = (args, cwd) => execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

/** The message without the `commit --verbose` diff, which git drops. A lone scissors line in `-m` text is kept by git. Comment lines stay: `git commit -m` keeps them. */
export function commitMessageText(raw) {
  return raw.split(/^. -+ >8 -+\n. Do not modify or remove the line above/m)[0];
}

function commitFields(from, to, cwd) {
  for (const sha of [from, to]) {
    if (!/^[0-9a-f]{40,64}$/.test(sha ?? "")) throw new Error("the event has no valid commit range");
  }
  return git(["log", "-z", "--format=%H%n%B", `${from}..${to}`, "--"], cwd)
    .split("\0")
    .filter(Boolean)
    .map((entry) => [`commit ${entry.slice(0, 10)} message`, entry.slice(entry.indexOf("\n") + 1)]);
}

/** Problems in a `pull_request` or `push` event payload. */
export function checkEvent(name, event, cwd = process.cwd()) {
  if (name === "pull_request") {
    const { title, body, base, head } = event.pull_request;
    return problems([["PR title", title], ["PR description", body], ...commitFields(base.sha, head.sha, cwd)]);
  }
  if (name === "push") {
    if (/^0+$/.test(event.before)) return [];
    return problems(commitFields(event.before, event.after, cwd));
  }
  throw new Error(`unsupported event: ${name}`);
}

/** Sets core.hooksPath to .githooks, unless that would switch off hooks already in use. Returns what it did. */
export function installHooks(cwd = process.cwd()) {
  if (!existsSync(path.join(cwd, ".git"))) return "skipped: not a git checkout";
  let current = "";
  try {
    current = git(["config", "--get", "core.hooksPath"], cwd).trim();
  } catch {
    // Unset: git config exits 1.
  }
  if (current === ".githooks") return "already installed";
  const defaultDir = path.resolve(cwd, git(["rev-parse", "--git-common-dir"], cwd).trim(), "hooks");
  const real = (dir) => (existsSync(dir) ? realpathSync(dir) : path.resolve(cwd, dir));
  const isDefault = current === "" || real(path.resolve(cwd, current)) === real(defaultDir);
  const inUse = existsSync(defaultDir) && readdirSync(defaultDir).some((file) => !file.endsWith(".sample"));
  if (!isDefault || inUse) return "NOT installed: other git hooks are in use; call the .githooks scripts from them";
  git(["config", "core.hooksPath", ".githooks"], cwd);
  return "installed";
}

function main([mode, file]) {
  if (mode === "install") {
    // Runs from `prepare`: a failure must never break an install.
    try {
      console.log(`git hooks ${installHooks()}`);
    } catch (error) {
      console.warn(`git hooks NOT installed: ${error.message}`);
    }
    return;
  }
  let found;
  if (mode === "commit-msg" && file) {
    let raw;
    try {
      raw = readFileSync(file, "utf8");
    } catch (error) {
      throw new Error(`cannot read the message file (${error.code})`); // the path itself may be private
    }
    found = problems([["commit message", commitMessageText(raw)]]);
  } else if (mode === "ci") {
    found = checkEvent(process.env.GITHUB_EVENT_NAME, JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8")));
  } else {
    throw new Error("usage: private-links.mjs commit-msg <file> | ci | install");
  }
  if (found.length === 0) return;
  console.error("Private AI-session or dashboard links are not allowed in this public repository. Remove them from:");
  for (const line of found) console.error(`  ${line}`);
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(process.argv.slice(2));
}
