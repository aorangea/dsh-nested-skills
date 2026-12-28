/**
 * dsh-nested-skills — recursively load nested DSH skills from local skill roots.
 *
 * DSH's built-in filesystem provider intentionally scans only the top level of
 * each skill root (`<root>/<skill>/SKILL.md` and `<root>/<name>.md`). This
 * provider fills the following gap: `**\/SKILL.md` below a configured root,
 * starting at depth 2, becomes a normal DSH skill candidate. Top-level entries
 * stay owned by the built-in provider so this plugin never duplicates them.
 *
 * @module dsh-nested-skills
 */

import {
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
} from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path'
import z from '@deepseek-ai/schemastery'
import { parse as parseYaml } from 'yaml'

/** Cordis plugin name. */
export const name = 'dsh-nested-skills'

/** The skills registry must exist before this provider can register itself. */
export const inject = ['skills']

const SKILL_FILE = 'SKILL.md'
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const RANKS = { custom: 300, 'user-dsh': 400, 'user-agents': 500 }
const DEFAULT_IGNORED_DIRS = ['.git', 'node_modules', '.system', '.sync_temp_dir']

const DEFAULTS = {
  providerName: 'nested-skills',
  includeDefaultRoots: true,
  watch: true,
  watchIntervalMs: 1500,
  maxDepth: 16,
  followSymlinks: false,
  rankOffset: 10,
}

const VOLATILE_CONFIG_KEYS = [
  'includeDefaultRoots',
  'watch',
  'watchIntervalMs',
  'maxDepth',
  'followSymlinks',
  'rankOffset',
  'agentsHome',
  'dshHome',
  'customSkillDirs',
  'ignoreDirectories',
]

/**
 * DSH configuration schema. Editable fields are volatile so the plugin detail
 * page can update the running provider without remounting it. `providerName`
 * stays ordinary because it is the provider's registration identity in the
 * skills registry; changing it reloads the plugin.
 */
export const Config = z.object({
  providerName: z.string().pattern(/^[a-z][a-z0-9-]*$/).default(DEFAULTS.providerName),
  includeDefaultRoots: z.boolean().default(DEFAULTS.includeDefaultRoots).volatile(),
  watch: z.boolean().default(DEFAULTS.watch).volatile(),
  watchIntervalMs: z.number().step(1).min(50).max(600000).default(DEFAULTS.watchIntervalMs).volatile(),
  maxDepth: z.number().step(1).min(2).max(128).default(DEFAULTS.maxDepth).volatile(),
  followSymlinks: z.boolean().default(DEFAULTS.followSymlinks).volatile(),
  rankOffset: z.number().step(1).min(0).max(100000).default(DEFAULTS.rankOffset).volatile(),
  agentsHome: z.string().default('').volatile(),
  dshHome: z.string().default('').volatile(),
  customSkillDirs: z.array(z.string()).default([]).volatile(),
  ignoreDirectories: z.array(z.string()).default([]).volatile(),
})

/** Read the current values behind a schema-parsed (or plain) configuration. */
export function readConfigValues(rawConfig = {}) {
  if (rawConfig === null || rawConfig === undefined) rawConfig = {}
  if (typeof rawConfig !== 'object' || Array.isArray(rawConfig)) {
    throw new TypeError('[dsh-nested-skills] config must be an object')
  }
  const get = key => {
    const field = rawConfig[key]
    return field !== null && typeof field === 'object' && typeof field.get === 'function'
      ? field.get()
      : field
  }
  const raw = { providerName: get('providerName') }
  for (const key of VOLATILE_CONFIG_KEYS) raw[key] = get(key)
  return raw
}

/** Write a non-fatal warning without letting a broken logger break discovery. */
function warn(logger, message) {
  try {
    if (typeof logger?.warn === 'function') {
      logger.warn(message)
      return
    }
  } catch {
    /* fall through to the console */
  }
  try {
    console.warn(message)
  } catch {
    /* noop */
  }
}

function formatError(error) {
  if (error && typeof error === 'object' && 'message' in error) return String(error.message)
  return String(error)
}

function hasCode(error, code) {
  return error && typeof error === 'object' && error.code === code
}

