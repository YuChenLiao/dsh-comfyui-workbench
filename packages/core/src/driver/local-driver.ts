/**
 * `LocalDriver`：将本地工作流仓库、本地 `ComfyClient` / `ComfySupervisor`、
 * `RunRegistry`、资产扫描索引、素材注册表与终端输出收口为标准 `WorkbenchDriver`。
 */
import fs from 'node:fs'
import path from 'node:path'

import { isAuthorized } from '../authz/authorize.js'
import { rootsOf } from '../authz/roots.js'
import type { HostRootDirs } from '../authz/roots.js'
import { auditWorkflows } from '../comfy/audit.js'
import type { ComfyClient } from '../comfy/client.js'
import { bootstrapWorkflows, diffusionModelsOf, enumOf, runDoctor } from '../comfy/doctor.js'
import { discoverComfyInstances } from '../comfy/discover.js'
import { availableModels, missingModels, suggestModels } from '../comfy/models.js'
import type { TerminalBuffer } from '../comfy/output-buffer.js'
import type { ComfySupervisor } from '../comfy/supervisor.js'
import type { ObjectInfo } from '../comfy/types.js'
import type { Settings } from '../foundation/config.js'
import type { HostContractIssue } from '../foundation/contract-error.js'
import type { LoggerLike } from '../foundation/logger.js'
import { foldPathCase, isExcludedPath } from '../foundation/paths.js'
import { materialPackV1Schema } from '../materials/registry.js'
import type { MaterialRegistry } from '../materials/types.js'
import type { RunRegistry } from '../run/registry.js'
import { applyOverrides } from '../run/overrides.js'
import { submitWorkflow, waitForRun } from '../run/runner.js'
import {
  buildSurface,
  commitWorkflowBundle,
  detectFormat,
  enrichSurfaceWithObjectInfo,
  exportWorkflowBundle,
  hashWorkflow,
  importWorkflowValue,
  listEntries,
  parseWorkflowBundle,
  previewWorkflowBundle,
  readEntry,
  removeWorkflow,
  writeMeta,
  writeSchema,
  writeWorkflow,
  writeWorkflowSkill,
} from '../workflow/index.js'
import type { WorkflowMeta } from '../workflow/types.js'
import type {
  DriverAuditReport,
  DriverPersonalMaterialsOps,
  DriverRootEntry,
  WorkbenchDriver,
} from './types.js'

/** 组件级资产操作委托（由 panel-gallery 挂载后注入，保持 shared/driver 零反向组件依赖）。 */
export interface LocalAssetsDelegate {
  listItems: (roots: readonly DriverRootEntry[], query: Record<string, unknown>) => Record<string, unknown>
  getMeta: (roots: readonly DriverRootEntry[], assetPath: string) => Record<string, unknown> | undefined
  deleteAsset: (roots: readonly DriverRootEntry[], assetPath: string, trash?: boolean) => Record<string, unknown>
  deleteMany: (roots: readonly DriverRootEntry[], assetPaths: readonly string[], trash?: boolean) => Record<string, unknown>
  listTrash: (roots: readonly DriverRootEntry[]) => Record<string, unknown>
  restoreTrash: (roots: readonly DriverRootEntry[], id: string) => Record<string, unknown>
  emptyTrash: (roots: readonly DriverRootEntry[]) => Record<string, unknown>
  rebuildIndex: (roots: readonly DriverRootEntry[]) => Record<string, unknown>
}

export interface LocalTagsDelegate {
  search: (query: { query?: string; kind?: string; category?: string; limit?: number; offset?: number }) => Record<string, unknown>
  stats: () => Record<string, unknown>
}

/** 可在各组件 entry 激活/卸载时动态挂接的可选委托包。 */
export interface LocalDriverDelegates {
  assets?: LocalAssetsDelegate | undefined
  tags?: LocalTagsDelegate | undefined
  personal?: DriverPersonalMaterialsOps | undefined
  extraRoots?: (() => readonly string[]) | undefined
  hostContractErrors?: (() => readonly HostContractIssue[]) | undefined
}

