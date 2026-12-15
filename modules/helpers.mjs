import fs from 'fs'
import path from 'path'
import { defaults } from './default-options.mjs'

/**
 * Helper to check if a value is a plain object.
 * @param {unknown} value - The value to check.
 * @returns {value is Record<string, unknown>} True if the value is an object, false otherwise.
 */
function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Anything can be thrown, so this makes sure that we have an error to read from.
 * @param {unknown} error - What was thrown.
 * @returns {NodeJS.ErrnoException} The error.
 */
function toError(error) {
  return error instanceof Error ? error : new Error(String(error))
}

/**
 * Checks if a file or directory path is valid and has the required permissions.
 * @param {string} targetPath - The path to check.
 * @param {string} keyName - The option key name for error reporting.
 * @param {number} [mode] - The fs access mode to check.
 * @returns {boolean} Returns true if the path has the required permissions.
 * @throws {Error} Throws an error if the path is not valid or lacks permissions.
 */
function checkPathPermissions(targetPath, keyName, mode = fs.constants.W_OK) {
  if (!targetPath || typeof targetPath !== 'string') {
    throw new Error(
      `${keyName} must be a non-empty string. Received: ${typeof targetPath}`
    )
  }

  try {
    fs.accessSync(targetPath, mode)
    return true
  } catch (error) {
    throw new Error(
      `${keyName} is not a valid path or you don't have the required permissions. Received: ${JSON.stringify(
        targetPath
      )}`,
      { cause: error }
    )
  }
}

/**
 * Resolves the full JSON output file path from rootDir, outputPath, and fileName.
 * If outputPath is an existing directory or ends with a path separator, fileName is appended.
 * @param {string} rootDir - The absolute path to the project directory.
 * @param {string} outputPath - Relative or absolute output file or directory path.
 * @param {string} [fileName] - Default filename used when outputPath is a directory.
 * @returns {string} The resolved output file path.
 */
function resolveOutputFilePath(
  rootDir,
  outputPath,
  fileName = 'metadata.json'
) {
  const resolved = path.resolve(rootDir, outputPath)
  const endsWithSep = outputPath.endsWith('/') || outputPath.endsWith(path.sep)

  if (endsWithSep) {
    return path.join(resolved, fileName)
  }

  try {
    if (fs.statSync(resolved).isDirectory()) {
      return path.join(resolved, fileName)
    }
  } catch {
    // Path does not exist yet; treat as file path
  }

  return resolved
}

/**
 * Validate options. Throws if the options object is not formed correctly, or returns the validated options object.
 * @param {import('./typedefs.mjs').Options} opts - An options object containing the following properties:
 *   - rootDir: The absolute path to the project directory.
 *   - srcDir: Relative (to rootDir) or absolute path of directory to traverse.
 *   - outputPath: A relative or absolute path to write JSON output, with filename (or directory).
 *   - fileName: Optional filename when outputPath is a directory.
 *   - tagOptions: An array of EXIF tags to extract.
 *   - validExtensions: An array of valid media extensions.
 *   - useMWG: Look for a tag's value under its related names too.
 *   - cache: True to only read new and changed files, or a folder to keep the cache in.
 *   - maxProcs: How many copies of ExifTool to run at once.
 * @param {{ requireOutputPath?: boolean }} [config] - Validation configuration.
 * @returns {import('./typedefs.mjs').Options} The validated options object.
 * @throws {Error} Throws an error if the options object is missing or not an object.
 * @throws {Error} Throws an error if required path properties are missing or invalid.
 * @throws {Error} Throws an error if the tagOptions property is present but not an array.
 * @throws {Error} Throws an error if the validExtensions property is present but not an array.
 * @throws {Error} Throws an error if the useMWG property is present but not a boolean.
 * @throws {Error} Throws an error if the cache property is present but not a boolean or a folder.
 * @throws {Error} Throws an error if the maxProcs property is present but not a whole number above 0.
 */
