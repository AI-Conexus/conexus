/**
 * The Builder machine's size, the size the app's check budgets its heap for: 2 vCPU and 2 GiB, the
 * founder's choice of 2026-10-30 ("pode ser o M2") after the 512 MiB default let `tipos` run out of
 * memory. E2B takes both natively (`BasicBuildOptions.cpuCount`, `memoryMB`, e2b 2.56.0).
 */
const MACHINE = Object.freeze({ cpuCount: 2, memoryMB: 2048 })

/** The heap one TypeScript program may use: three quarters of the machine, the rest left to the system and the other processes. */
export const TYPE_HEAP_MB = Math.floor(MACHINE.memoryMB * 0.75)
