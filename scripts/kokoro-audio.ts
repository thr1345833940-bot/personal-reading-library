import { spawn } from 'node:child_process'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { access } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import type { Interface } from 'node:readline'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { PrivateAudio } from './private-server'

const required = ['config.json', 'kokoro-v1_0.pth', 'voices/zf_xiaoxiao.pt', 'voices/jf_alpha.pt']

export async function kokoroAudio(python: string, directory: string): Promise<PrivateAudio> {
  const models = resolve(directory)
  await access(python)
  const fingerprint = createHash('sha256').update('kokoro-v1-24000-v1')
  for (const path of required) {
    fingerprint.update(path)
    for await (const chunk of createReadStream(join(models, path))) fingerprint.update(chunk)
  }
  const revision = 'kokoro-' + fingerprint.digest('hex').slice(0, 20)
  let active: { child: ChildProcessWithoutNullStreams; output: Interface } | undefined
  let queue = Promise.resolve()
  let pending = 0
  let closed = false

  function createWorker() {
    if (active) return active
    const script = fileURLToPath(new URL('./kokoro_worker.py', import.meta.url))
    const child = spawn(python, ['-u', script, models], { stdio: 'pipe' })
    const output = createInterface({ input: child.stdout })
    child.stderr.resume()
    active = { child, output }
    child.once('close', () => {
      output.close()
      if (active?.child === child) active = undefined
    })
    return active
  }

  return {
    revision,
    render(language, text) {
      if (closed || pending >= 8) return Promise.reject(new Error('本地语音请求繁忙。'))
      pending += 1
      const result = queue.then(() => new Promise<Uint8Array>((resolve, reject) => {
        if (closed) { reject(new Error('本地语音已停止。')); return }
        const { child, output } = createWorker()
        const timer = setTimeout(() => {
          if (active?.child === child) active = undefined
          child.kill()
          settle(new Error('本地语音生成超时。'))
        }, 50_000)
        const failed = () => settle(new Error('本地语音进程未能生成音频。'))
        const line = (value: string) => {
          try {
            if (value.length > 12 * 1024 * 1024) throw new Error('Audio too large')
            const decoded = JSON.parse(value)
            const data = Buffer.from(typeof decoded.wav === 'string' ? decoded.wav : '', 'base64')
            if (data.length <= 44 || data.subarray(0, 4).toString() !== 'RIFF' || data.subarray(8, 12).toString() !== 'WAVE') {
              throw new Error('Invalid WAV')
            }
            settle(undefined, data)
          } catch { failed() }
        }
        function settle(error?: Error, data?: Uint8Array) {
          clearTimeout(timer)
          child.removeListener('error', failed)
          child.removeListener('close', failed)
          output.removeListener('line', line)
          if (error) reject(error)
          else resolve(data!)
        }
        child.once('error', failed)
        child.once('close', failed)
        output.once('line', line)
        child.stdin.write(JSON.stringify({ language, text }) + '\n', (error) => { if (error) failed() })
      }))
      queue = result.then(() => { pending -= 1 }, () => { pending -= 1 })
      return result
    },
    close() {
      closed = true
      active?.child.kill()
      active = undefined
    },
  }
}
