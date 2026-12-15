import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'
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

  it('returns the same plain tags when prefixed tags are read too', async () => {
    const dir = path.join(tmpRoot, 'same-plain')
    const file = path.join(dir, 'photo.jpg')
    fs.mkdirSync(dir)
    fs.writeFileSync(file, TINY_JPEG)
    const exifTool = createExifTool()
    await exifTool.write(file, {
      'XMP-photoshop:City': 'Glasgow',
      'IPTC:City': 'Govan',
      'EXIF:DateTimeOriginal': '2024:06:27 17:57:18',
      'EXIF:OffsetTimeOriginal': '+01:00',
      'EXIF:Orientation#': 6
    })
    const plain = await exifTool.read(file)
    const both = await exifTool.readWithGroups(file, [
      'XMP:City',
      'IPTC:City',
      'EXIF:DateTimeOriginal'
    ])
    await exifTool.end()

    const { 'XMP:City': xmp, 'IPTC:City': iptc, ...others } = both
    const { 'EXIF:DateTimeOriginal': date, ...rest } = others
    assert.equal(xmp, 'Glasgow')
    assert.equal(iptc, 'Govan')
    assert.deepEqual(date, plain.DateTimeOriginal)
    delete plain.FileAccessDate
    delete rest.FileAccessDate
    assert.deepEqual(rest, plain)
  })

  it('checks cache and maxProcs', () => {
    const base = { rootDir: tmpRoot, srcDir: 'media' }
    for (const cache of ['', 1, null]) {
      assert.throws(
        () => validateOptions({ ...base, cache }),
        /cache must be true, false or a folder/
      )
    }
    for (const maxProcs of [0, 1.5, '4']) {
      assert.throws(
        () => validateOptions({ ...base, maxProcs }),
        /maxProcs must be a whole number above 0/
      )
    }
    assert.equal(createExifTool({ maxProcs: 2 }).options.maxProcs, 2)
  })

  describe('cache', () => {
    const tagOptions = [
      'Title',
      'DateCreated',
      { Credit: { val: 'Me', write: true } }
    ]
    let dir
    let options

    // Run, and list the files that were read instead of coming from the cache
    const run = async (t, changes = {}) => {
      const log = t.mock.method(console, 'log', () => {})
      const results = await extractMetadata({ ...options, ...changes })
      const read = log.mock.calls
        .filter((call) => call.arguments[0] === 'Reading:')
        .map((call) => path.basename(call.arguments[1]))
        .sort()
      log.mock.restore()
      return { results, read }
    }
    const write = async (name, tags) => {
      const file = path.join(dir, name)
      const exifTool = createExifTool()
      if (!fs.existsSync(file)) fs.writeFileSync(file, TINY_JPEG)
      await exifTool.write(file, tags, { writeArgs: ['-overwrite_original'] })
      await exifTool.end()
    }

    beforeEach(async () => {
      dir = fs.mkdtempSync(path.join(tmpRoot, 'cache-'))
      options = {
        rootDir: dir,
        srcDir: '.',
        tagOptions,
        cache: 'new/folder'
      }
      await write('a.jpg', {
        Title: 'One',
        'XMP-photoshop:DateCreated': '2024:06:27 17:57:18+01:00'
      })
      await write('b.jpg', { Title: 'Two' })
    })

    it('only reads new and changed files', async (t) => {
      const file = path.join(dir, 'b.jpg')
      const modified = new Date('2024-01-01')
      fs.utimesSync(file, modified, modified)
      const before = fs.statSync(file)

      const first = await run(t)
      assert.deepEqual(first.read, ['a.jpg', 'b.jpg'])

      const second = await run(t)
      assert.deepEqual(second.read, [])
      assert.deepEqual(second.results, first.results)
      assert.equal(
        second.results[0].DateCreated.constructor.name,
        'ExifDateTime'
      )

      // The same length, with the old modified time put back, as some apps do
      await write('b.jpg', { Title: 'New' })
      fs.utimesSync(file, modified, modified)
      const { size, mtimeMs } = fs.statSync(file)
      assert.deepEqual([size, mtimeMs], [before.size, before.mtimeMs])
      await write('c.jpg', { Title: 'Three' })
      fs.rmSync(path.join(dir, 'a.jpg'))

      const third = await run(t)
      assert.deepEqual(third.read, ['b.jpg', 'c.jpg'])
      assert.deepEqual(
        third.results.map((r) => r.Title),
        ['New', 'Three']
      )
      const folder = path.join(dir, options.cache)
      const [cacheFile] = fs.readdirSync(folder)
      const cache = fs.readFileSync(path.join(folder, cacheFile), 'utf8')
      assert.deepEqual(Object.keys(JSON.parse(cache).files).sort(), [
        'b.jpg',
        'c.jpg'
      ])
    })

    it('starts again when the settings change, but not for fallback values', async (t) => {
      await run(t)
      const fallback = await run(t, {
        tagOptions: ['Title', 'DateCreated', { Credit: 'You' }]
      })
      assert.deepEqual(fallback.read, [])
      assert.equal(fallback.results[0].Credit, 'You')

      const mwg = await run(t, { useMWG: true })
      assert.equal(mwg.read.length, 2)
      const tags = await run(t, { useMWG: true, tagOptions: ['Title'] })
      assert.equal(tags.read.length, 2)
    })

    it('still logs missing tags for files from the cache', async () => {
      for (const name of ['out-1', 'out-2']) {
        const out = path.join(dir, name)
        fs.mkdirSync(out)
        await extractMetadataToJsonFile({ ...options, outputPath: `${out}/` })
        assert.deepEqual(readMissingTags(out), {
          'a.jpg': { Credit: 'Me' },
          'b.jpg': { Credit: 'Me' }
        })
      }
    })

    it("keeps each collection's cache in the project's node_modules folder", async (t) => {
      // rootDir is often a folder inside the project
      const rootDir = path.join(dir, 'scripts')
      fs.mkdirSync(rootDir)
      fs.writeFileSync(path.join(dir, 'package.json'), '{}')
      const one = { rootDir, srcDir: '..', cache: true }
      const two = { ...one, tagOptions: ['FileName'] }

      for (const expected of [2, 0]) {
        assert.equal((await run(t, one)).read.length, expected)
        assert.equal((await run(t, two)).read.length, expected)
      }
      const folder = path.join(dir, 'node_modules/.cache/exif-extract')
      assert.equal(fs.readdirSync(folder).length, 2)
      assert.deepEqual(fs.readdirSync(rootDir), [])
    })

    it('leaves nothing behind unless it is turned on', async (t) => {
      fs.writeFileSync(path.join(dir, 'package.json'), '{}')
      const before = fs.readdirSync(dir, { recursive: true })
      for (const cache of [false, undefined]) {
        assert.equal((await run(t, { cache })).read.length, 2)
      }
      assert.deepEqual(fs.readdirSync(dir, { recursive: true }), before)
    })

    it("never replaces a file that isn't a cache", async () => {
      await extractMetadata(options)
      const folder = path.join(dir, options.cache)
      const file = path.join(folder, fs.readdirSync(folder)[0])
      for (const content of ['{"name":"important"}', 'not JSON', 'null']) {
        fs.writeFileSync(file, content)
        await assert.rejects(extractMetadata(options), /cache/)
        assert.equal(fs.readFileSync(file, 'utf8'), content)
      }
      await assert.rejects(
        extractMetadata({ ...options, cache: 'a.jpg' }),
        /cache must be a folder, but this is a file/
      )
    })

    it('lets every collection use the same folder', async (t) => {
      const collections = [
        { tagOptions: ['Title'] },
        { tagOptions: ['FileName'] },
        { useMWG: true },
        { srcDir: 'sub' }
      ]
      fs.mkdirSync(path.join(dir, 'sub'))
      fs.copyFileSync(path.join(dir, 'a.jpg'), path.join(dir, 'sub', 'd.jpg'))

      // All at once, as they might be in a build script
      const runAll = () =>
        Promise.all(
          collections.map((c) => extractMetadata({ ...options, ...c }))
        )
      const first = await runAll()
      assert.equal(fs.readdirSync(path.join(dir, options.cache)).length, 4)

      const log = t.mock.method(console, 'log', () => {})
      assert.deepEqual(await runAll(), first)
      const messages = log.mock.calls.map((call) => call.arguments[0])
      assert.ok(!messages.includes('Reading:'))
    })

    it("still returns the results if the cache can't be saved", async (t) => {
      const warn = t.mock.method(console, 'warn', () => {})
      fs.writeFileSync(path.join(dir, 'file'), '')
      const { results } = await run(t, { cache: 'file/cache' })
      assert.equal(results.length, 2)
      assert.match(warn.mock.calls[0].arguments[0], /The cache wasn't saved/)
    })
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
