// @vitest-environment node

import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { addedLines, findRules, termPatterns } from "./privacy-check.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
// Every flagged value is assembled at run time so this file passes the checks and gitleaks.
const EMAIL = ["jane.doe", "mail.test"].join("@");
const HOME = ["", "Users", "janedoe", "notes"].join("/");
const DEVICE = ["0000ABCD", "001122334455667F"].join("-");
const PHONE = ["+1", "415", "555", "0134"].join(" ");
const TERM = "Zebra" + "quartz";
const SHORT = "Qix";
const SECRET_URL = `https://${"quiet-otter-123"}.convex.${"cloud"}`;
const NOREPLY = "t@users.noreply.github.com";

const temp = mkdtempSync(path.join(tmpdir(), "privacy check ")); // the space is deliberate
afterAll(() => rmSync(temp, { recursive: true, force: true }));

const terms = path.join(temp, "terms.txt");
writeFileSync(terms, `# fake terms\n\n${TERM}\n${SHORT}\n`);

const which = (name) => {
  const result = spawnSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : null;
};
const realGitleaks = which("gitleaks");

// A PATH holding only git, node and, unless missing, a stand-in gitleaks: CI runners have none.
function bin(name, gitleaks) {
  const dir = path.join(temp, name);
  mkdirSync(dir);
  symlinkSync(which("git"), path.join(dir, "git"));
  symlinkSync(process.execPath, path.join(dir, "node"));
  if (gitleaks) {
    writeFileSync(path.join(dir, "gitleaks"), gitleaks);
    chmodSync(path.join(dir, "gitleaks"), 0o755);
  }
  return dir;
}
const STUB = bin("stub", '#!/bin/sh\necho "$@" >> "$GITLEAKS_LOG"\nexit "${GITLEAKS_EXIT:-0}"\n');
const NO_GITLEAKS = bin("none", null);

let count = 0;
function repo({ gitleaksDir = STUB } = {}) {
  const dir = path.join(temp, `repo ${++count}`);
  const home = path.join(temp, `home ${count}`);
  for (const sub of [dir, home, path.join(dir, ".githooks"), path.join(dir, "scripts")]) mkdirSync(sub);
  for (const file of readdirSync(path.join(ROOT, ".githooks"))) {
    copyFileSync(path.join(ROOT, ".githooks", file), path.join(dir, ".githooks", file));
    chmodSync(path.join(dir, ".githooks", file), 0o755);
  }
  for (const file of ["scripts/privacy-check.mjs", "scripts/private-links.mjs", ".gitleaks.toml"]) {
    copyFileSync(path.join(ROOT, file), path.join(dir, file));
  }
  const log = path.join(home, "gitleaks.log");
  // No developer git config, no GIT_* from an outer hook, no real terms file.
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
    HOME: home,
    PATH: `${gitleaksDir}${path.delimiter}/usr/bin${path.delimiter}/bin`,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: NOREPLY,
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: NOREPLY,
    TRIPCAST_PRIVATE_TERMS: terms,
    GITLEAKS_LOG: log,
  };
  // Missing-gitleaks runs must not find one in /usr/bin.
  if (gitleaksDir === NO_GITLEAKS) env.PATH = gitleaksDir + path.delimiter + "/bin";
  const git = (args, { cwd = dir, extra = {}, input } = {}) =>
    spawnSync("git", args, { cwd, env: { ...env, ...extra }, encoding: "utf8", input });
  const ok = (...args) => {
    const result = git(args);
    if (result.status !== 0) throw new Error(`git ${args[0]}: ${result.stderr}`);
    return result.stdout.trim();
  };
  ok("init", "-q", "--template=", "-b", "main");
  ok("config", "core.hooksPath", ".githooks");
  ok("config", "commit.gpgsign", "false");
  const write = (file, content, cwd = dir) => {
    mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    writeFileSync(path.join(cwd, file), content);
  };
  const stage = (file, content) => {
    write(file, content);
    ok("add", "--", file);
  };
  const commit = (message = "fix: A", options = {}) => git(["commit", "-q", "--allow-empty", "-m", message], options);
  /** Commits without hooks, as a commit made before the hooks existed. */
  const sneak = (message, options = {}) => {
    const result = git(["-c", "core.hooksPath=none", "commit", "-q", "--allow-empty", "-m", message], options);
    if (result.status !== 0) throw new Error(result.stderr);
  };
  const remote = () => {
    const bare = path.join(temp, `remote ${count}.git`);
    ok("init", "-q", "--bare", "--template=", bare);
    ok("remote", "add", "origin", bare);
  };
  const push = (...refs) => git(["push", "-q", "origin", ...refs]);
  return { dir, env, git, ok, write, stage, commit, sneak, remote, push, log };
}

