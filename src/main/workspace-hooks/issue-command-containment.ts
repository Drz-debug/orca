import type { Stats } from 'node:fs'
import { lstat, mkdir, stat } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { hasErrorCode, isFileMissing } from '#shared/errors/errno-code'
import { realpathWithoutArchiveLock } from '../filesystem/asar-transparent-fs'
import {
  isDescendantOrEqualAsync,
  isSameIdentity
} from '../filesystem/local-file-io/filesystem-path-containment'
import { followLocalFileSymlinks } from '../filesystem/local-file-io/local-disk-write-precondition'
import { windowsFsPath } from '../wsl/filesystem/wsl-unc-drive-fs-path'

const ORCA_DIR = '.orca'
const ISSUE_COMMAND_FILENAME = 'issue-command'

function escapeError(relPath: string): Error {
  return new Error(
    `${relPath} is a link that leads outside this repository. Replace the link with a regular file or folder, then try again.`
  )
}

async function isStrictlyInsideRepo(candidate: string, canonicalRepo: string): Promise<boolean> {
  if (relative(canonicalRepo, candidate) === '') {
    return false
  }
  return isDescendantOrEqualAsync(candidate, canonicalRepo)
}

async function resolveCanonicalRepo(repoPath: string): Promise<{
  fsRepoPath: string
  canonicalRepo: string
  repoStat: Stats
} | null> {
  const fsRepoPath = windowsFsPath(repoPath)
  try {
    const canonicalRepo = resolve(await realpathWithoutArchiveLock(fsRepoPath))
    const repoStat = await stat(canonicalRepo)
    return { fsRepoPath, canonicalRepo, repoStat }
  } catch {
    return null
  }
}

async function resolveContainedOrcaDir(
  fsRepoPath: string,
  canonicalRepo: string,
  repoStat: Stats,
  create: boolean
): Promise<{ status: 'ok'; path: string } | { status: 'missing' } | { status: 'outside' }> {
  const fsOrcaDir = join(fsRepoPath, ORCA_DIR)
  try {
    await lstat(fsOrcaDir)
  } catch (error) {
    if (!isFileMissing(error)) {
      return { status: 'outside' }
    }
    if (!create) {
      return { status: 'missing' }
    }
    try {
      await mkdir(fsOrcaDir)
    } catch (mkdirError) {
      if (!hasErrorCode(mkdirError, 'EEXIST')) {
        return { status: 'outside' }
      }
    }
  }

  try {
    const canonicalOrca = resolve(await realpathWithoutArchiveLock(fsOrcaDir))
    const orcaStat = await stat(canonicalOrca)
    if (
      !orcaStat.isDirectory() ||
      isSameIdentity(orcaStat, repoStat) ||
      !(await isStrictlyInsideRepo(canonicalOrca, canonicalRepo))
    ) {
      return { status: 'outside' }
    }
    return { status: 'ok', path: canonicalOrca }
  } catch {
    return { status: 'outside' }
  }
}

