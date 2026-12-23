import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SETTINGS,
  autoSelectForDeletion,
  buildMergedVideoUpdate,
  chooseKeeper,
  comparisonPlayback,
  deletionProgress,
  displayPath,
  duplicateSearchFromUrl,
  duplicateSearchToUrl,
  ensureKeeperSafety,
  filterGroups,
  groupRisk,
  keeperReason,
  metadataCopyCount,
  metadataCount,
  normalizeSettings,
  parsePageSizeInput,
  parseDurationInput,
  photoCleanupPlan,
  photoGroupKey,
  phashComparison,
  prepareGroups,
  selectedSummary,
  transcodeResolutionCandidates,
  validateKeeperSafety,
} from "../src/core.js";

test("deletion progress is stable across internal stages", () => {
  const stages = ["metadata", "deleting", "deleted"];
  const values = stages.map((stage) => deletionProgress({ stage, current: 32, total: 845, completed: 31 }));
  assert.deepEqual(values, Array(3).fill({ current: 32, total: 845, digits: 3 }));
  assert.equal(deletionProgress({ total: 0 }), null);
});

function video(id, options = {}) {
  return {
    id,
    title: options.title || `Video ${id}`,
    details: options.details,
    studioName: options.studioName,
    tags: options.tags || [],
    performers: options.performers || [],
    files: [{
      id: id * 10,
      path: options.path || `C:/library/video-${id}.mp4`,
      basename: `video-${id}.mp4`,
      width: options.width ?? 1920,
      height: options.height ?? 1080,
      size: options.size ?? 1000,
      bitRate: options.bitRate ?? 5000,
      duration: options.duration ?? 60,
      videoCodec: options.codec || "h264",
      audioCodec: options.audioCodec || "aac",
      format: options.format || "mp4",
      modTime: options.modTime || "2025-01-01T00:00:00Z",
      fingerprints: options.fingerprints || [],
    }],
  };
}

const fp = (type, value) => ({ type, value });

test("normalizes settings and supports custom page sizes", () => {
  const result = normalizeSettings({ matchType: "bad", phashDistance: 99, pageSize: 1000, includedPaths: ["D:/Media"] });
  assert.equal(result.matchType, "fingerprint");
  assert.equal(result.phashDistance, 64);
  assert.equal(result.pageSize, 1000);
  assert.deepEqual(result.includedPaths, ["D:/Media"]);
  assert.equal(result.copyMissingMetadata, true);
  assert.equal(result.overwriteConflictingMetadata, false);
  assert.deepEqual(
    normalizeSettings({ copyMissingMetadata: false, overwriteConflictingMetadata: true }),
    { ...DEFAULT_SETTINGS, copyMissingMetadata: false, overwriteConflictingMetadata: false },
  );
  assert.deepEqual(normalizeSettings({ keeperRules: ["metadata", "resolution", "codec", "bitrate", "size", "oldest"] }).keeperRules,
    ["resolution", "codec", "bitrate", "duration", "metadata", "oldest"]);
  assert.deepEqual(normalizeSettings({ keeperRules: ["resolution", "duration", "codec", "bitrate", "metadata", "oldest"] }).keeperRules,
    ["resolution", "codec", "bitrate", "duration", "metadata", "oldest"]);
  assert.deepEqual(normalizeSettings({ keeperRules: ["resolution", "codec", "duration", "bitrate", "metadata", "oldest"] }).keeperRules,
    ["resolution", "codec", "bitrate", "duration", "metadata", "oldest"]);
});

