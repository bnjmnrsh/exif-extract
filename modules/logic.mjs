import path from 'path'
import { getFiles, isObject, logMissingTag } from './helpers.mjs'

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
    let filteredMetadata = {}

    if (tagOptions.length) {
      for (const entry of tagOptions) {
        const tag = typeof entry === 'string' ? entry : Object.keys(entry)[0]
        const entryValue = isObject(entry) ? entry[tag] : undefined
        const hasValProp =
          isObject(entryValue) && Object.hasOwn(entryValue, 'val')
        const val = hasValProp ? entryValue.val : entryValue

        const currentValue = metadata[tag]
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
    console.error(`Error reading metadata for ${absFilePath}:`, error)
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
  const metadataPromises = files.map((file) =>
    gatherTags(file, rootDir, tagOptions, run)
  )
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
