window.__ModuleLoader__.load({
  id: 'dsh-nested-skills',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useId, useState, useSyncExternalStore } = React

    const ROW_ID = 'nested-skills'
    const ROW_KEY = 'dsh-nested-skills#nested-skills'
    const BUNDLE_KEY = 'dsh-nested-skills'

    const DEFAULTS = {
      includeDefaultRoots: true,
      watch: true,
      watchIntervalMs: 1500,
      maxDepth: 16,
      followSymlinks: false,
      rankOffset: 10,
      agentsHome: '',
      dshHome: '',
      customSkillDirs: [],
      ignoreDirectories: [],
    }

    const MANAGED_KEYS = Object.keys(DEFAULTS)
    const NUMERIC_FIELDS = {
      watchIntervalMs: { label: '监听间隔', min: 50, max: 600000, unit: '毫秒' },
      maxDepth: { label: '最大扫描深度', min: 2, max: 128 },
      rankOffset: { label: '来源排序偏移', min: 0, max: 100000 },
    }

    const styles = {
      root: {
        display: 'grid',
        gap: '16px',
        paddingTop: '6px',
        color: 'var(--dsw-alias-label-primary, inherit)',
        fontSize: '13px',
      },
      header: { display: 'grid', gap: '5px' },
      title: { margin: 0, fontSize: '15px', fontWeight: 600, lineHeight: 1.4 },
      description: {
        margin: 0,
        color: 'var(--dsw-alias-label-secondary, inherit)',
        opacity: 0.78,
        lineHeight: 1.6,
      },
      section: {
        display: 'grid',
        gap: '14px',
        padding: '16px',
        border: '1px solid var(--dsw-alias-border-l3, rgba(127,127,127,.28))',
        borderRadius: '12px',
        background: 'var(--dsw-alias-bg-layer, transparent)',
      },
      sectionTitle: { margin: 0, fontSize: '13px', fontWeight: 600 },
      grid: {
        display: 'grid',
        gap: '14px 18px',
        gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
      },
      field: { display: 'grid', gap: '6px', alignContent: 'start', minWidth: 0 },
      fieldWide: { display: 'grid', gap: '6px', minWidth: 0 },
      label: { fontWeight: 500, lineHeight: 1.4 },
      hint: {
        color: 'var(--dsw-alias-label-secondary, inherit)',
        opacity: 0.72,
        fontSize: '12px',
        lineHeight: 1.5,
      },
      input: {
        boxSizing: 'border-box',
        width: '100%',
        minHeight: '34px',
        padding: '7px 10px',
        border: '1px solid var(--dsw-alias-border-l3, rgba(127,127,127,.35))',
        borderRadius: '8px',
        background: 'var(--dsw-alias-bg-base, transparent)',
        color: 'inherit',
        font: 'inherit',
        outline: 'none',
      },
      textarea: {
        boxSizing: 'border-box',
        width: '100%',
        padding: '8px 10px',
        border: '1px solid var(--dsw-alias-border-l3, rgba(127,127,127,.35))',
        borderRadius: '8px',
        background: 'var(--dsw-alias-bg-base, transparent)',
        color: 'inherit',
        font: 'inherit',
        lineHeight: 1.55,
        resize: 'vertical',
      },
      switchRow: { display: 'flex', alignItems: 'center', gap: '10px', minHeight: '34px' },
      switchButton: checked => ({
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        flex: '0 0 auto',
        width: '38px',
        height: '22px',
        padding: '2px',
        border: 0,
        borderRadius: '999px',
        background: checked ? 'var(--dsh-accent-color, #4f7cff)' : 'var(--dsw-alias-border-l2, #8a8f98)',
        cursor: 'pointer',
        transition: 'background .15s ease',
      }),
      switchThumb: checked => ({
        display: 'block',
        width: '18px',
        height: '18px',
        borderRadius: '50%',
        background: '#fff',
        boxShadow: '0 1px 3px rgba(0,0,0,.25)',
        transform: checked ? 'translateX(16px)' : 'translateX(0)',
        transition: 'transform .15s ease',
      }),
      actions: {
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '10px',
      },
      primaryButton: {
        padding: '8px 16px',
        border: '1px solid transparent',
        borderRadius: '8px',
        background: 'var(--dsh-accent-color, #4f7cff)',
        color: '#fff',
        fontWeight: 600,
        cursor: 'pointer',
      },
      secondaryButton: {
        padding: '8px 14px',
        border: '1px solid var(--dsw-alias-border-l3, rgba(127,127,127,.35))',
        borderRadius: '8px',
        background: 'transparent',
        color: 'inherit',
        cursor: 'pointer',
      },
      notice: kind => ({
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        padding: '9px 12px',
        borderRadius: '8px',
        border: '1px solid var(--dsw-alias-border-l3, rgba(127,127,127,.28))',
        color: kind === 'error'
          ? 'var(--dsw-alias-label-danger, #c93535)'
          : kind === 'success'
            ? 'var(--dsw-alias-label-positive, #1b7f4b)'
            : 'var(--dsw-alias-label-secondary, inherit)',
        lineHeight: 1.5,
      }),
      unavailable: {
        padding: '18px',
        border: '1px dashed var(--dsw-alias-border-l3, rgba(127,127,127,.35))',
        borderRadius: '10px',
        color: 'var(--dsw-alias-label-secondary, inherit)',
        lineHeight: 1.6,
      },
    }

    function objectValue(value) {
      return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
    }

    function asBoolean(value, fallback) {
      return typeof value === 'boolean' ? value : fallback
    }

    function asText(value, fallback) {
      return typeof value === 'string' ? value : fallback
    }

    function asList(value) {
      return Array.isArray(value) ? value.filter(item => typeof item === 'string') : []
    }

    function listText(value) {
      return asList(value).join('\n')
    }

    function parseList(value) {
      return value
        .split(/\r?\n/)
        .map(item => item.trim())
        .filter(Boolean)
    }

    function draftFromValue(value) {
      const source = objectValue(value)
      return {
        includeDefaultRoots: asBoolean(source.includeDefaultRoots, DEFAULTS.includeDefaultRoots),
        watch: asBoolean(source.watch, DEFAULTS.watch),
        watchIntervalMs: String(source.watchIntervalMs ?? DEFAULTS.watchIntervalMs),
        maxDepth: String(source.maxDepth ?? DEFAULTS.maxDepth),
        followSymlinks: asBoolean(source.followSymlinks, DEFAULTS.followSymlinks),
        rankOffset: String(source.rankOffset ?? DEFAULTS.rankOffset),
        agentsHome: asText(source.agentsHome, DEFAULTS.agentsHome),
        dshHome: asText(source.dshHome, DEFAULTS.dshHome),
        customSkillDirs: listText(source.customSkillDirs),
        ignoreDirectories: listText(source.ignoreDirectories),
      }
    }

    function parseInteger(raw, spec) {
      const text = String(raw).trim()
      if (!/^-?\d+$/.test(text)) throw new Error(`${spec.label}必须是整数`)
      const value = Number(text)
      if (!Number.isSafeInteger(value)) throw new Error(`${spec.label}数值过大`)
      if (value < spec.min || value > spec.max) {
        throw new Error(`${spec.label}必须在 ${spec.min} 到 ${spec.max} 之间`)
      }
      return value
    }

    function buildValues(draft) {
      const values = {
        includeDefaultRoots: Boolean(draft.includeDefaultRoots),
        watch: Boolean(draft.watch),
        followSymlinks: Boolean(draft.followSymlinks),
        agentsHome: draft.agentsHome.trim(),
        dshHome: draft.dshHome.trim(),
        customSkillDirs: parseList(draft.customSkillDirs),
        ignoreDirectories: parseList(draft.ignoreDirectories),
      }
      for (const [key, spec] of Object.entries(NUMERIC_FIELDS)) {
        values[key] = parseInteger(draft[key], spec)
      }
      return values
    }

    function effectiveValue(snapshot, key) {
      const current = objectValue(snapshot.value)
      if (key in current) return current[key]
      return DEFAULTS[key]
    }

    function sameJson(left, right) {
      return JSON.stringify(left) === JSON.stringify(right)
    }

    function hasOwn(object, key) {
      return object !== null && typeof object === 'object'
        && Object.prototype.hasOwnProperty.call(object, key)
    }

    function Switch(props) {
      return h('button', {
        id: props.id,
        type: 'button',
        role: 'switch',
        'aria-checked': props.checked,
        'aria-label': props.label,
        disabled: props.disabled,
        onClick: () => props.onChange(!props.checked),
        style: {
          ...styles.switchButton(props.checked),
          opacity: props.disabled ? 0.55 : 1,
          cursor: props.disabled ? 'not-allowed' : 'pointer',
        },
      }, h('span', { style: styles.switchThumb(props.checked), 'aria-hidden': true }))
    }

    function ToggleField(props) {
      return h('div', { style: styles.field },
        h('div', { style: styles.switchRow },
          h(Switch, {
            id: props.id,
            label: props.label,
            checked: props.checked,
            disabled: props.disabled,
            onChange: props.onChange,
          }),
          h('label', { htmlFor: props.id, style: { ...styles.label, cursor: 'pointer' } }, props.label),
        ),
        props.hint ? h('span', { style: styles.hint }, props.hint) : null,
      )
    }

    function TextField(props) {
      return h('label', { htmlFor: props.id, style: props.wide ? styles.fieldWide : styles.field },
        h('span', { style: styles.label }, props.label),
        h('input', {
          id: props.id,
          type: props.type || 'text',
          inputMode: props.inputMode,
          value: props.value,
          min: props.min,
          max: props.max,
          step: props.step,
          placeholder: props.placeholder,
          disabled: props.disabled,
          autoComplete: 'off',
          spellCheck: false,
          onChange: event => props.onChange(event.target.value),
          style: { ...styles.input, opacity: props.disabled ? 0.6 : 1 },
        }),
        props.hint ? h('span', { style: styles.hint }, props.hint) : null,
      )
    }

    function TextAreaField(props) {
      return h('label', { htmlFor: props.id, style: styles.fieldWide },
        h('span', { style: styles.label }, props.label),
        h('textarea', {
          id: props.id,
          rows: props.rows || 3,
          value: props.value,
          placeholder: props.placeholder,
          disabled: props.disabled,
          spellCheck: false,
          onChange: event => props.onChange(event.target.value),
          style: {
            ...styles.textarea,
            opacity: props.disabled ? 0.6 : 1,
            fontFamily: 'var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)',
            fontSize: '12px',
          },
        }),
        props.hint ? h('span', { style: styles.hint }, props.hint) : null,
      )
    }

    function ConfigView(props) {
      const form = props.form
      const state = form?.state
      const status = state?.status || 'loading'
      const revision = state?.revision
      const idPrefix = 'nested-skills-' + useId().replace(/:/g, '')
      const [draft, setDraft] = useState(() => draftFromValue(state?.value))
      const [busy, setBusy] = useState(false)
      const [notice, setNotice] = useState(null)

      useEffect(() => {
        if (status === 'ready') setDraft(draftFromValue(state?.value))
        setNotice(null)
      }, [status, revision])

      if (props.view === 'summary') {
        return '配置扫描目录、深度、文件监听和排序；保存后热更新，无需重启 DSH。'
      }

      if (!form || !state) {
        return h('div', { style: styles.unavailable }, '配置表单加载中…')
      }

      if (status === 'loading') {
        return h('div', { style: styles.unavailable }, '正在读取当前配置…')
      }

      if (status === 'unavailable') {
        return h('div', { style: styles.unavailable },
          '当前 DSH 未提供这个插件的配置表单。请确认 dsh-nested-skills 已启用并重新加载 DSH。')
      }

      const writable = Boolean(state.writable) && !busy
      const update = (key, value) => {
        setDraft(current => ({ ...current, [key]: value }))
        if (notice) setNotice(null)
      }
      const fieldId = key => idPrefix + '-' + key

      const save = async (event) => {
        event.preventDefault()
        if (!writable) return
        let desired
        try {
          desired = buildValues(draft)
        } catch (error) {
          setNotice({ kind: 'error', text: error.message })
          return
        }
        const ops = []
        for (const key of MANAGED_KEYS) {
          if (!sameJson(desired[key], effectiveValue(state, key))) {
            ops.push({ op: 'set', path: [key], value: desired[key] })
          }
        }
        if (ops.length === 0) {
          setNotice({ kind: 'info', text: '没有需要保存的改动。' })
          return
        }
        setBusy(true)
        setNotice(null)
        try {
          const ok = await form.mutate(ops, state.revision)
          if (ok) {
            setDraft(draftFromValue(desired))
            setNotice({ kind: 'success', text: '已保存并应用到当前运行中的插件。' })
          } else {
            setNotice({ kind: 'error', text: '保存被拒绝：请检查数值范围或稍后重试。' })
          }
        } catch (error) {
          setNotice({ kind: 'error', text: '保存失败：' + (error?.message || String(error)) })
        } finally {
          setBusy(false)
        }
      }

      const resetDefaults = async () => {
        if (!writable) return
        const ops = MANAGED_KEYS
          .filter(key => hasOwn(state.user, key))
          .map(key => ({ op: 'unset', path: [key] }))
        if (ops.length === 0) {
          setDraft(draftFromValue(state.value))
          setNotice({ kind: 'info', text: '当前已经是默认配置。' })
          return
        }
        setBusy(true)
        setNotice(null)
        try {
          const ok = await form.mutate(ops, state.revision)
          if (ok) {
            setNotice({ kind: 'success', text: '已恢复默认配置并立即生效。' })
          } else {
            setNotice({ kind: 'error', text: '恢复默认失败，请稍后重试。' })
          }
        } catch (error) {
          setNotice({ kind: 'error', text: '恢复默认失败：' + (error?.message || String(error)) })
        } finally {
          setBusy(false)
        }
      }

      return h('form', { style: styles.root, onSubmit: save, noValidate: true },
        h('div', { style: styles.header },
          h('h4', { style: styles.title }, '嵌套技能配置'),
          h('p', { style: styles.description },
            '配置 SKILL.md 的扫描范围与监听方式。可编辑项保存后立即热更新；技能来源标识 providerName 属于注册身份，不在此处修改。'),
        ),
        !state.writable
          ? h('div', { style: styles.notice('error') }, '当前配置为只读，暂时无法从界面修改。')
          : null,
        h('section', { style: styles.section, 'aria-label': '扫描与监听' },
          h('h5', { style: styles.sectionTitle }, '扫描与监听'),
          h('div', { style: styles.grid },
            h(ToggleField, {
              id: fieldId('includeDefaultRoots'),
              label: '包含默认技能根目录',
              checked: draft.includeDefaultRoots,
              disabled: !writable,
              onChange: value => update('includeDefaultRoots', value),
              hint: '扫描 ~/.dsh/skills 与 ~/.agents/skills 下至少两级子目录里的 SKILL.md。',
            }),
            h(ToggleField, {
              id: fieldId('watch'),
              label: '监听技能文件变化',
              checked: draft.watch,
              disabled: !writable,
              onChange: value => update('watch', value),
              hint: '轮询检测新增、修改和删除，自动刷新技能目录。',
            }),
            h(TextField, {
              id: fieldId('watchIntervalMs'),
              label: '监听间隔（毫秒）',
              type: 'number',
              inputMode: 'numeric',
              min: NUMERIC_FIELDS.watchIntervalMs.min,
              max: NUMERIC_FIELDS.watchIntervalMs.max,
              step: 1,
              value: draft.watchIntervalMs,
              disabled: !writable || !draft.watch,
              onChange: value => update('watchIntervalMs', value),
              hint: '整数，50–600000；监听关闭时此项不生效。',
            }),
            h(TextField, {
              id: fieldId('maxDepth'),
              label: '最大扫描深度',
              type: 'number',
              inputMode: 'numeric',
              min: NUMERIC_FIELDS.maxDepth.min,
              max: NUMERIC_FIELDS.maxDepth.max,
              step: 1,
              value: draft.maxDepth,
              disabled: !writable,
              onChange: value => update('maxDepth', value),
              hint: '整数，2–128；根目录自身为第 0 层。',
            }),
            h(ToggleField, {
              id: fieldId('followSymlinks'),
              label: '跟随符号链接 / 目录联接',
              checked: draft.followSymlinks,
              disabled: !writable,
              onChange: value => update('followSymlinks', value),
              hint: '默认关闭；开启后会做循环链接检测。',
            }),
            h(TextField, {
              id: fieldId('rankOffset'),
              label: '来源排序偏移',
              type: 'number',
              inputMode: 'numeric',
              min: NUMERIC_FIELDS.rankOffset.min,
              max: NUMERIC_FIELDS.rankOffset.max,
              step: 1,
              value: draft.rankOffset,
              disabled: !writable,
              onChange: value => update('rankOffset', value),
              hint: '非负整数，数值越小优先级越高。',
            }),
          ),
        ),
        h('section', { style: styles.section, 'aria-label': '扫描根目录' },
          h('h5', { style: styles.sectionTitle }, '扫描根目录'),
          h('div', { style: styles.grid },
            h(TextField, {
              id: fieldId('agentsHome'),
              label: 'Agents 主目录',
              value: draft.agentsHome,
              placeholder: '留空则使用 DSH_AGENTS_HOME 或 ~/.agents',
              disabled: !writable,
              wide: true,
              onChange: value => update('agentsHome', value),
              hint: '实际扫描其中的 skills 子目录；支持 ~ 和绝对路径。',
            }),
            h(TextField, {
              id: fieldId('dshHome'),
              label: 'DSH 主目录',
              value: draft.dshHome,
              placeholder: '留空则使用 DSH_HOME 或 ~/.dsh',
              disabled: !writable,
              wide: true,
              onChange: value => update('dshHome', value),
              hint: '实际扫描其中的 skills 子目录；支持 ~ 和绝对路径。',
            }),
          ),
          h(TextAreaField, {
            id: fieldId('customSkillDirs'),
            label: '自定义技能根目录',
            value: draft.customSkillDirs,
            rows: 4,
            disabled: !writable,
            placeholder: '每行一个目录，例如：\nD:\\skills\n~/my-skills',
            onChange: value => update('customSkillDirs', value),
            hint: '每行一个目录，自动忽略空行；支持 ~ 和绝对路径。',
          }),
        ),
        h('section', { style: styles.section, 'aria-label': '忽略目录' },
          h('h5', { style: styles.sectionTitle }, '忽略目录'),
          h(TextAreaField, {
            id: fieldId('ignoreDirectories'),
            label: '额外忽略的目录名',
            value: draft.ignoreDirectories,
            rows: 3,
            disabled: !writable,
            placeholder: '每行一个目录名，例如：\ntemplates\narchive',
            onChange: value => update('ignoreDirectories', value),
            hint: '按目录名匹配，每行一项。.git、node_modules、.system、.sync_temp_dir 始终会被忽略。',
          }),
        ),
        notice ? h('div', {
          role: notice.kind === 'error' ? 'alert' : 'status',
          style: styles.notice(notice.kind),
        }, notice.text) : null,
        h('div', { style: styles.actions },
          h('button', {
            type: 'submit',
            disabled: !writable,
            style: {
              ...styles.primaryButton,
              opacity: !writable ? 0.55 : 1,
              cursor: !writable ? 'not-allowed' : 'pointer',
            },
          }, busy ? '保存中…' : '保存并应用'),
          h('button', {
            type: 'button',
            disabled: !writable,
            onClick: resetDefaults,
            style: {
              ...styles.secondaryButton,
              opacity: !writable ? 0.55 : 1,
              cursor: !writable ? 'not-allowed' : 'pointer',
            },
          }, '恢复默认'),
        ),
      )
    }

    function BundleConfigView(props) {
      const form = props.configForm
      const state = useSyncExternalStore(
        listener => form ? form.subscribe(listener) : () => {},
        () => form ? form.getSnapshot() : undefined,
        () => form ? form.getSnapshot() : undefined,
      )
      if (!form) return h(ConfigView, props)
      return h(ConfigView, {
        ...props,
        form: {
          state,
          mutate: (ops, revision) => form.mutate(ops, revision),
        },
      })
    }

    return {
      inject: ['slots', 'configForms'],
      apply(ctx) {
        // Show the same form directly on the local bundle page and on its row detail page.
        const bundleConfig = ctx.configForms.get(ROW_ID)
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config',
          id: 'dsh-nested-skills-bundle-config',
          key: BUNDLE_KEY,
          inject: () => ({ configForm: bundleConfig }),
        }, BundleConfigView))
        ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
          name: 'plugins.row.config',
          id: 'dsh-nested-skills-row-config',
          key: ROW_KEY,
        }, ConfigView))
      },
    }
  },
})