function isAbsentPathError(error) {
  return hasCode(error, 'ENOENT') || hasCode(error, 'ENOTDIR')
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function expandUserPath(value) {
  if (typeof value !== 'string' || value.length === 0) return undefined
  if (value === '~') return resolve(homedir())
  if (value.startsWith('~/') || value.startsWith('~\\')) {
    return resolve(join(homedir(), value.slice(2)))
  }
  return resolve(value)
}

function configArray(value, key, logger) {
  if (value === undefined) return []
  if (typeof value === 'string') return value.length > 0 ? [value] : []
  if (Array.isArray(value)) return value.filter(item => typeof item === 'string' && item.length > 0)
  warn(logger, `[dsh-nested-skills] config.${key} must be a string or string array; ignored`)
  return []
}

/**
 * Normalize user configuration. The plugin deliberately avoids importing a DSH
 * schema package so the bundle stays self-contained and portable.
 *
 * @param {Record<string, unknown>} [raw]
 * @param {{ warn(message: string): void }} [logger]
 */
export function normalizeConfig(raw = {}, logger = console) {
  if (raw === null || raw === undefined) raw = {}
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TypeError('[dsh-nested-skills] config must be an object')
  }

  let providerName = nonEmptyString(raw.providerName) ?? DEFAULTS.providerName
  let includeDefaultRoots = raw.includeDefaultRoots !== false
  let watch = raw.watch !== false
  let followSymlinks = raw.followSymlinks === true
  let rankOffset = raw.rankOffset
  if (!Number.isInteger(rankOffset) || rankOffset < 0) {
    if (rankOffset !== undefined) {
      warn(logger, `[dsh-nested-skills] config.rankOffset must be a non-negative integer; using ${DEFAULTS.rankOffset}`)
    }
    rankOffset = DEFAULTS.rankOffset
  }

  let maxDepth = raw.maxDepth
  if (!Number.isInteger(maxDepth) || maxDepth < 2) {
    if (maxDepth !== undefined) {
      warn(logger, `[dsh-nested-skills] config.maxDepth must be an integer >= 2; using ${DEFAULTS.maxDepth}`)
    }
    maxDepth = DEFAULTS.maxDepth
  }

  let watchIntervalMs = raw.watchIntervalMs
  if (!Number.isInteger(watchIntervalMs) || watchIntervalMs < 50) {
    if (watchIntervalMs !== undefined) {
      warn(logger, `[dsh-nested-skills] config.watchIntervalMs must be an integer >= 50; using ${DEFAULTS.watchIntervalMs}`)
    }
    watchIntervalMs = DEFAULTS.watchIntervalMs
  }

  const ignored = new Set(DEFAULT_IGNORED_DIRS)
  for (const item of configArray(raw.ignoreDirectories, 'ignoreDirectories', logger)) ignored.add(item)

  const agentsHome = expandUserPath(
    nonEmptyString(raw.agentsHome)
      ?? nonEmptyString(process.env.DSH_AGENTS_HOME)
      ?? join(homedir(), '.agents'),
  )
  const dshHome = expandUserPath(
    nonEmptyString(raw.dshHome)
      ?? nonEmptyString(process.env.DSH_HOME)
      ?? join(homedir(), '.dsh'),
  )

  /** @type {{ path: string, source: string, rank: number }[]} */
  const roots = []
  if (includeDefaultRoots) {
    roots.push(
      { path: join(dshHome, 'skills'), source: 'user-dsh', rank: RANKS['user-dsh'] + rankOffset },
      { path: join(agentsHome, 'skills'), source: 'user-agents', rank: RANKS['user-agents'] + rankOffset },
    )
  }
  for (const dir of configArray(raw.customSkillDirs, 'customSkillDirs', logger)) {
    const path = expandUserPath(dir)
    if (path) roots.push({ path, source: 'custom', rank: RANKS.custom + rankOffset })
  }

  // Sort by precedence and collapse identical roots, keeping the lowest rank.
  roots.sort((a, b) => a.rank - b.rank)
  const seen = new Set()
  const uniqueRoots = []
  for (const root of roots) {
    const key = process.platform === 'win32' ? root.path.toLowerCase() : root.path
    if (seen.has(key)) continue
    seen.add(key)
    uniqueRoots.push(root)
  }

  return {
    providerName,
    includeDefaultRoots,
    watch,
    watchIntervalMs,
    maxDepth,
    followSymlinks,
    rankOffset,
    agentsHome,
    dshHome,
    ignoreDirectories: ignored,
    roots: uniqueRoots,
  }
}

