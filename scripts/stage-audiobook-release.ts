import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { unzipSync } from 'fflate'
import releases from '../content/audiobook-release.json' with { type: 'json' }

type AudiobookRelease = {
  url: string
  sha256: string
  media?: Record<string, string | undefined>
}

async function unpackRelease(release: AudiobookRelease, publicDir: string, localDirectory?: string) {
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
  const externalMedia = release.media ?? {}
  for (const [edition, mediaUrl] of Object.entries(externalMedia)) {
    if (!mediaUrl) continue
    const parsed = new URL(mediaUrl)
    if (!/^[a-f0-9]{64}$/.test(edition) || parsed.protocol !== 'https:') {
      throw new Error('Invalid external media mapping: ' + edition)
    }
  }
  await Promise.all(files.map(async ([path, bytes]) => {
    const mp3 = /^editions\/([a-f0-9]{64})\/audio\.mp3$/.exec(path)
    if (mp3 && externalMedia[mp3[1]!]) return
    let output = bytes
    if (/^catalog\/[a-z0-9-]+\/[a-z0-9-]+\/(?:zh|ja)\.json$/.test(path)) {
      const index = JSON.parse(Buffer.from(bytes).toString('utf8')) as { schema: number; edition: string; audioUrl?: string }
      const audioUrl = externalMedia[index.edition]
      if (audioUrl) output = Buffer.from(JSON.stringify({ ...index, audioUrl }) + '\n')
    }
    const destination = join(publicDir, 'audio', path)
    await mkdir(dirname(destination), { recursive: true })
    await writeFile(destination, output, { flag: 'wx' })
  }))
}

export async function stageAudiobookReleases(publicDir: string, localDirectory?: string) {
  for (const release of releases as AudiobookRelease[]) await unpackRelease(release, publicDir, localDirectory)
}
