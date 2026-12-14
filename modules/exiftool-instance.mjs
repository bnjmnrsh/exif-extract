import { ExifTool } from 'exiftool-vendored'

// Passing desired flags to the ExifTool instance isn't working at the moment
// See: https://github.com/photostructure/exiftool-vendored.js/issues/184

// https://exiftool.org/struct.html#:~:text=By%20default%2C%20tags%20are%20copied,is%20disabled%3B%20see%20below.)
// https://exiftool.org/ExifTool.html#Struct
// https://exiftool.org/struct.html

const exifToolOptions = {
  struct: 0 // undefined | 0 | 1 | 2
}

export let exifExtract = new ExifTool(exifToolOptions)

/**
 * Returns an active ExifTool instance, recreating it if the previous instance has ended.
 * @returns {ExifTool} An active ExifTool instance.
 */
export function getExifTool() {
  if (exifExtract.ended) {
    exifExtract = new ExifTool(exifToolOptions)
  }
  return exifExtract
}

/**
 * Ends the active ExifTool instance if it has not already ended.
 * @returns {Promise<void>} A promise that resolves when the ExifTool process has exited.
 */
export async function endExifTool() {
  if (!exifExtract.ended) {
    await exifExtract.end()
  }
}