export interface LocalDriverDeps {
  settings: Settings
  client: ComfyClient
  supervisor: ComfySupervisor
  terminal: TerminalBuffer
  runs: RunRegistry
  workflowsDir: string
  outputDir: string
  uploadsDir: string
  materialRegistry: MaterialRegistry
  /** 宿主层提供的纯目录列表回调（替代在 driver 内直接读 ctx.get）。 */
  resolveHostDirs?: (() => HostRootDirs) | undefined
  assertWritable: (dir: string, sessionDir?: string) => void
  resolveOutputDirFor?: (sessionDir?: string) => string
  logger?: LoggerLike | undefined
  delegates?: LocalDriverDelegates
}

function mergeAuthorizedRoots(
  settings: Settings,
  outputDir: string,
  resolveHostDirs: (() => HostRootDirs) | undefined,
  extraRoots: readonly string[] | undefined,
): DriverRootEntry[] {
  const base = rootsOf({ ...settings, resolvedOutputDir: outputDir }, resolveHostDirs?.())
  if (extraRoots === undefined || extraRoots.length === 0) return base
  const seen = new Set(base.map(r => foldPathCase(r.path)))
  const merged = [...base]
  for (const dir of extraRoots) {
    if (dir === '' || isExcludedPath(dir, settings.excludeRoots)) continue
    const key = foldPathCase(dir)
    if (seen.has(key)) continue
    seen.add(key)
    merged.push({ path: dir, label: 'session-output', kind: 'workspace' })
  }
  return merged
}

