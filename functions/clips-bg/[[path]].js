import { onRequestOptions as r2Options, onRequest as r2Request } from '../r2/[[path]].js';

export const onRequestOptions = r2Options;

export async function onRequest(context) {
  const raw = Array.isArray(context.params?.path) ? context.params.path : [context.params?.path];
  return r2Request({
    ...context,
    params: {
      ...context.params,
      path: ['clips-bg', ...raw.filter(Boolean)],
    },
  });
}
