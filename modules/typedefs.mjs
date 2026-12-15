/**
 * A fallback value for a tag, used when the media file doesn't have it.
 * To use an object as the fallback, put it in `val`.
 * @typedef {string | number | boolean | null | Array<unknown> | { val: unknown, write?: boolean }} TagFallback
 */

/**
 * The tags to extract. Each entry may be:
 *      - A string, the EXIF key name. This will simply include the tag value in the output, if it has been populated on the media file.
 *      - An object with the key and fallback value. In this case, if the tag is not populated on the media file, the fallback value will be used.
 *      - The value may also optionally be an object with `val` and an optional `write` boolean (defaults to false).
 *      - An object may hold several tags.
 *      - A tag may have a group prefix, such as 'XMP-xmpRights:Marked'.
 * @typedef {string | Record<string, TagFallback>} TagOps
 */

/**
 * Options object.
 * @typedef {object} Options - The configuration options.
 * @property {string} srcDir - Relative (to rootDir) or absolute path of the directory to traverse.
 * @property {string} rootDir - The absolute path to the project directory.
 * @property {string} [outputPath] - Relative (to rootDir) or absolute path of the JSON output file (or directory).
 * @property {string} [fileName] - The name of the output file with extension (used when outputPath is a directory).
 * @property {Array<TagOps>} [tagOptions] - An array of EXIF tags to extract.
 * @property {Array<string>} [validExtensions] - An array of valid media extensions.
 * @property {boolean} [useMWG] - Look for a tag's value under its related names too (defaults to false).
 * @property {boolean | string} [cache] - Set to true to only read new and changed files, or to a folder (relative to rootDir, or absolute) to choose where the cache is kept (defaults to false).
 * @property {number} [maxProcs] - How many copies of ExifTool to run at once (defaults to a quarter of your processor's cores).
 */

/**
 * The metadata from one media file. Other than these three, the keys are the tags you asked for.
 * Their values depend on the file, so check them before use.
 * @typedef {{ id: string, SourceFile: string, Directory: string, [tag: string]: unknown }} Metadata
 */

/**
 * Tags that were missing from each media file, and the fallback values used instead.
 * @typedef {Record<string, Record<string, unknown>>} MissingTags
 */

/**
 * What belongs to a single run. Runs can overlap, so none of this is shared between them.
 * @typedef {object} Run
 * @property {import('./exiftool-instance.mjs').GroupedExifTool} exifTool - The run's own ExifTool instance.
 * @property {import('./cache.mjs').Cache} [cache] - The run's cache, if it has one.
 * @property {MissingTags} missingTags - Missing tags found so far.
 */

export {}
