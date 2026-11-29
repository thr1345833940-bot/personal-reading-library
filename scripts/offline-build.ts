import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
import type { Plugin } from 'vite'

export function offlineBuild(): Plugin {
  let outDir: string
  return {
    name: 'library-offline-shell',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir) },
    async closeBundle() {
      const assetFiles = (await readdir(join(outDir, 'assets')))
        .filter((file) => /\.(?:js|css|woff2)$/.test(file))
        .sort()
        .map((file) => 'assets/' + file)
      const template = await readFile(new URL('./service-worker.js', import.meta.url), 'utf8')
      const revision = createHash('sha256').update(template).update(assetFiles.join('\n'))
        .update(await readFile(join(outDir, 'index.html')))
        .update(await readFile(join(outDir, 'library/site.json')))
        .update(await readFile(join(outDir, 'library/glossary.json'))).digest('hex').slice(0, 20)
      const files = ['index.html', 'library/site.json', 'library/glossary.json', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', ...assetFiles]
      const icon = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" rx="96" fill="#25483f"/><path d="M256 176c-37-27-75-34-126-27v204c54-8 91 1 126 28 35-27 72-36 126-28V149c-51-7-89 0-126 27zM256 176v205" fill="none" stroke="#f6eedb" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/></svg>')
      await Promise.all([
        writeFile(join(outDir, 'sw.js'), template.replace('/* SHUYU_SHELL */ {}', JSON.stringify({ revision, files }))),
        writeFile(join(outDir, 'manifest.webmanifest'), JSON.stringify({
          id: './', scope: './', start_url: './#/library', name: '书屿', short_name: '书屿', lang: 'zh-CN',
          display: 'standalone', background_color: '#f8f5ee', theme_color: '#25483f',
          icons: [192, 512].map((size) => ({ src: `./icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png' })),
        })),
        ...[192, 512].map((size) => sharp(icon).resize(size, size).png().toFile(join(outDir, `icon-${size}.png`))),
      ])
    },
  }
}
