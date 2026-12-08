let cachedHandler = null;

export default async function handler(req, res) {
  try {
    if (!cachedHandler) {
      const mod = await import('./_app.cjs');
      cachedHandler = mod.default?.default || mod.default || mod;
    }
    return await new Promise((resolve, reject) => {
      res.on('finish', resolve);
      res.on('close', resolve);
      res.on('error', reject);
      try {
        const maybePromise = cachedHandler(req, res);
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.catch(reject);
        }
      } catch (err) {
        reject(err);
      }
    });
  } catch (err) {
    console.error('[api/index] Error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          success: false,
          message: `Server Startup Error: ${err?.message || String(err)}`,
          code: err?.code || null,
          stack: err?.stack || null,
        })
      );
    }
  }
}