test("normalizes all Cove duplicate match types", () => {
  assert.equal(normalizeSettings({ matchType: "title" }).matchType, "title");
  assert.equal(normalizeSettings({ matchType: "cover" }).matchType, "cover");
  assert.equal(normalizeSettings({ mediaType: "photos", matchType: "cover" }).matchType, "fingerprint");
  assert.equal(normalizeSettings({ matchType: "remoteid" }).matchType, "remoteid");
  assert.equal(normalizeSettings({ matchType: "duration" }).matchType, "duration");
  assert.equal(duplicateSearchFromUrl(duplicateSearchToUrl("", { matchType: "duration" })).settings.matchType, "duration");
  assert.equal(normalizeSettings({}).compareSameFolder, true);
  assert.equal(normalizeSettings({}).exactDurationDelta, 0);
  const restored = duplicateSearchFromUrl(duplicateSearchToUrl("", { matchType: "duration", exactDurationDelta: 0.1, compareSameFolder: false }));
  assert.equal(normalizeSettings(restored.settings).exactDurationDelta, 0.1);
  assert.equal(normalizeSettings(restored.settings).compareSameFolder, false);
});

test("photo searches keep their media type in URLs and restrict match types to photo data", () => {
  assert.equal(normalizeSettings({}).mediaType, "videos");
  assert.equal(normalizeSettings({ mediaType: "photos", matchType: "duration" }).matchType, "fingerprint");
  assert.equal(normalizeSettings({ mediaType: "photos", matchType: "remoteid" }).matchType, "fingerprint");
  assert.equal(normalizeSettings({ mediaType: "photos", matchType: "filename" }).matchType, "filename");
  assert.equal(normalizeSettings({ mediaType: "videos", matchType: "filename" }).matchType, "fingerprint");
  const settings = normalizeSettings({ mediaType: "photos", matchType: "phash", phashDistance: 5 });
  const restored = duplicateSearchFromUrl(duplicateSearchToUrl("", settings));
  assert.equal(restored.hasSearchParams, true);
  assert.equal(normalizeSettings(restored.settings).mediaType, "photos");
  assert.equal(normalizeSettings(restored.settings).matchType, "phash");
  assert.equal(normalizeSettings(restored.settings).phashDistance, 5);
});

test("photo cleanup plans keep the selected image and archive files safe", () => {
  const group = {
    recommendedKeeperId: 2,
    recommendedKeeperFileId: 20,
    images: [{ id: 1, file: { id: 10 } }, { id: 2, file: { id: 20 } },
      { id: 2, file: { id: 21 } }, { id: 3, file: { id: 30 } }],
    matchedFiles: [
      { id: 10, imageId: 1, inArchive: false },
      { id: 20, imageId: 2, inArchive: false },
      { id: 21, imageId: 2, inArchive: false },
      { id: 30, imageId: 3, inArchive: true },
    ],
  };
  assert.equal(photoGroupKey(group), "10:20:21:30");
  assert.deepEqual(photoCleanupPlan(group), { targetImageId: 2, sourceImageIds: [1, 3], fileIds: [10, 21] });
  assert.deepEqual(photoCleanupPlan(group, 10), { targetImageId: 1, sourceImageIds: [2, 3], fileIds: [20, 21] });
  assert.equal(photoCleanupPlan(group, 99), null);
  const sameImage = { recommendedKeeperFileId: 40,
    images: [{ id: 4, file: { id: 40 } }, { id: 4, file: { id: 41 } }],
    matchedFiles: [{ id: 40, imageId: 4, inArchive: false }, { id: 41, imageId: 4, inArchive: false }] };
  assert.deepEqual(photoCleanupPlan(sameImage), { targetImageId: 4, sourceImageIds: [], fileIds: [41] });
  assert.equal(photoCleanupPlan({ ...sameImage, matchedFiles: sameImage.matchedFiles.map((file) => ({ ...file, inArchive: true })) }), null);
});

test("duration results keep the server's folder and delta groups separate", () => {
  const a = video(1, { duration: 30 });
  const b = video(2, { duration: 60 });
  const c = video(3, { duration: 60 });
  assert.deepEqual(prepareGroups([[a, b], [b, c]], { matchType: "duration", minimumDuration: 60 }), [[a, b], [b, c]]);
});