/**
 * Walk one root and collect nested `SKILL.md` files (depth >= 2). Absent roots
 * are valid empty roots. Filesystem problems are returned for callers to mark
 * the observation incomplete and to log.
 */
function collectSkillFiles(root, config, signal) {
  const files = []
  const problems = []
  const visited = config.followSymlinks ? new Set() : undefined

  let rootStat
  try {
    rootStat = statSync(root.path)
  } catch (error) {
    if (isAbsentPathError(error)) return { files, problems }
    problems.push({ path: root.path, code: error.code ?? 'STAT', message: formatError(error) })
    return { files, problems }
  }
  if (!rootStat.isDirectory()) {
    problems.push({ path: root.path, code: 'NOT_DIRECTORY', message: 'skill root is not a directory' })
    return { files, problems }
  }

  const walk = (directory, depth) => {
    signal?.throwIfAborted()

    if (visited) {
      let real
      try {
        real = realpathSync(directory)
      } catch (error) {
        if (!isAbsentPathError(error)) {
          problems.push({ path: directory, code: error.code ?? 'REALPATH', message: formatError(error) })
        }
        return
      }
      if (visited.has(real)) return
      visited.add(real)
    }

    let entries
    try {
      entries = readdirSync(directory, { withFileTypes: true })
        .sort((a, b) => a.name.localeCompare(b.name))
    } catch (error) {
      if (!isAbsentPathError(error)) {
        problems.push({ path: directory, code: error.code ?? 'READDIR', message: formatError(error) })
      }
      return
    }

    for (const entry of entries) {
      signal?.throwIfAborted()
      if (config.ignoreDirectories.has(entry.name)) continue

      let childIsDirectory = entry.isDirectory()
      if (entry.isSymbolicLink()) {
        if (!config.followSymlinks) continue
        const fullPath = join(directory, entry.name)
        try {
          childIsDirectory = statSync(fullPath).isDirectory()
        } catch (error) {
          if (!isAbsentPathError(error)) {
            problems.push({ path: fullPath, code: error.code ?? 'STAT', message: formatError(error) })
          }
          continue
        }
      }
      if (!childIsDirectory) continue

      const child = join(directory, entry.name)
      const childDepth = depth + 1

      if (childDepth >= 2) {
        const file = join(child, SKILL_FILE)
        try {
          const info = statSync(file)
          if (info.isFile()) {
            files.push({
              path: file,
              directory: child,
              mtimeMs: info.mtimeMs,
              ctimeMs: info.ctimeMs,
              size: info.size,
            })
          }
        } catch (error) {
          if (!isAbsentPathError(error)) {
            problems.push({ path: file, code: error.code ?? 'STAT', message: formatError(error) })
          }
        }
      }

      if (childDepth < config.maxDepth) walk(child, childDepth)
    }
  }

  walk(root.path, 0)
  return { files, problems }
}

/**
 * Parse YAML frontmatter using the same structure as DSH's built-in provider.
 * Returns undefined when the document has no valid frontmatter block.
 */
function parseFrontmatter(raw) {
  const firstLineEnd = raw.indexOf('\n')
  if (firstLineEnd < 0) return undefined
  const firstLine = raw.slice(0, firstLineEnd).replace(/\r$/, '')
  if (firstLine !== '---') return undefined

  const start = firstLineEnd + 1
  let lineStart = start
  while (lineStart <= raw.length) {
    const nextNewline = raw.indexOf('\n', lineStart)
    const lineEnd = nextNewline < 0 ? raw.length : nextNewline
    const line = raw.slice(lineStart, lineEnd).replace(/\r$/, '')
    if (line === '---') {
      const parsed = parseYaml(raw.slice(start, lineStart))
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
      return {
        data: parsed,
        body: raw.slice(nextNewline < 0 ? raw.length : nextNewline + 1),
      }
    }
    if (nextNewline < 0) return undefined
    lineStart = nextNewline + 1
  }
  return undefined
}

