// Builds dist/. tsc compiles the CLI and src/index.ts. esbuild then replaces dist/runtime with one bundle that
// contains msw, so an app that installs dev-mocks never installs msw. The worker file is copied from the same msw
// install, because msw refuses a worker file whose INTEGRITY_CHECKSUM belongs to another msw version.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

// Every path below is relative to the package root, so a run from another folder must not delete that folder's dist/.
process.chdir(fileURLToPath(new URL('..', import.meta.url)))

const require = createRequire(import.meta.url)

rmSync('dist', { recursive: true, force: true })
execFileSync(process.execPath, ['scripts/build-css.mjs'], { stdio: 'inherit' })
execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), '-p', 'tsconfig.json'], { stdio: 'inherit' })
rmSync('dist/runtime', { recursive: true, force: true })

const result = await build({
  absWorkingDir: process.cwd(),
  entryPoints: ['src/runtime/start.ts'],
  outfile: 'dist/runtime/start.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  external: ['react', 'react/*', 'react-dom', 'react-dom/*', 'clsx'],
  legalComments: 'none',
  metafile: true,
  logLevel: 'warning',
})

const bundle = readFileSync('dist/runtime/start.js', 'utf8')
if (/(from\s*|import\(\s*|require\(\s*)["']msw/.test(bundle)) {
  throw new Error('dist/runtime/start.js still imports msw instead of containing it')
}

const mswDir = join('node_modules', 'msw')
const workerSource = join(mswDir, 'lib', 'mockServiceWorker.js')
if (!existsSync(workerSource)) throw new Error(`${workerSource} is missing. Run npm install first.`)
cpSync(workerSource, 'dist/mockServiceWorker.mjs')

function packageDir(input) {
  const marker = 'node_modules/'
  const at = input.lastIndexOf(marker)
  if (at === -1) return undefined
  const parts = input.slice(at + marker.length).split('/')
  const name = parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0]
  return input.slice(0, at + marker.length) + name
}

const dirs = [...new Set(Object.keys(result.metafile.inputs).map(packageDir).filter(Boolean))].sort()
const sections = dirs.map((dir) => {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const licenseFile = readdirSync(dir).find((file) => /^licen[cs]e/i.test(file))
  const author = typeof pkg.author === 'object' ? pkg.author?.name : pkg.author
  const text = licenseFile
    ? readFileSync(join(dir, licenseFile), 'utf8').trim()
    : `License: ${pkg.license ?? 'unknown'}. Copyright: ${author ?? 'unknown'}. (The package ships no license file.)`
  return `## ${pkg.name} ${pkg.version}\n\n${text}\n`
})
writeFileSync(
  'dist/THIRD_PARTY_LICENSES.md',
  `# Third-party licenses\n\ndist/runtime/start.js contains code from these packages.\n\n${sections.join('\n')}`,
)

console.log(`✔ dist/runtime/start.js: ${bundle.length} characters, with code from ${dirs.length} packages`)
console.log('✔ dist/mockServiceWorker.mjs copied from msw ' + JSON.parse(readFileSync(join(mswDir, 'package.json'), 'utf8')).version)
