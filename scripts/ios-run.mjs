import { existsSync, mkdtempSync, readFileSync, rmSync } from "fs";
import { homedir, tmpdir } from "os";
import { join, resolve } from "path";
import { spawnSync } from "child_process";
import {
  finishProvisioningProfileRefresh,
  prepareProvisioningProfileRefresh,
  restoreProvisioningProfiles,
  verifyEmbeddedProvisioningProfiles,
} from "./ios-profile-refresh.mjs";
import { parseDeviceList, resolveTargetUdid } from "./ios-logs.mjs";
import { listSimulators, resolveSimulator } from "./ios-sim.mjs";

const envFile = join(process.cwd(), ".env.capacitor.local");
const workspace = "App.xcworkspace";
const nativeProjectDir = join(process.cwd(), "ios", "App");
const appBundleId = "com.tripcast.app";
const provisioningProfileDir = join(
  homedir(),
  "Library",
  "Developer",
  "Xcode",
  "UserData",
  "Provisioning Profiles",
);

loadLocalEnv();

const options = parseArgs(process.argv.slice(2));
const localProjectTeamIds = readLocalProjectTeamIds();

if (options.help) {
  printHelp();
  process.exit(0);
}

if (options.list) {
  const listArgs = ["native-run", "ios", "--list"];
  if (options.json) listArgs.push("--json");
  if (options.device) listArgs.push("--device");
  if (options.virtual) listArgs.push("--virtual");
  run("npx", listArgs);
  process.exit(0);
}

if (options.sim) {
  if (options.target) {
    console.error("Choose either --sim or --target, not both.");
    process.exit(1);
  }
  options.target = resolveSimTarget(options.sim);
}

const teamId = process.env.DEVELOPMENT_TEAM;
const buildsForSimulator = options.virtual || isSimulatorTarget(options.target);
if (options.target && !buildsForSimulator) options.target = resolveDeviceTarget(options.target);
const configuration = options.configuration ?? "Debug";
const scheme = options.scheme ?? "App";
const derivedDataPath = resolve("ios", "App", "DerivedData", "ios-run");
const productSdk = buildsForSimulator ? "iphonesimulator" : "iphoneos";
const appPath = join(
  derivedDataPath,
  "Build",
  "Products",
  `${configuration}-${productSdk}`,
  `${scheme}.app`,
);

if (options.refreshProfile && buildsForSimulator) {
  console.error("--refresh-profile is only available for physical iOS device builds.");
  process.exit(1);
}

if (options.refreshProfile && !teamId) {
  console.error("--refresh-profile requires DEVELOPMENT_TEAM in .env.capacitor.local or the shell.");
  process.exit(1);
}

console.log("\x1b[32m[TripCast iOS] Building web app and syncing Capacitor...\x1b[0m");
run("npm", ["run", "build:cap"]);
run("npx", ["cap", "sync", "ios"]);

console.log("\x1b[32m[TripCast iOS] Building native iOS app...\x1b[0m");

const xcodebuildArgs = [
  "xcodebuild",
  "-workspace",
  workspace,
  "-scheme",
  scheme,
  "-configuration",
  configuration,
  "-destination",
  buildDestination(options, buildsForSimulator),
  "-derivedDataPath",
  derivedDataPath,
  "-allowProvisioningUpdates",
];

if (teamId) {
  console.log(`\x1b[32mUsing Development Team: ${teamId}\x1b[0m`);
  warnIfLocalProjectTeamDiffers(teamId, localProjectTeamIds);
  xcodebuildArgs.push(`DEVELOPMENT_TEAM=${teamId}`);
} else {
  console.log("\x1b[33mWarning: DEVELOPMENT_TEAM is not set in .env.capacitor.local or the shell.\x1b[0m");
  console.log("Automatic signing may fail unless Xcode already has a valid local signing team.");
  if (localProjectTeamIds.length > 0) {
    console.log(
      "\x1b[33mXcode has written a local DEVELOPMENT_TEAM into the project file. Move that value to .env.capacitor.local and remove the project-file change before committing.\x1b[0m",
    );
  }
}

