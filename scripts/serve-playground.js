import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml'};

/** Start the local, dependency-free development server. No server starts on import. */
export async function startServer({port = 0, host = '127.0.0.1'} = {}) {
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      let pathname = decodeURIComponent(url.pathname);
      if (pathname === '/') {response.writeHead(302, {location:'/playground/index.html'}).end();return;}
      if (!/^\/(?:playground|examples|src|countries|data)\//u.test(pathname) || pathname.includes('\0')) {
        response.writeHead(404).end('Not found'); return;
      }
      const filename = path.resolve(root, '.' + pathname);
      const topDirectory = path.relative(root, filename).split(path.sep)[0];
      if (!filename.startsWith(root + path.sep) || !['playground','examples','src','countries','data'].includes(topDirectory) || !(await stat(filename)).isFile()) {
        response.writeHead(404).end('Not found'); return;
      }
      const body = await readFile(filename);
      response.writeHead(200, {'content-type':types[path.extname(filename)] ?? 'application/octet-stream','cache-control':'no-store','x-content-type-options':'nosniff'}).end(body);
    } catch (error) {
      const status = error.code === 'ENOENT' || error instanceof URIError ? 404 : 500;
      response.writeHead(status).end(status === 404 ? 'Not found' : 'Server error');
    }
  });
  await new Promise((resolve, reject) => {server.once('error',reject);server.listen(port,host,resolve);});
  return {server, url:`http://${host}:${server.address().port}`, close:()=>new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()))};
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const index = process.argv.indexOf('--port');
  const port = Number(index === -1 ? 4173 : process.argv[index + 1]);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new RangeError('Invalid --port');
  const service = await startServer({port});
  console.log(`Phone number playground: ${service.url}`);
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>service.server.close(()=>process.exit(0)));
}
