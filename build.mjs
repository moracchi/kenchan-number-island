// iPad で開くページ用に、ぜんぶを 1 つの HTML にまとめる:  node build.mjs  →  dist/index.html
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const dir = new URL('.', import.meta.url);
const html = readFileSync(new URL('index.html', dir), 'utf8');
const names = [...html.match(/for \(const f of \[(.+?)\]/)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
const js = names.map((n) => `// ==== ${n}.js ====\n` + readFileSync(new URL(`js/${n}.js`, dir), 'utf8')).join('\n');
if (/<\/script/i.test(js)) throw new Error('js の中に </script があります');
const a = html.lastIndexOf('<script>'), b = html.lastIndexOf('</script>');
mkdirSync(new URL('dist/', dir), { recursive: true });
writeFileSync(new URL('dist/index.html', dir), html.slice(0, a).replace(/<link rel="(apple-touch-)?icon".*\n/g, '') + '<script>\n' + js + html.slice(b));
console.log('dist/index.html', names.join(' '));