let profileRefresh;
try {
  if (options.refreshProfile) {
    profileRefresh = prepareProvisioningProfileRefresh({
      applicationIdentifiers: [
        `${teamId}.${appBundleId}`,
        `${teamId}.${appBundleId}.TripCastLiveActivity`,
      ],
      profileDir: provisioningProfileDir,
    });
    console.log(`Refreshing App and Lock Screen activity profiles (${profileRefresh.movedProfiles.length} cached profiles backed up).`);
  }
  const buildResult = run("xcrun", xcodebuildArgs, {
    cwd: nativeProjectDir,
    exitOnFailure: false,
  });
  if (buildResult.status !== 0) throw new Error("Native build failed.");

  if (!buildsForSimulator) {
    const profiles = verifyEmbeddedProvisioningProfiles({ appPath, teamId, profileRefresh });
    for (const profile of profiles) {
      console.log(`${profile.label} profile expires: ${new Date(profile.expiresAtMs).toISOString()}`);
    }
    console.log(`Renew both before: ${new Date(Math.min(...profiles.map(profile => profile.expiresAtMs))).toISOString()}`);
  }
  if (profileRefresh) finishProvisioningProfileRefresh(profileRefresh);
} catch (error) {
  if (profileRefresh) {
    restoreProvisioningProfiles(profileRefresh);
    console.error("Restored the original App and Lock Screen activity profiles.");
  }
  console.error(error.message);
  process.exit(1);
}

console.log("\x1b[32m[TripCast iOS] Deploying to device...\x1b[0m");

const nativeRunArgs = ["native-run", "ios", "--app", appPath];

if (options.target) {
  nativeRunArgs.push("--target", options.target);
} else if (buildsForSimulator) {
  nativeRunArgs.push("--virtual");
} else {
  nativeRunArgs.push("--device");
}

if (options.connect) nativeRunArgs.push("--connect");

run("npx", nativeRunArgs);

function loadLocalEnv() {
  if (!existsSync(envFile)) return;

  const content = readFileSync(envFile, "utf8");

  for (const line of content.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([\w.-]+)\s*=\s*(.*)?\s*$/);
    if (!match) continue;

    const key = match[1];
    let value = match[2] ?? "";

    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    if (value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1);

    if (!process.env[key]) process.env[key] = value;
  }
}

function parseArgs(args) {
  const parsed = {
    help: false,
    list: false,
    json: false,
    device: false,
    virtual: false,
    connect: false,
    refreshProfile: false,
    target: undefined,
    sim: undefined,
    scheme: undefined,
    configuration: undefined,
  };

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (arg === "--help" || arg === "-h") parsed.help = true;
    else if (arg === "--list") parsed.list = true;
    else if (arg === "--json") parsed.json = true;
    else if (arg === "--device") parsed.device = true;
    else if (arg === "--virtual") parsed.virtual = true;
    else if (arg === "--connect") parsed.connect = true;
    else if (arg === "--refresh-profile") parsed.refreshProfile = true;
    else if (arg === "--target") parsed.target = readValue(args, ++index, "--target");
    else if (arg.startsWith("--target=")) parsed.target = arg.slice("--target=".length);
    else if (arg === "--sim") parsed.sim = readValue(args, ++index, "--sim");
    else if (arg.startsWith("--sim=")) parsed.sim = arg.slice("--sim=".length);
    else if (arg === "--scheme") parsed.scheme = readValue(args, ++index, "--scheme");
    else if (arg.startsWith("--scheme=")) parsed.scheme = arg.slice("--scheme=".length);
    else if (arg === "--configuration") parsed.configuration = readValue(args, ++index, "--configuration");
    else if (arg.startsWith("--configuration=")) parsed.configuration = arg.slice("--configuration=".length);
    else {
      console.error(`Unsupported ios:run argument: ${arg}`);
      printHelp();
      process.exit(1);
    }
  }

  if (parsed.device && parsed.virtual) {
    console.error("Choose either --device or --virtual, not both.");
    process.exit(1);
  }

  return parsed;
}

function readValue(args, index, optionName) {
  const value = args[index];
  if (!value || value.startsWith("--")) {
    console.error(`${optionName} requires a value.`);
    process.exit(1);
  }

  return value;
}

function buildDestination(options, buildsForSimulator) {
  if (options.target) return `id=${options.target}`;
  if (buildsForSimulator) return "generic/platform=iOS Simulator";
  return "generic/platform=iOS";
}

