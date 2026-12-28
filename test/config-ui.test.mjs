import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { runInNewContext } from 'node:vm'

import { Config, apply, readConfigValues } from '../index.js'

const logger = { warn() {} }
const pluginRoot = dirname(dirname(new URL(import.meta.url).pathname.replace(/^\/(?:([A-Za-z]):)/, '$1:')))

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-nested-skills-config-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function writeSkill(root, group, name, description) {
  const dir = join(root, group, name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\nBODY`, 'utf8')
}

function fakeControl() {
  const controller = new AbortController()
  return {
    control: {
      invalidated: 0,
      signal: controller.signal,
      invalidate() { this.invalidated += 1 },
    },
  }
}

test('Config exposes validated volatile fields for the detail-page form', () => {
  const defaults = readConfigValues(Config({}))
  assert.equal(defaults.providerName, 'nested-skills')
  assert.equal(defaults.includeDefaultRoots, true)
  assert.equal(defaults.watch, true)
  assert.equal(defaults.watchIntervalMs, 1500)
  assert.equal(defaults.maxDepth, 16)
  assert.equal(defaults.followSymlinks, false)
  assert.equal(defaults.rankOffset, 10)
  assert.equal(defaults.agentsHome, '')
  assert.equal(defaults.dshHome, '')
  assert.deepEqual(defaults.customSkillDirs, [])
  assert.deepEqual(defaults.ignoreDirectories, [])

  const parsed = Config({
    includeDefaultRoots: false,
    watch: false,
    watchIntervalMs: 250,
    maxDepth: 4,
    followSymlinks: true,
    rankOffset: 0,
    agentsHome: '~/agents-home',
    dshHome: '~/dsh-home',
    customSkillDirs: ['D:/skills', '~/more-skills'],
    ignoreDirectories: ['archive'],
  })
  assert.equal(typeof parsed.watch.get, 'function', 'editable fields are references, not one-shot values')
  assert.deepEqual(readConfigValues(parsed), {
    providerName: 'nested-skills',
    includeDefaultRoots: false,
    watch: false,
    watchIntervalMs: 250,
    maxDepth: 4,
    followSymlinks: true,
    rankOffset: 0,
    agentsHome: '~/agents-home',
    dshHome: '~/dsh-home',
    customSkillDirs: ['D:/skills', '~/more-skills'],
    ignoreDirectories: ['archive'],
  })
  assert.throws(() => Config({ maxDepth: 1 }))
  assert.throws(() => Config({ watchIntervalMs: 49 }))
})

test('apply reconfigures the same provider and disables the duplicate global settings page', async (t) => {
  const rootA = tempDir(t)
  const rootB = tempDir(t)
  writeSkill(rootA, 'group', 'skill-a', 'From root A')
  writeSkill(rootB, 'group', 'skill-b', 'From root B')

  const factories = []
  const listeners = new Map()
  const effectDisposers = []
  const settingsCalls = []
  const injectDeps = []
  const fiber = { id: 'nested-skills-fiber' }
  const ctx = {
    logger,
    fiber,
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
    inject(deps, callback) {
      injectDeps.push(deps)
      callback({
        effect(callback) {
          return callback()
        },
        settings: {
          configure(options, owner) {
            settingsCalls.push({ options, owner })
            return () => {}
          },
        },
      })
    },
  }

  const rawConfig = {
    includeDefaultRoots: false,
    customSkillDirs: [rootA],
    watch: false,
  }
  apply(ctx, rawConfig)
  assert.deepEqual(injectDeps, [['settings']])
  assert.deepEqual(settingsCalls, [{ options: { auto: false }, owner: fiber }])
  assert.equal(factories.length, 1)
  assert.equal(listeners.has('loader/volatile-update'), true)

  const { control } = fakeControl()
  const provider = factories[0](control)
  t.after(() => provider.dispose())
  assert.equal(control.invalidated, 0)
  assert.deepEqual((await provider.list()).candidates.map(item => item.name), ['skill-a'])

  rawConfig.customSkillDirs = [rootB]
  listeners.get('loader/volatile-update')()
  assert.equal(factories.length, 1, 'hot update keeps the registered provider object')
  assert.equal(provider.disposed, false)
  assert.equal(control.invalidated, 1)
  assert.deepEqual((await provider.list()).candidates.map(item => item.name), ['skill-b'])

  // A direct provider reconfiguration also resets the watcher.
  const direct = Config({
    includeDefaultRoots: false,
    customSkillDirs: [rootA],
    watch: true,
    watchIntervalMs: 50,
  })
  provider.reconfigure({
    ...readConfigValues(direct),
    ignoreDirectories: new Set(),
    roots: [{ path: rootA, source: 'custom', rank: 310 }],
  })
  assert.ok(provider.timer, 'watch changes start a polling timer')
  provider.reconfigure({
    ...readConfigValues(Config({ includeDefaultRoots: false, customSkillDirs: [rootB], watch: false })),
    ignoreDirectories: new Set(),
    roots: [{ path: rootB, source: 'custom', rank: 310 }],
  })
  assert.equal(provider.timer, undefined, 'disabling watch clears the polling timer')
})

test('client bundle registers visual config on bundle and row detail slots', () => {
  const source = readFileSync(join(pluginRoot, 'client.js'), 'utf8')
  let definition
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(value) { definition = value },
      },
    },
  }
  runInNewContext(source, sandbox)
  assert.equal(definition.id, 'dsh-nested-skills')

  const fakeReact = {
    createElement() { return null },
    useEffect() {},
    useId() { return ':r0:' },
    useState(initial) { return [typeof initial === 'function' ? initial() : initial, () => {}] },
    useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot() },
  }
  const plugin = definition.factory(id => {
    assert.equal(id, 'react')
    return fakeReact
  })
  assert.deepEqual(Array.from(plugin.inject), ['slots', 'configForms'])

  const registrations = []
  const fakeForm = {
    getSnapshot() { return { status: 'ready', value: {}, revision: 1, writable: true } },
    subscribe() { return () => {} },
    mutate() { return Promise.resolve(true) },
  }
  const requestedConfigForms = []
  plugin.apply({
    slots: {
      inject(name, callback) {
        callback()
        return () => {}
      },
      register(spec, component) {
        registrations.push({ spec, component })
        return () => {}
      },
    },
    configForms: {
      get(entryId) {
        requestedConfigForms.push(entryId)
        return fakeForm
      },
    },
  })
  assert.equal(registrations.length, 2)
  assert.deepEqual(requestedConfigForms, ['nested-skills'])
  assert.equal(registrations[0].spec.name, 'plugins.bundle.config')
  assert.equal(registrations[0].spec.id, 'dsh-nested-skills-bundle-config')
  assert.equal(registrations[0].spec.key, 'dsh-nested-skills')
  assert.equal(registrations[0].spec.inject().configForm, fakeForm)
  assert.equal(registrations[1].spec.name, 'plugins.row.config')
  assert.equal(registrations[1].spec.id, 'dsh-nested-skills-row-config')
  assert.equal(registrations[1].spec.key, 'dsh-nested-skills#nested-skills')
  assert.equal(typeof registrations[0].component, 'function')

  const pkg = JSON.parse(readFileSync(join(pluginRoot, 'package.json'), 'utf8'))
  assert.equal(pkg.exports['./client'], './client.js')
  assert.ok(pkg.files.includes('client.js'))
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.equal(pkg.dsh.client.immediately, true)
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-plugin-manager'))
  assert.ok(pkg.dependencies['@deepseek-ai/schemastery'])
})