test("duplicate search controls round-trip through URL parameters", () => {
  const settings = normalizeSettings({
    matchType: "phash", fingerprintAlgorithm: "md5", phashDistance: 12,
    maxDurationDelta: 30, minimumDuration: 90, folderMode: "exclude",
    includedPaths: ["D:/Skip One", "E:/Skip Two"], pageSize: 1000,
  });
  const search = duplicateSearchToUrl("?unrelated=kept", settings, 7, "long title & studio");
  const parsed = duplicateSearchFromUrl(search);
  assert.equal(parsed.hasSearchParams, true);
  assert.equal(new URLSearchParams(search).get("unrelated"), "kept");
  assert.deepEqual(normalizeSettings({ ...DEFAULT_SETTINGS, ...parsed.settings }), settings);
  assert.equal(parsed.page, 7);
  assert.equal(parsed.query, "long title & studio");
  assert.equal(new URLSearchParams(search).get("query"), "long title & studio");
  assert.equal(duplicateSearchFromUrl("?unrelated=kept").hasSearchParams, false);
  assert.equal(duplicateSearchFromUrl("?query=keeper").hasSearchParams, true);
});

test("comparison playback follows Cove's container and audio compatibility policy", () => {
  assert.equal(comparisonPlayback(video(1, { format: "mp4", codec: "h264" })).transcode, false);
  assert.equal(comparisonPlayback(video(2, { format: "webm", codec: "vp9" })).transcode, false);
  assert.equal(comparisonPlayback(video(3, { format: "wmv", codec: "wmv3" })).transcode, true);
  assert.equal(comparisonPlayback(video(4, { format: "mkv", codec: "h264" })).transcode, true);
  assert.equal(comparisonPlayback(video(5, { format: "mp4", codec: "hevc" })).transcode, false);
  assert.equal(comparisonPlayback(video(6, { format: "mp4", codec: "h264", audioCodec: "ac3" })).transcode, true);
  assert.equal(comparisonPlayback(video(7, { format: "avi", codec: "mpeg4" })).transcode, true);
  assert.equal(comparisonPlayback(video(8, { format: "mov", codec: "h264" })).transcode, false);
  assert.equal(comparisonPlayback({ files: [{ path: "source-without-extension", videoCodec: "wmv3" }] }).transcode, false);
});

test("comparison retries failed transcodes without scaling before lower profiles", () => {
  assert.deepEqual(transcodeResolutionCandidates(["240p", "480p", "720p"]), ["720p", null, "480p", "240p"]);
  assert.deepEqual(transcodeResolutionCandidates([]), [null]);
});

test("display paths are limited to 144 characters", () => {
  const longPath = `D:/${"folder/".repeat(30)}video.mp4`;
  assert.equal(displayPath(longPath).length, 144);
  assert.equal(displayPath("D:/short.mp4"), "D:/short.mp4");
});

test("minimum duration removes short members before groups are formed", () => {
  const short = video(1, { duration: 59, fingerprints: [fp("md5", "same")] });
  const longOne = video(2, { duration: 60, fingerprints: [fp("md5", "same")] });
  const longTwo = video(3, { duration: 120, fingerprints: [fp("md5", "same")] });
  const groups = prepareGroups([[short, longOne, longTwo]], { minimumDuration: 60 });
  assert.deepEqual(groups.map((group) => group.map((item) => item.id)), [[2, 3]]);
  assert.equal(prepareGroups([[short, longOne]], { minimumDuration: 60 }).length, 0);
});

test("duration input accepts seconds, MM:SS, and HH:MM:SS", () => {
  assert.equal(parseDurationInput("90"), 90);
  assert.equal(parseDurationInput("1:30"), 90);
  assert.equal(parseDurationInput("1:02:03"), 3723);
  assert.equal(parseDurationInput("1:99"), null);
});

test("custom page size input commits only complete bounded integers", () => {
  assert.equal(parsePageSizeInput("500", 25), 500);
  assert.equal(parsePageSizeInput("", 100), 100);
  assert.equal(parsePageSizeInput("not a number", 50), 50);
  assert.equal(parsePageSizeInput("20000", 25), 10000);
  assert.equal(parsePageSizeInput("0", 25), 1);
});