export function createLocalDriver(deps: LocalDriverDeps): WorkbenchDriver {
  const {
    settings,
    client,
    supervisor,
    terminal,
    runs,
    workflowsDir,
    outputDir,
    uploadsDir,
    materialRegistry,
    resolveHostDirs,
    assertWritable,
    resolveOutputDirFor,
    logger,
  } = deps
  const delegates: LocalDriverDelegates = deps.delegates ?? {}

  const effectiveRoots = (extraRoots?: readonly string[]): DriverRootEntry[] => {
    const combined = [
      ...(delegates.extraRoots?.() ?? []),
      ...(extraRoots ?? []),
    ]
    return mergeAuthorizedRoots(settings, outputDir, resolveHostDirs, combined)
  }

  const readWorkflowCount = (): number => {
    try {
      return fs.readdirSync(workflowsDir)
        .filter(name => name.endsWith('.json') && !name.endsWith('.meta.json') && !name.endsWith('.schema.json'))
        .length
    } catch {
      return 0
    }
  }

  return {
    mode: 'local',
    capabilities: {
      graphEdit: true,
      localService: true,
      wsPreview: true,
      workflowBundle: true,
      objectInfo: true,
    },

    workflows: {
      list: async options => {
        const listed = listEntries(workflowsDir)
        let available = null
        try {
          const info = await client.objectInfo(options?.refresh === true, {
            timeoutMs: options?.timeoutMs ?? 2_000,
            skipEnsure: true,
          })
          available = availableModels(info)
        } catch {
          available = null
        }
        return { ...listed, available }
      },

      get: workflowId => readEntry(workflowsDir, workflowId),

      inspect: async (workflowId, options) => {
        const entry = readEntry(workflowsDir, workflowId)
        if (entry === undefined) return undefined

        let surface = entry.surface
        let missingNodes: string[] = []
        let absentModels: string[] = []
        let suggested: string[] = []

        try {
          const explicitRefresh = options?.refresh === true
          const checkWith = (info: ObjectInfo): void => {
            const known = new Set(Object.keys(info))
            if (known.size === 0) return
            surface = enrichSurfaceWithObjectInfo(entry.surface, info, entry.workflow)
            missingNodes = [
              ...new Set(
                Object.values(entry.workflow)
                  .map(node => String(node.class_type ?? ''))
                  .filter(name => name !== '' && !known.has(name)),
              ),
            ]
            const available = availableModels(info)
            absentModels = missingModels(surface.models, available)
            if (absentModels.length > 0) {
              const primary = surface.models.find(m => m.primary === true) ?? surface.models[0]
              suggested = suggestModels(available, primary?.kind ?? 'checkpoint')
            } else {
              suggested = []
            }
          }
          const info = await client.objectInfo(explicitRefresh)
          checkWith(info)
          if (!explicitRefresh && client.lastInfoWasCached && (missingNodes.length > 0 || absentModels.length > 0)) {
            checkWith(await client.objectInfo(true))
          }
        } catch (error) {
          logger?.warn?.(`[driver.workflows.inspect] 预检跳过：${error instanceof Error ? error.message : String(error)}`)
        }

        const schemaStale = entry.schema?.workflowHash !== undefined
          && entry.schema.workflowHash !== surface.workflowHash

        return {
          entry,
          surface,
          missingNodes,
          missingModels: absentModels,
          suggestModels: suggested,
          schemaStale,
        }
      },

      importValue: async (value, options = {}) => {
        const format = detectFormat(value)
        let info: ObjectInfo | undefined
        if (options.fetchObjectInfo !== false) {
          try {
            info = await client.objectInfo(false, { timeoutMs: 3_000, skipEnsure: true })
          } catch {
            info = undefined
          }
        }
        const result = importWorkflowValue(workflowsDir, value, options.name ?? 'workflow', {
          ...(options.overwrite === undefined ? {} : { overwrite: options.overwrite }),
          ...(info === undefined ? {} : { objectInfo: info as Record<string, unknown> }),
        })
        return {
          workflowId: result.id,
          overwritten: result.replaced,
          convertedFromUi: format === 'ui',
        }
      },

      updateMeta: (workflowId, patch, options) => {
        const entry = readEntry(workflowsDir, workflowId)
        if (entry === undefined) throw new Error(`没有这个工作流：${workflowId}`)
        const next: WorkflowMeta = {
          ...(entry.meta ?? {}),
          ...patch,
          ...(options?.updatedBy === undefined ? {} : { updatedBy: options.updatedBy }),
        }
        writeMeta(workflowsDir, workflowId, next)
        return next
      },

      updateSchema: (workflowId, schema, expectHash) => {
        const entry = readEntry(workflowsDir, workflowId)
        if (entry === undefined) throw new Error(`没有这个工作流：${workflowId}`)
        if (expectHash !== entry.surface.workflowHash) {
          throw new Error(`hash_mismatch: 期望 ${entry.surface.workflowHash}，收到 ${expectHash}`)
        }
        const nextSchema = { ...(entry.schema ?? {}), ...schema, workflowHash: entry.surface.workflowHash }
        writeSchema(workflowsDir, workflowId, nextSchema)
        return { schema: nextSchema, workflowHash: entry.surface.workflowHash }
      },

      updateWorkflow: (workflowId, workflow, expectHash) => {
        const entry = readEntry(workflowsDir, workflowId)
        if (entry === undefined) throw new Error(`没有这个工作流：${workflowId}`)
        if (expectHash !== entry.surface.workflowHash) {
          throw new Error(`hash_mismatch: 期望 ${entry.surface.workflowHash}，收到 ${expectHash}`)
        }
        writeWorkflow(workflowsDir, workflowId, workflow)
        return { workflowHash: hashWorkflow(workflow) }
      },

      updateSkill: (workflowId, skill, options) => {
        const entry = readEntry(workflowsDir, workflowId)
        if (entry === undefined) throw new Error(`没有这个工作流：${workflowId}`)
        const written = writeWorkflowSkill(workflowsDir, workflowId, skill, options)
        return {
          skillHash: written.skillHash,
          skillAck: written.skillAck,
          bytes: written.bytes,
          overSoftLimit: written.overSoftLimit,
        }
      },

      exportBundle: workflowId => exportWorkflowBundle(workflowsDir, workflowId),

      importBundle: async (buffer, options = {}) => {
        const parsed = parseWorkflowBundle(buffer)
        if (options.preview === true) {
          let info: ObjectInfo | undefined
          try {
            info = await client.objectInfo(false, { timeoutMs: 3_000, skipEnsure: true })
          } catch {
            info = undefined
          }
          const knownNodes = info === undefined ? null : new Set(Object.keys(info))
          const available = info === undefined ? null : availableModels(info)
          return previewWorkflowBundle(parsed, { knownNodes, availableModels: available, missingModels, suggestModels })
        }
        return commitWorkflowBundle(workflowsDir, parsed, {
          ...(typeof options.workflowId === 'string' ? { workflowId: options.workflowId } : {}),
          ...(options.overwrite === true ? { overwrite: true } : {}),
          ...(options.modelMap !== null && typeof options.modelMap === 'object' && !Array.isArray(options.modelMap)
            ? { modelMap: options.modelMap as Record<string, string> }
            : {}),
        })
      },

      remove: workflowId => removeWorkflow(workflowsDir, workflowId),

      audit: async options => {
        const refresh = options?.refresh === true
        const timeoutMs = options?.timeoutMs ?? 5_000
        return await auditWorkflows({
          workflowsDir,
          client: {
            objectInfo: (force = false) => client.objectInfo(force || refresh, { timeoutMs, skipEnsure: true }),
            get lastInfoWasCached() {
              return client.lastInfoWasCached
            },
          },
        }, { refresh }) as unknown as DriverAuditReport
      },

      bootstrap: async options => {
        let info: unknown = null
        try {
          info = await client.objectInfo(false, { timeoutMs: 3_000, skipEnsure: true })
        } catch {
          info = null
        }
        return bootstrapWorkflows({
          dir: workflowsDir,
          checkpoints: enumOf(info, 'CheckpointLoaderSimple', 'ckpt_name'),
          diffusionModels: diffusionModelsOf(info),
          clips: enumOf(info, 'CLIPLoader', 'clip_name'),
          vaes: enumOf(info, 'VAELoader', 'vae_name'),
          ...(options?.kinds === undefined ? {} : { kinds: options.kinds }),
        })
      },
    },

    runs: {
      list: filter => runs.list(filter),
      get: promptId => runs.get(promptId),
      activeCount: () => runs.activeCount(),
      preview: promptId => runs.preview(promptId),
      submit: async input => {
        const working = structuredClone(input.workflow)
        const surface = buildSurface({ workflowId: input.workflowId, workflow: working })
        const applied = applyOverrides(
          working as Record<string, { class_type?: string; inputs?: Record<string, unknown> }>,
          surface,
          input.vars,
          input.patches === undefined ? undefined : [...input.patches],
        )
        const timeoutMs = input.timeoutMs ?? settings.timeoutMs
        const pollIntervalMs = input.pollIntervalMs ?? settings.pollIntervalMs
        const submitted = await submitWorkflow({
          client,
          workflow: working,
          slots: input.slots,
          vars: applied.vars,
          outputDir: input.outputDir,
          timeoutMs,
          pollIntervalMs,
          workflowId: input.workflowId,
          workflowHash: input.workflowHash,
        })
        runs.submit(submitted.promptId, input.workflowId, input.batchId)
        const outcome = await waitForRun(client, submitted.promptId, {
          timeoutMs,
          pollIntervalMs,
          fallback: {
            outputDir: input.outputDir,
            workflowId: input.workflowId,
            workflowHash: input.workflowHash,
            effective: submitted.effective,
          },
        })
        if ('pending' in outcome) {
          return submitted.notes.length === 0 ? outcome : { ...outcome, notes: submitted.notes }
        }
        runs.update(submitted.promptId, {
          state: 'done',
          finishedAt: Date.now(),
          queuePosition: undefined,
          artifacts: outcome.artifacts.map(artifact => ({
            path: artifact.path,
            bytes: artifact.bytes,
            ...(artifact.width === undefined ? {} : { width: artifact.width }),
            ...(artifact.height === undefined ? {} : { height: artifact.height }),
          })),
        })
        return { ...outcome, notes: [...submitted.notes, ...outcome.notes] }
      },
      recordSubmit: (promptId, workflowId, batchId) => runs.submit(promptId, workflowId, batchId),
      recordUpdate: (promptId, patch) => runs.update(promptId, patch),
      interrupt: () => client.interrupt(),
      free: () => client.free(),
      assertWritable: (dir, sessionDir) => assertWritable(dir, sessionDir),
      resolveOutputDir: sessionDir => (resolveOutputDirFor ? resolveOutputDirFor(sessionDir) : outputDir),
    },

    assets: {
      roots: extraRoots => effectiveRoots(extraRoots),
      isAuthorizedPath: (filePath, extraRoots) => {
        const roots = effectiveRoots(extraRoots)
        if (roots.length === 0) return false
        return isAuthorized(path.resolve(filePath), roots)
      },
      listItems: (query, extraRoots) => {
        const roots = effectiveRoots(extraRoots)
        if (delegates.assets === undefined) {
          return { ok: true, items: [], total: 0, merged: true, offset: 0, limit: 60, truncated: false, roots }
        }
        return delegates.assets.listItems(roots, query)
      },
      getMeta: (assetPath, extraRoots) => delegates.assets?.getMeta(effectiveRoots(extraRoots), assetPath),
      deleteAsset: (assetPath, trash = true, extraRoots) => {
        if (delegates.assets === undefined) throw new Error('相册组件（panel.gallery）未启用')
        return delegates.assets.deleteAsset(effectiveRoots(extraRoots), assetPath, trash)
      },
      deleteMany: (assetPaths, trash = true, extraRoots) => {
        if (delegates.assets === undefined) throw new Error('相册组件（panel.gallery）未启用')
        return delegates.assets.deleteMany(effectiveRoots(extraRoots), assetPaths, trash)
      },
      listTrash: extraRoots => {
        if (delegates.assets === undefined) return { ok: true, items: [] }
        return delegates.assets.listTrash(effectiveRoots(extraRoots))
      },
      restoreTrash: (id, extraRoots) => {
        if (delegates.assets === undefined) throw new Error('相册组件（panel.gallery）未启用')
        return delegates.assets.restoreTrash(effectiveRoots(extraRoots), id)
      },
      emptyTrash: extraRoots => {
        if (delegates.assets === undefined) throw new Error('相册组件（panel.gallery）未启用')
        return delegates.assets.emptyTrash(effectiveRoots(extraRoots))
      },
      rebuildIndex: extraRoots => {
        if (delegates.assets === undefined) throw new Error('相册组件（panel.gallery）未启用')
        return delegates.assets.rebuildIndex(effectiveRoots(extraRoots))
      },
    },

    materials: {
      listPacks: () => materialRegistry.listPacks(),
      search: options => materialRegistry.search(options),
      getEntry: ref => materialRegistry.getEntry(ref),
      listCollections: options => materialRegistry.listCollections(options),
      fetchImage: (ref, slot, size) => materialRegistry.fetchImage(ref, slot, size),
      materialize: (ref, slot, size, targetUploadsDir) =>
        materialRegistry.materialize(ref, slot, size, targetUploadsDir ?? uploadsDir),
      schema: () => materialPackV1Schema(),
      uploadsDir: () => uploadsDir,
      personal: () => delegates.personal,
      searchTags: query => delegates.tags?.search(query),
      tagStats: () => delegates.tags?.stats(),
    },

    nodes: {
      baseUrl: () => supervisor.status().baseUrl,
      status: () => supervisor.status(),
      start: () => supervisor.ensureReady(),
      stop: () => supervisor.stop(),
      recheckExternal: () => supervisor.recheckExternal(),
      objectInfo: (refresh = false, options) => client.objectInfo(refresh, options),
      lastInfoWasCached: () => client.lastInfoWasCached,
      systemStats: options => client.systemStats(options),
      queue: () => client.queue(),
      doctor: async options => {
        const refresh = options?.refresh ?? true
        let info: unknown = null
        try {
          info = await client.objectInfo(refresh, { timeoutMs: 2_000, skipEnsure: true })
        } catch {
          info = null
        }
        const hostContractErrors = options?.hostContractErrors ?? delegates.hostContractErrors?.()
        return await runDoctor({
          baseUrl: () => supervisor.status().baseUrl,
          systemStats: () => client.systemStats({ timeoutMs: 2_000, skipEnsure: true }),
          objectInfo: async () => info,
          workflowCount: readWorkflowCount,
          outputDir,
          assertWritable: dir => assertWritable(dir),
          ...(hostContractErrors === undefined ? {} : { hostContractErrors }),
        })
      },
      terminalSince: since => terminal.since(since),
      clearTerminal: () => terminal.clear(),
      discover: () => discoverComfyInstances({ currentBaseUrl: supervisor.status().baseUrl }),
    },
  }
}