const CASES = [
  ["private-term", `about ${TERM.toLowerCase()}s here`],
  ["private-term", `ask ${SHORT.toUpperCase()} first`],
  ["email", `write to ${EMAIL}`],
  ["home-path", `saved in ${HOME}`],
  ["device-id", `phone ${DEVICE}`],
  ["phone", `call ${PHONE}`],
];
const VALUES = [TERM, SHORT, EMAIL, "janedoe", DEVICE, PHONE];
const CLEAN = [
  "Co-Authored-By: Claude <noreply@anthropic.com>",
  "me@example.com, a@mail.example.org, b@corp.example",
  "Icon@2x.png and AppIcon-512@2x.png",
  ["", "Users", "<you>", "x"].join("/") + " " + ["", "home", "runner", "work"].join("/"),
  "https://site.test/home/page and src/home/index",
  "nintendom1 opened it; Qixotic words are fine",
  "uuid 123e4567-e89b-12d3-a456-426614174000, offset +0000, 1+12345678",
  'navigate("/home/feed"); go(`/home/feed`)',
  "Date.now()+86400000, times[0]+86400000, +47.6062-122.3321/",
  "npm:pkg@1.0.0-rc.next",
].join("\n");

const expectBlocked = (result, output) => {
  expect(result.status, result.stderr).not.toBe(0);
  expect(result.stderr).toContain(output);
  for (const value of VALUES) expect((result.stdout + result.stderr).toLowerCase()).not.toContain(value.toLowerCase());
};

describe("rules", () => {
  const list = termPatterns(`${TERM}\n${SHORT}\nnintendom1\n`);

  it.each(CASES)("flags %s", (id, text) => expect(findRules(text, list)).toEqual([id]));

  it("flags Windows and Linux home paths", () => {
    expect(findRules(["C:", "Users", "janedoe"].join("\\"), [])).toEqual(["home-path"]);
    expect(findRules(["file://", "home", "janedoe"].join("/"), [])).toEqual(["home-path"]);
  });

  it("still flags what only resembles a route, a sum or a version", () => {
    expect(findRules(`"${["", "home", "janedoe", "notes"].join("/")}"`, [])).toEqual(["home-path"]);
    expect(findRules(`cd ${["", "home", "janedoe"].join("/")}`, [])).toEqual(["home-path"]);
    expect(findRules(`tel:${PHONE.replaceAll(" ", "")}`, [])).toEqual(["phone"]);
    expect(findRules(`(${PHONE.replaceAll(" ", ".")})`, [])).toEqual(["phone"]);
    expect(findRules(["jane", "1.mail.test"].join("@"), [])).toEqual(["email"]);
  });

  it("allows placeholders and public values", () => {
    for (const line of CLEAN.split("\n")) expect(findRules(line, list), line).toEqual([]);
  });

  it("reads content that looks like a diff header as content", () => {
    expect(addedLines("+++ b/a\n@@ -0,0 +3,2 @@\n+++ b/other\n+x\n")).toEqual([
      { file: "a", line: 3, text: "++ b/other" },
      { file: "a", line: 4, text: "x" },
    ]);
  });
});

