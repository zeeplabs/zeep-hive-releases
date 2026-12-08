// Confere a pasta `market/` (catálogo do Hive Marketplace) como o app confere: assinatura Ed25519 destacada sobre os bytes
// exatos do catalog.json, hash de cada manifesto e de cada arquivo, sequence que cresce e validade. Não substitui o app
// (que valida o formato inteiro do manifesto); garante integridade antes de publicar. Só Node, sem dependências.
//
//   node scripts/verify-market.mjs ../market [--published-sequence N] [--min-days 7]
import { createHash, createPublicKey, verify } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// Chaves públicas Ed25519 do catálogo (base64, 32 bytes): a de uso e a de recuperação. As mesmas de `MarketKeys.embedded`
// no app. Trocar uma chave é decisão de versão do app, não deste arquivo.
export const TRUSTED_KEYS = ['GhRIGGtVeNlsevlHsb21o8T9/xw950SOVXUdV5OLyms=', '8Fn2RsJFY/Y59/6E5tkRgwAx1qFkmXVXCniubzNT2jw=']

const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')
const ALLOWED_EXTENSIONS = new Set(['md', 'txt', 'json', 'yml', 'yaml'])
const sha256 = (data) => createHash('sha256').update(data).digest('hex')

function publicKey(base64) {
  const raw = Buffer.from(base64, 'base64')
  if (raw.length !== 32) throw new Error('chave pública inválida')
  return createPublicKey({ key: Buffer.concat([SPKI_PREFIX, raw]), format: 'der', type: 'spki' })
}

function safePath(path) {
  if (!/^[A-Za-z0-9._/-]+$/.test(path) || path.startsWith('/') || path.endsWith('/')) return false
  const parts = path.split('/')
  if (parts.some((p) => p === '' || p === '.' || p === '..' || p.startsWith('.'))) return false
  return ALLOWED_EXTENSIONS.has(parts.at(-1).split('.').pop().toLowerCase())
}

/** Devolve a lista de problemas (vazia = ok). */
export function verifyMarket({ root, keys = TRUSTED_KEYS, now = new Date(), publishedSequence = 0, minDays = 7 }) {
  const problems = []
  const catalogPath = join(root, 'catalog.json')
  const signaturePath = join(root, 'catalog.json.sig')
  if (!existsSync(catalogPath) || !existsSync(signaturePath)) return ['faltam catalog.json e catalog.json.sig']

  const data = readFileSync(catalogPath)
  const signature = Buffer.from(readFileSync(signaturePath, 'utf8').trim(), 'base64')
  if (signature.length !== 64 || !keys.some((k) => verify(null, data, publicKey(k), signature))) {
    problems.push('assinatura não confere com nenhuma chave pública')
  }

  let index
  try {
    index = JSON.parse(data.toString('utf8'))
  } catch {
    return [...problems, 'catalog.json não é JSON']
  }
  if (index.v !== 1) problems.push(`formato v${index.v} não suportado`)
  if (!Number.isInteger(index.sequence) || index.sequence <= publishedSequence) {
    problems.push(`sequence ${index.sequence} não é maior que o publicado (${publishedSequence})`)
  }
  const expires = new Date(index.expiresAt)
  if (Number.isNaN(expires.getTime())) problems.push('expiresAt inválido')
  else if ((expires - now) / 86_400_000 < minDays) problems.push(`expiresAt está a menos de ${minDays} dias`)
  if (!Array.isArray(index.items) || !Array.isArray(index.revoked)) return [...problems, 'items e revoked devem ser listas']

  const seen = new Set()
  for (const entry of index.items) {
    const label = `${entry.id}@${entry.version}`
    if (seen.has(label)) problems.push(`item repetido: ${label}`)
    seen.add(label)
    const manifestPath = entry.manifest?.path
    if (!manifestPath || !safePath(manifestPath) || manifestPath !== `${entry.id}/${entry.version}/manifest.json`) {
      problems.push(`caminho de manifesto inválido: ${label}`)
      continue
    }
    const file = join(root, manifestPath)
    if (!existsSync(file)) { problems.push(`falta ${manifestPath}`); continue }
    const manifestData = readFileSync(file)
    if (sha256(manifestData) !== entry.manifest.sha256) { problems.push(`hash do manifesto difere: ${manifestPath}`); continue }
    const manifest = JSON.parse(manifestData.toString('utf8'))
    if (manifest.id !== entry.id || manifest.version !== entry.version) problems.push(`manifesto não é de ${label}`)
    for (const f of manifest.files ?? []) {
      if (!safePath(f.path)) { problems.push(`caminho inseguro em ${label}: ${f.path}`); continue }
      const path = join(root, entry.id, entry.version, f.path)
      if (!existsSync(path)) { problems.push(`falta ${label}/${f.path}`); continue }
      const content = readFileSync(path)
      if (content.length !== f.size || sha256(content) !== f.sha256) problems.push(`conteúdo difere do manifesto: ${label}/${f.path}`)
    }
  }
  return problems
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const option = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined }
  const root = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
  if (!root) { console.error('uso: verify-market.mjs <market/> [--published-sequence N] [--min-days 7]'); process.exit(2) }
  const problems = verifyMarket({
    root, publishedSequence: Number(option('--published-sequence') ?? 0), minDays: Number(option('--min-days') ?? 7),
  })
  if (problems.length === 0) console.log('ok: assinatura, hashes, sequence e validade conferem')
  else { problems.forEach((p) => console.log(`problema: ${p}`)); process.exit(1) }
}