function validateOptions(opts, { requireOutputPath = false } = {}) {
  if (!isObject(opts)) {
    throw new Error(
      `You must pass an options object minimally containing "rootDir" and "srcDir" properties. Received: ${typeof opts}`
    )
  }

  if (!opts.rootDir || !opts.srcDir) {
    throw new Error(
      'You must pass an options object minimally containing "rootDir" and "srcDir" properties.'
    )
  }

  if (requireOutputPath && !opts.outputPath) {
    throw new Error(
      'You must pass an options object containing "rootDir", "srcDir", and "outputPath" properties.'
    )
  }

  // Validate rootDir is a readable path
  checkPathPermissions(opts.rootDir, 'rootDir', fs.constants.R_OK)

  // Validate srcDir (relative to rootDir or absolute) is a readable path
  if (typeof opts.srcDir !== 'string') {
    throw new Error(
      `srcDir must be a non-empty string. Received: ${typeof opts.srcDir}`
    )
  }
  const resolvedSrcDir = path.resolve(opts.rootDir, opts.srcDir)
  checkPathPermissions(resolvedSrcDir, 'srcDir', fs.constants.R_OK)

  // Validate outputPath parent directory is writable when outputPath is provided
  if (opts.outputPath) {
    if (typeof opts.outputPath !== 'string') {
      throw new Error(
        `outputPath must be a non-empty string. Received: ${typeof opts.outputPath}`
      )
    }
    const resolvedOutputFile = resolveOutputFilePath(
      opts.rootDir,
      opts.outputPath,
      opts.fileName || defaults.fileName
    )
    checkPathPermissions(
      path.dirname(resolvedOutputFile),
      'outputPath',
      fs.constants.W_OK
    )
  }

  // Validate optional properties
  if (opts.tagOptions !== undefined && !Array.isArray(opts.tagOptions)) {
    throw new Error(
      `tagOptions must be an array of tag names or tag option objects. Received: ${JSON.stringify(
        opts.tagOptions
      )}`
    )
  }
  if (
    opts.validExtensions !== undefined &&
    !Array.isArray(opts.validExtensions)
  ) {
    throw new Error(
      `validExtensions must be an array. Received: ${JSON.stringify(
        opts.validExtensions
      )}`
    )
  }
  if (opts.useMWG !== undefined && typeof opts.useMWG !== 'boolean') {
    throw new Error(
      `useMWG must be true or false. Received: ${JSON.stringify(opts.useMWG)}`
    )
  }
  if (
    opts.cache !== undefined &&
    typeof opts.cache !== 'boolean' &&
    (typeof opts.cache !== 'string' || opts.cache.trim() === '')
  ) {
    throw new Error(
      `cache must be true, false or a folder. Received: ${JSON.stringify(opts.cache)}`
    )
  }
  if (
    typeof opts.cache === 'string' &&
    fs
      .statSync(path.resolve(opts.rootDir, opts.cache), {
        throwIfNoEntry: false
      })
      ?.isFile()
  ) {
    throw new Error(
      `cache must be a folder, but this is a file: ${JSON.stringify(opts.cache)}`
    )
  }
  if (
    opts.maxProcs !== undefined &&
    !(Number.isInteger(opts.maxProcs) && opts.maxProcs > 0)
  ) {
    throw new Error(
      `maxProcs must be a whole number above 0. Received: ${JSON.stringify(opts.maxProcs)}`
    )
  }

  return opts
}

/**
 * Merge properties from the right-hand object into the left-hand object, but only if those properties already exist in the left-hand object.
 * Properties set to undefined are ignored, so they keep their original value.
 * @param {Record<string, unknown>} obj1 - Original or default object.
 * @param {Record<string, unknown>} obj2 - A provided object.
 * @returns {Record<string, unknown>} A merged object.
 */
function conditionalRightHandMerge(obj1, obj2) {
  const merged = { ...obj1 }
  if (!isObject(obj2)) {
    return merged
  }
  for (const key in obj1) {
    // Only assign values for keys that exist in original object.
    if (Object.hasOwn(obj2, key) && obj2[key] !== undefined) {
      merged[key] = obj2[key]
    }
  }
  return merged
}

/**
 * Merge project defaults with user-provided options.
 * @param {import('./typedefs.mjs').Options} options - User-provided options.
 * @param {{ requireOutputPath?: boolean }} [config] - Validation configuration.
 * @returns {Required<import('./typedefs.mjs').Options>} A merged options object.
 */
function mergeOptions(options, config = {}) {
  if (!isObject(options)) {
    throw new Error(`opts must be an object. Received: ${typeof options}`)
  }
  for (const name of Object.keys(options)) {
    if (!Object.hasOwn(defaults, name)) {
      console.warn(
        `Ignored unknown option "${name}". The options are: ${Object.keys(defaults).join(', ')}.`
      )
    }
  }
  const merged = /** @type {Required<import('./typedefs.mjs').Options>} */ (
    conditionalRightHandMerge(defaults, options)
  )

  // Throws if the provided options are not valid.
  validateOptions(merged, config)
  return merged
}

/**
 * Recursively traverse directories and return an array of all files that match any of the provided extensions.
 * Links to missing files, and links back to a folder that contains them, are skipped.
 * @param {string} dir - Absolute path of directory to traverse.
 * @param {Array<string>} extensions - An array of valid extensions.
 * @param {Array<string>} [filesList] - An optional accumulator array of files.
 * @param {Array<string>} [parents] - The real paths of the directories above this one.
 * @returns {Promise<Array<string>>} The array of matching file paths.
 */
