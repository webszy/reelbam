import * as h3 from 'h3'

/** Exercise the Nuxt route handlers with the session identity normally supplied by Clerk. */
export async function webVideoApi(bindings) {
  for (const name of ['defineEventHandler', 'createError', 'getQuery', 'getRequestHeader', 'getRequestURL',
    'getRouterParam', 'readBody', 'setResponseHeader', 'setResponseStatus']) globalThis[name] = h3[name]
  const router = h3.createRouter()
  for (const [method, path, module] of [
    ['get', '/access', 'access.get'],
    ['post', '/assets', 'assets/index.post'],
    ['use', '/input/:id', 'input/[id]'],
    ['use', '/assets/:id', 'assets/[id]'],
    ['post', '/generations', 'generations/index.post'],
    ['get', '/generations', 'generations/index.get'],
    ['get', '/generations/lookup', 'generations/lookup.get'],
    ['get', '/generations/:id', 'generations/[id].get'],
  ]) router[method](`/api/video${path}`, (await import(`../../../server/api/video/${module}.ts`)).default)
  const handle = h3.toWebHandler(h3.createApp().use(router))
  return (path, options = {}, userId = 'runtime-clerk') => {
    const request = new Request(new URL(path, 'https://web.example'), options)
    return handle(request, { cloudflare: { request, env: bindings }, auth: () => ({ userId, isAuthenticated: Boolean(userId) }) })
  }
}
