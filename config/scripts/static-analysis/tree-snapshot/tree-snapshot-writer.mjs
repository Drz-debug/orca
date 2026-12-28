import fs from 'node:fs'
import path from 'node:path'
import { workerData } from 'node:worker_threads'
import { readSourceFile } from './tree-snapshot-reader.mjs'

const { root, files, directory, maxFileBytes } = workerData

// Read one byte past the limit in case a file grows after the size check.
function readInto(fd, buffer, offset) {
  let size = 0
  while (size <= maxFileBytes) {
    const count = fs.readSync(fd, buffer, offset + size, maxFileBytes + 1 - size)
    if (count === 0) {
      return size
    }
    size += count
  }
  return null
}

const entries = []
let written = 0
const contents = fs.openSync(path.join(directory, 'contents'), 'w', 0o600)
try {
  const buffer = Buffer.allocUnsafe(2 * maxFileBytes)
  let used = 0
  for (const file of files) {
    if (used + maxFileBytes >= buffer.length) {
      fs.writeFileSync(contents, buffer.subarray(0, used))
      written += used
      used = 0
    }
    const size = readSourceFile(path.join(root, file), (fd, length) =>
      length > maxFileBytes ? null : readInto(fd, buffer, used)
    )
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
