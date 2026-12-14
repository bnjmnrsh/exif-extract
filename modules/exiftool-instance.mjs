import { ExifTool } from 'exiftool-vendored'

/**
 * Creates an ExifTool instance. Each run has its own, so that one run finishing can't stop another.
 * Call `.end()` on it when you're done, or Node won't exit.
 * @see https://exiftool.org/struct.html
 * @returns {ExifTool} A new ExifTool instance.
 */
export function createExifTool() {
  return new ExifTool({
    // Return both 'flattened' tags (CreatorWorkURL) and their parent objects (CreatorContactInfo)
    struct: 2,
    // Return each tag as it is in the file. When true, related tags such as Keywords and Subject are merged.
    useMWG: false
  })
}
