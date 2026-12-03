import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const port = Number(process.env.PORT ?? 9090);
const host = '127.0.0.1';

const server = createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  const [path] = request.url.split('?');
  if (!/^\/bundle\.(android|ios)\.js(?:\.map)?$/.test(path)) {
    response.writeHead(404).end();
    return;
  }

  try {
    const body = await readFile(new URL(`./dist${path}`, import.meta.url));
    response.writeHead(200, {
      'Content-Type': path.endsWith('.map') ? 'application/json' : 'application/javascript',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
    });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error(error);
    }
    response.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
  }
});

server.listen(port, host, () => {
  const origin = `http://${host}:${server.address().port}`;
  console.info(`HOST_BUNDLE_URL='${origin}/bundle.[platform].js'`);
  console.info(`HOST_SOURCE_MAP_URL='${origin}/bundle.[platform].js.map'`);
});
