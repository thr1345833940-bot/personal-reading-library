import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { unzipSync } from 'fflate'
import releases from '../content/audiobook-release.json' with { type: 'json' }

async function unpackRelease(release: (typeof releases)[number], publicDir: string, localDirectory?: string) {
  let archive: Uint8Array
  if (localDirectory) {
    archive = await readFile(join(localDirectory, basename(new URL(release.url).pathname)))
  } else {
    const response = await fetch(release.url, { signal: AbortSignal.timeout(120_000) })
    if (!response.ok) throw new Error('Audiobook release returned HTTP ' + response.status)
    archive = new Uint8Array(await response.arrayBuffer())
  }
  if (createHash('sha256').update(archive).digest('hex') !== release.sha256) {
    throw new Error('Audiobook release archive does not match the registered SHA-256: ' + release.url)
  }
  const files = Object.entries(unzipSync(archive))
  const valid = /^(?:catalog\/[a-z0-9-]+\/[a-z0-9-]+\/(?:zh|ja)\.json|editions\/[a-f0-9]{64}\/(?:audio\.mp3|player\.json|timeline\.json))$/
  if (!files.length || files.some(([path]) => !valid.test(path))) {
    throw new Error('Unexpected file in the audiobook release archive')
  }
  await Promise.all(files.map(async ([path, bytes]) => {
    const destination = join(publicDir, 'audio', path)
    await mkdir(dirname(destination), { recursive: true })
    await writeFile(destination, bytes, { flag: 'wx' })
  }))
}

export async function stageAudiobookReleases(publicDir: string, localDirectory?: string) {
  for (const release of releases) await unpackRelease(release, publicDir, localDirectory)
}
