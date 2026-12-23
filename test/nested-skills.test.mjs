import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import {
  NestedSkillsProvider,
  apply,
  discoverNestedSkills,
  normalizeConfig,
  parseSkillContent,
} from '../index.js'

const logger = { warn() {} }

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-nested-skills-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function writeSkill(root, parts, frontmatter, body) {
  const file = join(root, ...parts, 'SKILL.md')
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `---\n${frontmatter.trim()}\n---\n${body}`, 'utf8')
  return file
}

function configFor(root, extra = {}) {
  return normalizeConfig({
    includeDefaultRoots: false,
    customSkillDirs: [root],
    watch: false,
    ...extra,
  }, logger)
}

function abortableControl() {
  const controller = new AbortController()
  return {
    control: {
      invalidated: 0,
      signal: controller.signal,
      invalidate() {
        this.invalidated += 1
      },
    },
    controller,
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function waitFor(predicate, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return true
    await sleep(20)
  }
  return predicate()
}

test('discovers only depth >= 2 SKILL.md files and applies frontmatter rules', (t) => {
  const root = tempDir(t)

  // Top-level layouts belong to DSH's built-in provider and must not leak here.
  writeSkill(root, ['top'], 'name: top-skill\ndescription: Top level', 'TOP BODY')
  writeFileSync(join(root, 'flat-skill.md'), '---\nname: flat-skill\ndescription: Flat\n---\nFLAT')

  const deep = writeSkill(root, ['group', 'deep'], [
    'name: deep-skill',
    'description: >',
    '  A deep skill',
    '  for nested tests.',
    'whenToUse: Use when nested skills are needed.',
    'metadata:',
    '  owner:',
    '    team: core',
    '  labels: [nested, local]',
    'disable-model-invocation: "no"',
    'user-invocable: "no"',
  ].join('\n'), '# Deep\nBODY_DEEP')

  writeSkill(root, ['group', 'deep', 'child'], [
    'name: child-skill',
    'description: Nested inside another skill directory',
    'disable-model-invocation: true',
    'user-invocable: "TRUE"',
  ].join('\n'), 'BODY_CHILD')

  writeSkill(root, ['group', 'block'], [
    'name: block-skill',
    'description: |',
    '  line one',
    '  line two',
  ].join('\n'), 'BODY_BLOCK')

  // Ignored directories, invalid names and invalid/unsupported frontmatter.
  writeSkill(root, ['group', 'node_modules', 'hidden'], 'name: hidden-a\ndescription: hidden', 'hidden')
  writeSkill(root, ['group', '.system', 'hidden'], 'name: hidden-b\ndescription: hidden', 'hidden')
  writeSkill(root, ['group', 'vendor', 'skipped'], 'name: skipped-vendor\ndescription: skipped', 'hidden')
  writeSkill(root, ['group', 'bad-name'], 'name: BadName\ndescription: invalid name', 'bad')
  writeSkill(root, ['group', 'legacy'], 'name: legacy\ndescription: legacy\ndisableModelInvocation: true', 'legacy')
  writeSkill(root, ['group', 'legacy-user'], 'name: legacy-user\ndescription: legacy\nuserInvocable: false', 'legacy')
  writeSkill(root, ['group', 'bad-bool'], 'name: bad-bool\ndescription: bad\ndisable-model-invocation: maybe', 'bad')
  writeSkill(root, ['group', 'no-desc'], 'name: no-desc', 'bad')
  writeSkill(root, ['group', 'empty-meta'], 'name: empty-meta\ndescription: Empty metadata\nmetadata: []', 'BODY_META')
  const noFront = join(root, 'group', 'no-front', 'SKILL.md')
  mkdirSync(dirname(noFront), { recursive: true })
  writeFileSync(noFront, 'No frontmatter', 'utf8')

  const config = configFor(root, { ignoreDirectories: ['vendor'] })
  const observation = discoverNestedSkills(config, logger)

  assert.equal(observation.complete, true)
  assert.deepEqual(observation.candidates.map(item => item.name), [
    'block-skill',
    'deep-skill',
    'child-skill',
    'empty-meta',
  ])

  const [block, deepCandidate, child, emptyMeta] = observation.candidates
  assert.equal(block.description, 'line one\nline two\n')
  assert.deepEqual(block.invocation, { modelInvocable: true, userInvocable: true })
  assert.equal(block.provider, 'nested-skills')
  assert.equal(block.source, 'custom')
  assert.equal(block.rank, 310)
  assert.equal(block.locator.path, deep.replace('deep', 'block'))
  assert.equal(block.resourceBase.path, dirname(block.locator.path))
  assert.equal('content' in block, false)
  assert.equal('whenToUse' in block, false)

  assert.equal(deepCandidate.path, deep)
  assert.equal(deepCandidate.description.trim(), 'A deep skill for nested tests.')
  assert.equal(deepCandidate.whenToUse, 'Use when nested skills are needed.')
  assert.deepEqual(deepCandidate.invocation, { modelInvocable: true, userInvocable: false })
  assert.deepEqual(deepCandidate.metadata, {
    owner: { team: 'core' },
    labels: ['nested', 'local'],
  })
  assert.equal(deepCandidate.locator.directory, dirname(deep))

  assert.deepEqual(child.invocation, { modelInvocable: false, userInvocable: true })
  assert.equal('metadata' in emptyMeta, false)

  const shallow = discoverNestedSkills(configFor(root, { maxDepth: 2, ignoreDirectories: ['vendor'] }), logger)
  assert.deepEqual(shallow.candidates.map(item => item.name), ['block-skill', 'deep-skill', 'empty-meta'])
})

test('normalizes default roots, precedence, deduplication and ~ expansion', (t) => {
  const home = tempDir(t)
  const dshHome = join(home, 'dsh')
  const agentsHome = join(home, 'agents')
  const custom = join(home, 'custom')

  const config = normalizeConfig({
    dshHome,
    agentsHome,
    customSkillDirs: [`${custom}`, join(dshHome, 'skills')],
    watch: false,
  }, logger)

  assert.equal(config.providerName, 'nested-skills')
  assert.equal(config.includeDefaultRoots, true)
  assert.equal(config.maxDepth, 16)
  assert.equal(config.watchIntervalMs, 1500)
  assert.equal(config.rankOffset, 10)
  assert.deepEqual(config.roots.map(root => [root.source, root.rank, root.path]), [
    ['custom', 310, custom],
    ['custom', 310, join(dshHome, 'skills')],
    ['user-agents', 510, join(agentsHome, 'skills')],
  ])
  assert.deepEqual([...config.ignoreDirectories].sort(), [
    '.git',
    '.sync_temp_dir',
    '.system',
    'node_modules',
  ])

  const expansion = normalizeConfig({
    agentsHome: '~/my-agents',
    customSkillDirs: ['~/my-skills/one'],
    includeDefaultRoots: false,
  }, logger)
  assert.match(expansion.agentsHome, /my-agents$/)
  assert.match(expansion.roots[0].path, /my-skills[\\/]one$/)
})

test('parseSkillContent matches frontmatter defaults and validation', () => {
  const parsed = parseSkillContent([
    '---',
    'name: parsed-skill',
    'description: Parsed description',
    'whenToUse: ""',
    'metadata:',
    '  flag: true',
    'user-invocable: off',
    '---',
    '  body text  ',
  ].join('\n'), 'some/SKILL.md', logger)

  assert.deepEqual(parsed, {
    name: 'parsed-skill',
    description: 'Parsed description',
    invocation: { modelInvocable: true, userInvocable: false },
    metadata: { flag: true },
    path: 'some/SKILL.md',
    content: 'body text',
  })

  assert.equal(parseSkillContent('no frontmatter', 'x.md', logger), undefined)
  assert.equal(parseSkillContent('---\nname: x\n---\nbody', 'x.md', logger), undefined)
  assert.equal(parseSkillContent('---\nname: x\ndescription: d\nuserInvocable: false\n---\nb', 'x.md', logger), undefined)
  assert.equal(parseSkillContent('---\nname: x\ndescription: d\nuser-invocable: 2\n---\nb', 'x.md', logger), undefined)
  assert.equal(parseSkillContent('---\nname: x\ndescription: d\nmetadata: [1, 2]\n---\nbody', 'x.md', logger).metadata, undefined)

  const crlf = parseSkillContent('---\r\nname: crlf-skill\r\ndescription: CRLF\r\n---\r\nBODY\r\n', 'crlf.md', logger)
  assert.equal(crlf.name, 'crlf-skill')
  assert.equal(crlf.content, 'BODY')
})

test('get reads current bytes on demand and handles edits, deletion and aborts', async (t) => {
  const root = tempDir(t)
  const deep = writeSkill(root, ['group', 'deep'], 'name: deep-skill\ndescription: Original', 'ORIGINAL')
  const config = configFor(root)
  const { control } = abortableControl()
  const provider = new NestedSkillsProvider(config, control, logger)
  t.after(() => provider.dispose())

  const { candidates } = await provider.list()
  assert.equal(candidates.length, 1)
  const candidate = candidates[0]
  assert.equal(candidate.path, deep)

  const first = await provider.get(candidate)
  assert.deepEqual(first, {
    name: 'deep-skill',
    description: 'Original',
    invocation: { modelInvocable: true, userInvocable: true },
    source: 'custom',
    provider: 'nested-skills',
    resourceBase: { kind: 'directory', path: dirname(deep) },
    path: deep,
    content: 'ORIGINAL',
  })

  writeSkill(root, ['group', 'deep'], 'name: deep-skill\ndescription: Original', 'UPDATED WITHOUT CATALOG REFRESH')
  assert.equal((await provider.get(candidate)).content, 'UPDATED WITHOUT CATALOG REFRESH')
  assert.equal((await provider.list()).candidates[0].description, 'Original')

  writeSkill(root, ['group', 'deep'], 'name: deep-skill\ndescription: New description', 'NEW')
  const updated = (await provider.list()).candidates[0]
  assert.equal(updated.description, 'New description')
  assert.equal((await provider.get(updated)).description, 'New description')

  rmSync(deep)
  assert.equal(await provider.get(updated), undefined)

  await assert.rejects(provider.list({ signal: AbortSignal.abort() }), error => error.name === 'AbortError')
  await assert.rejects(provider.get(updated, { signal: AbortSignal.abort() }), error => error.name === 'AbortError')

  provider.dispose()
  assert.equal(await provider.get(candidate), undefined)
})

test('apply registers the provider, cleans up, and connects host file mutations', (t) => {
  const root = tempDir(t)
  writeSkill(root, ['group', 'deep'], 'name: deep-skill\ndescription: Deep', 'DEEP')
  const rawConfig = { includeDefaultRoots: false, customSkillDirs: [root], watch: false }

  const factories = []
  const listeners = new Map()
  const effectDisposers = []
  const ctx = {
    logger,
    skills: {
      registerProvider(factory) {
        factories.push(factory)
        return () => {}
      },
    },
    effect(callback) {
      effectDisposers.push(callback())
      return () => {}
    },
    on(event, listener) {
      listeners.set(event, listener)
      return () => {}
    },
  }

  apply(ctx, rawConfig)
  assert.equal(factories.length, 1)
  assert.equal(listeners.has('fs/observed'), true)

  const { control } = abortableControl()
  const provider = factories[0](control)
  t.after(() => provider.dispose())

  const onObserved = listeners.get('fs/observed')
  onObserved({ displayPath: join(root, 'group', 'deep', 'SKILL.md') }, undefined, { name: 'write' })
  assert.equal(control.invalidated, 1)
  onObserved({ displayPath: join(root, 'group', 'deep', 'SKILL.md') }, undefined, { name: 'read' })
  assert.equal(control.invalidated, 1)
  onObserved({ displayPath: join(root, 'group', 'deep', 'SKILL.md') }, undefined, { name: 'write', host: 'other' })
  assert.equal(control.invalidated, 1)
  onObserved({ displayPath: join(root, 'top-level', 'SKILL.md') }, undefined, { name: 'edit' })
  assert.equal(control.invalidated, 1)
  onObserved({ displayPath: join(root, 'group', 'deep', 'references', 'notes.md') }, undefined, { name: 'edit' })
  assert.equal(control.invalidated, 1)
  onObserved({ displayPath: join(root, 'group', 'node_modules', 'x', 'SKILL.md') }, undefined, { name: 'edit' })
  assert.equal(control.invalidated, 1)

  for (const dispose of effectDisposers) dispose()
  assert.equal(provider.disposed, true)
  onObserved({ displayPath: join(root, 'group', 'deep', 'SKILL.md') }, undefined, { name: 'write' })
  assert.equal(control.invalidated, 1)
})

test('watcher detects nested skill creation under a previously missing root', async (t) => {
  const root = join(tempDir(t), 'future-root')
  const config = configFor(root, { watch: true, watchIntervalMs: 50 })
  const { control } = abortableControl()
  const provider = new NestedSkillsProvider(config, control, logger)
  t.after(() => provider.dispose())

  assert.deepEqual((await provider.list()).candidates, [])
  assert.equal(await waitFor(() => control.invalidated > 0, 150), false)

  writeSkill(root, ['group', 'first'], 'name: first-skill\ndescription: First', 'FIRST')
  assert.equal(await waitFor(() => control.invalidated >= 1), true)
  assert.equal(control.invalidated, 1)
  assert.deepEqual((await provider.list()).candidates.map(item => item.name), ['first-skill'])

  writeSkill(root, ['group', 'second'], 'name: second-skill\ndescription: Second', 'SECOND')
  assert.equal(await waitFor(() => control.invalidated >= 2), true)
  assert.equal(control.invalidated, 2)

  provider.dispose()
  await sleep(120)
  assert.equal(control.invalidated, 2)
})

test('followSymlinks is opt-in and cycle-safe', (t) => {
  const root = tempDir(t)
  writeSkill(root, ['group', 'real'], 'name: real-skill\ndescription: Real', 'REAL')
  mkdirSync(join(root, 'group', 'loop'), { recursive: true })
  try {
    // Directory symlinks require privileges on Windows; skip the assertion when unavailable.
    const linkType = process.platform === 'win32' ? 'junction' : 'dir'
    symlinkSync(join(root, 'group', 'real'), join(root, 'group', 'linked'), linkType)
    symlinkSync(root, join(root, 'group', 'loop', 'back'), linkType)
  } catch {
    t.skip('directory symlinks are not permitted in this environment')
    return
  }

  const withoutLinks = discoverNestedSkills(configFor(root), logger)
  assert.deepEqual(withoutLinks.candidates.map(item => item.name), ['real-skill'])

  const withLinks = discoverNestedSkills(configFor(root, { followSymlinks: true }), logger)
  assert.equal(withLinks.complete, true)
  assert.deepEqual(withLinks.candidates.map(item => item.name), ['real-skill', 'real-skill'])
})
