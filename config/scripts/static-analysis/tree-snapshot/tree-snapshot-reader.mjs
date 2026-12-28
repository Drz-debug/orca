import fs from 'node:fs'

// A tracked symlink can point to a pipe with no writer.
const READ_FLAGS = fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0)

export function readSourceFile(file, read) {
  let fd
  try {
    fd = fs.openSync(file, READ_FLAGS)
    const stat = fs.fstatSync(fd)
    return stat.isFile() ? read(fd, stat.size) : null
  } catch {
    // Deleted in the working tree, or a link that leads nowhere.
    return null
  } finally {
    if (fd !== undefined) {
      fs.closeSync(fd)
    }
  }
}
