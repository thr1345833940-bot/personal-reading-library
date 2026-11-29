import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decryptNotes, encryptNotes, maxNotesBytes } from '../src/lib/notes-crypto'

test('encrypted notes are readable only with the same passphrase and repository', async () => {
  const text = '{"notes":["个人笔记","書き方"]}'
  const passphrase = 'fixture blue harbor bridge'
  const sealed = await encryptNotes(text, passphrase, 748)
  assert.ok(!sealed.includes('个人笔记'))
  assert.notEqual(await encryptNotes(text, passphrase, 748), sealed)
  assert.equal(await decryptNotes(sealed, passphrase, 748), text)
  await assert.rejects(decryptNotes(sealed, 'different fixture passphrase', 748), /无法解密/)
  await assert.rejects(decryptNotes(sealed, passphrase, 749), /无法解密/)
  const tampered = JSON.parse(sealed)
  tampered.ciphertext = (tampered.ciphertext[0] === 'A' ? 'B' : 'A') + tampered.ciphertext.slice(1)
  await assert.rejects(decryptNotes(JSON.stringify(tampered), passphrase, 748), /无法解密/)
})

test('oversized note snapshots fail before encryption', async () => {
  await assert.rejects(encryptNotes('a'.repeat(maxNotesBytes + 1), 'fixture blue harbor bridge', 748), /4 MiB/)
})
