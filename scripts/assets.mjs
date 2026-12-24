import { copyFileSync, existsSync } from 'node:fs';
for (const p of ['frontend', 'backend']) {
  const path = 'plugins/' + p + '/';
  copyFileSync('LICENSE', path + 'LICENSE');
  copyFileSync('NOTICE', path + 'NOTICE');
  if (p === 'frontend') copyFileSync(path + 'src/mark.svg', path + 'dist/mark.svg');
  if (existsSync(path + 'src/style.css'))
    copyFileSync(path + 'src/style.css', path + 'dist/style.css');
}
