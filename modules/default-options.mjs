import { DefaultMaxProcs } from 'exiftool-vendored'

/**
 * Default options.
 * @type {import('./typedefs.mjs').Options}
 */
export const defaults = {
  rootDir: '',
  srcDir: '',
  outputPath: '',
  fileName: 'metadata.json',
  tagOptions: [],
  validExtensions: ['.jpg', '.jpeg'],
  useMWG: false,
  cachePath: '',
  maxProcs: DefaultMaxProcs
}
