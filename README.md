# EXIF EXTRACT

`exif-extract` is a thin wrapper for [`exiftool-vendored`](https://photostructure.github.io/exiftool-vendored.js/index.html), which in turn is a Node.js wrapper for the excellent CLI application [`exiftool`](https://exiftool.org).

`exif-extract` is designed to iterate over the content of a directory tree searching for targeted media types and returns a filtered set of EXIF metadata either as a JavaScript object or written to the filesystem as JSON. `exif-extract` provides a simple API and basic configuration options, including the ability to return default values for empty/missing EXIF tags.

`exif-extract` was created to generate JSON endpoints for [Astro Data Collections](https://docs.astro.build/en/guides/content-collections/) from a directory of media files annotated using Adobe Bridge. While the documentation and examples here are primarily concerned with key-field mappings between Adobe Bridge's 'IPTC CORE' metadata fields and `exiftool` tags, `exif-extract` is agnostic of both Astro and Adobe Bridge and is compatible with any EXIF key supported by `exiftool-vendored`.

Feature requests and bug reports welcome.

## INDEX

- [EXIF EXTRACT](#exif-extract)
  - [INDEX](#index)
  - [INSTALLATION](#installation)
  - [METHODS](#methods)
  - [OPTIONS](#options)
    - [FALLBACK VALUES](#fallback-values)
    - [WRITING VALUES BACK TO FILE](#writing-values-back-to-file)
    - [RELATED TAGS (MWG)](#related-tags-mwg)
  - [USAGE](#usage)
    - [Sample Implementation](#sample-implementation)
    - [Using the output in Astro](#using-the-output-in-astro)
    - [Parallelism](#parallelism)
    - [Types](#types)
  - [OPTIMIZATIONS](#optimizations)
    - [Cache](#cache)
    - [More than one processor](#more-than-one-processor)
  - [TAGS/KEYS](#tagskeys)
    - [EXIF keys populated by Adobe Bridge](#exif-keys-populated-by-adobe-bridge)
    - [Asymmetrical Tags \& Writing to Files](#asymmetrical-tags--writing-to-files)
      - [Mixed Tag Support](#mixed-tag-support)
      - [Object Groups \& 'Flattened' Tags](#object-groups--flattened-tags)
      - [Handling Asymmetrical Tags \& Pass-Through values](#handling-asymmetrical-tags--pass-through-values)
        - [Custom Keys](#custom-keys)
      - [Write Errors](#write-errors)
  - [RESOURCES](#resources)
    - [EXIF Tag Notes](#exif-tag-notes)
      - [Common Tags](#common-tags)
      - [Tag by media type](#tag-by-media-type)
      - [Useful threads](#useful-threads)
  - [ISC LICENSE](#isc-license)

## INSTALLATION

```bash
    npm i -D bnjmnrsh/exif-extract#v0.3.1
```

We recommend pegging your install to a tag, as this will ensure any changes will not affect your output. Requires Node.js `>=22` (per `exiftool-vendored`).

## METHODS

`exif-extract` exposes two methods: `extractMetadata` and `extractMetadataToJsonFile`.

```javascript
import { extractMetadata, extractMetadataToJsonFile } from 'exif-extract'
```

Both methods accept the same base settings object, with `extractMetadataToJsonFile` additionally requiring `opt.outputPath` (and optionally accepting `opt.fileName` when `opt.outputPath` is a directory).

## OPTIONS

`exif-extract` accepts an object of options.

| Option key                                                      | Notes                                                                                                                                                                   |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `opt.rootDir<String>`                                           | The full path to the root of your project. It is used to resolve relative paths and compute relative `SourceFile`/`Directory` paths in the output.                      |
| `opt.srcDir<String>`                                            | A relative path from `rootDir` (or an absolute path) to the source media files' directory (e.g. `../src/media-archive`).                                                |
| `opt.validExtensions<Array.<String>>`                           | An array of file extensions to include (defaults to `['.jpg', '.jpeg']`). May be [any supported file type](https://exiftool.org/#supported).                            |
| `opt.tagOptions<Array.<String\|Object>>`                        | An array of EXIF tags to extract from the media files. If an empty array is provided (default), all available metadata will be extracted.                               |
| `opt.outputPath<String>` ( `extractMetadataToJsonFile()` only ) | Relative (to `rootDir`) or absolute path to the output JSON file (e.g. `../src/content/media-archive.json`) or output directory (e.g. `../src/content/media-archive/`). |
| `opt.fileName<String>` ( `extractMetadataToJsonFile()` only )   | Optional output JSON filename used when `outputPath` is a directory (defaults to `'metadata.json'`).                                                                    |
| `opt.useMWG<Boolean>`                                           | Look for a tag's value under its related names too, e.g. `Artist` when you ask for `Creator` (defaults to `false`). See [Related tags](#related-tags-mwg).              |
| `opt.cache<Boolean\|String>`                                    | Set to `true` to only read new and changed files, or to a folder to choose where the cache is kept (defaults to `false`). See [Cache](#cache).                          |
| `opt.maxProcs<Number>`                                          | How many copies of `exiftool` to run at once (defaults to a quarter of your processor's cores). See [More than one processor](#more-than-one-processor).                |

### FALLBACK VALUES

`exif-extract` strips empty EXIF tags from the output; however, if desired, you may pass an object with a fallback value for specific tags which will be passed through to the output.

```javascript
const tagOptions = [
  { Credit: 'Eddie Adams' }
  // { Credit: { val: 'Eddie Adams' } } // equivalent syntax
]
```

### WRITING VALUES BACK TO FILE

Writing back values to media files is particularly useful for tags whose value can be safely assumed and _must also_ exist on the media file (e.g., copyright information). These default values will not overwrite any existing value found in the tag unless it is an empty string.

> **NOTE:** Direct write-back to media files is currently disabled in `modules/logic.mjs` while flattened-tag overwrite asymmetry is being resolved. For now, `extractMetadataToJsonFile()` lists any missing tags set to `write: true` in a `<timestamp>-missing-tags-<dir>.json` file next to its output, and your media files aren't changed.

```javascript
const tagOptions = [
  {
    CopyrightNotice: {
      val: '© Some rights reserved.',
      write: true // Log if it's missing from the media file
    }
  },
  {
    Subject: { val: null, write: true } // null will unset the tag once writing is enabled
  }
]
```

**NOTE:** Key values are typically, but not always, strings. Additionally, not all tags are writable. See [`exiftool` tag documentation](https://exiftool.org/TagNames/index.html) for complete details.

### RELATED TAGS (MWG)

The same information can be stored under several names. A photographer's name, for example, may be in `Creator`, `Artist` or `By-line`, depending on the software that wrote it. By default, `exif-extract` only looks at the tag you ask for. If `Creator` is empty you get your fallback value, even when the name is there in `Artist`.

Set `useMWG` to `true` to look for the value under its related names before using your fallback:

```javascript
extractMetadata({
  rootDir,
  srcDir,
  tagOptions: [{ Creator: 'Unknown' }, 'Description', 'Keywords'],
  useMWG: true
})
```

| If the file only has | and you ask for | `useMWG: false`     | `useMWG: true`   |
| -------------------- | --------------- | ------------------- | ---------------- |
| `Artist`             | `Creator`       | your fallback value | the artist       |
| `Caption-Abstract`   | `Description`   | your fallback value | the caption      |
| `Subject`            | `Keywords`      | your fallback value | the subject list |

It also covers `Copyright`, `City`, `State`, `Country`, `Location` and dates. The choice between tags follows the Metadata Working Group (MWG) guidelines; see [`exiftool`'s MWG documentation](https://exiftool.org/TagNames/MWG.html) for the full list.

Check your output before turning it on for an existing project:

- **EXIF values come first.** If a camera has filled in `ImageDescription` with something like "SONY DSC", you'll get that as the `Description`, even if you've written your own caption in Adobe Bridge.
- **`Creator` may be a string or an array.** A single name that comes from `Artist` is returned as `'Ann'` instead of `['Ann']`. If you're using an Astro schema, allow for both.
- **Dates may be more precise.** `DateTimeOriginal`, `CreateDate` and `ModifyDate` can gain fractions of a second and a time zone.

## USAGE

### Sample Implementation

This could be called as part of a build step, or a standalone script.

```javascript
import { extractMetadataToJsonFile } from 'exif-extract'
// Node modules for file paths
import path from 'path'
import { fileURLToPath } from 'url'

// Get the location of this script
// ES modules cannot access Node globals like __dirname, so we derive it from import.meta.url.
const rootDir = path.dirname(fileURLToPath(import.meta.url))

// The source images' relative (to rootDir) or absolute location
const srcDir = path.join(rootDir, '../src/content/your-media-archive')

// The relative (to rootDir) or absolute output JSON path (file path or directory)
const outputPath = '../src/content/your-media-archive/'

// Output file name with extension (used when outputPath is a directory)
const fileName = 'media-archive.json'

// The file types to include. Defaults to ['.jpg', '.jpeg']
const validExtensions = ['.jpg', '.jpeg', '.png', '.gif', '.mp3', '.mp4']

// An array of EXIF fields to extract from media files; the exact tags available depend on the file type; see notes below.
// Defaults to an empty array, which will extract all available tags on each file.
// This can be good for inspecting what tags are available, but is a lot of extraneous data.
const tagOptions = [
  'FileName',
  'SourceFile',
  'Directory',
  'FileType',
  'FileSize',
  'ImageWidth',
  'ImageHeight',
  'ImageSize',
  'Title',
  'Description',
  { AltTextAccessibility: 'An image of an engineer reading documentation.' }, // Object syntax, with a fallback value
  {
    Rights: { val: '© All rights reserved.', write: true } // Object syntax, also logged if it's missing
  },
  'CreatorContactInfo'
]

extractMetadataToJsonFile({
  rootDir,
  srcDir,
  outputPath,
  fileName,
  tagOptions,
  validExtensions
})
  .then((result) => {
    console.log(
      'extractMetadataToJsonFile did not encounter errors.',
      result.length
    )
  })
  .catch((error) => {
    console.error('Error:', error)
  })
```

### Using the output in Astro

Every item in the output has a unique `id`, which is the file's path relative to `srcDir`, e.g. `garden/roses.jpg`. [Astro's `file()` loader](https://docs.astro.build/en/reference/content-loader-reference/#file-loader) needs one for each entry.

Point the loader at the JSON file, and describe the tags you've asked for in the schema:

```javascript
// src/content.config.mjs
import { defineCollection } from 'astro:content'
import { file } from 'astro/loaders'
import { z } from 'astro/zod'

const media = defineCollection({
  loader: file('src/data/media.json'),
  schema: z.object({
    SourceFile: z.string(),
    Title: z.string().optional(),
    Subject: z.union([z.string(), z.array(z.string())]).optional()
  })
})

export const collections = { media }
```

Then use the collection in a page:

```javascript
import { getCollection, getEntry } from 'astro:content'

const allMedia = await getCollection('media')
const roses = await getEntry('media', 'garden/roses.jpg')
```

Tags that a file doesn't have are left out of the output, so make them `.optional()` or give them a [fallback value](#fallback-values).

### Parallelism

Each call to `exif-extract` starts its own `exiftool-vendored` instance, so you can safely run several at once, for example one for each Astro collection. Within a call, multiple files are processed at the same time, using as many copies of `exiftool` as a quarter of your processor's cores.

If you have hundreds of files, see [Optimizations](#optimizations).

If some files can't be read, they're logged and left out of the results. This includes empty files, links to missing files, and text files with a media extension, such as Git LFS placeholders. If none of them can be read, `exif-extract` throws, and any existing JSON file is left as it was.

See [exiftool-vendored Performance](https://github.com/photostructure/exiftool-vendored.js?tab=readme-ov-file#performance) for details.

### Types

`exif-extract` is written in JavaScript, and comes with types for TypeScript. Editors such as VS Code also use them to suggest options in plain JavaScript.

```typescript
import { extractMetadata } from 'exif-extract'
import type { Options } from 'exif-extract'

const options: Options = {
  rootDir: import.meta.dirname,
  srcDir: '../src/media',
  tagOptions: ['Title', { Credit: 'Eddie Adams' }]
}

const [first] = await extractMetadata(options)

if (typeof first.Title === 'string') {
  console.log(first.id, first.Title.toUpperCase())
}
```

`id`, `SourceFile` and `Directory` are always strings. Every other tag is `unknown`, because its value depends on the file, so check it before you use it. In Astro, [your schema](#using-the-output-in-astro) does this for you.

To use an object as a fallback value in TypeScript, put it in `val`, e.g. `{ CreatorContactInfo: { val: { CiUrlWork: 'https://example.com' } } }`.

| Type       | What it describes                        |
| ---------- | ---------------------------------------- |
| `Options`  | Everything you can pass to either method |
| `TagOps`   | One entry of `tagOptions`                |
| `Metadata` | One item in the results                  |

## OPTIMIZATIONS

Got hundreds of files? There are two ways to speed things up, and you can use both:

```javascript
extractMetadataToJsonFile({
  rootDir,
  srcDir,
  outputPath,
  tagOptions: ['Title', 'Creator'],
  cache: true, // Only read new and changed files
  maxProcs: 6 // Run up to 6 copies of exiftool at once
})
```

As a guide, reading 794 photos on a Mac took 12 seconds, or 10 seconds with `maxProcs: 6`. Running it again with `cache: true` took less than a second.

### Cache

With `cache: true`, the first run reads every file and remembers what it found. After that, only new and changed files are read. The output is the same as without a cache.

> **NOTE:** In some server environments, including many CI services, files may always look new to the system, because each build starts from a fresh copy of your project. The cache still works there, but every file will be read each time.

The cache is kept in your project's `node_modules/.cache/exif-extract/` folder. To keep it somewhere else, set `cache` to a folder instead, e.g. `cache: '.cache/exif-extract'`. If you do, don't commit it, as it can contain any tag you've asked for.

You can use the same setting for all of your collections. Each one gets its own file in the folder.

Every file is read again if you ask for different tags, change `useMWG`, or update `exif-extract`. Changing a fallback value doesn't cause this. To clear the cache, delete its folder.

### More than one processor

`exif-extract` runs several copies of `exiftool` at once: one for every four processor cores. If your computer or server has cores to spare, set `maxProcs` to a higher number to use more of them.

Each copy uses more memory, and the gains soon level off, so try a few values. On a small server, or if you're running several extractions at once, a lower number may work better.

## TAGS/KEYS

### EXIF keys populated by Adobe Bridge

This table documents the EXIF keys populated by Adobe Bridge's 'IPTC CORE' metadata fields as extracted using `exiftool-vendored`.
EXIF tag names are [PascalCased](https://photostructure.github.io/exiftool-vendored.js/index.html#md:tags), while compound or prefixed tags must be set in quotes e.g. `'XMP-xmpRights:Marked'`.

Use a prefix when the same tag exists in more than one group and you want a particular one, e.g. `'IPTC:City'` or `'XMP:City'`. The output uses the name exactly as you wrote it.

The first column of keys works for all three file types, so use those if you have a mix. The table was checked with files saved by Adobe Bridge 2027.

| ADOBE BRIDGE FIELD                   | JPEG, MP3 AND MP4                     | JPEG ONLY                                              | ALSO AVAILABLE AS                        |
| ------------------------------------ | ------------------------------------- | ------------------------------------------------------ | ---------------------------------------- |
| Creator                              | `Creator<Array>`                      | `Artist<String>`, `By-line<String>`                    | n/a                                      |
| Creator: Job Title                   | `AuthorsPosition<String>`             | `By-lineTitle<String>`                                 | n/a                                      |
| Creator: Address                     | `CreatorAddress<String>`              | n/a                                                    | `CreatorContactInfo.CiAdrExtadr<String>` |
| Creator: City                        | `CreatorCity<String>`                 | n/a                                                    | `CreatorContactInfo.CiAdrCity<String>`   |
| Creator: State/Province              | `CreatorRegion<String>`               | n/a                                                    | `CreatorContactInfo.CiAdrRegion<String>` |
| Creator: Postal Code                 | `CreatorPostalCode<String>`           | n/a                                                    | `CreatorContactInfo.CiAdrPcode<String>`  |
| Creator: Country                     | `CreatorCountry<String>`              | n/a                                                    | `CreatorContactInfo.CiAdrCtry<String>`   |
| Creator: Phone(s)                    | `CreatorWorkTelephone<String>`        | n/a                                                    | `CreatorContactInfo.CiTelWork<String>`   |
| Creator: Email(s)                    | `CreatorWorkEmail<String>`            | n/a                                                    | `CreatorContactInfo.CiEmailWork<String>` |
| Creator: Website(s)                  | `CreatorWorkURL<String>`              | n/a                                                    | `CreatorContactInfo.CiUrlWork<String>`   |
| Headline                             | `Headline<String>`                    | n/a                                                    | n/a                                      |
| Description                          | `Description<String>`                 | `Caption-Abstract<String>`, `ImageDescription<String>` | n/a                                      |
| Alt Text (accessibility)             | `AltTextAccessibility<String>`        | n/a                                                    | n/a                                      |
| Extended Description (accessibility) | `ExtDescrAccessibility<String>`       | n/a                                                    | n/a                                      |
| Keywords †                           | `Subject<Array>`                      | `Keywords<Array\|String>`                              | n/a                                      |
| IPTC Subject Code                    | `SubjectCode<Array>`                  | `SubjectReference<String>`                             | n/a                                      |
| Description Writer                   | `CaptionWriter<String>`               | `Writer-Editor<String>`                                | n/a                                      |
| Date Created                         | `DateCreated<Object>`                 | n/a                                                    | n/a                                      |
| Intellectual Genre                   | `IntellectualGenre<String>`           | n/a                                                    | n/a                                      |
| IPTC Scene Code                      | `Scene<Array>`                        | n/a                                                    | n/a                                      |
| City                                 | `City<String>`                        | n/a                                                    | n/a                                      |
| State/Province                       | `State<String>`                       | `Province-State<String>`                               | n/a                                      |
| Country                              | `Country<String>`                     | `Country-PrimaryLocationName<String>`                  | n/a                                      |
| ISO COUNTRY CODE                     | `CountryCode<String>`                 | `Country-PrimaryLocationCode<String>`                  | n/a                                      |
| Title                                | `Title<String>`                       | `ObjectName<String>`                                   | n/a                                      |
| Job Identifier                       | `TransmissionReference<String>`       | `OriginalTransmissionReference<String>`                | n/a                                      |
| Instructions                         | `Instructions<String>`                | `SpecialInstructions<String>`                          | n/a                                      |
| Credit Line                          | `Credit<String>`                      | n/a                                                    | n/a                                      |
| Source                               | `Source<String>`                      | n/a                                                    | n/a                                      |
| Copyright Notice                     | `Rights<String>`, `Copyright<String>` | `CopyrightNotice<String>`                              | n/a                                      |
| Copyright Status ††                  | `Marked<Boolean>`                     | `CopyrightFlag<Boolean>`                               | `'XMP-xmpRights:Marked'`                 |
| Rights Usage Terms                   | `UsageTerms<String>`                  | n/a                                                    | `'xmp:usageterms'`                       |

† The `Keywords` key is unavailable on MP3 and MP4; use `Subject` instead (or both) for greater portability. `Subject` is always an array, but `Keywords` is a string if there's only one.

†† Adobe Bridge reliably updates its 'Copyright Status' field via the `XMP-xmpRights:Marked` tag, so use `Marked` to read it. On JPEGs, Bridge also sets `CopyrightFlag`. On MP3s, `CopyrightFlag` is an unrelated setting in the audio itself, and can be `false` for a file that's marked as copyrighted. Direct writes to `CopyrightFlag` will not be read by Bridge, and I am unsure if this is an implementation bug in Bridge. Updating subject adjacent tags like `CopyrightStatus` and `XMP: copyright status` do not affect the 'Copyright Status' field.
`XMP-xmpRights:Marked` accepts numerical 1 or 0 and String values of 'true' or 'false', but `exiftool-vendored` will throw if passed a boolean value of `true` or `false`.

### Asymmetrical Tags & Writing to Files

Sometimes, when writing values back to a file, the tags you provide to the `tagOptions` array and where these values are written to on a media file can be asymmetrical. One reason is that not all tags are represented on all media types. In other cases, some keys may be a part of a group of related fields represented as objects.

#### Mixed Tag Support

Some tags are unevenly represented across media types. In fact, of the thousands of tags in the `exiftool-vendored` corpus, only a handful are commonly used. To increase compatibility and portability across tools and media, apps like Adobe Bridge and `exiftool` may write tag data to a range of additional or substitute tags commonly used for similar purposes. This can create a condition where the tag you pass in might not be returned by `exif-extract`, even though it may have been written to the file via an analogous tag.

MP3 and MP4 files, for example, do not have a `Keywords` tag but do have a `Subject` tag. So, for portability, Adobe Bridge will write data in its Keywords field to both `Subject` and `Keywords` EXIF tags on JPEG files, though on MP3s and MP4s, only the `Subject` appears. So if your script only passes `Keywords` into the `tagOptions` filter, the value will be missing for MP3s and MP4s. To get around this, if you have a mix of media types, you should favour `Subject` over `Keywords` (or use both).

#### Object Groups & 'Flattened' Tags

Another category of asymmetry comes from tag groups. An easy example is the "Creator: XYZ" fields in Adobe Bridge, which are represented as the `CreatorContactInfo` object by `exiftool-vendored`. To make it easier to write to group properties, `exiftool-vendored` exposes several 'flattened' tags for convenience.

For convenience, `exif-extract` will include these 'flattened' keys in its output. However, if you would _also_ like to receive the parent object and its other properties, you must also pass in the parent object key, e.g., `'CreatorContactInfo'`.

Config:

```javascript
const tagOptions = [
  { CreatorWorkURL: { val: 'https://example.com', write: true } }, // CreatorWorkURL in the output, but 'CreatorContactInfo.CiUrlWork' in the file
  'CreatorContactInfo' // pass in the parent object to have it and its properties added to the output.
]
```

Result:

```javascript
{
 CreatorWorkURL: 'https://example.com',
 CreatorContactInfo: {
    CiUrlWork: 'https://example.com'
 }
}
```

#### Handling Asymmetrical Tags & Pass-Through values

To provide a better DX, `exif-extract` will 'pass through' to output keys presented in object notation with a fallback value, regardless of whether that key could usually be found in a file's metadata. In other words, even though a tag may not be natively symmetrical, we will make it appear as if it were in the returned output. For example, if you pass `{ Keywords: 'default' }` into the `tagOptions` array, the output will contain the `Keywords` tag, even if a media type doesn't natively support it. This is also true for keys with the `write: true` flag, provided the key is known to `exiftool`. See also [Write Errors](#write-errors).

##### Custom Keys

This pass-through behaviour allows you to create arbitrary 'custom keys' unavailable in the file.† Providing a unique prefix for any custom key is advisable to avoid collisions with pre-existing keys. So long as `exif-extract` does not encounter a key of the same name with a set value, your custom value will be passed through to the output.

```javascript
const tagOptions = [{ 'MY:CustomTag': 'Custom Value' }]
```

It is important to remember that this behaviour is unique to `exif-extract`. Keys that have been 'passed through' to the output are not saved to a file and are only a result of the configuration passed to `exif-extract`.

† While `exiftool` does provide a means for creating arbitrary XMP tags and saving them, this functionality is beyond the scope of `exif-extract`.

#### Write Errors

To prevent you from attempting to write to arbitrary (custom) or misspelt tag names, `exiftool-vendored` will throw an error if a tag does not exist in the corpus of compatible tags or if you attempt to pass values it deems to be incompatible for that tag.

## RESOURCES

<https://photostructure.github.io/exiftool-vendored.js/>
<https://github.com/photostructure/exiftool-vendored.js>
<https://exiftool.org/>

### EXIF Tag Notes

<https://exiftool.org/#links>
<https://exiftool.org/TagNames/>

#### Common Tags

<https://exiftool.org/TagNames/EXIF.html>
<https://exiftool.org/TagNames/XMP.html>
<https://exiftool.org/TagNames/IPTC.html>

#### Tag by media type

<https://exiftool.org/TagNames/JPEG.html>
<https://exiftool.org/TagNames/PNG.html>
<https://exiftool.org/TagNames/GIF.html>
<https://exiftool.org/TagNames/MPEG.html> | MP3 (MPEG-1 layer 3 audio), MPEG-2, etc.
<https://exiftool.org/TagNames/QuickTime.html> | MPEG-4, Apple QuickTime, etc.

#### Useful threads

<https://exiftool.org/forum/index.php?topic=6959.0>
<https://exiftool.org/forum/index.php?topic=11094.0>

## ISC LICENSE

Copyright 2024 Benjamin Rush | bnjmnrsh

Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED “AS IS” AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
