import { parseJSON } from 'exiftool-vendored'
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { isObject, toError } from './helpers.mjs'

const require = createRequire(import.meta.url)

// Identifies the file as ours, so that we never replace anything else
const CACHE_TYPE = 'exif-extract cache'

/**
 * The tags read from one media file, and the file's details at the time.
 * @typedef {{ size: number, mtimeMs: number, ctimeMs: number, tags: Record<string, unknown> }} CacheEntry
 */

/**
 * Remembers the tags read from each media file, so that only new and changed files are read next time.
 */
export class Cache {
  #filePath
  #key
  /** @type {Record<string, CacheEntry>} */
  #previous = {}
  /** @type {Record<string, CacheEntry>} */
  #current = {}
  /** How many files didn't need to be read. */
  hits = 0

  /**
   * Opens the cache. If it was made with different settings or versions, it starts again.
   * @param {string} filePath - The absolute path of the cache file. It doesn't have to exist.
   * @param {Record<string, unknown>} settings - Everything that affects the tags that are read.
   * @throws {Error} If there's a file there that isn't a cache.
   */
  constructor(filePath, settings) {
    this.#filePath = filePath
    this.#key = createHash('sha256')
      .update(
        JSON.stringify([
          settings,
          require('../package.json').version,
          require('exiftool-vendored/package.json').version,
          Intl.DateTimeFormat().resolvedOptions().timeZone // File dates use the local time zone
        ])
      )
      .digest('hex')

    if (!fs.existsSync(filePath)) {
      return
    }
    let saved
    try {
      // Also turns dates back into ExifDateTime objects
      saved = parseJSON(fs.readFileSync(filePath, 'utf8'))
    } catch (error) {
      throw new Error(
        `cachePath can't be read. If it's a damaged cache, delete it: ${filePath}`,
        { cause: error }
      )
    }
    if (saved?.type !== CACHE_TYPE) {
      throw new Error(
        `cachePath is an existing file that isn't a cache, so it won't be replaced: ${filePath}`
      )
    }
    if (saved.key === this.#key && isObject(saved.files)) {
      this.#previous = saved.files
    }
  }

  /**
   * Returns a media file's tags from the cache, or reads them if the file is new or has changed.
   * @param {string} absFilePath - The absolute path to the media file.
   * @param {string} sourceFile - The media file's path, relative to rootDir.
   * @param {() => Promise<Record<string, unknown>>} read - Reads the tags from the media file.
   * @returns {Promise<Record<string, unknown>>} The file's tags.
   */
  async getTags(absFilePath, sourceFile, read) {
    // Checked before reading, so that a file changed in the meantime is read again next time.
    // Some apps keep the modified time (mtime) when they edit metadata, but they can't keep ctime.
    const { size, mtimeMs, ctimeMs } = await fs.promises.stat(absFilePath)
    const entry = this.#previous[sourceFile]

    if (
      entry?.size === size &&
      entry.mtimeMs === mtimeMs &&
      entry.ctimeMs === ctimeMs
    ) {
      this.hits++
      this.#current[sourceFile] = entry
      return entry.tags
    }
    const tags = await read()
    this.#current[sourceFile] = { size, mtimeMs, ctimeMs, tags }
    return tags
  }

  /**
   * Saves the cache, without any files that weren't part of this run.
   * A problem here only makes the next run slower, so it's logged instead of thrown.
   * @returns {Promise<void>}
   */
  async save() {
    const total = Object.keys(this.#current).length
    if (
      this.hits === total &&
      total === Object.keys(this.#previous).length &&
      fs.existsSync(this.#filePath)
    ) {
      return // Nothing has changed
    }
    // Write to another file first, so that a run which is stopped halfway can't leave a damaged cache
    const temporary = `${this.#filePath}.${randomUUID()}.tmp`
    try {
      await fs.promises.mkdir(path.dirname(this.#filePath), { recursive: true })
      await fs.promises.writeFile(
        temporary,
        JSON.stringify({
          type: CACHE_TYPE,
          key: this.#key,
          files: this.#current
        })
      )
      await fs.promises.rename(temporary, this.#filePath)
    } catch (error) {
      console.warn(`The cache wasn't saved: ${toError(error).message}`)
      await fs.promises.rm(temporary, { force: true }).catch(() => {})
    }
  }
}
