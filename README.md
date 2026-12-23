# Duplicate Manager for Cove

Duplicate Manager replaces Cove's built-in Duplicate Finder with workflows for reviewing duplicate videos and photos.

## Screenshots

### Duplicate review

![Duplicate Manager results with pHash comparisons and recommended keepers](docs/images/duplicate-manager-results.png)

### Extension settings

![Duplicate Manager settings for matching, folder scope, codecs, and keeper priority](docs/images/duplicate-manager-settings.png)

### Side-by-side comparator

![Duplicate Manager side-by-side video comparator with a draggable wipe control and pHash summary](docs/images/duplicate-manager-comparator.png)

## Features

- Background duplicate searches without Cove's 100,000-candidate, 100,000-row, or 64 MiB admission limits
- Durable search results through Cove's new duplicate-search API, cancellation from the page or Jobs, and pending-search resume after refresh
- Core-owned video cleanup with keeper reservations, permission checks, metadata/provenance migration, and transactional file deletion
- Curated cover preservation: keep the keeper's saved cover, otherwise carry over a donor's saved cover; metadata overwriting never replaces it with a generated frame
- Exact MD5/OSHash and configurable visual pHash matching
- Photo duplicate finding with exact fingerprints, visual pHash, or title; highest-resolution keeper recommendations, with smaller file size as the tie breaker
- Photo title matching falls back to the filename for untitled scans; Same filename also matches across different metadata titles and file extensions
- Photo results include matching files even when Cove has already attached them to one photo record
- Select all recommended photo groups and clean them in one background job, with per-group progress and failures
- Same-title and same-remote-ID matching compatible with Cove's built-in finder
- Duration matching with an optional fractional-second delta and a warning because unrelated videos can share a similar length
- Same-parent-folder matching by default for duration searches, so one search can cover many folders without pairing files across them
- Shareable search URLs that restore controls, result-filter queries, and run the duplicate search after refresh
- All/include/exclude folder scope, text filtering, group pagination, and session-cached results
- Select-to-delete workflow with automatic "keep recommended" rules
- Balanced codec-aware keeper recommendations with clear reasons, risk scoring, and an optional custom-rule mode
- Muted hover previews and synchronized Direct/FFmpeg A/B video comparison with a wipe slider
- Explicit records-only or permanent source-file cleanup in a Cove background job
- Server-owned metadata transfer and deletion that continue after navigating away from the extension page, with per-video partial-failure reporting
- Per-user affinity, rating, bookmark, and interaction migration before duplicate records are removed
- A separate review-only image deduper using stored exact pHashes, job-based metadata merging and permanent cleanup, and archive protection
- A safety check that requires at least one keeper in every affected group
- Saved metadata-transfer defaults, including checked-by-default missing-value copying and optional conflict overwriting
- Defaults under `Settings -> Extensions -> Installed -> Duplicate Manager`

Version 2.1.14 requires Cove `1.5.1` or newer with the duplicate review migrations applied. Older Cove versions should keep using 2.0.3. Starting a deletion job uses Cove's authenticated extension API, so normal Cove video and image permissions remain in effect; the queued work then runs on Cove's server.

## Build

Prerequisites: .NET 10 SDK, Node.js 20 or newer, and Cove v1.5.1 source for build contracts. The package script uses `artifacts/cove-v1.5.1` or an explicit `-CoveSourceRoot`.

```powershell
cd .\frontend
npm install
npm test
npm run build
cd ..
git clone --branch v1.5.1 --depth 1 https://github.com/yourcove/cove.git .\artifacts\cove-v1.5.1
dotnet build .\DuplicateManager.slnx -c Release -p:CoveSourceRoot="$PWD/artifacts/cove-v1.5.1"
```

Create an installable ZIP:

```powershell
.\scripts\package.ps1
```

The package is written to `artifacts\io.github.jiwenjimiran.duplicate-manager-2.1.14.zip`.

## Upgrade from 1.6.0 or older

Version 1.7.0 changes the extension ID from `cove.community.ai.duplicate-manager` to
`io.github.jiwenjimiran.duplicate-manager`. Cove treats the new ID as a different extension.
Disable and uninstall the old extension before installing 1.7.0. For a manual installation,
stop Cove and remove the old `extensions\cove.community.ai.duplicate-manager` directory.
Do not leave both IDs installed because both packages override the Duplicate Finder page.

Settings stored under the old extension ID do not migrate and must be configured again after
installation. This does not affect Cove video metadata or source files.

## Install

### From a GitHub release

1. Open Cove and go to `Settings -> Extensions -> Installed`.
2. Choose **Install from URL**.
3. Paste the direct URL for `io.github.jiwenjimiran.duplicate-manager-2.1.14.zip` from the GitHub release.
4. Enable the extension if Cove does not enable it automatically, then reload Cove.
5. Open Cove's existing **Duplicate Finder**. The extension replaces that page.

### From a local build

1. Run `.\scripts\package.ps1`.
2. Locate the Cove instance data directory. Its `extensions` directory is the sibling of the instance's `data` directory.
3. Create `extensions\io.github.jiwenjimiran.duplicate-manager` and extract the ZIP contents directly into it. `extension.json` and `Cove.DuplicateManager.dll` must be at that directory's root.
4. Restart the Cove instance, then verify **Duplicate Manager** appears in `Settings -> Extensions -> Installed`.

