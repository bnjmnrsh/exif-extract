import path from 'path'
import { getFiles, isObject, logMissingTag, toError } from './helpers.mjs'

// File types that are never plain text
const MEDIA_EXTENSION =
  /\.(?:jpe?g|png|gif|webp|avif|hei[cf]|tiff?|mp[34]|m4[av]|mov|wav)$/i

/**
 * Checks that ExifTool recognized the file, as it reports most problems as metadata instead of throwing.
 * @param {string} absFilePath - The absolute path to the media file.
 * @param {Record<string, unknown>} metadata - The file's metadata.
 * @returns {void}
 * @throws {Error} If the file is empty, damaged, or is really a text file.
 */
function checkReadable(absFilePath, metadata) {
  if (metadata.Error) {
    throw new Error(String(metadata.Error))
  }
  if (metadata.FileType === 'TXT' && MEDIA_EXTENSION.test(absFilePath)) {
    throw new Error(
      'This is a text file, not media. If you use Git LFS, the real file may not have been downloaded.'
    )
  }
}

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
 * One tag that was asked for.
 * @typedef {{ tag: string, hasFallback: boolean, fallback?: unknown, write?: boolean }} TagRequest
 */

/**
 * Lists every tag that was asked for, with its fallback value if it has one.
 * @param {Array<import('./typedefs.mjs').TagOps>} tagOptions - The tags to extract.
 * @returns {Array<TagRequest>} One item for each tag.
 */
function listTags(tagOptions) {
  /** @type {Array<TagRequest>} */
  const tags = []

  for (const entry of tagOptions) {
    if (typeof entry === 'string') {
      tags.push({ tag: entry, hasFallback: false })
      continue
    }
    for (const [tag, value] of Object.entries(entry)) {
      if (isObject(value) && Object.hasOwn(value, 'val')) {
        // A `{ val, write }` descriptor
        const { val: fallback, write } = value
        tags.push({ tag, hasFallback: true, fallback, write: Boolean(write) })
      } else {
        // A direct fallback value (e.g. { Credit: 'Eddie Adams' })
        tags.push({ tag, hasFallback: true, fallback: value })
      }
    }
  }
  return tags
}

/**
 * Filters the metadata object by gathering only the desired EXIF tags from an image's metadata.
 * @param {string} absFilePath - The absolute path to the media file.
 * @param {string} rootDir - The absolute path to the project directory.
 * @param {Array<import('./typedefs.mjs').TagOps>} tagOptions - The EXIF tags to filter.
 * @param {import('./typedefs.mjs').Run} run - The current run.
 * @returns {Promise<{ SourceFile: string, Directory: string, [tag: string]: unknown }>} The filtered metadata object.
 * @throws {Error} If there is an error reading the metadata.
 */
async function gatherTags(absFilePath, rootDir, tagOptions, run) {
  const sourceFile = path.relative(rootDir, absFilePath)

  try {
    console.log('Reading:', absFilePath)

    /** @type {Record<string, unknown>} */
    const metadata = { ...(await run.exifTool.read(absFilePath)) } // metadata object from media file
    checkReadable(absFilePath, metadata)

    /** @type {Record<string, unknown>} */
    const filteredMetadata = {}

    if (tagOptions.length) {
      const tags = listTags(tagOptions)

      // Tags come back without their group, so if any were asked for with one, read the file again with groups.
      // -a includes tags of the same name from different groups.
      const groupedMetadata = tags.some(({ tag }) => tag.includes(':'))
        ? {
            ...(await run.exifTool.read(absFilePath, {
              readArgs: ['-a', '-G0:1']
            }))
          }
        : {}

      for (const { tag, hasFallback, fallback, write } of tags) {
        const currentValue = tag.includes(':')
          ? findGroupedTag(tag, groupedMetadata)
          : metadata[tag]
        const isMissing =
          currentValue === undefined ||
          currentValue === null ||
          String(currentValue).trim() === '' // also matches [] and ['']

        if (!isMissing) {
          filteredMetadata[tag] = currentValue
        } else if (hasFallback) {
          filteredMetadata[tag] = fallback

          if (write) {
            // await writeTagToFile(absFilePath, tag, fallback, run.exifTool)
            logMissingTag(run.missingTags, sourceFile, tag, fallback)
          }
        }
      }
    } else {
      // No filter passed, so return all metadata.
      Object.assign(filteredMetadata, metadata)
    }
    return {
      ...filteredMetadata,
      SourceFile: sourceFile,
      Directory: path.relative(rootDir, path.dirname(absFilePath))
    }
  } catch (error) {
    console.warn(`Skipped ${absFilePath}: ${toError(error).message}`)
    throw new Error(`Error reading metadata for ${absFilePath}`, {
      cause: error
    })
  }
}

/**
 * Traverses each file in a directory and extracts tag metadata in parallel using Promise.allSettled.
 * @param {string} dir - Absolute path of directory to traverse.
 * @param {string} rootDir - Absolute path to the project directory.
 * @param {Array<import('./typedefs.mjs').TagOps>} tagOptions - EXIF tags to extract.
 * @param {Array<string>} allowedMediaFileExtensions - Allowed file extensions.
 * @param {import('./typedefs.mjs').Run} run - The current run.
 * @returns {Promise<Array<import('./typedefs.mjs').Metadata>>} Array of objects with EXIF metadata from each media file.
 * @throws {Error} If there are no media files, or none of them can be read.
 */
async function processDirectories(
  dir,
  rootDir,
  tagOptions,
  allowedMediaFileExtensions,
  run
) {
  const files = await getFiles(dir, allowedMediaFileExtensions)

  if (files.length === 0) {
    throw new Error(`No media files found in ${dir}`)
  }
  const metadataPromises = files.map(async (file) => ({
    // Unique for each file, for tools that need one such as Astro. Always uses forward slashes.
    id: path.relative(dir, file).split(path.sep).join('/'),
    ...(await gatherTags(file, rootDir, tagOptions, run))
  }))
  const metadataList = await Promise.allSettled(metadataPromises)
  const succeeded = metadataList.filter(
    (result) => result.status === 'fulfilled'
  )
  const failures = metadataList.filter((result) => result.status === 'rejected')

  // Don't hand back an empty list, it could replace a good JSON file
  if (succeeded.length === 0) {
    throw new Error(`None of the media files in ${dir} could be read`, {
      cause: failures[0].reason
    })
  }
  if (failures.length > 0) {
    console.error(
      `${failures.length} of ${files.length} files could not be read.`
    )
  }
  return succeeded.map((result) => result.value)
}

export { gatherTags, processDirectories }
