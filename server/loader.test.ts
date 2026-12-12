import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LOADER_ASSET_NAME,
  LOADER_RELEASES_URL,
  LOADER_REPO,
  loaderDownloadUrl,
  pickInstallerDownloadUrl,
  resetLoaderCache,
} from './loader';
import { fakeFetch } from './testing/http';

const DOWNLOAD_PREFIX = `https://github.com/${LOADER_REPO}/releases/download/`;
const RELEASES_PAGE = (page: number) =>
  `https://api.github.com/repos/${LOADER_REPO}/releases?per_page=100&page=${page}`;

function release(
  tag: string,
  {
    draft = false,
    prerelease = false,
    assetName = LOADER_ASSET_NAME,
    assetUrl,
    assets,
  }: {
    draft?: boolean;
    prerelease?: boolean;
    assetName?: string;
    assetUrl?: string;
    assets?: Array<{ name: string; browser_download_url: string }>;
  } = {},
) {
  return {
    tag_name: tag,
    draft,
    prerelease,
    assets: assets ?? [
      {
        name: assetName,
        browser_download_url: assetUrl ?? `${DOWNLOAD_PREFIX}${tag}/${assetName}`,
      },
    ],
  };
}

beforeEach(() => {
  resetLoaderCache();
});

describe('pickInstallerDownloadUrl', () => {
  it('escolhe a última release estável instalador-v* mesmo quando outros componentes lançam depois', () => {
    const url = pickInstallerDownloadUrl([
      release('pbsloadercommonutils-v2.2.1', { assetName: 'PBSLoaderCommonUtils.dll' }),
      release('pbsloadercommonmultiplayer-v0.2.2', { assetName: 'PBSLoaderCommonMultiplayer.zip' }),
      release('instalador-v0.3.0'),
      release('instalador-v0.2.2'),
    ]);
    expect(url).toBe(`${DOWNLOAD_PREFIX}instalador-v0.3.0/${LOADER_ASSET_NAME}`);
  });

  it('compara versões numericamente e ignora draft, prerelease e releases sem PbsuLoader.exe', () => {
    const url = pickInstallerDownloadUrl([
      release('instalador-v1.0.0', { draft: true }),
      release('instalador-v0.11.0-beta', { prerelease: true }),
      release('instalador-v0.12.0', { assetName: 'outro.zip' }),
      release('instalador-v0.3.0'),
      release('instalador-v0.10.0'),
      release('instalador-v0.9.9'),
    ]);
    expect(url).toBe(`${DOWNLOAD_PREFIX}instalador-v0.10.0/${LOADER_ASSET_NAME}`);
  });

  it('rejeita URL de asset fora do repositório oficial (evita open redirect)', () => {
    const url = pickInstallerDownloadUrl([
      release('instalador-v0.4.0', { assetUrl: 'https://evil.example/PbsuLoader.exe' }),
      release('instalador-v0.3.0'),
    ]);
    expect(url).toBe(`${DOWNLOAD_PREFIX}instalador-v0.3.0/${LOADER_ASSET_NAME}`);
  });
});

describe('loaderDownloadUrl', () => {
  it('busca no GitHub, usa cache dentro do TTL e renova após vencer', async () => {
    let calls = 0;
    const fetcher = fakeFetch({
      [RELEASES_PAGE(1)]: () => {
        calls++;
        return new Response(
          JSON.stringify([
            release('pbsloadercommonmultiplayer-v0.2.2', {
              assetName: 'PBSLoaderCommonMultiplayer.zip',
            }),
            release(calls === 1 ? 'instalador-v0.3.0' : 'instalador-v0.4.0'),
          ]),
        );
      },
    });

    const first = await loaderDownloadUrl({ fetchImpl: fetcher.impl, now: 1_000 });
    const cached = await loaderDownloadUrl({ fetchImpl: fetcher.impl, now: 1_000 + 5 * 60 * 1000 });
    const refreshed = await loaderDownloadUrl({
      fetchImpl: fetcher.impl,
      now: 1_000 + 11 * 60 * 1000,
    });

    expect(first).toEqual({
      url: `${DOWNLOAD_PREFIX}instalador-v0.3.0/${LOADER_ASSET_NAME}`,
      fresh: true,
    });
    expect(cached).toEqual(first);
    expect(refreshed).toEqual({
      url: `${DOWNLOAD_PREFIX}instalador-v0.4.0/${LOADER_ASSET_NAME}`,
      fresh: true,
    });
    expect(calls).toBe(2);
  });

  it('pagina quando a primeira página tem 100 releases de outros componentes', async () => {
    const page1 = Array.from({ length: 100 }, (_, i) =>
      release(`pbsloadercommonutils-v2.0.${i}`, { assetName: 'PBSLoaderCommonUtils.dll' }),
    );
    const fetcher = fakeFetch({
      [RELEASES_PAGE(1)]: () => new Response(JSON.stringify(page1)),
      [RELEASES_PAGE(2)]: () => new Response(JSON.stringify([release('instalador-v0.3.0')])),
    });

    const result = await loaderDownloadUrl({ fetchImpl: fetcher.impl, now: 1_000 });
    expect(result).toEqual({
      url: `${DOWNLOAD_PREFIX}instalador-v0.3.0/${LOADER_ASSET_NAME}`,
      fresh: true,
    });
    expect(fetcher.calls.map((c) => c.url)).toEqual([RELEASES_PAGE(1), RELEASES_PAGE(2)]);
  });

  it('tenta anônimo quando GITHUB_TOKEN retorna 403 neste repositório público', async () => {
    const authHeaders: Array<string | null> = [];
    const fetcher = fakeFetch({
      [RELEASES_PAGE(1)]: (request) => {
        const auth = request.headers.get('Authorization');
        authHeaders.push(auth);
        if (auth) return new Response('Forbidden', { status: 403 });
        return new Response(JSON.stringify([release('instalador-v0.3.0')]));
      },
    });

    const result = await loaderDownloadUrl({
      fetchImpl: fetcher.impl,
      now: 1_000,
      token: 'scoped-token',
    });
    expect(result).toEqual({
      url: `${DOWNLOAD_PREFIX}instalador-v0.3.0/${LOADER_ASSET_NAME}`,
      fresh: true,
    });
    expect(authHeaders).toEqual(['Bearer scoped-token', null]);
  });

  it('cai para a página de releases sem cache quando o GitHub falha e não há cache prévio', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetcher = fakeFetch({
      [RELEASES_PAGE(1)]: () => new Response('rate limit', { status: 403 }),
    });

    const result = await loaderDownloadUrl({ fetchImpl: fetcher.impl, now: 1_000 });
    expect(result).toEqual({ url: LOADER_RELEASES_URL, fresh: false });
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('mantém a última URL boa (stale) quando o GitHub falha depois de já ter cache', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let ok = true;
    const fetcher = fakeFetch({
      [RELEASES_PAGE(1)]: () =>
        ok
          ? new Response(JSON.stringify([release('instalador-v0.3.0')]))
          : new Response('boom', { status: 503 }),
    });

    await loaderDownloadUrl({ fetchImpl: fetcher.impl, now: 1_000 });
    ok = false;
    const stale = await loaderDownloadUrl({ fetchImpl: fetcher.impl, now: 1_000 + 15 * 60 * 1000 });

    expect(stale).toEqual({
      url: `${DOWNLOAD_PREFIX}instalador-v0.3.0/${LOADER_ASSET_NAME}`,
      fresh: false,
    });
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});