describe("pre-commit", () => {
  it.each(CASES)("blocks %s in an added line", (id, text) => {
    const { stage, commit } = repo();
    stage("dir with space/a.txt", `fine\n${text}\n`);
    expectBlocked(commit(), `dir with space/a.txt:2: ${id}`);
  });

  it("allows clean content, and removing a flagged line", () => {
    const { stage, commit, sneak, log } = repo();
    stage("a.txt", `${EMAIL}\n`);
    sneak("old");
    stage("a.txt", `${CLEAN}\n`);
    expect(commit().status).toBe(0);
    expect(execFileSync("cat", [log], { encoding: "utf8" })).toContain("git --pre-commit --staged --redact --config .gitleaks.toml");
  });

  it("blocks added and renamed file names without printing them", () => {
    const added = repo();
    added.stage(`${TERM}.txt`, `${EMAIL}\n`);
    const result = added.commit();
    expectBlocked(result, "new file name #1: private-term");
    expect(result.stderr).toContain("(file name withheld):1: email");

    const renamed = repo();
    renamed.stage("a.txt", "fine\n");
    renamed.sneak("old");
    renamed.ok("mv", "a.txt", `${TERM}.txt`);
    expectBlocked(renamed.commit(), "new file name #1: private-term");
  });

  it("blocks author and committer identities", () => {
    expectBlocked(repo().commit("fix: A", { extra: { GIT_AUTHOR_EMAIL: EMAIL } }), "author: email");
    expectBlocked(repo().commit("fix: A", { extra: { GIT_COMMITTER_NAME: TERM } }), "committer: private-term");
  });

  it("warns once without a terms file and still runs the generic rules", () => {
    const { stage, commit } = repo();
    const extra = { TRIPCAST_PRIVATE_TERMS: path.join(temp, "absent") };
    stage("a.txt", `${TERM}\n`);
    const allowed = commit("fix: A", { extra });
    expect(allowed.status, allowed.stderr).toBe(0);
    stage("b.txt", `${EMAIL}\n`);
    const blocked = commit("fix: B", { extra });
    expectBlocked(blocked, "b.txt:1: email");
    expect(blocked.stderr.match(/no private terms file/g)).toHaveLength(1);
  });

  it("works inside a worktree", () => {
    const { dir, git, ok, write, sneak } = repo();
    ok("add", ".");
    sneak("base");
    const tree = path.join(temp, `tree ${count}`);
    ok("worktree", "add", "-q", tree, "-b", "side");
    expect(tree).not.toBe(dir);
    write("w.txt", `${EMAIL}\n`, tree);
    git(["add", "w.txt"], { cwd: tree });
    expectBlocked(git(["commit", "-q", "-m", "fix: W"], { cwd: tree }), "w.txt:1: email");
    write("w.txt", "fine\n", tree);
    git(["add", "w.txt"], { cwd: tree });
    const result = git(["commit", "-q", "-m", "fix: W"], { cwd: tree });
    expect(result.status, result.stderr).toBe(0);
  });

  it("blocks when gitleaks fails or is missing", () => {
    expect(repo().commit("fix: A", { extra: { GITLEAKS_EXIT: "1" } }).status).not.toBe(0);
    expectBlocked(repo({ gitleaksDir: NO_GITLEAKS }).commit(), "brew install gitleaks");
  });

  it.skipIf(!realGitleaks)("runs the real gitleaks with this repo's rules, also from a worktree and on push", () => {
    const { git, stage, commit, sneak, write, ok, remote, push } = repo({ gitleaksDir: bin("real", `#!/bin/sh\nexec "${realGitleaks}" "$@"\n`) });
    ok("add", ".");
    const allowed = commit();
    expect(allowed.status, allowed.stderr).toBe(0);
    const tree = path.join(temp, `real tree ${count}`);
    ok("worktree", "add", "-q", tree, "-b", "side");
    write("w.txt", `${SECRET_URL}\n`, tree);
    git(["add", "w.txt"], { cwd: tree });
    stage("b.txt", `${SECRET_URL}\n`);
    for (const cwd of [tree, undefined]) {
      const blocked = git(["commit", "-q", "-m", "fix: B"], { cwd });
      expect(blocked.status).not.toBe(0);
      expect(blocked.stderr).toContain("leaks found");
      expect(blocked.stdout + blocked.stderr).not.toContain("quiet-otter");
    }
    remote();
    const clean = push("main");
    expect(clean.status, clean.stderr).toBe(0);
    sneak("fix: Secret");
    expect(push("main").stderr).toContain("leaks found");
  });
});

describe("commit-msg", () => {
  it.each(CASES)("blocks %s", (id, text) => {
    expectBlocked(repo().commit(`fix: A\n\n${text}`), `commit message:3: ${id}`);
  });

  it("allows a clean message", () => {
    const result = repo().commit(`fix: A\n\n${CLEAN}`);
    expect(result.status, result.stderr).toBe(0);
  });

  it("still blocks private links", () => {
    const link = `https://${"claude.ai"}/code/session_abc123`;
    expectBlocked(repo().commit(`fix: A\n\n${link}`), "private-link-claude");
  });
});