test("pHash comparison reports distance and plainly worded file differences", () => {
  const left = video(1, { size: 1000, width: 1920, height: 1080, codec: "h264", fingerprints: [fp("phash", "0000000000000000")] });
  const right = video(2, { size: 1200, width: 1280, height: 720, duration: 75, codec: "hevc", fingerprints: [fp("phash", "0000000000000003")] });
  const result = phashComparison(left, right, 2);
  assert.deepEqual(result.phash, { matches: true, value: "2" });
  assert.equal(result.size.value, "200.0 B larger");
  assert.equal(result.resolution.value, "1920x1080 vs 1280x720");
  assert.equal(result.codec.value, "codec h264 vs codec hevc");
  assert.equal(result.duration.value, "15 seconds longer");
  assert.equal(phashComparison(right, left, 2).duration.value, "15 seconds shorter");
  assert.equal(phashComparison(left, right, 1).phash.matches, false);
});

test("pHash comparison treats duration differences displayed as zero as matches", () => {
  const left = video(1, { duration: 60 });
  const slightlyLonger = video(2, { duration: 60.04 });
  const slightlyShorter = video(3, { duration: 59.96 });

  assert.deepEqual(phashComparison(left, slightlyLonger).duration, { matches: true, value: "matches" });
  assert.deepEqual(phashComparison(left, slightlyShorter).duration, { matches: true, value: "matches" });
});

test("pHash groups never contain a pair beyond the selected threshold", () => {
  const one = video(1, { fingerprints: [fp("phash", "0000")] });
  const bridge = video(2, { fingerprints: [fp("phash", "00ff")] });
  const three = video(3, { fingerprints: [fp("phash", "ffff")] });
  const groups = prepareGroups([[one, bridge, three]], { matchType: "phash", phashDistance: 8, maxDurationDelta: 10 });
  assert.deepEqual(groups.map((group) => group.map((item) => item.id)), [[1, 2], [2, 3]]);
});

test("exact matching merges overlapping MD5 and OSHash groups transitively", () => {
  const one = video(1, { fingerprints: [fp("md5", "a")] });
  const two = video(2, { fingerprints: [fp("md5", "a"), fp("oshash", "b")] });
  const three = video(3, { fingerprints: [fp("oshash", "b")] });
  const groups = prepareGroups([[one, two], [two, three]], { matchType: "fingerprint", fingerprintAlgorithm: "any" });
  assert.deepEqual(groups.map((group) => group.map((item) => item.id)), [[1, 2, 3]]);
});

test("exact algorithm filtering excludes matches from the other algorithm", () => {
  const one = video(1, { fingerprints: [fp("md5", "same"), fp("oshash", "one")] });
  const two = video(2, { fingerprints: [fp("md5", "same"), fp("oshash", "two")] });
  assert.equal(prepareGroups([[one, two]], { fingerprintAlgorithm: "md5" }).length, 1);
  assert.equal(prepareGroups([[one, two]], { fingerprintAlgorithm: "oshash" }).length, 0);
});

test("title and remote ID groups retain API matches instead of applying pHash filtering", () => {
  const one = video(1);
  const two = video(2);
  assert.deepEqual(prepareGroups([[one, two]], { matchType: "title" }).map((group) => group.map((item) => item.id)), [[1, 2]]);
  assert.deepEqual(prepareGroups([[one, two]], { matchType: "remoteid" }).map((group) => group.map((item) => item.id)), [[1, 2]]);
});

test("folder scope requires at least two in-scope members", () => {
  const insideOne = video(1, { path: "D:/Inbox/A/one.mp4", fingerprints: [fp("md5", "x")] });
  const insideTwo = video(2, { path: "D:/Inbox/A/two.mp4", fingerprints: [fp("md5", "x")] });
  const outside = video(3, { path: "D:/Library/three.mp4", fingerprints: [fp("md5", "x")] });
  const groups = prepareGroups([[insideOne, insideTwo, outside]], { includedPaths: ["d:\\inbox\\a"] });
  assert.deepEqual(groups[0].map((item) => item.id), [1, 2]);
  assert.equal(prepareGroups([[insideOne, outside]], { includedPaths: ["D:/Inbox/A"] }).length, 0);
});