function stringField(data, key) {
  const value = data[key]
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function optionalString(data, key) {
  const value = data[key]
  return typeof value === 'string' && value.length > 0 ? { [key]: value } : {}
}

function optionalMetadata(data) {
  const value = data.metadata
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return { metadata: value }
  }
  return {}
}

function rejectLegacyInvocationKey(data, legacy, canonical) {
  if (Object.hasOwn(data, legacy)) {
    throw new Error(`frontmatter field "${legacy}" is unsupported; use "${canonical}"`)
  }
}

function frontmatterBoolean(data, key) {
  if (!Object.hasOwn(data, key)) return undefined
  const value = data[key]
  if (typeof value === 'boolean') return value
  if (value === 1 || value === '1') return true
  if (value === 0 || value === '0') return false
  if (typeof value === 'string') {
    switch (value.toLowerCase()) {
      case 'true':
      case 'yes':
      case 'on':
        return true
      case 'false':
      case 'no':
      case 'off':
        return false
    }
  }
  throw new TypeError(`frontmatter field "${key}" must be a boolean`)
}

function parseInvocationPolicy(data) {
  rejectLegacyInvocationKey(data, 'disableModelInvocation', 'disable-model-invocation')
  rejectLegacyInvocationKey(data, 'modelInvocable', 'disable-model-invocation')
  rejectLegacyInvocationKey(data, 'userInvocable', 'user-invocable')
  const disableModelInvocation = frontmatterBoolean(data, 'disable-model-invocation')
  const userInvocable = frontmatterBoolean(data, 'user-invocable')
  return {
    modelInvocable: disableModelInvocation !== true,
    userInvocable: userInvocable !== false,
  }
}

/**
 * Parse SKILL.md source into the normalized fields shared by candidates and
 * definitions. Invalid skill files are skipped with a warning.
 *
 * @param {string} raw
 * @param {string} [path]
 * @param {{ warn(message: string): void }} [logger]
 */
export function parseSkillContent(raw, path = '<skill>', logger = console) {
  if (typeof raw !== 'string') return undefined
  let parsed
  try {
    parsed = parseFrontmatter(raw)
  } catch (error) {
    warn(logger, `[dsh-nested-skills] skill file ${path} ignored: invalid YAML frontmatter: ${formatError(error)}`)
    return undefined
  }
  if (!parsed) {
    warn(logger, `[dsh-nested-skills] skill file ${path} ignored: missing YAML frontmatter`)
    return undefined
  }

  const skillName = stringField(parsed.data, 'name')
  const description = stringField(parsed.data, 'description')
  if (skillName === undefined || description === undefined) {
    warn(logger, `[dsh-nested-skills] skill file ${path} ignored: frontmatter requires name and description`)
    return undefined
  }
  if (!SKILL_NAME.test(skillName)) {
    warn(logger, `[dsh-nested-skills] skill file ${path} ignored: invalid skill name "${skillName}"`)
    return undefined
  }

  let invocation
  try {
    invocation = parseInvocationPolicy(parsed.data)
  } catch (error) {
    warn(logger, `[dsh-nested-skills] skill file ${path} ignored: invalid invocation frontmatter: ${formatError(error)}`)
    return undefined
  }

  return {
    name: skillName,
    description,
    ...optionalString(parsed.data, 'whenToUse'),
    invocation,
    ...optionalMetadata(parsed.data),
    path,
    content: parsed.body.trim(),
  }
}

function buildCandidate(parsed, entry, root, providerName) {
  return {
    name: parsed.name,
    description: parsed.description,
    ...parsed.whenToUse !== undefined ? { whenToUse: parsed.whenToUse } : {},
    invocation: parsed.invocation,
    provider: providerName,
    source: root.source,
    rank: root.rank,
    locator: { path: entry.path, directory: entry.directory },
    resourceBase: { kind: 'directory', path: entry.directory },
    path: entry.path,
    ...parsed.metadata !== undefined ? { metadata: parsed.metadata } : {},
  }
}

