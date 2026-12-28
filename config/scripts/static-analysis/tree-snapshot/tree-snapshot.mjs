import fs from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { setImmediate } from 'node:timers/promises'

const SNAPSHOT_VARIABLE = 'ORCA_RATCHET_TREE_SNAPSHOT'
const SNAPSHOT_FILE = /\.(?:[cm]?[jt]sx?|json|css|ya?ml|md)$/
const MAX_FILE_BYTES = 4 * 1024 * 1024
const BUFFER_BYTES = 2 * MAX_FILE_BYTES
const SIGNAL_EXIT_CODES = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 }

// Read one byte past the limit so an oversized file falls back to a direct read.
function readInto(file, buffer, offset) {
  let fd
  try {
    fd = fs.openSync(file, 'r')
    let size = 0
    while (size <= MAX_FILE_BYTES) {
      const count = fs.readSync(fd, buffer, offset + size, MAX_FILE_BYTES + 1 - size)
      if (count === 0) {
        return size
      }
      size += count
    }
  } catch {
    // Missing in the working tree.
  } finally {
    if (fd !== undefined) {
      fs.closeSync(fd)
    }
  }
  return null
}

/**
 * Copies the listed files into one temporary file, so checks that each scan the tree open one file instead of
 * tens of thousands. Returns the environment that makes `openTreeSnapshot` use it, and removes it when this process ends.
 */
export async function createTreeSnapshot(root, files) {
  const directory = fs.mkdtempSync(path.join(tmpdir(), 'orca-tree-snapshot-'))
  const remove = () => fs.rmSync(directory, { recursive: true, force: true, maxRetries: 3 })
  const onSignal = (signal) => process.exit(SIGNAL_EXIT_CODES[signal])
  process.once('exit', remove)
  for (const signal of Object.keys(SIGNAL_EXIT_CODES)) {
    process.once(signal, onSignal)
  }
  try {
    await writeTreeSnapshot(root, files, directory)
    return { [SNAPSHOT_VARIABLE]: directory }
  } catch (error) {
    // Free space before the runner falls back to direct reads.
    for (const signal of Object.keys(SIGNAL_EXIT_CODES)) {
      process.off(signal, onSignal)
    }
    remove()
    process.off('exit', remove)
    throw error
  }
}

async function writeTreeSnapshot(root, files, directory) {
  const entries = []
  let written = 0
  const contents = fs.openSync(path.join(directory, 'contents'), 'w', 0o600)
  try {
    const buffer = Buffer.allocUnsafe(BUFFER_BYTES)
    let used = 0
    for (const file of files) {
      if (!SNAPSHOT_FILE.test(file)) {
        continue
      }
      if (used + MAX_FILE_BYTES >= buffer.length) {
        fs.writeFileSync(contents, buffer.subarray(0, used))
        written += used
        used = 0
        await setImmediate()
      }
      const size = readInto(path.join(root, file), buffer, used)
      if (size !== null) {
        entries.push([file, written + used, size])
        used += size
      }
    }
    fs.writeFileSync(contents, buffer.subarray(0, used))
  } finally {
    fs.closeSync(contents)
  }
  fs.writeFileSync(
    path.join(directory, 'index.json'),
    JSON.stringify({ root: fs.realpathSync(root), entries }),
    { mode: 0o600 }
  )
}

function readFileOrNull(file) {
  try {
    return fs.readFileSync(file)
  } catch {
    return null
  }
}

/** The runner's snapshot of `root`, or null when there is none. */
export function openTreeSnapshot(root) {
  const directory = process.env[SNAPSHOT_VARIABLE]
  if (!directory) {
    return null
  }
  const index = JSON.parse(fs.readFileSync(path.join(directory, 'index.json'), 'utf8'))
  if (index.root !== fs.realpathSync(root)) {
    return null
  }
  const locations = new Map()
  for (const entry of index.entries) {
    locations.set(entry[0], entry)
  }
  return {
    /** Each file's text in the order given, limited to files containing one of `needles` when passed. */
    read(files, needles) {
      const wanted = needles?.map((needle) => Buffer.from(needle))
      const matches = (bytes) => !wanted || wanted.some((needle) => bytes.includes(needle))
      const buffer = Buffer.allocUnsafe(BUFFER_BYTES)
      const fd = fs.openSync(path.join(directory, 'contents'), 'r')
      let windowStart = 0
      let windowEnd = 0
      const load = ([, start, size]) => {
        if (start < windowStart || start + size > windowEnd) {
          windowStart = start
          windowEnd = start
          while (windowEnd < start + size) {
            const used = windowEnd - start
            const n = fs.readSync(fd, buffer, used, buffer.length - used, windowEnd)
            if (n === 0) {
              throw new Error('Incomplete source snapshot')
            }
            windowEnd += n
          }
        }
        return buffer.subarray(start - windowStart, start - windowStart + size)
      }
      const sources = new Map()
      try {
        for (const file of files) {
          const location = locations.get(file)
          const bytes = location ? load(location) : readFileOrNull(path.join(root, file))
          if (bytes && matches(bytes)) {
            sources.set(file, bytes.toString('utf8'))
          }
        }
      } finally {
        fs.closeSync(fd)
      }
      return sources
    }
  }
}