describe("pre-push", () => {
  function pushable(options) {
    const r = repo(options);
    r.remote();
    r.sneak("base");
    const result = r.push("main");
    if (!options && result.status !== 0) throw new Error(result.stderr);
    return r;
  }

  it("blocks messages, identities, added lines and file names on a new branch", () => {
    const r = pushable();
    r.ok("switch", "-q", "-c", "topic");
    r.stage(`${TERM}.txt`, "fine\n");
    r.stage("a.txt", `${DEVICE}\n`);
    r.sneak(`fix: ${PHONE}`, { extra: { GIT_AUTHOR_EMAIL: EMAIL } });
    // Removing it later does not take it out of history.
    r.ok("rm", "-q", "a.txt");
    r.sneak("fix: Remove");
    const result = r.push("topic");
    for (const output of ["a.txt:1: device-id", "message:1: phone", "author: email", "new file name #1: private-term"]) {
      expectBlocked(result, output);
    }
  });

  it("allows clean commits, ignores what a remote already has, and allows deletion", () => {
    const r = pushable();
    r.stage("old.txt", `${EMAIL}\n`);
    r.sneak("old");
    expect(r.git(["-c", "core.hooksPath=none", "push", "-q", "origin", "main"]).status).toBe(0);
    r.ok("switch", "-q", "-c", "topic");
    r.stage("new.txt", "fine\n");
    r.sneak("fix: New");
    for (const refs of [["topic"], [":topic"]]) {
      const result = r.push(...refs);
      expect(result.status, result.stderr).toBe(0);
    }
    expect(execFileSync("cat", [r.log], { encoding: "utf8" })).toContain("git --config .gitleaks.toml --redact .");
  });

  it("checks the new commits of a force push", () => {
    const r = pushable();
    r.sneak("fix: One");
    expect(r.push("main").status).toBe(0);
    r.ok("reset", "-q", "--hard", "HEAD~1");
    r.sneak(`fix: ${TERM}`);
    expectBlocked(r.push("--force", "main"), "message:1: private-term");
  });

  it("checks what a merge commit adds itself, not what it merges", () => {
    const r = pushable();
    r.ok("switch", "-q", "-c", "other");
    r.stage("theirs.txt", `${EMAIL}\n`);
    r.sneak("theirs");
    expect(r.git(["-c", "core.hooksPath=none", "push", "-q", "origin", "other"]).status).toBe(0);
    r.ok("switch", "-q", "main");
    r.ok("merge", "-q", "--no-ff", "--no-commit", "other");
    r.stage("evil.txt", `${DEVICE}\n`);
    r.stage(`${TERM}.txt`, "fine\n");
    r.sneak("merge");
    const result = r.push("main");
    expectBlocked(result, "evil.txt:1: device-id");
    expectBlocked(result, "new file name #1: private-term");
    expect(result.stderr).not.toContain("theirs.txt");
  });

  it("checks annotated tags", () => {
    const r = pushable();
    r.ok("tag", "-a", "v1", "-m", `call ${PHONE}`);
    expectBlocked(r.push("v1"), "tag message:1: phone");
  });

  it("blocks when gitleaks fails or is missing", () => {
    const r = pushable();
    r.sneak("fix: A");
    expect(r.git(["push", "-q", "origin", "main"], { extra: { GITLEAKS_EXIT: "1" } }).status).not.toBe(0);
    expectBlocked(pushable({ gitleaksDir: NO_GITLEAKS }).push("main"), "brew install gitleaks");
  });
});

describe("commit messages", () => {
  const SCISSORS = "# ------------------------ >8 ------------------------";

  it("keeps checking after a scissors line that git keeps", () => {
    expectBlocked(repo().commit(`fix: A\n\n${SCISSORS}\n${TERM}`), "private-term");
  });

  it("never prints the path of an unreadable message file", () => {
    const { dir, env } = repo();
    for (const script of ["private-links.mjs", "privacy-check.mjs"]) {
      const mode = script === "private-links.mjs" ? "commit-msg" : "message";
      const result = spawnSync("node", [path.join(dir, "scripts", script), mode, path.join(dir, TERM)], { encoding: "utf8", env });
      expect(result.status).not.toBe(0);
      expect(result.stdout + result.stderr).not.toContain(TERM);
    }
  });

  it.skipIf(!realGitleaks)("runs gitleaks on messages at commit and on push, tags included", () => {
    const r = repo({ gitleaksDir: bin("real messages", `#!/bin/sh\nexec "${realGitleaks}" "$@"\n`) });
    r.remote();
    expect(r.commit(`fix: A\n\n${SECRET_URL}`).status).not.toBe(0);
    expect(r.commit("fix: Clean").status).toBe(0);
    expect(r.push("main").status).toBe(0);
    r.ok("tag", "-a", "v1", "-m", SECRET_URL);
    expect(r.push("v1").status).not.toBe(0);
    r.sneak(`fix: B\n\n${SCISSORS}\n${SECRET_URL}`);
    const result = r.push("main");
    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).not.toContain(SECRET_URL);
  });
});

describe("text", () => {
  const script = path.join(ROOT, "scripts", "privacy-check.mjs");
  const run = (...args) => spawnSync("node", [script, ...args], { encoding: "utf8", env: { ...process.env, TRIPCAST_PRIVATE_TERMS: terms } });

  it("checks files and reports usage and read errors as 2", () => {
    const body = path.join(temp, "body.md");
    writeFileSync(body, `ok\n${EMAIL}\n`);
    const result = run("text", body);
    expectBlocked(result, "body.md:2: email");
    expect(result.status).toBe(1);
    expect(run("text").status).toBe(2);
    expect(run("nonsense").status).toBe(2);
    expect(run("text", path.join(temp, "absent")).status).toBe(2);
  });
});
