const STDIN_LIMIT = 1024 * 1024;
const STDIN_WAIT_MS = 5000;

/** A hook event from stdin, cut off in size and time so a hook never hangs on it. */
export async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  const reading = (async () => {
    for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > STDIN_LIMIT) break;
      chunks.push(chunk);
    }
  })();
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    reading,
    new Promise((resolve) => {
      timer = setTimeout(resolve, STDIN_WAIT_MS);
    }),
  ]);
  clearTimeout(timer);
  return Buffer.concat(chunks).toString('utf8');
}
