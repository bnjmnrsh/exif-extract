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

  it('gives each item an id, relative to srcDir', async () => {
    const dir = path.join(tmpRoot, 'ids')
    fs.mkdirSync(path.join(dir, 'sub'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'photo.jpg'), TINY_JPEG)
    fs.writeFileSync(path.join(dir, 'sub', 'photo.jpg'), TINY_JPEG)

    for (const tagOptions of [['FileName'], []]) {
      const results = await extractMetadata({
        rootDir: tmpRoot,
        srcDir: 'ids',
        tagOptions
      })
      assert.deepEqual(results.map((r) => r.id).sort(), [
        'photo.jpg',
        'sub/photo.jpg'
      ])
    }
  })

  it('finds tags by their group prefix', async () => {
    const dir = path.join(tmpRoot, 'prefixed')
    const file = path.join(dir, 'prefixed.jpg')
    fs.mkdirSync(dir)
    fs.writeFileSync(file, TINY_JPEG)
    const exifTool = createExifTool()
    await exifTool.write(file, {
      'XMP-xmpRights:Marked': 'true',
      'XMP:UsageTerms': 'Terms',
      'XMP-photoshop:City': 'Glasgow',
      'IPTC:City': 'Govan'
    })
    await exifTool.end()

    const [tags] = await extractMetadata({
      rootDir: tmpRoot,
      srcDir: dir,
      tagOptions: [
        { 'XMP-xmpRights:Marked': 'Fallback' },
        'xmp:usageterms',
        'XMP:City',
        'IPTC:City',
        'EXIF:City',
        { 'MY:CustomTag': 'Custom' }
      ]
    })

    assert.equal(tags['XMP-xmpRights:Marked'], true)
    assert.equal(tags['xmp:usageterms'], 'Terms')
    assert.equal(tags['XMP:City'], 'Glasgow')
    assert.equal(tags['IPTC:City'], 'Govan')
    assert.ok(!('EXIF:City' in tags))
    assert.equal(tags['MY:CustomTag'], 'Custom')
  })

  it('uses every tag in an object', async () => {
    const [tags] = await extractMetadata({
      rootDir: tmpRoot,
      srcDir: 'media',
      tagOptions: [{ Credit: 'a', Source: { val: 'b' } }]
    })
    assert.equal(tags.Credit, 'a')
    assert.equal(tags.Source, 'b')
  })

  it('uses the default for options set to undefined', async () => {
    const [tags] = await extractMetadata({
      rootDir: tmpRoot,
      srcDir: 'media',
      tagOptions: undefined,
      validExtensions: undefined
    })
    assert.equal(tags.FileName, 'sample.jpg')
  })

  it('warns about unknown options', async (t) => {
    const warn = t.mock.method(console, 'warn', () => {})
    await extractMetadata({
      rootDir: tmpRoot,
      srcDir: 'media',
      tagOption: ['Title']
    })
    assert.equal(warn.mock.callCount(), 1)
    assert.match(warn.mock.calls[0].arguments[0], /"tagOption".*tagOptions/)
  })

  it('skips files that are not really media, and broken or circular links', async (t) => {
    const warn = t.mock.method(console, 'warn', () => {})
    const dir = path.join(tmpRoot, 'unreadable')
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, 'good.jpg'), TINY_JPEG)
    fs.writeFileSync(path.join(dir, 'empty.jpg'), '')
    fs.writeFileSync(path.join(dir, 'text.jpg'), 'not an image')
    fs.symlinkSync(path.join(dir, 'missing.jpg'), path.join(dir, 'broken.jpg'))
    fs.symlinkSync(dir, path.join(dir, 'loop'))

    const results = await extractMetadata({
      rootDir: tmpRoot,
      srcDir: dir,
      tagOptions: [{ Title: 'Fallback' }]
    })
    assert.deepEqual(
      results.map((r) => r.id),
      ['good.jpg']
    )
    const warnings = warn.mock.calls.map((c) => c.arguments[0]).join('\n')
    for (const name of ['empty.jpg', 'text.jpg', 'broken.jpg', 'loop']) {
      assert.match(warnings, new RegExp(`Skipped .*${name}: `))
    }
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
