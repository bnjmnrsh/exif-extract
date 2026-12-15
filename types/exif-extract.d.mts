/**
 * Types for use in your own code, e.g. `import type { Options } from 'exif-extract'`.
 */
export type Options = import("./modules/typedefs.mjs").Options;
/**
 * Types for use in your own code, e.g. `import type { Options } from 'exif-extract'`.
 */
export type TagOps = import("./modules/typedefs.mjs").TagOps;
/**
 * Types for use in your own code, e.g. `import type { Options } from 'exif-extract'`.
 */
export type Metadata = import("./modules/typedefs.mjs").Metadata;
/**
 * Extract metadata from media files in a directory and return it as an array of objects.
 * @param {Options} opts - An options object containing the following properties:
 *   - rootDir: The absolute path to the project directory.
 *   - srcDir: Relative (to rootDir) or absolute path of directory to traverse.
 *   - outputPath: Optional relative or absolute path to write JSON output.
 *   - tagOptions: An array of EXIF tags to extract.
 *   - validExtensions: An array of valid media extensions.
 *   - useMWG: Look for a tag's value under its related names too (defaults to false).
 *   - cachePath: Relative (to rootDir) or absolute path of a cache file, so that only new and changed files are read.
 *   - maxProcs: How many copies of ExifTool to run at once.
 * @returns {Promise<Array<Metadata>>} A Promise that resolves to an array of extracted metadata objects.
 * @throws {Error} If the provided options are not valid.
 * @throws {Error} If there is an error extracting metadata.
 */
export function extractMetadata(opts: Options): Promise<Array<Metadata>>;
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
 *   - cachePath: Relative (to rootDir) or absolute path of a cache file, so that only new and changed files are read.
 *   - maxProcs: How many copies of ExifTool to run at once.
 * @returns {Promise<Array<Metadata>>} A Promise that resolves to the extracted metadata array.
 */
export function extractMetadataToJsonFile(opts: Options): Promise<Array<Metadata>>;
