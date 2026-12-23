import fs from 'node:fs'
import path from 'node:path'

import { isAuthorized } from '../authz/authorize.js'
import { rootsOf } from '../authz/roots.js'
import type { HostRootDirs } from '../authz/roots.js'
import { auditWorkflows } from '../comfy/audit.js'
import type { ComfyClient } from '../comfy/client.js'
import { bootstrapWorkflows, diffusionModelsOf, enumOf } from '../comfy/doctor.js'
import { availableModels, missingModels, suggestModels } from '../comfy/models.js'
import type { ObjectInfo } from '../comfy/types.js'
import type { Settings } from '../foundation/config.js'
import type { HostContractIssue } from '../foundation/contract-error.js'
import type { LoggerLike } from '../foundation/logger.js'
import { foldPathCase, isExcludedPath } from '../foundation/paths.js'
import { materialPackV1Schema } from '../materials/registry.js'
import type { MaterialRegistry } from '../materials/types.js'
import { applyOverrides } from '../run/overrides.js'
import { attachPromptId, attachSubmitNotes, settleRunError } from '../run/policy.js'
import type { RunRegistry } from '../run/registry.js'
import { recallRun, resumeRun, submitWorkflow, waitForRun } from '../run/runner.js'
import type { PendingRun, RunOutcome } from '../run/runner.js'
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
  DriverAssets,
  DriverAuditReport,
  DriverMaterials,
  DriverPersonalMaterialsOps,
  DriverRootEntry,
  DriverRunPollOptions,
  DriverRuns,
  DriverRunSubmitInput,
  DriverWorkflows,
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

