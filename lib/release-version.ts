// Pure helpers for comparing desktop release versions. Kept dependency-free
// so the desktop test suite can exercise them directly with Node's type
// stripping, outside of Next.
//
// Versions follow SemVer 2.0 precedence: X.Y.Z compared numerically, a
// pre-release (0.1.0-beta.1) sorts below its release (0.1.0), and pre-release
// identifiers compare numerically when both are numeric, otherwise as ASCII
// strings, with a shorter identifier list sorting first. A leading "v" (as in
// git tags) is ignored.

export interface ReleaseVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

const VERSION_PATTERN = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/;

export function parseReleaseVersion(value: string): ReleaseVersion | null {
  const match = VERSION_PATTERN.exec(value.trim());
  if (!match) return null;
  const prerelease = match[4] ? match[4].split(".") : [];
  if (prerelease.some((identifier) => identifier.length === 0)) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease,
  };
}

function compareIdentifiers(a: string, b: string): number {
  const aNumeric = /^\d+$/.test(a);
  const bNumeric = /^\d+$/.test(b);
  if (aNumeric && bNumeric) return Math.sign(Number(a) - Number(b));
  if (aNumeric) return -1;
  if (bNumeric) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

export function compareReleaseVersions(a: ReleaseVersion, b: ReleaseVersion): number {
  if (a.major !== b.major) return Math.sign(a.major - b.major);
  if (a.minor !== b.minor) return Math.sign(a.minor - b.minor);
  if (a.patch !== b.patch) return Math.sign(a.patch - b.patch);

  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return 1;
  if (b.prerelease.length === 0) return -1;

  const length = Math.min(a.prerelease.length, b.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const result = compareIdentifiers(a.prerelease[index], b.prerelease[index]);
    if (result !== 0) return result;
  }
  return Math.sign(a.prerelease.length - b.prerelease.length);
}

export function isNewerReleaseVersion(candidate: string, current: string): boolean {
  const candidateVersion = parseReleaseVersion(candidate);
  const currentVersion = parseReleaseVersion(current);
  if (!candidateVersion || !currentVersion) return false;
  return compareReleaseVersions(candidateVersion, currentVersion) > 0;
}

// The subset of a GitHub release the desktop update check reads.
export interface DesktopReleaseCandidate {
  tag_name: string;
  html_url: string;
  draft: boolean;
  prerelease: boolean;
  assets: DesktopReleaseAsset[];
}

export interface DesktopReleaseAsset {
  name: string;
  browser_download_url: string;
}

// The ZIP is what the in-app updater installs, so it is what marks a release
// as a desktop release. Releases after 1.1.0 also ship a DMG, which opens
// a window to drag the app into Applications and is the better manual
// download.
export const DESKTOP_ASSET_SUFFIX = "-macos-arm64.zip";
export const DESKTOP_DISK_IMAGE_SUFFIX = "-macos-arm64.dmg";

// Matched on the exact suffix so the checksum published next to the build
// (…-macos-arm64.zip.sha256) never stands in for it.
function findAsset(
  release: DesktopReleaseCandidate,
  suffix: string,
): DesktopReleaseAsset | undefined {
  return release.assets.find((asset) => asset.name.endsWith(suffix));
}

// The asset's download URL, if it is one of the repository's own release
// downloads. The desktop app hands only URLs on its external_links allowlist
// (desktop/app.json) to the system browser, so anything else would render as
// a download button that silently does nothing. Parsing first normalizes
// dot segments that a plain prefix check would let through, and credentials
// are rejected because the origin ignores them but the allowlist does not.
export function releaseDownloadUrl(asset: DesktopReleaseAsset, repository: string): string | null {
  let url: URL;
  try {
    url = new URL(asset.browser_download_url);
  } catch {
    return null;
  }
  if (url.origin !== "https://github.com" || url.username || url.password) return null;
  if (!url.pathname.startsWith(`/${repository}/releases/download/`)) return null;
  return url.href;
}

export interface DesktopReleasePick<T extends DesktopReleaseCandidate> {
  release: T;
  version: string;
  /** The ZIP the in-app updater installs. */
  asset: DesktopReleaseAsset;
  /** What a person downloads by hand: the DMG, or the ZIP for 1.1.0 and earlier. */
  download: DesktopReleaseAsset;
}

// The newest published release that actually ships a desktop build. Releases
// come from the API in creation order, which is not version order (a hotfix
// for an older line can be created later), so the highest version wins.
// Drafts and releases without a macOS asset (web-only releases) are skipped,
// and so is a plain X.Y.Z version still marked pre-release on GitHub: the
// release workflow marks even plain versions as pre-releases by default, so
// one reaches users only once it is published (or later edited) with that
// box unchecked. Versions with a pre-release suffix (0.2.0-beta.1) are only
// considered when includePrereleases is set.
export function pickLatestDesktopRelease<T extends DesktopReleaseCandidate>(
  releases: T[],
  { includePrereleases = false }: { includePrereleases?: boolean } = {},
): DesktopReleasePick<T> | null {
  let best: (DesktopReleasePick<T> & { parsed: ReleaseVersion }) | null = null;

  for (const release of releases) {
    if (release.draft) continue;
    const asset = findAsset(release, DESKTOP_ASSET_SUFFIX);
    if (!asset) continue;
    const parsed = parseReleaseVersion(release.tag_name);
    if (!parsed) continue;
    const isPrereleaseVersion = parsed.prerelease.length > 0;
    if (!isPrereleaseVersion && release.prerelease) continue;
    if (isPrereleaseVersion && !includePrereleases) continue;
    if (!best || compareReleaseVersions(parsed, best.parsed) > 0) {
      const download = findAsset(release, DESKTOP_DISK_IMAGE_SUFFIX) ?? asset;
      best = { release, version: release.tag_name.replace(/^v/, ""), asset, download, parsed };
    }
  }

  if (!best) return null;
  const { release, version, asset, download } = best;
  return { release, version, asset, download };
}

// Whether the Native SDK updater can move this build forward. It compares
// plain X.Y.Z bundle versions, and a beta bundle carries only that prefix
// (0.2.0-beta.1 ships as 0.2.0), so it would treat 0.2.0 as already installed.
export function supportsInAppUpdate(currentVersion: string): boolean {
  const current = parseReleaseVersion(currentVersion);
  return current !== null && current.prerelease.length === 0;
}

// What a build running currentVersion should be offered from a releases
// listing. A formal build is only offered formal releases. A beta build is
// offered a newer formal release first, so it returns to the formal line once
// one ships even if a beta for the next line is already out, and newer betas
// otherwise. `checked` is false when the listing holds nothing on the build's
// line (no formal release for a formal build, nothing at all for a beta):
// the listing is one page, so the update may simply be past it, and the
// caller should say it couldn't check rather than "up to date". The same goes
// for a running version that does not parse, which nothing compares against.
export function resolveDesktopUpdate<T extends DesktopReleaseCandidate>(
  releases: T[],
  currentVersion: string,
): { checked: boolean; update: DesktopReleasePick<T> | null } {
  const current = parseReleaseVersion(currentVersion);
  if (!current) return { checked: false, update: null };

  const formal = pickLatestDesktopRelease(releases);
  if (formal && isNewerReleaseVersion(formal.version, currentVersion)) {
    return { checked: true, update: formal };
  }

  if (current.prerelease.length === 0) return { checked: formal !== null, update: null };

  const newest = pickLatestDesktopRelease(releases, { includePrereleases: true });
  const update = newest && isNewerReleaseVersion(newest.version, currentVersion) ? newest : null;
  return { checked: newest !== null, update };
}
