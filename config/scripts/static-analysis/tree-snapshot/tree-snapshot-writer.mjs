import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

// Read one byte past the limit so an oversized file falls back to a direct read.
function readInto(file, buffer, offset, maxFileBytes) {
  let fd
  try {
    fd = fs.openSync(file, 'r')
    let size = 0
    while (size <= maxFileBytes) {
      const count = fs.readSync(fd, buffer, offset + size, maxFileBytes + 1 - size)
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

process.once('message', ({ root, files, directory, maxFileBytes }) => {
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
      const size = readInto(path.join(root, file), buffer, used, maxFileBytes)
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
})