export function mergeAuthorizedRoots(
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

export function readWorkflowCount(workflowsDir: string): number {
  try {
    return fs.readdirSync(workflowsDir)
      .filter(name => name.endsWith('.json') && !name.endsWith('.meta.json') && !name.endsWith('.schema.json'))
      .length
  } catch {
    return 0
  }
}

export function createWorkflowOps(options: {
  workflowsDir: string
  getObjectInfo: (refresh?: boolean, opts?: { timeoutMs?: number; skipEnsure?: boolean }) => Promise<ObjectInfo | undefined>
  lastInfoWasCached?: () => boolean
  logger?: LoggerLike | undefined
  allowObjectInfo?: boolean
}): DriverWorkflows {
  const { workflowsDir, getObjectInfo, lastInfoWasCached, logger } = options
  const allowObjectInfo = options.allowObjectInfo !== false

  return {
    list: async opts => {
      const listed = listEntries(workflowsDir)
      if (!allowObjectInfo) return { ...listed, available: null }
      let available = null
      try {
        const info = await getObjectInfo(opts?.refresh === true, {
          timeoutMs: opts?.timeoutMs ?? 2_000,
          skipEnsure: true,
        })
        if (info !== undefined) available = availableModels(info)
      } catch {
        available = null
      }
      return { ...listed, available }
    },

    get: workflowId => readEntry(workflowsDir, workflowId),

    inspect: async (workflowId, opts) => {
      const entry = readEntry(workflowsDir, workflowId)
      if (entry === undefined) return undefined

      let surface = entry.surface
      let missingNodes: string[] = []
      let absentModels: string[] = []
      let suggested: string[] = []

      if (allowObjectInfo) {
        try {
          const explicitRefresh = opts?.refresh === true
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
          const info = await getObjectInfo(explicitRefresh)
          if (info !== undefined) checkWith(info)
          if (!explicitRefresh && lastInfoWasCached?.() === true && (missingNodes.length > 0 || absentModels.length > 0)) {
            const fresh = await getObjectInfo(true)
            if (fresh !== undefined) checkWith(fresh)
          }
        } catch (error) {
          logger?.warn?.(`[driver.workflows.inspect] 预检跳过：${error instanceof Error ? error.message : String(error)}`)
        }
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

    importValue: async (value, opts = {}) => {
      const format = detectFormat(value)
      let info: ObjectInfo | undefined
      if (allowObjectInfo && opts.fetchObjectInfo !== false) {
        try {
          info = await getObjectInfo(false, { timeoutMs: 3_000, skipEnsure: true })
        } catch {
          info = undefined
        }
      }
      const result = importWorkflowValue(workflowsDir, value, opts.name ?? 'workflow', {
        ...(opts.overwrite === undefined ? {} : { overwrite: opts.overwrite }),
        ...(info === undefined ? {} : { objectInfo: info as Record<string, unknown> }),
      })
      return {
        workflowId: result.id,
        overwritten: result.replaced,
        convertedFromUi: format === 'ui',
      }
    },

    updateMeta: (workflowId, patch, opts) => {
      const entry = readEntry(workflowsDir, workflowId)
      if (entry === undefined) throw new Error(`没有这个工作流：${workflowId}`)
      const next: WorkflowMeta = {
        ...(entry.meta ?? {}),
        ...patch,
        ...(opts?.updatedBy === undefined ? {} : { updatedBy: opts.updatedBy }),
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

    updateSkill: (workflowId, skill, opts) => {
      const entry = readEntry(workflowsDir, workflowId)
      if (entry === undefined) throw new Error(`没有这个工作流：${workflowId}`)
      const written = writeWorkflowSkill(workflowsDir, workflowId, skill, opts)
      return {
        skillHash: written.skillHash,
        skillAck: written.skillAck,
        bytes: written.bytes,
        overSoftLimit: written.overSoftLimit,
      }
    },

    exportBundle: workflowId => exportWorkflowBundle(workflowsDir, workflowId),

    importBundle: async (buffer, opts = {}) => {
      const parsed = parseWorkflowBundle(buffer)
      if (opts.preview === true) {
        let info: ObjectInfo | undefined
        if (allowObjectInfo) {
          try {
            info = await getObjectInfo(false, { timeoutMs: 3_000, skipEnsure: true })
          } catch {
            info = undefined
          }
        }
        const knownNodes = info === undefined ? null : new Set(Object.keys(info))
        const available = info === undefined ? null : availableModels(info)
        return previewWorkflowBundle(parsed, { knownNodes, availableModels: available, missingModels, suggestModels })
      }
      return commitWorkflowBundle(workflowsDir, parsed, {
        ...(typeof opts.workflowId === 'string' ? { workflowId: opts.workflowId } : {}),
        ...(opts.overwrite === true ? { overwrite: true } : {}),
        ...(opts.modelMap !== null && typeof opts.modelMap === 'object' && !Array.isArray(opts.modelMap)
          ? { modelMap: opts.modelMap as Record<string, string> }
          : {}),
      })
    },

    remove: workflowId => removeWorkflow(workflowsDir, workflowId),

    audit: async opts => {
      if (!allowObjectInfo) {
        const listed = listEntries(workflowsDir)
        const enabled = listed.entries.filter(e => e.surface.enabled)
        return {
          ok: true,
          mode: 'cloud-node-override',
          total: enabled.length,
          healthy: enabled.length,
          disabledCount: listed.entries.length - enabled.length,
          dead: [],
          degraded: [],
          skippedFiles: listed.broken,
          note: '当前云端驱动不支持 /object_info 节点预检；仅核验本地模板格式与云端变量槽位。',
        }
      }
      const refresh = opts?.refresh === true
      const timeoutMs = opts?.timeoutMs ?? 5_000
      return await auditWorkflows({
        workflowsDir,
        client: {
          objectInfo: async (force = false) => (await getObjectInfo(force || refresh, { timeoutMs, skipEnsure: true })) ?? {},
          get lastInfoWasCached() {
            return lastInfoWasCached?.() ?? false
          },
        },
      }, { refresh }) as unknown as DriverAuditReport
    },

    bootstrap: async opts => {
      let info: unknown = null
      if (allowObjectInfo) {
        try {
          info = (await getObjectInfo(false, { timeoutMs: 3_000, skipEnsure: true })) ?? null
        } catch {
          info = null
        }
      }
      return bootstrapWorkflows({
        dir: workflowsDir,
        checkpoints: enumOf(info, 'CheckpointLoaderSimple', 'ckpt_name'),
        diffusionModels: diffusionModelsOf(info),
        clips: enumOf(info, 'CLIPLoader', 'clip_name'),
        vaes: enumOf(info, 'VAELoader', 'vae_name'),
        ...(opts?.kinds === undefined ? {} : { kinds: opts.kinds }),
      })
    },
  }
}

export function createAssetsOps(options: {
  settings: Settings
  outputDir: string
  resolveHostDirs?: (() => HostRootDirs) | undefined
  delegates: LocalDriverDelegates
}): DriverAssets {
  const { settings, outputDir, resolveHostDirs, delegates } = options
  const effectiveRoots = (extraRoots?: readonly string[]): DriverRootEntry[] => {
    const combined = [
      ...(delegates.extraRoots?.() ?? []),
      ...(extraRoots ?? []),
    ]
    return mergeAuthorizedRoots(settings, outputDir, resolveHostDirs, combined)
  }

  return {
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
  }
}

export function createMaterialsOps(options: {
  materialRegistry: MaterialRegistry
  uploadsDir: string
  delegates: LocalDriverDelegates
}): DriverMaterials {
  const { materialRegistry, uploadsDir, delegates } = options
  return {
    listPacks: () => materialRegistry.listPacks(),
    search: opts => materialRegistry.search(opts),
    getEntry: ref => materialRegistry.getEntry(ref),
    listCollections: opts => materialRegistry.listCollections(opts),
    fetchImage: (ref, slot, size) => materialRegistry.fetchImage(ref, slot, size),
    materialize: (ref, slot, size, targetUploadsDir) =>
      materialRegistry.materialize(ref, slot, size, targetUploadsDir ?? uploadsDir),
    schema: () => materialPackV1Schema(),
    uploadsDir: () => uploadsDir,
    personal: () => delegates.personal,
    searchTags: query => delegates.tags?.search(query),
    tagStats: () => delegates.tags?.stats(),
  }
}

export function createComfyClientRunsOps(options: {
  client: ComfyClient
  settings: Settings
  runs: RunRegistry
  outputDir: string
  assertWritable: (dir: string, sessionDir?: string) => void
  resolveOutputDirFor?: ((sessionDir?: string) => string) | undefined
  logger?: LoggerLike | undefined
}): DriverRuns {
  const { client, settings, runs, outputDir, assertWritable, resolveOutputDirFor, logger } = options
  return {
    list: filter => runs.list(filter),
    get: promptId => runs.get(promptId),
    activeCount: () => runs.activeCount(),
    preview: promptId => runs.preview(promptId),
    submit: async (input: DriverRunSubmitInput): Promise<RunOutcome | PendingRun> => {
      const working = structuredClone(input.workflow)
      const applied = input.patches !== undefined && input.patches.length > 0
        ? applyOverrides(
          working as Record<string, { class_type?: string; inputs?: Record<string, unknown> }>,
          {
            ...buildSurface({ workflowId: input.workflowId, workflow: working }),
            ...(input.slots.length > 0 ? { inputs: [...input.slots] } : {}),
          },
          input.vars,
          [...input.patches],
        )
        : { vars: input.vars, internal: 0, viaVars: 0 }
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
        ...(input.tags === undefined ? {} : { tags: input.tags }),
      })
      runs.submit(submitted.promptId, input.workflowId, input.batchId, input.callId)
      input.onSubmitted?.(submitted.promptId)
      if (timeoutMs <= 0) {
        return {
          ok: true,
          pending: true,
          promptId: submitted.promptId,
          waitedMs: 0,
          hint: '任务已提交并在后台执行，请不要重复调用 comfyui_run，请直接结束本回合（不要调用 wait_agent / sleep 或循环轮询挂起当前回合）；新回合可用 comfyui_runs 查看进度或传 promptId 续查。',
          effective: submitted.effective,
          ...(submitted.notes.length === 0 ? {} : { notes: submitted.notes }),
        }
      }
      let outcome: RunOutcome | PendingRun
      try {
        outcome = await waitForRun(client, submitted.promptId, {
          timeoutMs,
          pollIntervalMs,
          fallback: {
            outputDir: input.outputDir,
            workflowId: input.workflowId,
            workflowHash: input.workflowHash,
            effective: submitted.effective,
            ...(input.tags === undefined ? {} : { tags: input.tags }),
          },
          signal: input.signal,
          registry: runs,
          progressStream: input.progressStream === true,
          onProgress: input.onProgress,
          logger,
        })
      } catch (error) {
        attachPromptId(error, submitted.promptId)
        attachSubmitNotes(error, submitted.notes)
        settleRunError(runs, submitted.promptId, error)
        throw error
      }
      if ('pending' in outcome) {
        const mergedNotes = [...submitted.notes, ...(outcome.notes ?? [])]
        return {
          ...outcome,
          effective: submitted.effective,
          ...(mergedNotes.length === 0 ? {} : { notes: mergedNotes }),
        }
      }
      runs.update(submitted.promptId, {
        state: 'done',
        finishedAt: Date.now(),
        queuePosition: undefined,
        progress: undefined,
        artifacts: outcome.artifacts.map(artifact => ({
          path: artifact.path,
          bytes: artifact.bytes,
          ...(artifact.width === undefined ? {} : { width: artifact.width }),
          ...(artifact.height === undefined ? {} : { height: artifact.height }),
        })),
      })
      return { ...outcome, notes: [...submitted.notes, ...outcome.notes] }
    },
    poll: async (promptId: string, opts?: DriverRunPollOptions): Promise<RunOutcome | PendingRun> => {
      const targetOutputDir = opts?.outputDir ?? outputDir
      const known = recallRun(promptId)
      const record = runs.get(promptId)
      const workflowId = opts?.workflowId ?? known?.workflowId ?? record?.workflowId ?? 'unknown'
      const workflowHash = opts?.workflowHash ?? known?.workflowHash ?? ''
      const timeoutMs = opts?.timeoutMs ?? settings.timeoutMs
      const submittedAt = known?.submittedAt ?? record?.submittedAt
      let outcome: RunOutcome | PendingRun
      try {
        outcome = timeoutMs <= 0
          ? await resumeRun(client, promptId, { outputDir: targetOutputDir })
          : await waitForRun(client, promptId, {
            timeoutMs,
            pollIntervalMs: opts?.pollIntervalMs ?? settings.pollIntervalMs,
            fallback: {
              outputDir: targetOutputDir,
              workflowId,
              workflowHash,
              ...(known?.effective === undefined ? {} : { effective: known.effective }),
              ...(opts?.tags ?? known?.tags ? { tags: opts?.tags ?? known?.tags } : {}),
            },
            signal: opts?.signal,
            registry: runs,
            progressStream: opts?.progressStream === true,
            onProgress: opts?.onProgress,
            logger,
          })
      } catch (error) {
        attachPromptId(error, promptId)
        const settled = settleRunError(runs, promptId, error, {
          keepActiveOnTransient: timeoutMs <= 0,
          workflowId,
          ...(submittedAt === undefined ? {} : { submittedAt }),
        })
        if (settled === 'active' && runs.get(promptId) === undefined) {
          runs.upsert(promptId, workflowId, { state: 'queued' }, submittedAt === undefined ? undefined : { submittedAt })
        }
        throw error
      }
      if ('pending' in outcome) {
        runs.upsert(promptId, workflowId, { state: 'queued' }, submittedAt === undefined ? undefined : { submittedAt })
      } else {
        runs.upsert(promptId, workflowId, {
          state: 'done',
          finishedAt: Date.now(),
          queuePosition: undefined,
          progress: undefined,
          artifacts: outcome.artifacts.map(artifact => ({
            path: artifact.path,
            bytes: artifact.bytes,
            ...(artifact.width === undefined ? {} : { width: artifact.width }),
            ...(artifact.height === undefined ? {} : { height: artifact.height }),
          })),
        }, {
          ...(submittedAt === undefined ? {} : { submittedAt }),
          durationMs: outcome.durationMs,
        })
      }
      return outcome
    },
    cancel: () => client.interrupt(),
    recordSubmit: (promptId, workflowId, batchId, callId) => runs.submit(promptId, workflowId, batchId, callId),
    recordUpdate: (promptId, patch) => runs.update(promptId, patch),
    recordUpsert: (promptId, workflowId, patch, options) => runs.upsert(
      promptId,
      workflowId,
      patch,
      options,
    ),
    interrupt: () => client.interrupt(),
    free: () => client.free(),
    assertWritable: (dir, sessionDir) => assertWritable(dir, sessionDir),
    resolveOutputDir: sessionDir => (resolveOutputDirFor ? resolveOutputDirFor(sessionDir) : outputDir),
  }
}