test("folder scope can exclude selected folders", () => {
  const excluded = video(1, { path: "D:/Private/one.mp4", fingerprints: [fp("md5", "x")] });
  const keptOne = video(2, { path: "D:/Library/two.mp4", fingerprints: [fp("md5", "x")] });
  const keptTwo = video(3, { path: "D:/Library/three.mp4", fingerprints: [fp("md5", "x")] });
  const groups = prepareGroups([[excluded, keptOne, keptTwo]], { folderMode: "exclude", includedPaths: ["D:/Private"] });
  assert.deepEqual(groups.map((group) => group.map((item) => item.id)), [[2, 3]]);
  assert.equal(prepareGroups([[excluded, keptOne]], { folderMode: "exclude", includedPaths: ["D:/Private"] }).length, 0);
});

test("all-folder mode does not restrict results", () => {
  const one = video(1, { path: "D:/One/one.mp4", fingerprints: [fp("md5", "x")] });
  const two = video(2, { path: "D:/Two/two.mp4", fingerprints: [fp("md5", "x")] });
  assert.equal(prepareGroups([[one, two]], { folderMode: "all", includedPaths: [] }).length, 1);
});

test("query requires every term and searches relational labels and paths", () => {
  const one = video(1, { title: "Concert", studioName: "North", performers: [{ name: "Alice" }], path: "D:/Music/live.mp4" });
  const two = video(2, { title: "Movie", studioName: "South" });
  assert.deepEqual(filterGroups([[one, two]], "alice music"), [[one, two]]);
  assert.deepEqual(filterGroups([[one, two]], "alice south"), []);
});

test("ordered keeper rules use the first differentiating rule", () => {
  const metadataRich = video(1, { details: "Known", width: 1280, height: 720, codec: "h264" });
  const highResolution = video(2, { width: 3840, height: 2160, codec: "av1" });
  assert.equal(chooseKeeper([metadataRich, highResolution], { keeperRules: ["metadata", "resolution"] }).id, 1);
  assert.equal(chooseKeeper([metadataRich, highResolution], { keeperRules: ["resolution", "metadata"] }).id, 2);
});

test("codec preference follows configured order", () => {
  const h264 = video(1, { codec: "h264" });
  const hevc = video(2, { codec: "h265" });
  assert.equal(chooseKeeper([h264, hevc], { keeperRules: ["codec"], preferredCodecs: ["hevc", "h264"] }).id, 2);
});

test("default keeper order prefers resolution, codec, bitrate, then duration", () => {
  const shortRich = video(1, { duration: 60, details: "metadata" });
  const longSparse = video(2, { duration: 90 });
  assert.equal(chooseKeeper([shortRich, longSparse], {}).id, 2);
  assert.equal(chooseKeeper([video(3, { width: 3840, duration: 30 }), longSparse], {}).id, 3);
  assert.equal(chooseKeeper([video(4, { codec: "hevc", duration: 30 }), longSparse], {}).id, 4);
  assert.equal(chooseKeeper([video(5, { bitRate: 9000, duration: 30 }), longSparse], {}).id, 5);
});

test("balanced ranking compares codec-adjusted picture quality before disk size", () => {
  const h264 = video(1, { width: 1920, height: 1080, codec: "h264", bitRate: 8_400_000, size: 900 });
  const hevc = video(2, { width: 1920, height: 1080, codec: "hevc", bitRate: 5_000_000, size: 600 });
  assert.equal(chooseKeeper([h264, hevc], { rankingMode: "balanced" }).id, 2);
  assert.equal(keeperReason([h264, hevc], { rankingMode: "balanced" }).step, "disk space");
});