/**
 * Discover nested skills under every configured root.
 *
 * @param {ReturnType<typeof normalizeConfig>} config
 * @param {{ warn(message: string): void }} [logger]
 * @param {AbortSignal} [signal]
 * @returns {{ candidates: object[], complete: boolean }}
 */
export function discoverNestedSkills(config, logger = console, signal) {
  const candidates = []
  let complete = true

  for (const root of config.roots) {
    signal?.throwIfAborted()
    const { files, problems } = collectSkillFiles(root, config, signal)
    for (const problem of problems) {
      complete = false
      warn(logger, `[dsh-nested-skills] failed to scan ${problem.path} (${problem.code}): ${problem.message}`)
    }

    for (const entry of files) {
      signal?.throwIfAborted()
      let raw
      try {
        raw = readFileSync(entry.path, 'utf8')
      } catch (error) {
        complete = false
        warn(logger, `[dsh-nested-skills] failed to read nested skill file ${entry.path}: ${formatError(error)}`)
        continue
      }
      const parsed = parseSkillContent(raw, entry.path, logger)
      if (!parsed) continue
      candidates.push(buildCandidate(parsed, entry, root, config.providerName))
    }
  }

  return { candidates, complete }
}

function buildSignature(config) {
  const parts = []
  for (const root of config.roots) {
    let result
    try {
      result = collectSkillFiles(root, config)
    } catch (error) {
      parts.push(`X|${root.path}|${formatError(error)}`)
      continue
    }
    for (const file of result.files) {
      parts.push(`F|${root.path}|${file.path}|${file.mtimeMs}|${file.ctimeMs}|${file.size}`)
    }
    for (const problem of result.problems) {
      parts.push(`E|${root.path}|${problem.path}|${problem.code}`)
    }
  }
  return parts.join('\n')
}

function mutationToolName(actor) {
  if (actor === undefined || actor === null || !('name' in actor)) return undefined
  if ('host' in actor && actor.host !== undefined) return undefined
  return actor.name === 'edit' || actor.name === 'write' ? actor.name : undefined
}

function isPotentialSkillMutation(filePath, config) {
  const normalized = resolve(filePath)
  if (basename(normalized).toLowerCase() !== SKILL_FILE.toLowerCase()) return false

  for (const root of config.roots) {
    const rel = relative(root.path, normalized)
    if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) continue
    const parts = rel.split(sep)
    if (parts.length < 3) continue
    if (parts.slice(0, -1).some(part => config.ignoreDirectories.has(part))) continue
    return true
  }
  return false
}

/**
 * A DSH skill provider that exposes only nested SKILL.md bundles.
 */
export class NestedSkillsProvider {
  /**
   * @param {ReturnType<typeof normalizeConfig> | (() => ReturnType<typeof normalizeConfig>)} config
   * @param {{ invalidate(): void, signal?: AbortSignal }} control
   * @param {{ warn(message: string): void }} [logger]
   */
  constructor(config, control, logger = console) {
    this.resolveConfig = typeof config === 'function' ? config : () => config
    this.config = this.resolveConfig()
    this.control = control
    this.logger = logger
    this.name = this.config.providerName
    this.disposed = false
    this.timer = undefined
    this.lastSignature = undefined
    this.onAbort = () => this.dispose()

    if (control?.signal) {
      if (control.signal.aborted) {
        this.disposed = true
        return
      }
      control.signal.addEventListener('abort', this.onAbort, { once: true })
    }

    if (this.config.watch) {
      this.lastSignature = this.computeSignature()
      this.schedulePoll()
    }
  }

  /** Apply a freshly normalized configuration without replacing the provider. */
  reconfigure(nextConfig = this.resolveConfig()) {
    if (this.disposed) return
    if (nextConfig.providerName !== this.name) {
      throw new Error(
        `[dsh-nested-skills] cannot rename provider "${this.name}" to "${nextConfig.providerName}" while running`,
      )
    }
    if (this.timer !== undefined) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
    this.config = nextConfig
    this.lastSignature = undefined
    if (nextConfig.watch) {
      this.lastSignature = this.computeSignature()
      this.schedulePoll()
    }
    this.invalidate()
  }

