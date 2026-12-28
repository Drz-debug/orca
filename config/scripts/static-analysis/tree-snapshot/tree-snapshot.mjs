import { on } from 'node:events'
import fs from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { Worker } from 'node:worker_threads'
import { MAX_FILE_BYTES, readSourceFile } from './tree-snapshot-source.mjs'

const SNAPSHOT_VARIABLE = 'ORCA_RATCHET_TREE_SNAPSHOT'
const SNAPSHOT_FILE = /\.(?:[cm]?[jt]sx?|json|css|ya?ml|md)$/
const BATCH_FILES = 128
const BUFFER_BYTES = 2 * MAX_FILE_BYTES
const SIGNAL_EXIT_CODES = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 }

// Keep one buffer per reader and one for the in-progress write.
async function* readBatches(root, files) {
  const readers = []
  try {
    const count = Math.min(12, availableParallelism(), Math.ceil(files.length / BATCH_FILES))
    const send = (worker, first, end, buffer) => {
      worker.postMessage({ files: files.slice(first, end), buffer }, [buffer])
    }
    for (let i = 0; i < count; i++) {
      const worker = new Worker(new URL('./tree-snapshot-reader.mjs', import.meta.url), {
        workerData: { root }
      })
      readers.push({ worker, batches: on(worker, 'message', { close: ['exit'] }) })
      send(worker, i * BATCH_FILES, (i + 1) * BATCH_FILES, new ArrayBuffer(BUFFER_BYTES))
    }
    let spare = new ArrayBuffer(BUFFER_BYTES)
    for (let first = 0; first < files.length; first += BATCH_FILES) {
      const { worker, batches } = readers[(first / BATCH_FILES) % count]
      const end = Math.min(first + BATCH_FILES, files.length)
      let pos = first
      while (pos < end) {
        const { done, value } = await batches.next()
        if (done) {
          throw new Error('A tree snapshot reader stopped early.')
        }
        const [{ sizes, used, buffer }] = value
        const batch = { first: pos, sizes, bytes: Buffer.from(buffer, 0, used) }
        pos += sizes.length
        const next = first + count * BATCH_FILES
        if (pos < end) {
          send(worker, pos, end, spare)
        } else if (next < files.length) {
          send(worker, next, next + BATCH_FILES, spare)
        }
        yield batch
        spare = buffer
      }
    }
  } finally {
    await Promise.all(readers.map(({ worker }) => worker.terminate()))
  }
}

async function writeContents(directory, root, files) {
  const entries = []
  let offset = 0
  const contents = await fs.promises.open(path.join(directory, 'contents'), 'w', 0o600)
  try {
    for await (const { first, sizes, bytes } of readBatches(root, files)) {
      await contents.writeFile(bytes)
      sizes.forEach((size, index) => {
        if (size >= 0) {
          entries.push([files[first + index], offset, size])
          offset += size
        }
      })
    }
  } finally {
    await contents.close()
  }
  return entries
}

/**
 * Copies the listed files into one temporary file, so checks that each scan the tree open one file instead of
 * tens of thousands. Returns the environment that makes `openTreeSnapshot` use it, and removes it when this process ends.
 */
export async function createTreeSnapshot(root, files) {
  const directory = fs.mkdtempSync(path.join(tmpdir(), 'orca-tree-snapshot-'))
  const remove = () => fs.rmSync(directory, { recursive: true, force: true, maxRetries: 3 })
  const onSignal = (signal) => {
    remove()
    if (process.listenerCount(signal) > 0) {
      return
    }
    if (process.platform === 'win32') {
      process.exit(SIGNAL_EXIT_CODES[signal])
    }
    // process.exit() waits for workers stuck in native reads.
    process.kill(process.pid, signal)
  }
  process.once('exit', remove)
  for (const signal of Object.keys(SIGNAL_EXIT_CODES)) {
    process.once(signal, onSignal)
  }
  try {
    const entries = await writeContents(
      directory,
      root,
      files.filter((file) => SNAPSHOT_FILE.test(file))
    )
    await fs.promises.writeFile(
      path.join(directory, 'index.json'),
      JSON.stringify({ root: fs.realpathSync(root), entries }),
      { mode: 0o600 }
    )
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
  const snapshot = {
    read(files, needles) {
      return new Map(snapshot.entries(files, needles))
    },
    /** Each file's text in the order given, limited to files containing one of `needles` when passed. */
    *entries(files, needles) {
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
      try {
        for (const file of files) {
          const location = locations.get(file)
          const bytes = location ? load(location) : readSourceFile(path.join(root, file))
          if (bytes && matches(bytes)) {
            yield [file, bytes.toString('utf8')]
          }
        }
      } finally {
        fs.closeSync(fd)
      }
    }
  }
  return snapshot
}
