// 앱 아이콘을 다시 만들 때만 쓴다: node scripts/make-icons.ts
import sharp from 'sharp';

const basket = (color: string) => `
  <g fill="none" stroke="${color}" stroke-width="34" stroke-linecap="round" stroke-linejoin="round">
    <path d="M176 224 226 124M336 224 286 124"/>
    <path d="M108 224h296l-34 168H142Z"/>
    <path d="m204 308 38 38 72-74"/>
  </g>`;
const svg = (body: string, background = '') =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">${background}${body}</svg>`);

const yellow = '<rect width="512" height="512" fill="#ffd91a"/>';
const full = svg(basket('#12382b'), yellow);
// 안드로이드가 둥글게 잘라도 그림이 남도록 가운데 80% 안에 그린다.
const maskable = svg(`<g transform="translate(51 51) scale(.8)">${basket('#12382b')}</g>`, yellow);

const save = (source: Buffer, size: number, name: string) =>
  sharp(source).resize(size, size).png().toFile(`public/icons/${name}.png`);

await save(full, 192, 'icon-192');
await save(full, 512, 'icon-512');
await save(full, 180, 'apple-touch-icon');
await save(maskable, 512, 'icon-maskable-512');
await save(svg(basket('#fff')), 96, 'badge-96'); // 안드로이드 상태 표시줄용 흰색 그림
