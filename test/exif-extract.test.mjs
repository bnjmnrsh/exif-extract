import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { extractMetadata, extractMetadataToJsonFile } from '../exif-extract.mjs'
import { createExifTool } from '../modules/exiftool-instance.mjs'
import {
  conditionalRightHandMerge,
  validateOptions,
  writeTagToFile
} from '../modules/helpers.mjs'
import { processDirectories } from '../modules/logic.mjs'

// Minimal valid 1x1 JPEG buffer
const TINY_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64'
)

// Read the missing tags log from a directory
const readMissingTags = (dir) => {
  const log = fs.readdirSync(dir).find((f) => f.includes('missing-tags-'))
  return JSON.parse(fs.readFileSync(path.join(dir, log), 'utf8'))
}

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

  after(() => {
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
    assert.throws(
      () =>
        validateOptions({ rootDir: tmpRoot, srcDir: 'media', useMWG: 'false' }),
      /useMWG must be true or false.*"false"/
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

    const second = await extractMetadata({
      rootDir: tmpRoot,
      srcDir: mediaDir,
      tagOptions: ['FileName']
    })

    assert.equal(second.length, 1)
    assert.equal(second[0].FileName, 'sample.jpg')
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

  it('writeTagToFile writes metadata', async () => {
    const writableImg = path.join(tmpRoot, 'writable.jpg')
    fs.writeFileSync(writableImg, TINY_JPEG)

    const exifTool = createExifTool()
    await writeTagToFile(writableImg, 'Title', 'Unit Test Title', exifTool)
    await exifTool.end()

    const results = await extractMetadata({
      rootDir: tmpRoot,
      srcDir: '.',
      tagOptions: ['FileName', 'Title']
    })
    const written = results.find((r) => r.FileName === 'writable.jpg')
    assert.equal(written?.Title, 'Unit Test Title')
  })

  it('keeps overlapping runs apart', async () => {
    const results = await Promise.all(
      ['One', 'Two', 'Three'].map((name) => {
        const dir = path.join(tmpRoot, `parallel-${name}`)
        fs.mkdirSync(dir)
        fs.writeFileSync(path.join(dir, `${name}.jpg`), TINY_JPEG)
        return extractMetadataToJsonFile({
          rootDir: tmpRoot,
          srcDir: dir,
          outputPath: path.join(dir, 'out.json'),
          tagOptions: ['FileName', { Credit: { val: name, write: true } }]
        })
      })
    )

    assert.deepEqual(
      results.map(([first]) => first.FileName),
      ['One.jpg', 'Two.jpg', 'Three.jpg']
    )
    assert.deepEqual(readMissingTags(path.join(tmpRoot, 'parallel-Two')), {
      [path.join('parallel-Two', 'Two.jpg')]: { Credit: 'Two' }
    })
  })

  it('logs missing tags for files with the same name in different folders', async () => {
    const dir = path.join(tmpRoot, 'same-name')
    for (const sub of ['a', 'b']) {
      fs.mkdirSync(path.join(dir, sub), { recursive: true })
      fs.writeFileSync(path.join(dir, sub, 'photo.jpg'), TINY_JPEG)
    }
    await extractMetadataToJsonFile({
      rootDir: tmpRoot,
      srcDir: dir,
      outputPath: path.join(dir, 'out.json'),
      tagOptions: [{ Credit: { val: 'Me', write: true } }]
    })

    assert.deepEqual(Object.keys(readMissingTags(dir)).sort(), [
      path.join('same-name', 'a', 'photo.jpg'),
      path.join('same-name', 'b', 'photo.jpg')
    ])
  })

  it('returns tags as they are in the file', async () => {
    const dir = path.join(tmpRoot, 'tagged')
    const file = path.join(dir, 'tagged.jpg')
    fs.mkdirSync(dir)
    fs.writeFileSync(file, TINY_JPEG)
    const exifTool = createExifTool()
    await exifTool.write(file, {
      'XMP:Subject': ['one', 'two', 'three'],
      'IPTC:Keywords': ['one', 'two'],
      Creator: ['Ben'],
      CreatorWorkURL: 'https://example.com',
      Rating: 0
    })
    await exifTool.end()

    const [tags] = await extractMetadata({
      rootDir: tmpRoot,
      srcDir: dir,
      tagOptions: [
        'Subject',
        'Keywords',
        'Creator',
        'CreatorWorkURL',
        'CreatorContactInfo',
        { Rating: 5 }
      ]
    })

    assert.deepEqual(tags.Subject, ['one', 'two', 'three'])
    assert.deepEqual(tags.Keywords, ['one', 'two'])
    assert.deepEqual(tags.Creator, ['Ben']) // a list, even with one name
    assert.equal(tags.CreatorWorkURL, 'https://example.com')
    assert.equal(tags.CreatorContactInfo.CiUrlWork, 'https://example.com')
    assert.equal(tags.Rating, 0) // 0 is a value, so no fallback
  })

  it('only looks for values under related tags when useMWG is true', async () => {
    const dir = path.join(tmpRoot, 'related')
    const exifTool = createExifTool()
    const files = {
      'a-related.jpg': {
        'EXIF:Artist': 'Ann',
        'IPTC:Caption-Abstract': 'A caption',
        'XMP-dc:Subject': ['one', 'two']
      },
      'b-conflict.jpg': {
        'EXIF:ImageDescription': 'SONY DSC',
        'XMP-dc:Description': 'A caption'
      }
    }
    fs.mkdirSync(dir)
    for (const [name, tags] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir, name), TINY_JPEG)
      await exifTool.write(path.join(dir, name), tags, {
        writeArgs: ['-overwrite_original']
      })
    }
    await exifTool.end()

    const run = async (options) => {
      const results = await extractMetadata({
        rootDir: tmpRoot,
        srcDir: dir,
        tagOptions: [
          { Creator: 'Fallback' },
          { Description: 'Fallback' },
          { Keywords: 'Fallback' }
        ],
        ...options
      })
      return results.map((r) => [r.Creator, r.Description, r.Keywords])
    }
    const asInFile = [
      ['Fallback', 'Fallback', 'Fallback'],
      ['Fallback', 'A caption', 'Fallback']
    ]

    assert.deepEqual(await run({}), asInFile)
    assert.deepEqual(await run({ useMWG: undefined }), asInFile)
    assert.deepEqual(await run({ useMWG: false }), asInFile)
    assert.deepEqual(await run({ useMWG: true }), [
      ['Ann', 'A caption', ['one', 'two']],
      ['Fallback', 'SONY DSC', 'Fallback'] // EXIF comes first
    ])
  })

  describe('with a stand-in ExifTool', () => {
    const process = (read, tagOptions = ['Title']) =>
      processDirectories(mediaDir, tmpRoot, tagOptions, ['.jpg'], {
        exifTool: { read },
        missingTags: {}
      })

    it('uses the fallback for blank values', async () => {
      for (const blank of [undefined, null, '', '  ', [], ['']]) {
        const [tags] = await process(
          async () => ({ Title: blank }),
          [{ Title: 'Fallback' }]
        )
        assert.equal(tags.Title, 'Fallback')
      }
    })

    it('throws when no files can be read, instead of returning an empty list', async () => {
      await assert.rejects(
        process(async () => {
          throw new Error('ExifTool stopped')
        }),
        /None of the media files/
      )
    })
  })
})