test("risk scoring flags large visually mixed groups", () => {
  const group = [
    video(1, { duration: 20, width: 640 }), video(2, { duration: 120, width: 1920 }),
    video(3, { duration: 120, width: 1920 }), video(4, { duration: 120, width: 1920 }),
    video(5, { duration: 120, width: 1920 }),
  ];
  const risk = groupRisk(group);
  assert.ok(risk.score >= 10);
  assert.ok(risk.notes.some((note) => note.includes("durations differ")));
  assert.ok(risk.notes.some((note) => note.includes("mixed resolutions")));
});

test("metadata merge fills scalar gaps and unions relationships", () => {
  const update = buildMergedVideoUpdate(
    { title: "   ", details: null, tags: [{ id: 1 }], performers: [], urls: ["keeper"], groups: [{ id: 4, videoIndex: 2 }], customFields: { kept: "yes" } },
    [{
      title: "Deleted title", code: "CODE", details: "Old details", director: "Director", date: "2026-01-02",
      rating: 80, studioId: 9, captions: "Caption", organized: false, isVr: true,
      tags: [{ id: 2 }], performers: [{ id: 7 }], galleries: [{ id: 8 }], urls: ["source"],
      groups: [{ id: 5, videoIndex: 1 }], remoteIds: [{ endpoint: "stash", remoteId: "abc" }],
      customFields: { note: "value" },
    }],
  );
  assert.equal(update.title, "Deleted title");
  assert.equal(update.code, "CODE");
  assert.equal(update.details, "Old details");
  assert.equal(update.director, "Director");
  assert.equal(update.date, "2026-01-02");
  assert.equal(update.rating, 80);
  assert.equal(update.studioId, 9);
  assert.equal(update.captions, "Caption");
  assert.equal(update.organized, false);
  assert.equal(update.isVr, true);
  assert.deepEqual(update.tagIds, [1, 2]);
  assert.deepEqual(update.performerIds, [7]);
  assert.deepEqual(update.galleryIds, [8]);
  assert.deepEqual(update.urls, ["keeper", "source"]);
  assert.deepEqual(update.groups, [{ groupId: 4, videoIndex: 2 }, { groupId: 5, videoIndex: 1 }]);
  assert.deepEqual(update.remoteIds, [{ endpoint: "stash", remoteId: "abc" }]);
  assert.deepEqual(update.customFields, { note: "value", kept: "yes" });
});

test("metadata overwrite prefers deleted scalar, keyed, and group values", () => {
  const update = buildMergedVideoUpdate(
    {
      title: "Keeper title", details: "Keeper details", groups: [{ id: 4, videoIndex: 1 }],
      customFields: { conflict: "keeper", keeperOnly: "yes" },
    },
    [{
      title: "Deleted title", details: "Deleted details", groups: [{ id: 4, videoIndex: 8 }],
      customFields: { conflict: "deleted", sourceOnly: "yes" },
    }],
    { overwriteConflicts: true },
  );
  assert.equal(update.title, "Deleted title");
  assert.equal(update.details, "Deleted details");
  assert.deepEqual(update.groups, [{ groupId: 4, videoIndex: 8 }]);
  assert.deepEqual(update.customFields, { conflict: "deleted", keeperOnly: "yes", sourceOnly: "yes" });
});

test("metadata copy count only includes values missing from the keeper", () => {
  const keeper = { title: "Keeper", details: null, tags: [{ id: 1 }], urls: ["same"], customFields: { known: "yes" } };
  const source = { title: "Source", details: "New", tags: [{ id: 1 }, { id: 2 }], urls: ["same", "new"], customFields: { known: "other", added: "value" } };
  assert.equal(metadataCopyCount(keeper, source), 4);
  assert.equal(metadataCopyCount(keeper, { title: "Different title", tags: [{ id: 1 }] }), 0);
  assert.equal(metadataCopyCount({ imagePath: null }, { imagePath: "/api/videos/2/image" }), 1);
});

