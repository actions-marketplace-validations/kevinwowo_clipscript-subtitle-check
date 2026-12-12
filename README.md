# ClipScript Subtitle Check

Catch subtitle timing errors in pull requests before you publish a video. The action reads UTF-8 SRT and WebVTT files on the GitHub runner. It reports the cue number, timestamp and problem so an editor can find the line without seeing dialogue in the build log.

## Check the captions folder

Put your subtitles in `captions/`. Save the following example in `.github/workflows/subtitles.yml` in your project.

```yaml
name: Check subtitles
on:
  pull_request:
    paths:
      - 'captions/**'
permissions:
  contents: read
jobs:
  subtitles:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: kevinwowo/clipscript-subtitle-check@v1.0.0
        id: subtitles
        with:
          directory: captions
          max-cps: '20'
          strict: 'true'
```

A project with permitted overlaps can set `strict` to `'false'` and read the report in the job summary. Missing files, malformed input and invalid configuration still fail.

## Read a finding

Run the bundled example locally with Node.js 24 on macOS or Linux. The checker has no package dependencies.

```sh
node --test
INPUT_DIRECTORY=examples INPUT_STRICT=false node index.mjs
```

The example checks two files with six cues. In [demo.srt](examples/demo.srt), cue 2 starts at `00:00:03.000` while cue 1 continues until `00:00:03.200`. Review the audio. If the first speaker has finished by the three-second mark, move the end of cue 1 back by 200 ms. The [WebVTT example](examples/clean.vtt) shows the corrected timing.

## Inputs and outputs

| Input | Default | Meaning |
| --- | --- | --- |
| `directory` | `captions` | Directory inside the checked-out workspace. Includes subdirectories. |
| `max-cps` | `20` | Flag cues above this many characters per second. Use a whole number from 1 to 100. |
| `strict` | `true` | Fail on empty cues, out-of-order starts, invalid durations, overlaps and fast lines. |
| `show-link` | `false` | Add an optional ClipScript recording link to the job summary. |

The step sets `files`, `cues`, `issues` and `invalid` to the file count, parsed cue count, total flags and invalid file count. One cue can raise several flags. The summary lists up to 30 findings, with up to 20 per file.

## Scope and privacy

- Keep each file within 1,000,000 bytes and 10,000 cues. Each run checks at most 250 subtitle files in a tree of up to 20,000 entries and 32 nested directories.
- Use a blank line between cues. The reader supports ordinary SRT and WebVTT timing, cue identifiers and common styling tags. It skips VTT notes, styles and regions. Use a format validator for full syntax conformance.
- Speed uses Unicode code points after collapsing whitespace and removing common caption tags. Set the threshold to your editorial standard. Confirm intentional overlaps and reading time with the video.
- The checker skips symbolic links, hidden entries and `node_modules`. Job logs and summaries include sanitized file paths, timings, counts and diagnostic labels. Avoid sensitive filenames.
- The action makes no network requests and needs no API keys, ClipScript account or external service. Clicking a web tool opens a separate service. No file or caption is included in the link.

## When you still need an SRT file

For existing time labels, [convert a timestamped transcript to SRT](https://clipscript.app/timestamped-transcript-to-srt?utm_source=github_actions&utm_medium=developer&utm_campaign=caption_tools&utm_content=marketplace#generate) in your browser. If you have a recording, [transcribe an MP3 and review clip timing](https://clipscript.app/mp3-to-srt?utm_source=github_actions&utm_medium=developer&utm_campaign=caption_tools&utm_content=recording#generate) before checking the SRT in a pull request.

## License

The standalone action in this repository is available under the [MIT License](LICENSE). For help, open an issue with a minimal, synthetic caption example.
