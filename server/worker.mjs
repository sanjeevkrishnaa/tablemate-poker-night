export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path.startsWith('/api/')) {
      try {
        return await api(request, env);
      } catch (error) {
        console.error('Unable to read or save the game', error);
        return Response.json({ error: 'Game storage is temporarily unavailable.' }, {
          status: 503, headers: { 'Cache-Control': 'no-store' },
        });
      }
    }
    const asset = Object.hasOwn(siteAssets, path) ? siteAssets[path] : null;
    if (!asset || !['GET', 'HEAD'].includes(request.method)) return new Response('Not found', { status: 404 });
    return new Response(request.method === 'HEAD' ? null : asset.body, {
      headers: {
        'Content-Type': asset.type + '; charset=utf-8',
        'Cache-Control': 'no-cache',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  },
};
