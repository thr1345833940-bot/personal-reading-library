import { z } from 'zod'

const encoder = new TextEncoder()
export const maxNotesBytes = 4 * 1024 * 1024
export const maxEncryptedNotesBytes = Math.ceil((maxNotesBytes + 16) / 3) * 4 + 512

const envelope = z.strictObject({
  format: z.literal('shuyu-encrypted-notes'),
  version: z.literal(1),
  salt: z.string().length(24),
  iv: z.string().length(16),
  ciphertext: z.string().min(24).max(maxEncryptedNotesBytes),
})

export function toBase64(bytes: Uint8Array) {
  const parts: string[] = []
  for (let offset = 0; offset < bytes.length; offset += 16_384) {
    parts.push(String.fromCharCode(...bytes.subarray(offset, offset + 16_384)))
  }
  return btoa(parts.join(''))
}

export function fromBase64(input: string) {
  return Uint8Array.from(atob(input), (char) => char.charCodeAt(0))
}

function additionalData(repositoryId: number) {
  return encoder.encode('shuyu-encrypted-notes/v1/github/' + repositoryId)
}

async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>) {
  const password = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 600_000, hash: 'SHA-256' }, password,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  )
}

export async function encryptNotes(text: string, passphrase: string, repositoryId: number) {
  const bytes = encoder.encode(text)
  if (bytes.byteLength > maxNotesBytes) throw new Error('笔记超过 4 MiB，请先导出备份。')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(passphrase, salt)
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: additionalData(repositoryId) }, key, bytes)
  return JSON.stringify({
    format: 'shuyu-encrypted-notes', version: 1,
    salt: toBase64(salt), iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(ciphertext)),
  })
}

export async function decryptNotes(file: string, passphrase: string, repositoryId: number) {
  let value: unknown
  try { value = JSON.parse(file) }
  catch { throw new Error('仓库中的同步文件格式不兼容。') }
  const parsed = envelope.safeParse(value)
  if (!parsed.success) throw new Error('仓库中的同步文件格式不兼容。')
  try {
    const salt = fromBase64(parsed.data.salt)
    const iv = fromBase64(parsed.data.iv)
    const ciphertext = fromBase64(parsed.data.ciphertext)
    if (salt.byteLength !== 16 || iv.byteLength !== 12 || ciphertext.byteLength > maxNotesBytes + 16) throw new Error()
    const key = await deriveKey(passphrase, salt)
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: additionalData(repositoryId) }, key, ciphertext)
    return new TextDecoder('utf-8', { fatal: true }).decode(plaintext)
  } catch {
    throw new Error('无法解密仓库里的笔记。请确认使用了相同的同步口令。')
  }
}
