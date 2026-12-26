import { spawnSync } from 'node:child_process'

/**
 * True only when this is Windows and powershell.exe is on PATH.
 * A cold PowerShell start can exceed a short probe timeout under concurrent
 * test load, which used to silently skip 8 Windows PowerShell tests. Checking
 * PATH (where.exe) is fast; if PowerShell is installed but cannot run, the
 * real tests should fail loudly instead of silently dropping coverage.
 */
export function hasWindowsPowerShell() {
  if (process.platform !== 'win32') return false
  const located = spawnSync('where.exe', ['powershell.exe'], { timeout: 10000, windowsHide: true })
  if (located.error) {
    // Only ENOENT means where.exe itself is unavailable. Any other locate error
    // (e.g. a transient timeout) must not silently skip: let the real tests try
    // powershell.exe and fail loudly if it cannot run.
    return located.error.code !== 'ENOENT'
  }
  return located.status === 0
}
