import { ExifTool } from 'exiftool-vendored'

/**
 * Creates an ExifTool instance. Each run has its own, so that one run finishing can't stop another.
 * Call `.end()` on it when you're done, or Node won't exit.
 * @see https://exiftool.org/struct.html
 * @see https://exiftool.org/TagNames/MWG.html
 * @param {{ useMWG?: boolean }} [options] - `useMWG`: look for a tag's value under its related names too (defaults to false).
 * @returns {ExifTool} A new ExifTool instance.
 */
export function createExifTool({ useMWG = false } = {}) {
  return new ExifTool({
    // Return both 'flattened' tags (CreatorWorkURL) and their parent objects (CreatorContactInfo)
    struct: 2,
    // When false, each tag is returned as it is in the file. When true, one value is picked from related tags,
    // such as Artist, By-line and Creator. exiftool-vendored defaults to true, so always set it.
    useMWG
  })
}