test("auto selection leaves exactly one recommended keeper per group", () => {
  const groups = [[video(1, { width: 640 }), video(2, { width: 1920 }), video(3, { width: 1280 })]];
  assert.deepEqual([...autoSelectForDeletion(groups, { keeperRules: ["resolution"] })].sort(), [1, 3]);
  assert.deepEqual(validateKeeperSafety(groups, new Set([1, 3])), []);
  assert.equal(validateKeeperSafety(groups, new Set([1, 2, 3])).length, 1);
});

test("auto selection protects keepers shared by overlapping groups", () => {
  const best = video(1, { width: 1920 });
  const shared = video(2, { width: 1280 });
  const weakest = video(3, { width: 640 });
  const groups = [[best, shared], [shared, weakest]];
  const selected = autoSelectForDeletion(groups, { keeperRules: ["resolution"] });
  assert.deepEqual([...selected], [3]);
  assert.deepEqual(validateKeeperSafety(groups, selected), []);
});

test("selecting a subset repairs safety in overlapping groups outside the subset", () => {
  const best = video(1, { width: 1920 });
  const shared = video(2, { width: 1280 });
  const weakest = video(3, { width: 640 });
  const groups = [[best, shared], [shared, weakest]];
  const previouslySelected = new Set([weakest.id]);
  const subset = autoSelectForDeletion([groups[0]], { keeperRules: ["resolution"] });
  const safe = ensureKeeperSafety(groups, new Set([...previouslySelected, ...subset]), { keeperRules: ["resolution"] });
  assert.deepEqual([...safe], [3]);
  assert.deepEqual(validateKeeperSafety(groups, safe), []);
});

test("selection summary de-duplicates videos repeated across groups", () => {
  const one = video(1, { size: 100 });
  const two = video(2, { size: 200 });
  const three = video(3, { size: 300 });
  assert.deepEqual(selectedSummary([[one, two], [two, three]], new Set([1, 2])), { videos: 2, files: 2, bytes: 300 });
});

test("metadata count includes populated fields and relationships", () => {
  const item = video(1, { details: "Details", studioName: "Studio", tags: [{ name: "Tag" }], performers: [{ name: "Person" }] });
  assert.ok(metadataCount(item) >= 5);
});


test("core job result URLs retain their saved search identity", () => {
  const parsed = duplicateSearchFromUrl("?search=saved-search");
  assert.equal(parsed.hasSearchParams, true);
  assert.equal(parsed.searchId, "saved-search");
  const restored = duplicateSearchFromUrl(duplicateSearchToUrl("?search=saved-search", DEFAULT_SETTINGS));
  assert.equal(restored.searchId, "saved-search");
});

test("cover similarity is opt-in and independent of video pHash", () => {
  const defaults = normalizeSettings({ matchType: "cover" });
  assert.equal(defaults.buildCoverPhashIndex, true);
  assert.equal(defaults.includeCoverPhash, false);
  assert.equal(defaults.coverPhashDistance, 8);
  const url = duplicateSearchToUrl("", { ...defaults, includeCoverPhash: true, coverPhashDistance: 6 });
  const restored = normalizeSettings(duplicateSearchFromUrl(url).settings);
  assert.equal(restored.includeCoverPhash, true);
  assert.equal(restored.coverPhashDistance, 6);
  assert.equal(restored.phashDistance, 8);
  assert.equal(normalizeSettings({...restored, buildCoverPhashIndex: false}).includeCoverPhash, false);
});

test("title filters normalize and survive search URLs", () => {
  const settings = normalizeSettings({ matchType: "title", minimumTitleLength: 12.9, titleDurationDelta: 0.25, hideDifferentCovers: true });
  assert.equal(settings.minimumTitleLength, 12);
  const restored = duplicateSearchFromUrl(duplicateSearchToUrl("", settings));
  assert.equal(restored.settings.minimumTitleLength, "12");
  assert.equal(restored.settings.titleDurationDelta, "0.25");
  assert.equal(restored.settings.hideDifferentCovers, true);
  assert.equal(normalizeSettings({}).hideDifferentCovers, false);
  assert.equal(normalizeSettings({ minimumTitleLength: -1, titleDurationDelta: -1 }).minimumTitleLength, 0);
});
