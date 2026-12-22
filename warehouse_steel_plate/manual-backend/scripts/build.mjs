import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const engine = path.join(
  root,
  'dist/generated/prisma-client/query_engine-windows.dll.node',
);
let engineLocked = false;
if (process.platform === 'win32' && fs.existsSync(engine)) {
  try {
    const handle = fs.openSync(engine, 'r+');
    fs.closeSync(handle);
  } catch (error) {
    if (['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) engineLocked = true;
    else throw error;
  }
}
const run = (script, args = []) => {
  const result = spawnSync(
    process.execPath,
    [path.join(root, script), ...args],
    { stdio: 'inherit' },
  );
  if (result.error) throw result.error;
  return result.status ?? 1;
};
if (!engineLocked) {
  const result = spawnSync(
    process.execPath,
    [path.join(root, 'node_modules/@nestjs/cli/bin/nest.js'), 'build'],
    { encoding: 'utf8' },
  );
  if (result.error) throw result.error;
  if (result.status === 0) {
    process.stdout.write(result.stdout ?? '');
    process.exit(0);
  }
  const output = (result.stdout ?? '') + (result.stderr ?? '');
  if (
    process.platform !== 'win32' ||
    !/(EPERM|EBUSY|EACCES)/.test(output) ||
    !/query_engine[^\n]*\.node/.test(output)
  ) {
    process.stderr.write(output);
    process.exit(result.status ?? 1);
  }
}

// Windows cannot delete a loaded Prisma DLL. Compile without deleting it and
// copy only changed assets; never stop a running application as part of build.
const status = run('node_modules/typescript/bin/tsc', [
  '-p',
  'tsconfig.build.json',
  '--incremental',
  'false',
]);
if (status !== 0) process.exit(status);
const sourceRoot = path.join(root, 'src/generated');
const destinationRoot = path.join(root, 'dist/generated');
function copy(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const source = path.join(directory, entry.name);
    const relative = path.relative(sourceRoot, source);
    const destination = path.resolve(destinationRoot, relative);
    if (!destination.startsWith(destinationRoot + path.sep))
      throw new Error('Invalid asset path');
    if (entry.isDirectory()) {
      copy(source);
      continue;
    }
    if (!entry.isFile()) throw new Error('Unsupported generated asset');
    const content = fs.readFileSync(source);
    if (
      fs.existsSync(destination) &&
      content.equals(fs.readFileSync(destination))
    )
      continue;
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, content);
  }
}
copy(sourceRoot);
process.stdout.write(
  'Build complete; loaded Prisma engine preserved. Restart the backend to run the new build.\n',
);