async function resolveContainedFileTarget(
  canonicalParent: string,
  fileName: string,
  canonicalRepo: string,
  allowMissing: boolean
): Promise<{ status: 'ok'; path: string } | { status: 'missing' } | { status: 'outside' }> {
  const candidate = join(canonicalParent, fileName)
  let entryStat: Awaited<ReturnType<typeof lstat>>
  try {
    entryStat = await lstat(candidate)
  } catch (error) {
    if (isFileMissing(error)) {
      return allowMissing ? { status: 'ok', path: candidate } : { status: 'missing' }
    }
    return { status: 'outside' }
  }

  if (!entryStat.isSymbolicLink()) {
    return entryStat.isFile() ? { status: 'ok', path: candidate } : { status: 'outside' }
  }

  try {
    const realTarget = resolve(await realpathWithoutArchiveLock(candidate))
    const targetStat = await stat(realTarget)
    if (!targetStat.isFile() || !(await isStrictlyInsideRepo(realTarget, canonicalRepo))) {
      return { status: 'outside' }
    }
    return { status: 'ok', path: realTarget }
  } catch (error) {
    if (!isFileMissing(error)) {
      return { status: 'outside' }
    }
    if (!allowMissing) {
      return { status: 'missing' }
    }
    // Dangling symlink: resolve its final link parent so writes cannot create outside files.
    const followed = await followLocalFileSymlinks(candidate)
    if (!followed || /[/\\]$/.test(followed)) {
      return { status: 'outside' }
    }
    const leaf = basename(followed)
    if (!leaf || leaf === '.' || leaf === '..') {
      return { status: 'outside' }
    }
    try {
      const realParent = resolve(await realpathWithoutArchiveLock(dirname(followed)))
      if (!(await isDescendantOrEqualAsync(realParent, canonicalRepo))) {
        return { status: 'outside' }
      }
      const target = join(realParent, leaf)
      return (await isStrictlyInsideRepo(target, canonicalRepo))
        ? { status: 'ok', path: target }
        : { status: 'outside' }
    } catch {
      return { status: 'outside' }
    }
  }
}

/** Canonical `.orca/issue-command` path inside `repoPath` for reading, or null if absent/escaping. */
export async function resolveContainedIssueCommandReadPath(
  repoPath: string
): Promise<string | null> {
  const repo = await resolveCanonicalRepo(repoPath)
  if (!repo) {
    return null
  }
  const orcaDir = await resolveContainedOrcaDir(
    repo.fsRepoPath,
    repo.canonicalRepo,
    repo.repoStat,
    false
  )
  if (orcaDir.status !== 'ok') {
    return null
  }
  const target = await resolveContainedFileTarget(
    orcaDir.path,
    ISSUE_COMMAND_FILENAME,
    repo.canonicalRepo,
    false
  )
  return target.status === 'ok' ? target.path : null
}

/** Ensures `.orca` and `.orca/issue-command` resolve inside `repoPath` before saving. */
export async function resolveContainedIssueCommandWritePath(repoPath: string): Promise<string> {
  const repo = await resolveCanonicalRepo(repoPath)
  if (!repo) {
    throw new Error('Could not resolve the repository path')
  }
  const orcaDir = await resolveContainedOrcaDir(
    repo.fsRepoPath,
    repo.canonicalRepo,
    repo.repoStat,
    true
  )
  if (orcaDir.status !== 'ok') {
    throw escapeError(ORCA_DIR)
  }
  const target = await resolveContainedFileTarget(
    orcaDir.path,
    ISSUE_COMMAND_FILENAME,
    repo.canonicalRepo,
    true
  )
  if (target.status !== 'ok') {
    throw escapeError(`${ORCA_DIR}/${ISSUE_COMMAND_FILENAME}`)
  }
  return target.path
}

/** Verifies `.orca` is inside `repoPath` before clearing `.orca/issue-command` (unlinking a leaf link never touches its target). */
export async function resolveContainedIssueCommandClearPath(
  repoPath: string
): Promise<string | null> {
  const repo = await resolveCanonicalRepo(repoPath)
  if (!repo) {
    return null
  }
  const orcaDir = await resolveContainedOrcaDir(
    repo.fsRepoPath,
    repo.canonicalRepo,
    repo.repoStat,
    false
  )
  if (orcaDir.status === 'missing') {
    return null
  }
  if (orcaDir.status !== 'ok') {
    throw escapeError(ORCA_DIR)
  }
  return join(orcaDir.path, ISSUE_COMMAND_FILENAME)
}

/** Canonical `.gitignore` path inside `repoPath` for appending `.orca`, or null if escaping. */
export async function resolveContainedGitignoreWritePath(repoPath: string): Promise<string | null> {
  const repo = await resolveCanonicalRepo(repoPath)
  if (!repo) {
    return null
  }
  const target = await resolveContainedFileTarget(
    repo.canonicalRepo,
    '.gitignore',
    repo.canonicalRepo,
    true
  )
  return target.status === 'ok' ? target.path : null
}
