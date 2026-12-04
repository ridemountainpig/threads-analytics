// Builds the drag-to-Applications disk image around a packaged app: a window
// with the app, an Applications link, and a background pointing from one to
// the other (desktop/dmg/settings.py). dmgbuild lays the window out by
// writing its .DS_Store directly, so no Finder or GUI session is needed.
//
//   pnpm desktop:package:dmg [--app <path>.app] [--output <path>.dmg]
//
// It needs Python 3.11+ (python3, or DMGBUILD_PYTHON) to install dmgbuild
// from desktop/dmg/requirements.txt into desktop/zig-out/dmgbuild-venv.
//
// With MACOS_SIGNING_IDENTITY set, the image is signed with that Developer ID
// so it can be notarized; without it, it stays unsigned for local testing.
// The app inside is copied as it is, so sign (and staple) it first.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const desktopDirectory = path.join(repositoryRoot, "desktop");
const dmgDirectory = path.join(desktopDirectory, "dmg");
const packageDirectory = path.join(desktopDirectory, "zig-out", "package");
const requirementsFile = path.join(dmgDirectory, "requirements.txt");
const venvDirectory = path.join(desktopDirectory, "zig-out", "dmgbuild-venv");
const volumeName = "Threads Analytics";
const signingIdentity = process.env.MACOS_SIGNING_IDENTITY?.trim() || null;

function argumentValue(name) {
  const index = process.argv.indexOf(name);
  if (index === -1) return null;
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} requires a value`);
  return value;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: "inherit", env: process.env, ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`[desktop] ${command} ${args[0] ?? ""} exited with status ${result.status}`);
  }
}

function output(command, args) {
  const result = spawnSync(command, args, { encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`[desktop] ${command} failed: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

// A virtualenv under zig-out holds dmgbuild at the hash-pinned versions, and
// is rebuilt whenever requirements.txt changes. DMGBUILD names an executable
// installed some other way instead, as the release workflow does.
function dmgbuildExecutable() {
  const preinstalled = process.env.DMGBUILD?.trim();
  if (preinstalled) return preinstalled;

  const python = process.env.DMGBUILD_PYTHON?.trim() || "python3";
  const version = output(python, [
    "-c",
    "import sys; print(f'{sys.version_info[0]}.{sys.version_info[1]}')",
  ]);
  const [major, minor] = version.split(".").map(Number);
  if (major < 3 || (major === 3 && minor < 11)) {
    throw new Error(
      `[desktop] dmgbuild needs Python 3.11 or newer; ${python} is ${version}. ` +
        "Set DMGBUILD_PYTHON to a newer interpreter.",
    );
  }

  const requirements = readFileSync(requirementsFile);
  const stamp = createHash("sha256").update(version).update(requirements).digest("hex");
  const stampFile = path.join(venvDirectory, ".requirements.sha256");
  const executable = path.join(venvDirectory, "bin", "dmgbuild");
  if (
    existsSync(executable) &&
    existsSync(stampFile) &&
    readFileSync(stampFile, "utf8") === stamp
  ) {
    return executable;
  }

  rmSync(venvDirectory, { recursive: true, force: true });
  run(python, ["-m", "venv", venvDirectory]);
  run(path.join(venvDirectory, "bin", "python"), [
    "-m",
    "pip",
    "install",
    "--quiet",
    "--disable-pip-version-check",
    "--require-hashes",
    "--only-binary=:all:",
    "--requirement",
    requirementsFile,
  ]);
  writeFileSync(stampFile, stamp);
  return executable;
}

function main() {
  if (process.platform !== "darwin") {
    throw new Error("[desktop] Disk images can only be built on macOS (hdiutil).");
  }

  const appPath = path.resolve(
    argumentValue("--app") ?? path.join(packageDirectory, "Threads Analytics.app"),
  );
  if (!existsSync(path.join(appPath, "Contents", "Info.plist"))) {
    throw new Error(`[desktop] No app bundle at ${appPath}. Run pnpm desktop:package:macos first.`);
  }
  const version = JSON.parse(readFileSync(path.join(desktopDirectory, "app.json"), "utf8")).version;
  const outputPath = path.resolve(
    argumentValue("--output") ??
      path.join(packageDirectory, `Threads-Analytics-${version}-macos-arm64.dmg`),
  );

  mkdirSync(path.dirname(outputPath), { recursive: true });
  rmSync(outputPath, { force: true });

  run(dmgbuildExecutable(), [
    "--settings",
    path.join(dmgDirectory, "settings.py"),
    "-D",
    `app=${appPath}`,
    "-D",
    `background=${path.join(dmgDirectory, "background.png")}`,
    volumeName,
    outputPath,
  ]);

  if (signingIdentity) {
    // A disk image carries no executable code, so no hardened runtime; the
    // secure timestamp is what notarization needs.
    run("codesign", ["--force", "--sign", signingIdentity, "--timestamp", outputPath]);
    run("codesign", ["--verify", "--strict", "--verbose=2", outputPath]);
  } else {
    console.log("[desktop] MACOS_SIGNING_IDENTITY is not set; the disk image is unsigned.");
  }

  run("hdiutil", ["verify", outputPath]);
  console.log(`[desktop] Disk image: ${outputPath}`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
