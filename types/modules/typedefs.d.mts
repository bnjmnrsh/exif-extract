/**
 * A fallback value for a tag, used when the media file doesn't have it.
 * To use an object as the fallback, put it in `val`.
 */
export type TagFallback = string | number | boolean | null | Array<unknown> | {
    val: unknown;
    write?: boolean;
};
/**
 * The tags to extract. Each entry may be:
 *      - A string, the EXIF key name. This will simply include the tag value in the output, if it has been populated on the media file.
 *      - An object with the key and fallback value. In this case, if the tag is not populated on the media file, the fallback value will be used.
 *      - The value may also optionally be an object with `val` and an optional `write` boolean (defaults to false).
 *      - An object may hold several tags.
 *      - A tag may have a group prefix, such as 'XMP-xmpRights:Marked'.
 */
export type TagOps = string | Record<string, TagFallback>;
/**
 * - The configuration options.
 */
export type Options = {
    /**
     * - Relative (to rootDir) or absolute path of the directory to traverse.
     */
    srcDir: string;
    /**
     * - The absolute path to the project directory.
     */
    rootDir: string;
    /**
     * - Relative (to rootDir) or absolute path of the JSON output file (or directory).
     */
    outputPath?: string | undefined;
    /**
     * - The name of the output file with extension (used when outputPath is a directory).
     */
    fileName?: string | undefined;
    /**
     * - An array of EXIF tags to extract.
     */
    tagOptions?: TagOps[] | undefined;
    /**
     * - An array of valid media extensions.
     */
    validExtensions?: string[] | undefined;
    /**
     * - Look for a tag's value under its related names too (defaults to false).
     */
    useMWG?: boolean | undefined;
    /**
     * - Set to true to only read new and changed files, or to a folder (relative to rootDir, or absolute) to choose where the cache is kept (defaults to false).
     */
    cache?: string | boolean | undefined;
    /**
     * - How many copies of ExifTool to run at once (defaults to a quarter of your processor's cores).
     */
    maxProcs?: number | undefined;
};
/**
 * The metadata from one media file. Other than these three, the keys are the tags you asked for.
 * Their values depend on the file, so check them before use.
 */
export type Metadata = {
    id: string;
    SourceFile: string;
    Directory: string;
    [tag: string]: unknown;
};
/**
 * Tags that were missing from each media file, and the fallback values used instead.
 */
export type MissingTags = Record<string, Record<string, unknown>>;
/**
 * What belongs to a single run. Runs can overlap, so none of this is shared between them.
 */
export type Run = {
    /**
     * - The run's own ExifTool instance.
     */
    exifTool: any;
    /**
     * - The run's cache, if it has one.
     */
    cache?: any;
    /**
     * - Missing tags found so far.
     */
    missingTags: MissingTags;
};
