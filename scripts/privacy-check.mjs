// Blocks personal data in commits, pushes and posted text. Output names the place and rule, never the matched text.
// Dependency-free and repo-agnostic: the backend repo copies this file unchanged.
//   node scripts/privacy-check.mjs staged            added lines, new file names and identities of the next commit
//   node scripts/privacy-check.mjs message <file>    commit message
//   node scripts/privacy-check.mjs text <file>...    any text, such as a PR or issue body before posting
//   node scripts/privacy-check.mjs push              pre-push stdin: commits that are on no remote yet
// Exit 1 on a hit, 2 on a usage, file or git error.
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const HANDLE = "nintendom1"; // the public GitHub handle, allowed on its own
const SHORT_TERM = 5; // alphabetic terms up to this length match whole words only

const EMAIL = /[\p{L}\p{N}._%+-]+@(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}/gu;
const ASSET_NAME = /@[1-4]x[\w~.-]*\.(?:png|jpe?g|webp|gif|svg|pdf|heic)$/i;
const HOME_PATHS = [
  /(?<![A-Za-z0-9_.-])\/Users\/([\p{L}\p{N}_][\p{L}\p{N}_.-]*)/gu,
  /(?<![A-Za-z0-9_."'`-])\/home\/([\p{L}\p{N}_][\p{L}\p{N}_.-]*)/gu,
  // After a quote only with something below it: `"/home/feed"` is a web route.
  /(?<=["'`])\/home\/([\p{L}\p{N}_][\p{L}\p{N}_.-]*)\/[\p{L}\p{N}_.~-]/gu,
  /(?<![A-Za-z])[A-Za-z]:\\{1,2}[Uu]sers\\{1,2}([\p{L}\p{N}_][\p{L}\p{N}_.-]*)/gu,
];
const PLACEHOLDER_USERS = new Set(["runner", "you", "username", "shared"]);
const DEVICE_ID = /(?<![0-9a-f-])[0-9a-f]{8}-[0-9a-f]{16}(?![0-9a-f-])/i;
// Not a sum (`now()+86400000`), nor a coordinate pair (`+47.60-122.33/`).
const PHONE = /(?<![\w+)\]])\+(?!\d{1,3}\.\d+[+-]\d{1,3}\.\d)\d(?:[ .()-]{0,2}\d){7,14}(?!\d)/;

const allowedEmail = (address) => {
  const domain = address.slice(address.indexOf("@") + 1).toLowerCase();
  // `npm:pkg@1.0.0-rc.next` is a version, not a domain.
  return /noreply/i.test(address) || /^\d+\.\d+\.\d/.test(domain) || /(?:^|\.)example\.[a-z]+$/.test(domain) || domain.endsWith(".example") || ASSET_NAME.test(address);
};

const GENERIC = [
  ["email", (text) => (text.match(EMAIL) ?? []).some((address) => !allowedEmail(address))],
  ["home-path", (text) => HOME_PATHS.some((pattern) =>
    [...text.matchAll(pattern)].some(([, user]) => !PLACEHOLDER_USERS.has(user.replace(/\.+$/, "").toLowerCase())))],
  ["device-id", (text) => DEVICE_ID.test(text)],
  ["phone", (text) => PHONE.test(text)],
];

/** One matcher per line of the private list. */
export function termPatterns(list) {
  return list.split("\n").map((line) => line.trim()).filter((term) => term && !term.startsWith("#"))
    .filter((term) => term.toLowerCase() !== HANDLE)
    .map((term) => {
      const literal = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const short = term.length <= SHORT_TERM && /^\p{L}+$/u.test(term);
      return {
        pattern: new RegExp(short ? `(?<![\\p{L}\\p{N}])${literal}(?![\\p{L}\\p{N}])` : literal, "iu"),
        // A term that contains the handle must still see it.
        seesHandle: term.toLowerCase().includes(HANDLE),
      };
    });
}

/** Ids of the rules `text` breaks. */
export function findRules(text, terms = []) {
  const masked = text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${HANDLE}(?![\\p{L}\\p{N}])`, "giu"), " ");
  const found = terms.some(({ pattern, seesHandle }) => pattern.test(seesHandle ? text : masked)) ? ["private-term"] : [];
  return [...found, ...GENERIC.filter(([, test]) => test(text)).map(([id]) => id)];
}

class CheckError extends Error {}

function readText(file) {
  try {
    return readFileSync(file, "utf8");
  } catch (error) {
    // The code only: the path itself may be private.
    throw new CheckError(`cannot read a file (${error.code})`);
  }
}

function loadTerms() {
  const file = process.env.TRIPCAST_PRIVATE_TERMS || path.join(homedir(), ".config", "tripcast", "private-terms.txt");
  try {
    return termPatterns(readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw new CheckError(`cannot read the private terms file (${error.code})`);
    console.warn("privacy-check: no private terms file (~/.config/tripcast/private-terms.txt or $TRIPCAST_PRIVATE_TERMS); only generic rules run");
    return [];
  }
}

function git(args) {
  try {
    return execFileSync("git", ["-c", "core.quotePath=false", ...args], {
      encoding: "utf8", maxBuffer: 1024 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    throw new CheckError(`git ${args[0]} failed`);
  }
}

const DIFF = ["--no-color", "--no-ext-diff", "--no-textconv", "-M", "--src-prefix=a/", "--dst-prefix=b/", "-U0"];
const NAMES = ["--name-only", "-z", "--diff-filter=ACR", "-M"];

const unquote = (name) => !name.startsWith('"') ? name : name.slice(1, -1).replace(/\\([0-7]{3}|.)/g,
  (_, code) => code.length === 3 ? String.fromCharCode(parseInt(code, 8)) : ({ t: "\t", n: "\n", r: "\r" })[code] ?? code);

/** Added lines of a `-U0` patch. Hunk sizes are counted, so content that looks like a header stays content. */
export function addedLines(patch) {
  const added = [];
  let file = "";
  let line = 0;
  let removals = 0;
  let additions = 0;
  for (const text of patch.split("\n")) {
    if (removals > 0 && text.startsWith("-")) removals -= 1;
    else if (additions > 0 && text.startsWith("+")) {
      additions -= 1;
      added.push({ file, line: line++, text: text.slice(1) });
    } else {
      const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(text);
      if (hunk) {
        removals = Number(hunk[1] ?? 1);
        line = Number(hunk[2]);
        additions = Number(hunk[3] ?? 1);
      } else if (text.startsWith("+++ ")) file = unquote(text.slice(4).replace(/\t$/, "")).replace(/^b\//, "");
    }
  }
  return added;
}

function checker(terms) {
  const found = new Set();
  const check = (place, text) => findRules(text, terms).forEach((id) => found.add(`${place}: ${id}`));
  const lines = (place, text) => text.split("\n").forEach((line, index) => check(`${place}:${index + 1}`, line));
  /** New file names and added lines. A flagged name is never printed, not even as the place of another hit. */
  const diff = (prefix, names, patch) => {
    names.split("\0").map((name) => name.replace(/^\n/, "")).filter(Boolean)
      .forEach((name, index) => check(`${prefix}new file name #${index + 1}`, name));
    for (const { file, line, text } of addedLines(patch)) {
      const shown = findRules(file, terms).length ? "(file name withheld)" : file;
      check(`${prefix}${shown}:${line}`, text);
    }
  };
  return { found, check, lines, diff };
}

function checkStaged({ check, diff }) {
  for (const [place, variable] of [["author", "GIT_AUTHOR_IDENT"], ["committer", "GIT_COMMITTER_IDENT"]]) {
    check(place, git(["var", variable]).replace(/> \d+ [+-]\d{4}\s*$/, ">"));
  }
  diff("", git(["diff", "--cached", ...NAMES]), git(["diff", "--cached", ...DIFF]));
}

function checkCommit(sha, { check, lines, diff }) {
  const commit = `commit ${sha.slice(0, 10)}`;
  const [parents, author, committer, message] = git(["log", "-1", "--no-show-signature", "--format=%P%x00%an <%ae>%x00%cn <%ce>%x00%B", sha, "--"]).split("\0");
  check(`${commit} author`, author);
  check(`${commit} committer`, committer);
  lines(`${commit} message`, message);
  // A merge adds only what differs from git's own merge: conflict resolutions and edits made while merging.
  const count = parents.split(" ").length;
  const merges = count === 2 ? ["--remerge-diff"] : count > 2 ? ["--diff-merges=first-parent"] : [];
  const show = (options) => git(["log", "-1", "--no-show-signature", "--format=", "--root", ...merges, ...options, sha, "--"]);
  diff(`${commit} `, show(NAMES), show(["-p", ...DIFF]));
}

function checkPush(input, checks) {
  const zero = /^0+$/;
  const tips = [];
  const onRemote = [];
  for (const row of input.split("\n").filter(Boolean)) {
    const fields = row.split(" ");
    const [localSha, remoteSha] = [fields.at(-3), fields.at(-1)];
    if (fields.length < 4 || ![localSha, remoteSha].every((sha) => /^[0-9a-f]{40,64}$/.test(sha))) {
      throw new CheckError("unexpected pre-push input");
    }
    if (zero.test(localSha)) continue; // deletion
    // An annotated tag carries its own tagger and message.
    for (let sha = localSha; git(["cat-file", "-t", sha]).trim() === "tag";) {
      const tag = git(["cat-file", "tag", sha]);
      checks.check("tagger", /^tagger (.*>)/m.exec(tag)?.[1] ?? "");
      checks.lines("tag message", tag.slice(tag.indexOf("\n\n") + 2));
      sha = /^object ([0-9a-f]+)/.exec(tag)[1];
    }
    tips.push(localSha);
    // Unknown here after someone else pushed (a rejected or forced push): then only the remote-tracking refs count.
    if (!zero.test(remoteSha)) {
      try {
        git(["cat-file", "-e", `${remoteSha}^{commit}`]);
        onRemote.push(remoteSha);
      } catch {
        // Not in this clone.
      }
    }
  }
  if (tips.length === 0) return;
  const shas = git(["rev-list", ...tips, "--not", ...onRemote, "--remotes", "--"]).split("\n").filter(Boolean);
  for (const sha of shas) checkCommit(sha, checks);
}

function run([mode, ...files]) {
  const takesFiles = { staged: 0, message: 1, text: files.length || 1, push: 0 };
  if (!Object.hasOwn(takesFiles, mode) || files.length !== takesFiles[mode]) {
    throw new CheckError("usage: privacy-check.mjs staged | message <file> | text <file>... | push");
  }
  const terms = loadTerms();
  const checks = checker(terms);
  if (mode === "staged") checkStaged(checks);
  else if (mode === "push") checkPush(readFileSync(0, "utf8"), checks);
  else if (mode === "message") {
    // Without the `commit --verbose` diff, which git drops.
    checks.lines("commit message", readText(files[0]).split(/^. -+ >8 -+\n. Do not modify or remove the line above/m)[0]);
  } else {
    files.forEach((file, index) => checks.lines(findRules(file, terms).length ? `file #${index + 1} (name withheld)` : file, readText(file)));
  }
  return [...checks.found];
}

function main(argv) {
  let found;
  try {
    found = run(argv);
  } catch (error) {
    // Unknown errors may quote the input, so only their type is shown.
    console.error(`privacy-check: ${error instanceof CheckError ? error.message : `failed (${error.name})`}`);
    process.exitCode = 2;
    return;
  }
  if (found.length === 0) return;
  console.error("privacy-check: blocked. Remove the personal data from:");
  for (const line of found) console.error(`  ${line}`);
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(process.argv.slice(2));
}
