import { ConnectError, connect, disconnect } from './connect.js';

// Run as text: `node -e "fetch(...).then(eval)" <origin> <code>`, or from the install folder:
// `node connect.cjs remove`. Both leave what matters at the end of argv.
async function main(): Promise<void> {
  if (Number(process.versions.node.split('.')[0]) < 22) {
    throw new ConnectError(
      `This needs Node.js 22 or newer (you have ${process.versions.node}). Get it from https://nodejs.org`,
    );
  }
  if (process.argv.at(-1) === 'remove') return disconnect();
  const [origin, code] = process.argv.slice(-2);
  if (!origin?.startsWith('http') || !code) {
    throw new ConnectError('Copy the whole command from Harmony and paste it again.');
  }
  return connect(origin, code);
}

main().catch((error: unknown) => {
  console.error(error instanceof ConnectError ? `\n  ${error.message}\n` : error);
  process.exitCode = 1;
});
