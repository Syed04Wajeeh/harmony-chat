import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type Plugin } from 'vite';

const source = fileURLToPath(new URL('../../packages/mcp/src/', import.meta.url));

/** File name under `/agent/` to its entry in `packages/mcp/src`. */
const FILES = {
  'hook.js': { entry: 'connected-hook-bin.ts', format: 'es' },
  'agentd-bin.js': { entry: 'agentd-bin.ts', format: 'es' },
  // Not a module, because the connect command evaluates it as text.
  'connect.cjs': { entry: 'connect-bin.ts', format: 'cjs' },
} as const;
type FileName = keyof typeof FILES;

/** Bundles one entry with everything it needs, so a computer runs it without installing anything. */
async function bundle(name: FileName): Promise<string> {
  const { entry, format } = FILES[name];
  const result = await build({
    configFile: false,
    logLevel: 'error',
    root: source,
    publicDir: false,
    ssr: { noExternal: true },
    build: {
      ssr: path.join(source, entry),
      write: false,
      target: 'node22',
      minify: true,
      rollupOptions: { output: { format, codeSplitting: false } },
    },
  });
  if (!('output' in result)) throw new Error('unexpected build result');
  const [chunk, ...more] = result.output;
  if (more.length > 0) throw new Error(`${name} did not fit in one file`);
  return chunk.code;
}

/** Serves the files the "Connect Claude Code" command downloads: `/agent/<name>`. */
export function agentFiles(): Plugin {
  const built = new Map<string, Promise<string>>();
  return {
    name: 'harmony-agent-files',
    configureServer(server) {
      server.middlewares.use('/agent', (request, response, next) => {
        const name = (request.url ?? '').slice(1).split('?')[0] ?? '';
        if (!(name in FILES)) return next();
        let code = built.get(name);
        if (!code) built.set(name, (code = bundle(name as FileName)));
        code.then(
          (text) => {
            response.setHeader('content-type', 'text/javascript; charset=utf-8');
            response.end(text);
          },
          (error: unknown) => {
            built.delete(name);
            next(error);
          },
        );
      });
    },
    async generateBundle() {
      for (const name of Object.keys(FILES) as FileName[]) {
        this.emitFile({ type: 'asset', fileName: `agent/${name}`, source: await bundle(name) });
      }
    },
  };
}
