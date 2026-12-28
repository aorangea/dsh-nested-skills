# dsh-nested-skills

让 DSH 在本地技能根目录下**递归加载嵌套的 `SKILL.md`**。

DSH 内置的文件系统技能 provider 只看根目录的第一层，例如：

```text
~/.dsh/skills/foo/SKILL.md
~/.agents/skills/foo/SKILL.md
~/.agents/skills/foo.md
```

因此 `~/.agents/skills/<分类>/<技能>/SKILL.md` 这种更深层的技能不会出现在技能清单里。本插件注册一个独立的 host 技能 provider，专门补上这一层：

```text
~/.agents/skills/arkcli/arkctl/SKILL.md                  ✅ 深度 2
~/.agents/skills/self-skills/forum/SKILL.md              ✅ 深度 2
~/.agents/skills/category/group/more/SKILL.md            ✅ 深度 3+
~/.agents/skills/top/SKILL.md                            ❌ 仍由内置 provider 负责，避免重复
```

## 默认行为

无需任何配置，插件启用后会自动扫描：

| 根目录 | 来源 `source` | 优先级 `rank` |
| --- | --- | --- |
| `~/.dsh/skills` | `user-dsh` | 410 |
| `~/.agents/skills` | `user-agents` | 510 |
| `customSkillDirs` 中的每个目录 | `custom` | 310 |

规则：

- 只有相对根目录深度 **≥ 2** 的 `<目录>/SKILL.md` 会被本插件收录；第 1 层继续交给内置 provider，避免同一个技能出现两次。
- 找到一个技能的 `SKILL.md` 后仍会继续向下扫描，因此技能目录里还可以嵌套子技能。
- `SKILL.md` 的 frontmatter 规则与 DSH 内置实现一致：`name`/`description` 必填、名称需为 kebab-case、支持 `whenToUse`、`metadata`、`disable-model-invocation`、`user-invocable`；旧字段名和非法布尔值会被跳过并输出警告。
- 技能正文不在清单阶段缓存：每次真正加载技能时都从磁盘重新读取，所以只改正文时无需刷新清单。
- 默认每 `1500ms` 检查一次候选文件的变化信号；模型使用 `write`/`edit` 工具写到嵌套 `SKILL.md` 时会立即触发清单失效刷新。
- 默认忽略 `.git`、`node_modules`、`.system`、`.sync_temp_dir` 目录，且不跟随目录符号链接。

## 在插件详情页可视化配置

插件安装并启用后，在 DSH 的「插件」页面打开 **dsh-nested-skills** 或其 `nested-skills` 条目，即可直接在详情页配置：

- 是否包含默认技能根目录
- 是否监听文件变化、监听间隔、最大扫描深度
- 是否跟随符号链接、来源排序偏移
- Agents 主目录、DSH 主目录、自定义技能根目录（每行一个目录）
- 额外忽略的目录名（每行一个）

点「保存并应用」后会写入 profile 配置并热更新当前运行中的 provider，无需重启 DSH；点「恢复默认」会移除界面管理的字段覆盖，恢复为下面表格中的默认值。`providerName` 是技能注册表中的 provider 身份，不放在可视化表单里，修改它需要重启插件。

## 配置文件方式（可选）

在 DSH 的 profile / bundle 配置中给 `nested-skills` 这个插件条目传 `config`：

```yaml
- id: nested-skills
  name: dsh-nested-skills
  config:
    includeDefaultRoots: true
    customSkillDirs:
      - 'D:/my-skills'
      - '~/shared/skills'
    watch: true
    watchIntervalMs: 1500
    maxDepth: 16
    rankOffset: 10
    followSymlinks: false
    ignoreDirectories:
      - '.git'
      - 'node_modules'
      - '.system'
      - '.sync_temp_dir'
```

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `providerName` | `nested-skills` | 注册到 `ctx.skills` 的 provider 名称 |
| `includeDefaultRoots` | `true` | 是否扫描 `~/.dsh/skills` 与 `~/.agents/skills` |
| `agentsHome` | `DSH_AGENTS_HOME` 或 `~/.agents` | agents 根目录；实际技能根为 `<agentsHome>/skills` |
| `dshHome` | `DSH_HOME` 或 `~/.dsh` | DSH 根目录；实际技能根为 `<dshHome>/skills` |
| `customSkillDirs` | `[]` | 额外的本地技能根；支持 `~` 展开 |
| `watch` | `true` | 是否启用轮询变化检测 |
| `watchIntervalMs` | `1500` | 轮询间隔，最小 `50` ms |
| `maxDepth` | `16` | 相对根目录的最大递归深度，最小 `2` |
| `rankOffset` | `10` | 叠加到各来源基础 rank 上的偏移；同根下嵌套技能优先级低于顶层技能 |
| `followSymlinks` | `false` | 是否跟随目录符号链接；开启时用 `realpath` 访问集合防止循环 |
| `ignoreDirectories` | 默认忽略列表 | 追加要忽略的目录名（默认项始终保留） |

`DSH_AGENTS_HOME`、`DSH_HOME` 环境变量在显式配置缺失时作为后备。

## 安装

插件安装位置为 `~/.dsh/plugins/dsh-nested-skills`（本机即 `C:\Users\cc134.WORKSTATION\.dsh\plugins\dsh-nested-skills`；仓库内的 `plugins/dsh-nested-skills` 是开发源），通过 profile 的 `link:` 依赖和 `dsh.profile.bundles` 加载：

1. 在插件目录执行 `npm install --no-audit --no-fund` 安装运行时依赖 `yaml` 与 `@deepseek-ai/schemastery`。
2. 在 profile 的 `package.json` 的 `dependencies` 中添加 `"dsh-nested-skills": "link:<插件绝对路径>"`，并把 `dsh-nested-skills` 加入 `dsh.profile.bundles`。
3. 在 profile 的 `node_modules` 下创建指向插件目录的 Junction（`pnpm` 的 `link:` 安装会自动完成这一步）。
4. 同步 `pnpm-lock.yaml` 的 importer 条目或重新执行 profile 安装。
5. 重启 DSH（或让宿主重新加载该 host 插件）后生效。

## 验证

```powershell
cd F:\project\dsh_space\plugins\dsh-nested-skills
npm test
```

单元测试覆盖：嵌套发现与深度规则、忽略目录、frontmatter 解析与非法值跳过、根优先级与去重、`~` 展开、按需读取正文、删除与中止信号、host `fs/observed` 失效联动、缺失根目录后续出现的轮询检测、符号链接开关与环路保护。

## 设计说明

- 不修改 DSH 安装目录中的任何文件，也不依赖内置 provider 的未公开内部实现；仅使用公开的 `ctx.skills.registerProvider(control => provider)` 扩展点和 `list`/`get` 契约。
- 不把逻辑并入 `dsh-model-sync`：后者只负责启动时同步 opencode 模型清单，职责独立，出问题时可以分别启用或回退。
- 所有扫描都限于本机配置的技能根目录，不发网络请求，不写注册表、不创建计划任务。
