export const LOADER_REPO = 'Sebola3461/pbsu-loader';
export const LOADER_TAG_PREFIX = 'instalador-v';
export const LOADER_ASSET_NAME = 'PbsuLoader.exe';
export const LOADER_RELEASES_URL = `https://github.com/${LOADER_REPO}/releases`;

const API = 'https://api.github.com';
const ALLOWED_DOWNLOAD_PREFIX = `https://github.com/${LOADER_REPO}/releases/download/`;
const TTL_MS = 10 * 60 * 1000;
const TIMEOUT_MS = 10_000;
const PER_PAGE = 100;
const MAX_PAGES = 5;

interface GithubAsset {
  name?: unknown;
  browser_download_url?: unknown;
}

interface GithubRelease {
  tag_name?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  assets?: unknown;
}

interface Cache {
  url: string;
  fetchedAt: number;
}

export interface LoaderDownloadResult {
  url: string;
  /** False quando veio do cache vencido ou do fallback para a página de releases (não deve ser cacheado na borda). */
  fresh: boolean;
}

let cache: Cache | null = null;

export function resetLoaderCache(): void {
  cache = null;
}

/** Extrai segmentos numéricos da versão após o prefixo ("0.3.0", "0.10.1-rc1" -> [0, 10, 1]); sem número vira null. */
function parseVersion(raw: string): number[] | null {
  const match = /^v?(\d+(?:\.\d+)*)/i.exec(raw.trim());
  if (!match) return null;
  return match[1].split('.').map((part) => Number(part));
}

function compareVersions(a: number[], b: number[]): number {
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

interface InstallerAsset {
  name: string;
  browser_download_url: string;
}

function isInstallerAsset(asset: unknown, expectedName: string): asset is InstallerAsset {
  if (asset === null || typeof asset !== 'object') return false;
  const { name, browser_download_url } = asset as GithubAsset;
  return (
    typeof name === 'string' &&
    name.toLowerCase() === expectedName &&
    typeof browser_download_url === 'string' &&
    browser_download_url.startsWith(ALLOWED_DOWNLOAD_PREFIX)
  );
}

/** Escolhe a release estável mais nova do instalador que contenha PbsuLoader.exe no próprio repositório. */
export function pickInstallerDownloadUrl(releases: readonly GithubRelease[]): string | null {
  let bestUrl: string | null = null;
  let bestVersion: number[] | null = null;
  const prefix = LOADER_TAG_PREFIX.toLowerCase();
  const assetName = LOADER_ASSET_NAME.toLowerCase();

  for (const release of releases) {
    if (release.draft === true || release.prerelease === true) continue;
    if (typeof release.tag_name !== 'string') continue;
    if (!release.tag_name.toLowerCase().startsWith(prefix)) continue;
    if (!Array.isArray(release.assets)) continue;

    const asset = release.assets.find((a) => isInstallerAsset(a, assetName));
    if (!asset) continue;

    const version = parseVersion(release.tag_name.slice(LOADER_TAG_PREFIX.length));
    if (
      bestUrl !== null &&
      (version === null || (bestVersion !== null && compareVersions(version, bestVersion) <= 0))
    ) {
      continue;
    }
    bestUrl = asset.browser_download_url;
    bestVersion = version;
  }

  return bestUrl;
}

function githubHeaders(token?: string): HeadersInit {
  return {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'pbs-loader-web',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function fetchReleasesPage(
  fetchImpl: typeof fetch,
  page: number,
  token?: string,
): Promise<GithubRelease[]> {
  const url = `${API}/repos/${LOADER_REPO}/releases?per_page=${PER_PAGE}&page=${page}`;
  let response = await fetchImpl(url, {
    headers: githubHeaders(token),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // O token do bot é focado no repo do catálogo; se o GitHub recusá-lo neste repo público, tenta anônimo.
  if (token && (response.status === 401 || response.status === 403)) {
    response = await fetchImpl(url, {
      headers: githubHeaders(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }
  if (!response.ok) throw new Error(`GitHub releases respondeu ${response.status}`);
  const body = await response.json();
  if (!Array.isArray(body)) throw new Error('resposta de releases inesperada');
  return body as GithubRelease[];
}

/**
 * Resolve o link direto do PbsuLoader.exe da última release estável com tag `instalador-v*`.
 * O repo `pbsu-loader` publica releases de vários componentes (Utils, Interface, Extra, Multiplayer...),
 * então `/releases/latest/download/PbsuLoader.exe` dá 404 sempre que outro componente lança depois do instalador.
 */
export async function loaderDownloadUrl({
  fetchImpl = fetch,
  now = Date.now(),
  token,
}: {
  fetchImpl?: typeof fetch;
  now?: number;
  token?: string;
} = {}): Promise<LoaderDownloadResult> {
  if (cache && now - cache.fetchedAt < TTL_MS) return { url: cache.url, fresh: true };
  try {
    let found: string | null = null;
    for (let page = 1; page <= MAX_PAGES; page++) {
      const releases = await fetchReleasesPage(fetchImpl, page, token);
      found = pickInstallerDownloadUrl(releases);
      if (found || releases.length < PER_PAGE) break;
    }
    if (!found) throw new Error('nenhuma release estável do instalador encontrada');
    cache = { url: found, fetchedAt: now };
    return { url: found, fresh: true };
  } catch (error) {
    console.warn(
      JSON.stringify({
        warning: 'loader_release_unavailable',
        stale: Boolean(cache),
        error: String(error),
      }),
    );
    if (cache) return { url: cache.url, fresh: false };
    return { url: LOADER_RELEASES_URL, fresh: false };
  }
}
