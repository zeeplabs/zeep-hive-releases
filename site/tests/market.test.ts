import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
// @ts-expect-error módulo .mjs sem tipos
import { TRUSTED_KEYS, verifyMarket } from '../scripts/verify-market.mjs'

const sha = (d: Buffer | string) => createHash('sha256').update(d).digest('hex')
const now = new Date('2026-12-08T12:00:00Z')
let dirs: string[] = []
afterEach(() => { dirs.forEach((d) => rmSync(d, { recursive: true, force: true })); dirs = [] })

function fixture({ sequence = 1, days = 30, withItem = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'market-'))
  dirs.push(root)
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const rawPublic = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64')
  const items: unknown[] = []
  if (withItem) {
    const folder = join(root, 'demo', '1.0.0')
    mkdirSync(folder, { recursive: true })
    const body = Buffer.from('# skill')
    writeFileSync(join(folder, 'SKILL.md'), body)
    const manifest = Buffer.from(JSON.stringify({ id: 'demo', version: '1.0.0', files: [{ path: 'SKILL.md', sha256: sha(body), size: body.length }] }))
    writeFileSync(join(folder, 'manifest.json'), manifest)
    items.push({ id: 'demo', version: '1.0.0', manifest: { path: 'demo/1.0.0/manifest.json', sha256: sha(manifest) } })
  }
  const catalog = Buffer.from(JSON.stringify({ v: 1, sequence, expiresAt: new Date(now.getTime() + days * 86_400_000).toISOString(), items, revoked: [] }))
  writeFileSync(join(root, 'catalog.json'), catalog)
  writeFileSync(join(root, 'catalog.json.sig'), sign(null, catalog, privateKey).toString('base64'))
  return { root, key: rawPublic }
}

describe('market catalog verification', () => {
  it('accepts a signed catalog, with or without items', () => {
    for (const withItem of [true, false]) {
      const { root, key } = fixture({ withItem })
      expect(verifyMarket({ root, keys: [key], now })).toEqual([])
    }
  })

  it('refuses a signature from an unknown key and the embedded keys are two valid ones', () => {
    const { root } = fixture()
    expect(verifyMarket({ root, keys: TRUSTED_KEYS, now }).join()).toContain('assinatura')
    expect(TRUSTED_KEYS).toHaveLength(2)
    expect(new Set(TRUSTED_KEYS).size).toBe(2)
  })

  it('refuses a sequence that does not grow and a short validity', () => {
    const { root, key } = fixture({ sequence: 2 })
    expect(verifyMarket({ root, keys: [key], now, publishedSequence: 2 }).join()).toContain('sequence')
    const short = fixture({ days: 3 })
    expect(verifyMarket({ root: short.root, keys: [short.key], now }).join()).toContain('expiresAt')
  })

  it('catches a file that differs from its manifest and a missing catalog', () => {
    const { root, key } = fixture()
    writeFileSync(join(root, 'demo', '1.0.0', 'SKILL.md'), '# changed')
    expect(verifyMarket({ root, keys: [key], now }).join()).toContain('conteúdo difere')
    const empty = mkdtempSync(join(tmpdir(), 'market-'))
    dirs.push(empty)
    expect(verifyMarket({ root: empty, keys: [key], now })).toEqual(['faltam catalog.json e catalog.json.sig'])
  })
})