  computeSignature() {
    try {
      return buildSignature(this.config)
    } catch (error) {
      warn(this.logger, `[dsh-nested-skills] failed to compute skill watch signature: ${formatError(error)}`)
      return undefined
    }
  }

  schedulePoll() {
    if (this.disposed) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      this.poll()
      this.schedulePoll()
    }, this.config.watchIntervalMs)
    if (typeof this.timer?.unref === 'function') this.timer.unref()
  }

  poll() {
    if (this.disposed) return
    const next = this.computeSignature()
    if (next === undefined || next === this.lastSignature) return
    this.lastSignature = next
    this.invalidate()
  }

  invalidate() {
    if (this.disposed) return
    try {
      this.control?.invalidate?.()
    } catch (error) {
      warn(this.logger, `[dsh-nested-skills] failed to invalidate the skill catalog: ${formatError(error)}`)
    }
  }

  /**
   * List nested skills on the local host. The built-in filesystem provider keeps
   * ownership of top-level entries; this provider returns only depth >= 2.
   */
  async list(options = {}) {
    options.signal?.throwIfAborted()
    return discoverNestedSkills(this.config, this.logger, options.signal)
  }

  /**
   * Read the skill body from disk on every load, so body edits are visible
   * without restarting or invalidating the catalog.
   */
  async get(candidate, options = {}) {
    options.signal?.throwIfAborted()
    const locator = candidate?.locator
    if (!locator || typeof locator.path !== 'string' || typeof locator.directory !== 'string') {
      throw new TypeError(`[dsh-nested-skills] invalid locator for skill "${candidate?.name ?? '?'}"`)
    }

    let raw
    try {
      raw = await readFile(locator.path, {
        encoding: 'utf8',
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      })
    } catch (error) {
      if (options.signal?.aborted) throw error
      if (isAbsentPathError(error)) return undefined
      throw new Error(
        `[dsh-nested-skills] failed to read skill file ${locator.path}: ${formatError(error)}`,
        { cause: error },
      )
    }

    const parsed = parseSkillContent(raw, locator.path, this.logger)
    if (!parsed) return undefined

    return {
      name: parsed.name,
      description: parsed.description,
      ...parsed.whenToUse !== undefined ? { whenToUse: parsed.whenToUse } : {},
      invocation: parsed.invocation,
      source: candidate.source,
      provider: this.name,
      resourceBase: { kind: 'directory', path: locator.directory },
      path: locator.path,
      ...parsed.metadata !== undefined ? { metadata: parsed.metadata } : {},
      content: parsed.content,
    }
  }

  /**
   * Immediately invalidate when the model's write/edit tool touches a nested SKILL.md.
   */
  observeHostMutation(filePath) {
    if (this.disposed || typeof filePath !== 'string') return
    if (!isPotentialSkillMutation(filePath, this.config)) return
    this.invalidate()
    this.lastSignature = this.computeSignature()
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    if (this.timer !== undefined) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
    this.control?.signal?.removeEventListener('abort', this.onAbort)
  }
}

/**
 * Register the nested-skills provider on `ctx.skills`.
 */
export function apply(ctx, rawConfig = {}) {
  const logger = ctx.logger ?? console
  let config = normalizeConfig(readConfigValues(rawConfig), logger)
  let provider

  ctx.skills.registerProvider((control) => {
    provider?.dispose()
    provider = new NestedSkillsProvider(() => config, control, logger)
    return provider
  })

  ctx.effect(() => () => {
    provider?.dispose()
  }, 'dsh-nested-skills watcher')

  ctx.on('fs/observed', (target, _observation, actor) => {
    if (mutationToolName(actor) === undefined) return
    if (typeof target?.displayPath === 'string') provider?.observeHostMutation(target.displayPath)
  })

  ctx.on('loader/volatile-update', () => {
    config = normalizeConfig(readConfigValues(rawConfig), logger)
    provider?.reconfigure(config)
  })

  // Keep the form on this plugin's detail page instead of duplicating it in
  // the global Settings page.
  if (typeof ctx.inject === 'function') {
    ctx.inject(['settings'], (child) => {
      child.effect(() => child.settings.configure({ auto: false }, ctx.fiber))
    })
  }
}