async function getFiles(dir, extensions, filesList = [], parents = []) {
  const normalizedExtensions = extensions.map((ext) => ext.toLowerCase())
  try {
    const realDir = await fs.promises.realpath(dir)
    if (parents.includes(realDir)) {
      console.warn(`Skipped ${dir}: it links back to a folder that contains it`)
      return filesList
    }
    const files = await fs.promises.readdir(dir)
    for (const file of files) {
      if (file.startsWith('.')) {
        continue // Skip invisible files
      }

      const filePath = path.join(dir, file)
      let stat
      try {
        stat = await fs.promises.stat(filePath)
      } catch (error) {
        console.warn(`Skipped ${filePath}: ${toError(error).message}`)
        continue
      }

      if (stat.isDirectory()) {
        await getFiles(filePath, normalizedExtensions, filesList, [
          ...parents,
          realDir
        ])
      } else {
        const fileExtension = path.extname(filePath).toLowerCase()
        if (normalizedExtensions.includes(fileExtension)) {
          filesList.push(filePath)
        }
      }
    }
    return filesList
  } catch (error) {
    console.error(error)
    throw new Error(`Error reading directory: ${dir}`, { cause: error })
  }
}

/**
 * Writes a tag and its value to a file.
 * @param {string} absFilePath - The absolute path of the file.
 * @param {string} tag - The tag to write.
 * @param {unknown} val - The value of the tag.
 * @param {import('exiftool-vendored').ExifTool} exifTool - The ExifTool instance to use.
 * @returns {Promise<void>} A promise that resolves when the tag is successfully written to the file, or rejects with an error if there was a problem.
 */
async function writeTagToFile(absFilePath, tag, val, exifTool) {
  try {
    await fs.promises.access(absFilePath, fs.constants.W_OK)
  } catch (error) {
    const { code } = toError(error)
    if (code === 'ENOENT') {
      throw new Error(`File does not exist: ${absFilePath}`, { cause: error })
    } else if (code === 'EACCES') {
      throw new Error(`File is not writable: ${absFilePath}`, { cause: error })
    } else {
      throw error
    }
  }
  try {
    console.log(
      `-- exiftool writing: ${tag} : ${val} \n   to file: ${absFilePath}`
    )
    const result = await exifTool.write(absFilePath, { [tag]: val })
    console.warn(`-- exiftool reports: ${JSON.stringify(result)}`)
  } catch (error) {
    console.error('-- exiftool write error:', error)
    throw error
  }
}

/**
 * Writes a file to disk.
 * Warning: overwrites any existing file of the same name unless fileAppend is true.
 * @param {string} fileName - The name of the file.
 * @param {string} filePath - Reference path whose parent directory is used for writing.
 * @param {string} writeValue - The value to write to the file.
 * @param {boolean} [fileAppend] - A boolean indicating whether to append the writeValue to the file.
 * @param {string|null} [fileNamePrepend] - An optional string to prepend to the file name.
 * @returns {Promise<void>} A promise that resolves when the file is written.
 * @throws {TypeError} If writeValue is not a string.
 * @throws {TypeError} If filePath is not a string.
 * @throws {TypeError} If fileName is not a string.
 * @throws {TypeError} If fileAppend is not a boolean.
 * @throws {TypeError} If fileNamePrepend is not a string or null.
 */
async function writeToFile(
  fileName,
  filePath,
  writeValue,
  fileAppend = false,
  fileNamePrepend = null
) {
  if (typeof writeValue !== 'string') {
    throw new TypeError('writeValue must be a string')
  }
  if (typeof filePath !== 'string') {
    throw new TypeError('filePath must be a string')
  }
  if (typeof fileName !== 'string') {
    throw new TypeError('fileName must be a string')
  }
  if (typeof fileAppend !== 'boolean') {
    throw new TypeError('fileAppend must be a boolean')
  }
  if (fileNamePrepend !== null && typeof fileNamePrepend !== 'string') {
    throw new TypeError('fileNamePrepend must be a string')
  }

  const newFileName = fileNamePrepend
    ? `${fileNamePrepend}${fileName}`
    : fileName
  const targetDir = path.dirname(filePath)
  const newFilePath = path.join(targetDir, newFileName)

  try {
    await fs.promises.access(targetDir, fs.constants.W_OK)
  } catch (error) {
    if (toError(error).code === 'EACCES') {
      throw new Error(`Directory is not writable: ${targetDir}`, {
        cause: error
      })
    }
    throw error
  }

  if (fileAppend) {
    await fs.promises.appendFile(newFilePath, writeValue)
  } else {
    await fs.promises.writeFile(newFilePath, writeValue)
  }
}

/**
 * Records a missing tag and its fallback value.
 * @param {import('./typedefs.mjs').MissingTags} missingTags - The current run's missing tags, this is added to.
 * @param {string} sourceFile - The media file's path, relative to rootDir.
 * @param {string} tag - The missing EXIF tag.
 * @param {unknown} val - The default value for the missing EXIF tag.
 * @returns {void}
 */
function logMissingTag(missingTags, sourceFile, tag, val) {
  missingTags[sourceFile] ??= {}
  missingTags[sourceFile][tag] = val
}

export {
  conditionalRightHandMerge,
  getFiles,
  isObject,
  logMissingTag,
  mergeOptions,
  resolveOutputFilePath,
  toError,
  validateOptions,
  writeTagToFile,
  writeToFile
}
