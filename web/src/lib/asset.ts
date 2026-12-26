/** Every file in public/ that the 3D world loads: a short hash of what is in it, and its size (filled in by vite.config.ts). */
declare const __FILES__: Record<string, [hash: string, bytes: number]>
const files = __FILES__

/** The address of such a file. The hash changes with the file, so a browser may keep it for good (web/nginx/). */
export const asset = (path: string) => `${import.meta.env.BASE_URL}${path}?v=${files[path]?.[0] ?? ""}`
/** Its size as it is used. The server's own number is of the compressed file. */
export const bytesOf = (path: string) => files[path]?.[1] ?? 0
