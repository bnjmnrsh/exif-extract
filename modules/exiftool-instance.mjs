import { DefaultMaxProcs, ExifTool } from 'exiftool-vendored'
import { isObject } from './helpers.mjs'

/**
 * Finds the value of a tag with a group prefix, such as 'XMP-xmpRights:Marked' or 'xmp:usageterms'.
 * As in ExifTool, upper and lower case are treated the same.
 * @param {string} tag - The tag, with one or more group names before it.
 * @param {Record<string, unknown>} groupedMetadata - Metadata with keys such as 'XMP:XMP-xmpRights:Marked'.
 * @returns {unknown} The value, or undefined if the file doesn't have it.
 */
function findGroupedTag(tag, groupedMetadata) {
  const groups = tag.toLowerCase().split(':')
  const name = groups.pop()

  const match = Object.keys(groupedMetadata).find((key) => {
    const keyGroups = key.toLowerCase().split(':')
    return (
      keyGroups.pop() === name &&
      groups.every((group) => keyGroups.includes(group))
    )
  })
  return match && groupedMetadata[match]
}

/**
 * Turns ExifTool's grouped output into what it returns without groups, plus the prefixed tags that were asked for.
 * When several groups have the same tag, ExifTool marks all but the one it would normally return as a copy:
 * 'XMP:XMP-photoshop:City' is also the plain 'City', but 'IPTC:Copy1:City' isn't.
 * @param {string} json - ExifTool's output.
 * @param {Array<string>} prefixedTags - The prefixed tags to keep, such as 'IPTC:City'.
 * @returns {string} The new output.
 */
function ungroup(json, prefixedTags) {
  let grouped
  try {
    // Quote the version number, so that 13.30 doesn't become 13.3
    ;[grouped] = JSON.parse(
      json.replace(
        /(?<key>ExifToolVersion"\s*:\s*)(?<version>[\d.]+)/,
        '$1"$2"'
      )
    )
  } catch {
    return json // Not JSON, so leave it for exiftool-vendored to report
  }
  if (!isObject(grouped)) {
    return json
  }

  /** @type {Record<string, unknown>} */
  const tags = {}
  for (const [key, value] of Object.entries(grouped)) {
    const groups = key.split(':')
    const name = /** @type {string} */ (groups.pop())
    if (!groups.some((group) => /^Copy\d+$/.test(group))) {
      tags[name] = value
    }
  }
  for (const tag of prefixedTags) {
    tags[tag] = findGroupedTag(tag, grouped)
  }
  return JSON.stringify([tags])
}

/**
 * ExifTool, with a way to read tags by their group.
 */
export class GroupedExifTool extends ExifTool {
  /** @type {Array<string> | undefined} */
  #prefixedTags

  /**
   * Reads a file once, and returns its tags as `read()` does, plus any prefixed tags that were asked for.
   * @param {string} file - The path to the media file.
   * @param {Array<string>} prefixedTags - Tags with a group prefix, such as 'IPTC:City'.
   * @returns {Promise<import('exiftool-vendored').Tags>} The file's tags.
   */
  readWithGroups(file, prefixedTags) {
    this.#prefixedTags = prefixedTags
    // -fast is the default for read(). -a includes tags of the same name from different groups.
    // -G adds the groups: 0 is general (XMP), 1 is specific (XMP-photoshop), and 4 marks copies.
    const result = this.read(file, { readArgs: ['-fast', '-a', '-G0:1:4'] })

    // read() passes its task to enqueueTask() straight away. If that ever changes, stop instead of returning the wrong tags.
    if (this.#prefixedTags) {
      this.#prefixedTags = undefined
      result.catch(() => {})
      throw new Error(
        "This version of exiftool-vendored can't be used to read prefixed tags."
      )
    }
    return result
  }

  /**
   * Changes the output of tasks from `readWithGroups()` before it's parsed. Other tasks are left as they are.
   * @template T
   * @param {() => import('exiftool-vendored').ExifToolTask<T>} task - Makes the task.
   * @param {boolean} [retriable] - Whether to retry if it fails.
   * @returns {Promise<T>} The result.
   */
  enqueueTask(task, retriable) {
    const prefixedTags = this.#prefixedTags
    this.#prefixedTags = undefined
    if (!prefixedTags) {
      return super.enqueueTask(task, retriable)
    }
    return super.enqueueTask(() => {
      const readTask = task()
      // parse() is meant for subclasses, so TypeScript needs to be told about it
      const parser =
        /** @type {{ parse: (data: string, error?: Error) => T }} */ (
          /** @type {unknown} */ (readTask)
        )
      const parse = parser.parse.bind(readTask)
      parser.parse = (data, error) => parse(ungroup(data, prefixedTags), error)
      return readTask
    }, retriable)
  }
}

/**
 * Creates an ExifTool instance. Each run has its own, so that one run finishing can't stop another.
 * Call `.end()` on it when you're done, or Node won't exit.
 * @see https://exiftool.org/struct.html
 * @see https://exiftool.org/TagNames/MWG.html
 * @param {{ useMWG?: boolean, maxProcs?: number }} [options] - Options:
 *   - useMWG: Look for a tag's value under its related names too (defaults to false).
 *   - maxProcs: How many copies of ExifTool to run at once (defaults to a quarter of your processor's cores).
 * @returns {GroupedExifTool} A new ExifTool instance.
 */
export function createExifTool({
  useMWG = false,
  maxProcs = DefaultMaxProcs
} = {}) {
  return new GroupedExifTool({
    maxProcs,
    // Return both 'flattened' tags (CreatorWorkURL) and their parent objects (CreatorContactInfo)
    struct: 2,
    // When false, each tag is returned as it is in the file. When true, one value is picked from related tags,
    // such as Artist, By-line and Creator. exiftool-vendored defaults to true, so always set it.
    useMWG
  })
}
