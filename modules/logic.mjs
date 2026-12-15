import path from 'path'
import { getFiles, isObject, logMissingTag } from './helpers.mjs'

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
 * Filters the metadata object by gathering only the desired EXIF tags from an image's metadata.
 * @param {string} absFilePath - The absolute path to the media file.
 * @param {string} rootDir - The absolute path to the project directory.
 * @param {Array<import('./typedefs.mjs').TagOps>} tagOptions - The EXIF tags to filter.
 * @param {import('./typedefs.mjs').Run} run - The current run.
 * @returns {Promise<Record<string, unknown>>} The filtered metadata object.
 * @throws {Error} If there is an error reading the metadata.
 */
async function gatherTags(absFilePath, rootDir, tagOptions, run) {
  const sourceFile = path.relative(rootDir, absFilePath)

  try {
    console.log('Reading:', absFilePath)

    const metadata = await run.exifTool.read(absFilePath) // metadata object from media file
    checkReadable(absFilePath, metadata)
    let filteredMetadata = {}

    // An object may hold several tags, so list each one separately
    const entries = tagOptions.flatMap((entry) =>
      isObject(entry)
        ? Object.entries(entry).map(([tag, value]) => ({ [tag]: value }))
        : entry
    )

    if (tagOptions.length) {
      const getTag = (entry) =>
        typeof entry === 'string' ? entry : Object.keys(entry)[0]

      // Tags come back without their group, so if any were asked for with one, read the file again with groups.
      // -a includes tags of the same name from different groups.
      const groupedMetadata = entries.some((e) => getTag(e).includes(':'))
        ? await run.exifTool.read(absFilePath, { readArgs: ['-a', '-G0:1'] })
        : {}

      for (const entry of entries) {
        const tag = getTag(entry)
        const entryValue = isObject(entry) ? entry[tag] : undefined
        const hasValProp =
          isObject(entryValue) && Object.hasOwn(entryValue, 'val')
        const val = hasValProp ? entryValue.val : entryValue

        const currentValue = tag.includes(':')
          ? findGroupedTag(tag, groupedMetadata)
          : metadata[tag]
        const isMissing =
          currentValue === undefined ||
          currentValue === null ||
          String(currentValue).trim() === '' // also matches [] and ['']

        if (isMissing) {
          if (isObject(entry) && !hasValProp) {
            // Entry is an object with a direct fallback value (e.g. { Credit: 'Eddie Adams' })
            filteredMetadata[tag] = entryValue
          } else if (isObject(entry) && hasValProp) {
            // Entry is an object with a `{ val, write }` descriptor
            filteredMetadata[tag] = val

            if (entryValue.write) {
              // await writeTagToFile(absFilePath, tag, val, run.exifTool)
              logMissingTag(run.missingTags, sourceFile, tag, val)
            }
          }
        } else {
          filteredMetadata[tag] = currentValue
        }
      }
    } else {
      // No filter passed, so return all metadata.
      filteredMetadata = { ...metadata }
    }
    filteredMetadata.SourceFile = sourceFile
    filteredMetadata.Directory = path.relative(
      rootDir,
      path.dirname(absFilePath)
    )
    return filteredMetadata
  } catch (error) {
    console.warn(`Skipped ${absFilePath}: ${error.message}`)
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
 * @returns {Promise<Array<Record<string, unknown>>>} Array of objects with EXIF metadata from each media file.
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
  const failed = files.length - succeeded.length

  // Don't hand back an empty list, it could replace a good JSON file
  if (succeeded.length === 0) {
    throw new Error(`None of the media files in ${dir} could be read`, {
      cause: metadataList[0].reason
    })
  }
  if (failed > 0) {
    console.error(`${failed} of ${files.length} files could not be read.`)
  }
  return succeeded.map((result) => result.value)
}

export { gatherTags, processDirectories }
