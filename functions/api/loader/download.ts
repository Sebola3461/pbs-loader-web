import { Env } from '../../../server/db';
import { runRoute } from '../../../server/http';
import { defaultDeps, getLoaderDownload } from '../../../server/routes';

export const onRequestGet: PagesFunction<Env> = ({ request, env }) =>
  runRoute('GET /api/loader/download', request, () => getLoaderDownload(request, env, defaultDeps));

export const onRequestHead: PagesFunction<Env> = ({ request, env }) =>
  runRoute('HEAD /api/loader/download', request, () => getLoaderDownload(request, env, defaultDeps));
