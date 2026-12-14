import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { extractMetadata, extractMetadataToJsonFile } from '../exif-extract.mjs'
import { endExifTool } from '../modules/exiftool-instance.mjs'
import {
  conditionalRightHandMerge,
  missingTags,
  validateOptions,
  writeTagToFile
} from '../modules/helpers.mjs'

// Minimal valid 1x1 JPEG buffer
const TINY_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64'
)

describe('exif-extract', () => {
  let tmpRoot
  let mediaDir
  let outDir
  let sampleImage

  before(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'exif-extract-test-'))
    mediaDir = path.join(tmpRoot, 'media')
    outDir = path.join(tmpRoot, 'out')
    fs.mkdirSync(mediaDir)
    fs.mkdirSync(outDir)
    sampleImage = path.join(mediaDir, 'sample.jpg')
    fs.writeFileSync(sampleImage, TINY_JPEG)
  })

  after(async () => {
    await endExifTool()
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  })

  it('validates options synchronously and allows omitting outputPath for extractMetadata', () => {
    assert.throws(() => validateOptions(null), /must pass an options object/)
    assert.throws(
      () => validateOptions({ rootDir: tmpRoot, srcDir: 'nonexistent-dir' }),
      /srcDir is not a valid path/
    )
    assert.throws(
      () =>
        validateOptions(
          { rootDir: tmpRoot, srcDir: 'media' },
          { requireOutputPath: true }
        ),
      /outputPath/
    )
    assert.throws(
      () =>
        validateOptions({
          rootDir: tmpRoot,
          srcDir: 'media',
          tagOptions: 'not-an-array'
        }),
      /tagOptions must be an array.*not-an-array/
    )

    const valid = validateOptions({ rootDir: tmpRoot, srcDir: 'media' })
    assert.equal(valid.rootDir, tmpRoot)
  })

  it('merges objects safely with prototype-less objects', () => {
    const nullProto = Object.create(null)
    nullProto.srcDir = 'media'
    nullProto.extraKey = 'ignored'
    const merged = conditionalRightHandMerge(
      { srcDir: '', rootDir: '' },
      nullProto
    )
    assert.deepEqual(merged, { srcDir: 'media', rootDir: '' })
  })

  it('extracts metadata with relative srcDir, fallbacks, null fallbacks, and multiple runs', async () => {
    const first = await extractMetadata({
      rootDir: tmpRoot,
      srcDir: 'media',
      tagOptions: [
        'FileName',
        'ImageWidth',
        { Credit: 'Eddie Adams' },
        { Subject: null },
        { CopyrightNotice: { val: '© Test', write: true } }
      ]
    })

    assert.equal(first.length, 1)
    assert.equal(first[0].FileName, 'sample.jpg')
    assert.equal(first[0].ImageWidth, 1)
    assert.equal(first[0].Credit, 'Eddie Adams')
    assert.equal(first[0].Subject, null)
    assert.equal(first[0].CopyrightNotice, '© Test')
    assert.equal(first[0].SourceFile, path.join('media', 'sample.jpg'))
    assert.equal(first[0].Directory, 'media')
    assert.equal(missingTags['sample.jpg']?.CopyrightNotice, '© Test')

    // Second call should re-initialize ExifTool cleanly and clear prior missingTags
    const second = await extractMetadata({
      rootDir: tmpRoot,
      srcDir: mediaDir,
      tagOptions: ['FileName']
    })

    assert.equal(second.length, 1)
    assert.equal(second[0].FileName, 'sample.jpg')
    assert.deepEqual(missingTags, {})
  })

  it('writes JSON and missing-tags log for both file and directory outputPath', async () => {
    const explicitFile = path.join(outDir, 'explicit.json')
    await extractMetadataToJsonFile({
      rootDir: tmpRoot,
      srcDir: 'media',
      outputPath: explicitFile,
      tagOptions: [
        'FileName',
        { CopyrightNotice: { val: '© Test', write: true } }
      ]
    })

    const parsedExplicit = JSON.parse(fs.readFileSync(explicitFile, 'utf8'))
    assert.equal(parsedExplicit.length, 1)
    assert.equal(parsedExplicit[0].CopyrightNotice, '© Test')

    const missingLogs = fs
      .readdirSync(outDir)
      .filter((f) => f.endsWith('missing-tags-out.json'))
    assert.ok(missingLogs.length >= 1)

    // Also verify directory outputPath + fileName
    await extractMetadataToJsonFile({
      rootDir: tmpRoot,
      srcDir: 'media',
      outputPath: 'out/',
      fileName: 'custom.json',
      tagOptions: ['FileName']
    })

    const parsedDir = JSON.parse(
      fs.readFileSync(path.join(outDir, 'custom.json'), 'utf8')
    )
    assert.equal(parsedDir[0].FileName, 'sample.jpg')
  })

  it('writeTagToFile writes metadata using the active ExifTool instance', async () => {
    const writableImg = path.join(tmpRoot, 'writable.jpg')
    fs.writeFileSync(writableImg, TINY_JPEG)

    await writeTagToFile(writableImg, 'Title', 'Unit Test Title')
    await endExifTool()

    const results = await extractMetadata({
      rootDir: tmpRoot,
      srcDir: '.',
      tagOptions: ['FileName', 'Title']
    })
    const written = results.find((r) => r.FileName === 'writable.jpg')
    assert.equal(written?.Title, 'Unit Test Title')
  })
})
