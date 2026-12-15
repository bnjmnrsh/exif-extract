import fs from 'fs'
import path from 'path'
import { Cache, defaultCachePath } from './modules/cache.mjs'
import { createExifTool } from './modules/exiftool-instance.mjs'
import {
  isObject,
  mergeOptions,
  resolveOutputFilePath,
  writeToFile
} from './modules/helpers.mjs'
import { listTags, processDirectories } from './modules/logic.mjs'

/**
 * Extract metadata from images in a directory and return it as an array of objects, or write to file as JSON.
 *
 * Note: there is a lot of unevenness between tags and media/file types, which tools like Bridge and exiftool try to normalize where possible.
 * For example, .mp4 files don't have a Keywords tag, so instead Adobe Bridge also writes to the 'Subject' tag as this tag has better availability across media.
 * Also tags differ widely between manufacturers and even models, so test your use cases extensively.
 *
 * Writing:
 * When passing an EXIF tag object with a write boolean set to true, the tag will be written to the media file if possible.
 *
 * Also note, not all tags (such as camera metadata) may be written to, while others appear quite differently to field names in Adobe Bridge.
 * For example, "Creator: Website(s)" in Adobe Bridge can be populated with the 'flattened' tag: "CreatorWorkURL" or 'xmp:CreatorWorkURL'.
 * @see https://exiftool.org/#links
 * @see https://exiftool.org/TagNames/
 *
 * Common tags
 * @see https://exiftool.org/TagNames/EXIF.html
 * @see https://exiftool.org/TagNames/XMP.html
 * @see https://exiftool.org/TagNames/IPTC.html
 *
 * Common media tags
 * @see https://exiftool.org/TagNames/JPEG.html
 * @see https://exiftool.org/TagNames/PNG.html
 * @see https://exiftool.org/TagNames/GIF.html
 * @see https://exiftool.org/TagNames/MPEG.html | MP3 (MPEG-1 layer 3 audio), MPEG-2, etc.
 * @see https://exiftool.org/TagNames/QuickTime.html | MPEG-4, Apple QuickTime, etc.
 * @todo complete the use of writeToFile by extracting the filename from the save path in both extractMetadataToJsonFile and extractMetadata.
 * @todo add documentation on the asymmetry of tags like CreatorWorkURL and Creator: Website(s), and how they differ between Adobe Bridge
 * -- research this more.
 * @todo add filter to missing tags log so that if it's empty, don't write anything.
 * @todo add exception to exiftool reports, if it comes back with an error - throw(?) but definitely add to the log for that file.
 * @todo we don't need to write to file for each tag on each file. Instead collect the write report errors object, and write it at the end.
 * @todo in fact we might be able to collect all the writes and send them to exiftool in one go, and then process the results.
 * @todo due to the asymmetry of 'flattened' tags --- a write action on one of these tags will always overwrite the original value.
 * --- This is due to the flattened tag acting only as a setter and not as a getter. Therefore the 'write' option will always be true due to the null check.
 */

/**
 * Types for use in your own code, e.g. `import type { Options } from 'exif-extract'`.
 * @typedef {import('./modules/typedefs.mjs').Options} Options
 * @typedef {import('./modules/typedefs.mjs').TagOps} TagOps
 * @typedef {import('./modules/typedefs.mjs').Metadata} Metadata
 */

/**
 * Extract metadata from media files, with a list of any missing tags.
 * @param {Required<Options>} options - Merged and validated options.
 * @returns {Promise<{ metadata: Array<Metadata>, missingTags: import('./modules/typedefs.mjs').MissingTags }>} The metadata and missing tags.
 */