## Safety

Checkboxes always mean **mark for deletion**. Automatic selection leaves one recommended keeper in each group, and the extension blocks any operation that would remove a whole group. The confirmation defaults to copying metadata to the keeper and deleting generated files while leaving source files on disk.

Version 2.0.1 no longer creates or manages `.dedup-trash`. Existing folders created by 2.0.0 are left untouched so they can be reviewed manually.

## Search behavior and covers

Cove's built-in search limits live on the server. This extension starts its own worker at
`POST /api/ext/duplicate-manager/videos/duplicate-searches`, then uses Cove's
`GET /api/videos/duplicate-searches/{id}` and paginated groups endpoints. It preserves
Cove's folder scoping, ignored-pair handling, cancellation, durable result retention, and
bounded persisted groups. Search candidate counts, estimated memory, comparison counts,
and result-group counts do not have admission caps. Large searches can take longer and
use more actual server and browser memory. The metadata field/path validation remains.

### Review misidentified videos

In Same cover results, filter by title and full file path using case-insensitive JavaScript
regular expressions without delimiters. Both rules must match the same video. A positive
path rule accepts any matching file and a negative rule requires no matching files.
Videos without visible file paths are excluded when filtering by path. Groups remain
intact for comparison. **Select matches** replaces the selection across all result pages.

**Clear metadata** is built into the video selection bar. Select fields in the dialog.
AI Tagging tags, video hashes, previews and sprite sheets are preserved. Clearing the
saved cover restores the default frame. Uncheck it to keep the current cover.
Clearing can include manual edits and works even if every video in a group is selected.
The 10,000 video limit applies. **Identify after clearing metadata** defaults off.
Keep this tab open until Identify is queued. If clearing fails or is cancelled, check
Cove Jobs for partial changes. Identification runs only after full success and uses
Cove defaults for the selected IDs. Rerun the search to see updated groups.

### Cover index

Before upgrading from 2.1.11, copy the existing `covers-v1.sqlite` from the installed extension
folder into `extension-data/io.github.jiwenjimiran.duplicate-manager/` while indexing is idle.
Cove replaces the old folder during installation. Without a copy, the next build regenerates fingerprints.

Select **Same cover** and choose **Build cover index** to queue a full-library build.
Refresh the library counts after the job completes. In settings, use **Save and build cover index**. Monitor or cancel
the job in Cove Jobs. Run it again to resume from committed batches. Automatic updates
are opt-in. The extension waits 15 seconds after scan, identification, scraping or video
changes, then queues an incremental refresh. A full refresh checks saved cover IDs and screenshot timestamps and sizes,
prunes obsolete entries and reads only uncached images or those needing a pHash.
Fingerprints live under `extension-data/io.github.jiwenjimiran.duplicate-manager/covers-v1.sqlite`. No covers are copied.

**Build cover pHash index** defaults on. Under Same cover, enable **Also display cover
pHash matches** for visual matches within the chosen Hamming distance (default 8).
Review visual matches before cleanup. Cover searches fill missing index entries in
the search job. The first run may take time on large libraries. Unsupported image
formats still participate in exact matching.

By default, **Same cover** groups videos with byte-identical covers (saved artwork first, then generated screenshots) regardless of title or duration difference. Missing and unreadable covers are skipped. Folder scope and minimum length still apply.

Video title matching supports a minimum normalized title length (integer characters, default 0)
and a maximum duration delta (seconds, default 10). It compares the longest file duration
per video, excludes unknown or zero durations, and bounds the full duration span of each group.
Both controls are saved in defaults and shareable search links.
The optional **Hide results with different covers** checkbox requires identical saved cover
contents (SHA-256), even when uploaded separately. Missing or unreadable covers are excluded
when enabled; differently encoded images count as different covers. The checkbox defaults to off
and is preserved in defaults, search links, and durable results.

Duration matching compares the longest eligible file per video in each immediate parent
folder. When same-folder matching is off, it compares the longest eligible file per video
across folders. Each result group spans no more than the configured duration delta;
zero-length files are excluded.

Video cleanup uses Cove's core `resolve` endpoint with the reviewed keepers, so Cove owns
metadata merging, engagement/provenance transfer, child-video handling, keeper protection,
and the physical-deletion outbox. Missing-value transfer uses the core policy; conflict
overwriting prefers populated donor scalar values. Cover preference stays independent:
a saved keeper cover wins, or an explicitly saved donor cover fills a generated keeper.
The image review/cleanup workflow is unchanged.

## License

Original extension code is MIT. The adapted Cove search implementation in
`src/DuplicateManager/Search` is AGPL-3.0 (upstream commit
`e4f691eee80c57e3a01689661e7f409f559b5249`). The combined extension is distributed under
AGPL-3.0; its package includes the upstream license and attribution. Source is in this
repository. See `LICENSE` for the original code and `src/DuplicateManager/Search/COPYING`
for the incorporated implementation.