function isSimulatorTarget(target) {
  if (!target) return false;

  const result = spawnSync("xcrun", ["simctl", "list", "devices", "--json"], {
    encoding: "utf8",
  });

  if (result.status !== 0) return false;

  try {
    const payload = JSON.parse(result.stdout);
    return Object.values(payload.devices ?? {})
      .flat()
      .some(device => device.udid === target);
  } catch {
    return false;
  }
}

function resolveSimTarget(name) {
  const result = spawnSync("xcrun", ["simctl", "list", "devices", "available", "-j"], { encoding: "utf8" });
  try {
    if (result.status !== 0) throw new Error("xcrun simctl list failed.");
    const sim = resolveSimulator(listSimulators(JSON.parse(result.stdout)), name);
    if (sim.state !== "Booted") {
      console.log(`Booting simulator "${sim.name}" (${sim.runtime}).`);
      const boot = spawnSync("xcrun", ["simctl", "boot", sim.udid], { stdio: "inherit" });
      if (boot.status !== 0) throw new Error(`Could not boot simulator "${sim.name}".`);
    }
    return sim.udid;
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

function resolveDeviceTarget(target) {
  const tempDir = mkdtempSync(join(tmpdir(), "tripcast-ios-run-"));
  try {
    const jsonPath = join(tempDir, "devices.json");
    spawnSync("xcrun", ["devicectl", "list", "devices", "--json-output", jsonPath], { stdio: "ignore", timeout: 60_000 });
    let devices = [];
    try {
      devices = parseDeviceList(JSON.parse(readFileSync(jsonPath, "utf8")));
    } catch {
      console.log("Could not list devices with devicectl; using --target as given.");
    }
    return resolveTargetUdid(devices, target);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

function readLocalProjectTeamIds() {
  const projectFile = join(nativeProjectDir, "App.xcodeproj", "project.pbxproj");
  if (!existsSync(projectFile)) return [];

  const content = readFileSync(projectFile, "utf8");
  return Array.from(content.matchAll(/DEVELOPMENT_TEAM = ([A-Z0-9]+);/g), match => match[1])
    .filter((teamId, index, teamIds) => teamIds.indexOf(teamId) === index);
}

function warnIfLocalProjectTeamDiffers(teamId, projectTeamIds) {
  if (projectTeamIds.length === 0 || projectTeamIds.includes(teamId)) return;

  console.log(
    "\x1b[33mWarning: .env.capacitor.local is using a different DEVELOPMENT_TEAM than the one Xcode just wrote into the project file.\x1b[0m",
  );
  console.log(
    "\x1b[33mIf xcodebuild reports \"No Account for Team\", update DEVELOPMENT_TEAM to the Team ID shown for your Personal Team in Xcode.\x1b[0m",
  );
}

function run(command, args, options = {}) {
  const { exitOnFailure = true, ...spawnOptions } = options;
  console.log(`\x1b[36m> ${command} ${args.join(" ")}\x1b[0m`);
  const result = spawnSync(command, args, { stdio: "inherit", ...spawnOptions });

  if (result.status !== 0 && exitOnFailure) {
    process.exit(result.status ?? 1);
  }

  return result;
}

function printHelp() {
  console.log(`Usage: npm run ios:run -- [options]

Builds the Capacitor web app, syncs iOS, builds the native app with
-allowProvisioningUpdates, then deploys with native-run.

Options:
  --target <id>              Deploy to a specific iOS device (UDID or devicectl identifier) or simulator.
  --sim <name>               Simulator by exact device name (for example "iPhone Duo"); boots it if needed,
                             then deploys like --target. Several matches or none: exits and lists candidates.
  --list                     List native-run iOS targets and exit.
  --json                     Output JSON with --list.
  --device                   Prefer a physical iOS device.
  --virtual                  Build and deploy to a simulator.
  --connect                  Tie native-run to the app process.
  --refresh-profile          Renew App and Lock Screen activity profiles before a device build.
  --scheme <name>            Xcode scheme. Defaults to App.
  --configuration <name>     Xcode configuration. Defaults to Debug.
  -h, --help                 Show this help.
`);
}