async function runExtraction({
  rootDir,
  srcDir,
  tagOptions,
  validExtensions,
  useMWG,
  cache,
  maxProcs
}) {
  const settings = {
    rootDir: path.resolve(rootDir),
    tags: listTags(tagOptions).map(({ tag }) => tag),
    useMWG
  }
  const cachePath =
    cache === true
      ? defaultCachePath(settings.rootDir, [
          path.resolve(rootDir, srcDir),
          validExtensions,
          settings
        ])
      : cache && path.resolve(rootDir, cache)

  /** @type {import('./modules/typedefs.mjs').Run} */
  const run = {
    exifTool: createExifTool({ useMWG, maxProcs }),
    missingTags: {},
    cache: cachePath ? new Cache(cachePath, settings) : undefined
  }

  try {
    const metadata = await processDirectories(
      path.resolve(rootDir, srcDir),
      rootDir,
      tagOptions,
      validExtensions,
      run
    )
    if (run.cache) {
      await run.cache.save()
      console.log(`${run.cache.hits} unchanged files came from the cache.`)
    }
    console.log('Metadata extracted.')
    if (Object.keys(run.missingTags).length > 0) {
      console.error('Missing metadata:', run.missingTags)
    }
    return { metadata, missingTags: run.missingTags }
  } catch (error) {
    console.error('Error extracting metadata:', error)
    throw error
  } finally {
    await run.exifTool.end()
  }
}

/**
 * Extract metadata from media files in a directory and return it as an array of objects.
 * @param {Options} opts - An options object containing the following properties:
 *   - rootDir: The absolute path to the project directory.
 *   - srcDir: Relative (to rootDir) or absolute path of directory to traverse.
 *   - outputPath: Optional relative or absolute path to write JSON output.
 *   - tagOptions: An array of EXIF tags to extract.
 *   - validExtensions: An array of valid media extensions.
 *   - useMWG: Look for a tag's value under its related names too (defaults to false).
 *   - cache: True to only read new and changed files, or the path of a cache file (defaults to false).
 *   - maxProcs: How many copies of ExifTool to run at once.
 * @returns {Promise<Array<Metadata>>} A Promise that resolves to an array of extracted metadata objects.
 * @throws {Error} If the provided options are not valid.
 * @throws {Error} If there is an error extracting metadata.
 */
async function extractMetadata(opts) {
  if (!isObject(opts)) {
    throw new Error(`opts must be an object. Received: ${typeof opts}`)
  }

  // Merge and validate options (outputPath is optional for extractMetadata).
  const options = mergeOptions(opts, { requireOutputPath: false })
  const { metadata } = await runExtraction(options)
  return metadata
}

/**
 * Extract metadata from media files in a directory and save it to a JSON file.
 * @param {Options} opts - An options object containing the following properties:
 *   - rootDir: The absolute path to the project directory.
 *   - srcDir: Relative (to rootDir) or absolute path of directory to traverse.
 *   - outputPath: A relative or absolute path to write JSON output, with filename (or a directory path).
 *   - fileName: Optional filename when outputPath is a directory.
 *   - tagOptions: An array of EXIF tags to extract.
 *   - validExtensions: An array of valid media extensions.
 *   - useMWG: Look for a tag's value under its related names too (defaults to false).
 *   - cache: True to only read new and changed files, or the path of a cache file (defaults to false).
 *   - maxProcs: How many copies of ExifTool to run at once.
 * @returns {Promise<Array<Metadata>>} A Promise that resolves to the extracted metadata array.
 */
async function extractMetadataToJsonFile(opts) {
  if (!isObject(opts)) {
    throw new Error(`opts must be an object. Received: ${typeof opts}`)
  }

  // Merge and validate options (outputPath is required when writing to a JSON file).
  const options = mergeOptions(opts, { requireOutputPath: true })
  const { rootDir, outputPath, fileName } = options

  try {
    const { metadata, missingTags } = await runExtraction(options)
    const jsonOutput = JSON.stringify(metadata, null, 2)
    const resolvedOutputPath = resolveOutputFilePath(
      rootDir,
      outputPath,
      fileName
    )

    fs.writeFileSync(resolvedOutputPath, jsonOutput)
    console.log('Metadata saved as JSON to:', resolvedOutputPath)

    // Write missing tags log
    if (Object.keys(missingTags).length > 0) {
      const directory = path.dirname(resolvedOutputPath)
      const directoryName = path.basename(directory)

      try {
        const now = new Date()
        await writeToFile(
          `missing-tags-${directoryName}.json`,
          resolvedOutputPath,
          JSON.stringify(missingTags, null, 2),
          false,
          `${now.getTime()}-`
        )
      } catch (error) {
        console.error('Error writing missing tags log:', error)
        throw error
      }
    }
    return metadata
  } catch (error) {
    console.error('Error writing metadata to file:', error)
    throw error
  }
}

export { extractMetadata, extractMetadataToJsonFile }
