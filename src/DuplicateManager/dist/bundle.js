// src/index.jsx
import React from "@cove/runtime/react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Columns2,
  Copy,
  Folder,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings2,
  Trash2,
  X
} from "@cove/runtime/lucide-react";

// src/core.js
var DEFAULT_SETTINGS = Object.freeze({
  mediaType: "videos",
  matchType: "fingerprint",
  fingerprintAlgorithm: "any",
  phashDistance: 8,
  maxDurationDelta: 10,
  exactDurationDelta: 0,
  minimumTitleLength: 0,
  titleDurationDelta: 10,
  hideDifferentCovers: false,
  autoUpdateCoverIndex: false,
  buildCoverPhashIndex: true,
  includeCoverPhash: false,
  coverPhashDistance: 8,
  compareSameFolder: true,
  minimumDuration: 0,
  pageSize: 25,
  preferredCodecs: ["av1", "hevc", "h264", "vp9", "mpeg4"],
  keeperRules: ["resolution", "codec", "bitrate", "duration", "metadata", "oldest"],
  folderMode: "all",
  includedPaths: [],
  copyMissingMetadata: true,
  overwriteConflictingMetadata: false,
  rankingMode: "balanced",
  settingsVersion: 2
});
var SEARCH_PARAM_NAMES = Object.freeze([
  "match",
  "media",
  "algorithm",
  "maxDistance",
  "durationDelta",
  "exactDelta",
  "titleLength",
  "titleDelta",
  "sameCover",
  "coverVisual",
  "coverDistance",
  "sameFolder",
  "minLength",
  "folderMode",
  "folder",
  "groups",
  "page",
  "query"
]);
var BROWSER_NATIVE_VIDEO_FORMATS = /* @__PURE__ */ new Set(["mp4", "m4v", "webm", "ogg", "ogv", "mpeg", "mpg", "mov"]);
var INCOMPATIBLE_AUDIO_CODECS = /* @__PURE__ */ new Set(["ac3", "eac3", "ec3", "dts", "dtshd", "truehd", "mlp"]);
var RULE_LABELS = Object.freeze({
  metadata: "Most metadata",
  resolution: "Highest resolution",
  duration: "Longest duration",
  codec: "Preferred codec",
  bitrate: "Highest bitrate",
  size: "Largest file",
  oldest: "Oldest file",
  newest: "Newest file"
});
function normalizeSettings(value) {
  const incoming = value || {};
  const incomingPaths = uniqueStrings(incoming.includedPaths, []);
  const migratedDefaults = [
    ["metadata", "resolution", "codec", "bitrate", "size", "oldest"],
    ["resolution", "duration", "codec", "bitrate", "metadata", "oldest"],
    ["resolution", "codec", "duration", "bitrate", "metadata", "oldest"]
  ];
  const keeperRules = Array.isArray(incoming.keeperRules) && migratedDefaults.some((rules) => incoming.keeperRules.join("|") === rules.join("|")) ? DEFAULT_SETTINGS.keeperRules : incoming.keeperRules;
  const mediaType = incoming.mediaType === "photos" ? "photos" : "videos";
  const allowedMatches = mediaType === "photos" ? ["fingerprint", "phash", "title", "filename"] : ["fingerprint", "phash", "title", "remoteid", "duration", "cover"];
  return {
    ...DEFAULT_SETTINGS,
    ...incoming,
    mediaType,
    matchType: allowedMatches.includes(incoming.matchType) ? incoming.matchType : "fingerprint",
    fingerprintAlgorithm: ["any", "md5", "oshash"].includes(incoming.fingerprintAlgorithm) ? incoming.fingerprintAlgorithm : "any",
    phashDistance: clampNumber(incoming.phashDistance, 0, 64, 8),
    maxDurationDelta: clampNumber(incoming.maxDurationDelta, 0, 86400, 10),
    exactDurationDelta: clampNumber(incoming.exactDurationDelta, 0, 86400, 0),
    minimumTitleLength: Math.floor(clampNumber(incoming.minimumTitleLength, 0, 4096, 0)),
    titleDurationDelta: clampNumber(incoming.titleDurationDelta, 0, 86400, 10),
    autoUpdateCoverIndex: incoming.autoUpdateCoverIndex === true,
    buildCoverPhashIndex: incoming.buildCoverPhashIndex !== false,
    includeCoverPhash: incoming.includeCoverPhash === true && incoming.buildCoverPhashIndex !== false,
    coverPhashDistance: Math.trunc(clampNumber(incoming.coverPhashDistance, 0, 64, 8)),
    hideDifferentCovers: incoming.hideDifferentCovers === true,
    compareSameFolder: incoming.compareSameFolder !== false,
    minimumDuration: clampNumber(incoming.minimumDuration, 0, 864e5, 0),
    pageSize: clampNumber(incoming.pageSize, 1, 1e4, 25),
    preferredCodecs: uniqueStrings(incoming.preferredCodecs, DEFAULT_SETTINGS.preferredCodecs),
    keeperRules: uniqueStrings(keeperRules, DEFAULT_SETTINGS.keeperRules).filter((rule) => RULE_LABELS[rule]),
    folderMode: ["include", "exclude"].includes(incoming.folderMode) ? incoming.folderMode : incomingPaths.length > 0 ? "include" : "all",
    includedPaths: incomingPaths,
    copyMissingMetadata: incoming.copyMissingMetadata !== false,
    overwriteConflictingMetadata: incoming.copyMissingMetadata !== false && incoming.overwriteConflictingMetadata === true,
    rankingMode: incoming.rankingMode === "custom" || incoming.rankingMode == null && Array.isArray(incoming.keeperRules) ? "custom" : "balanced",
    settingsVersion: 2
  };
}
function duplicateSearchFromUrl(search) {
  const params = new URLSearchParams(search || "");
  const hasSearchParams = params.has("search") || SEARCH_PARAM_NAMES.some((name) => params.has(name));
  const patch = {};
  if (params.has("match")) patch.matchType = params.get("match");
  if (params.has("media")) patch.mediaType = params.get("media");
  if (params.has("algorithm")) patch.fingerprintAlgorithm = params.get("algorithm");
  if (params.has("maxDistance")) patch.phashDistance = params.get("maxDistance");
  if (params.has("durationDelta")) patch.maxDurationDelta = params.get("durationDelta");
  if (params.has("exactDelta")) patch.exactDurationDelta = params.get("exactDelta");
  if (params.has("sameFolder")) patch.compareSameFolder = params.get("sameFolder") !== "false";
  if (params.has("titleLength")) patch.minimumTitleLength = params.get("titleLength");
  if (params.has("coverVisual")) patch.includeCoverPhash = params.get("coverVisual") === "true";
  if (params.has("coverDistance")) patch.coverPhashDistance = params.get("coverDistance");
  if (params.has("sameCover")) patch.hideDifferentCovers = params.get("sameCover") === "true";
  if (params.has("titleDelta")) patch.titleDurationDelta = params.get("titleDelta");
  if (params.has("minLength")) patch.minimumDuration = params.get("minLength");
  if (params.has("folderMode")) patch.folderMode = params.get("folderMode");
  if (params.has("folder")) patch.includedPaths = params.getAll("folder");
  if (params.has("groups")) patch.pageSize = params.get("groups");
  const page = Math.max(1, Math.trunc(Number(params.get("page")) || 1));
  const query = params.get("query") || "";
  return { hasSearchParams, settings: patch, page, query, searchId: params.get("search") || null };
}
function duplicateSearchToUrl(search, settings, page = 1, filterQuery = "") {
  const normalized = normalizeSettings(settings);
  const params = new URLSearchParams(search || "");
  for (const name of SEARCH_PARAM_NAMES) params.delete(name);
  params.set("match", normalized.matchType);
  params.set("media", normalized.mediaType);
  params.set("algorithm", normalized.fingerprintAlgorithm);
  params.set("maxDistance", String(normalized.phashDistance));
  params.set("durationDelta", String(normalized.maxDurationDelta));
  params.set("exactDelta", String(normalized.exactDurationDelta));
  params.set("sameFolder", String(normalized.compareSameFolder));
  params.set("titleLength", String(normalized.minimumTitleLength));
  params.set("coverVisual", String(normalized.includeCoverPhash));
  params.set("coverDistance", String(normalized.coverPhashDistance));
  params.set("sameCover", String(normalized.hideDifferentCovers));
  params.set("titleDelta", String(normalized.titleDurationDelta));
  params.set("minLength", String(normalized.minimumDuration));
  params.set("folderMode", normalized.folderMode);
  for (const path of normalized.includedPaths) params.append("folder", path);
  params.set("groups", String(normalized.pageSize));
  params.set("page", String(Math.max(1, Math.trunc(Number(page)) || 1)));
  if (String(filterQuery || "").trim()) params.set("query", String(filterQuery).trim());
  const query = params.toString();
  return query ? `?${query}` : "";
}
function photoGroupKey(group) {
  return group.images.map((image) => image.file.id).sort((left, right) => left - right).join(":");
}
function photoCleanupPlan(group, keeperFileId = group.recommendedKeeperFileId) {
  const keeper = group.images.find((image) => image.file.id === keeperFileId);
  if (!keeper || group.images.length < 2) return null;
  const plan = {
    targetImageId: keeper.id,
    sourceImageIds: [...new Set(group.images.filter((image) => image.id !== keeper.id).map((image) => image.id))],
    fileIds: group.matchedFiles.filter((file) => file.id !== keeperFileId && !file.inArchive).map((file) => file.id)
  };
  return plan.sourceImageIds.length || plan.fileIds.length ? plan : null;
}
function comparisonPlayback(video) {
  const file = primaryFile(video);
  const format = normalizeContainer(file?.format, file?.path || file?.basename);
  const codec = normalizeCodec(file?.videoCodec);
  const audioCodec = normalizeCodec(file?.audioCodec);
  return {
    // Cove retains Direct for an unknown format and lets the media error fallback decide.
    transcode: Boolean(format && !BROWSER_NATIVE_VIDEO_FORMATS.has(format)) || INCOMPATIBLE_AUDIO_CODECS.has(audioCodec),
    format,
    codec
  };
}
function transcodeResolutionCandidates(values) {
  const resolutions = uniqueStrings(values, []);
  if (resolutions.length === 0) return [null];
  const descending = [...resolutions].reverse();
  return [descending[0], null, ...descending.slice(1)];
}
function prepareGroups(apiGroups, options) {
  const settings = normalizeSettings(options);
  if (["duration", "title", "cover"].includes(settings.matchType))
    return (apiGroups || []).map(uniqueVideos).filter((group) => group.length > 1);
  const paths = settings.includedPaths.map(normalizePath).filter(Boolean);
  const scoped = (apiGroups || []).map((group) => group.filter((video) => matchesFolderScope(video, paths, settings.folderMode) && Number(primaryFile(video)?.duration || 0) >= settings.minimumDuration)).filter((group) => group.length > 1);
  if (settings.matchType === "phash") return partitionPhashGroups(scoped, settings);
  if (settings.matchType !== "fingerprint") return mergeOverlappingGroups(scoped);
  const candidates = uniqueVideos(scoped.flat());
  const byFingerprint = /* @__PURE__ */ new Map();
  for (const video of candidates) {
    for (const file of video.files || []) {
      for (const fingerprint of file.fingerprints || []) {
        const type = String(fingerprint.type || "").toLowerCase();
        if (!fingerprint.value || !["md5", "oshash"].includes(type)) continue;
        if (settings.fingerprintAlgorithm !== "any" && settings.fingerprintAlgorithm !== type) continue;
        const key = `${type}:${fingerprint.value}`;
        const list = byFingerprint.get(key) || [];
        list.push(video);
        byFingerprint.set(key, list);
      }
    }
  }
  return mergeOverlappingGroups([...byFingerprint.values()].map(uniqueVideos).filter((group) => group.length > 1));
}
function filterGroups(groups, query) {
  const terms = String(query || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return groups || [];
  return (groups || []).filter((group) => group.some((video) => {
    const haystack = searchableText(video);
    return terms.every((term) => haystack.includes(term));
  }));
}
function chooseKeeper(group, settings) {
  const normalized = normalizeSettings(settings);
  return rankGroup(group, normalized)[0] || null;
}
var CODEC_FACTORS = Object.freeze({
  vvc: 2.4,
  h266: 2.4,
  av1: 2,
  hevc: 1.7,
  h265: 1.7,
  hvc1: 1.7,
  hev1: 1.7,
  vp9: 1.5,
  h264: 1,
  avc: 1,
  avc1: 1,
  vp8: 0.85,
  vc1: 0.8,
  wmv3: 0.8,
  mpeg4: 0.65,
  divx: 0.65,
  xvid: 0.65,
  mpeg2: 0.45,
  mpeg1: 0.45,
  prores: 0.25,
  mjpeg: 0.25
});
function bucket(value, best, steps, floor = 0) {
  if (!(best > 0)) return 0;
  const difference = best - value;
  if (difference <= floor) return 0;
  const loss = difference / best;
  const index = steps.findIndex((step) => loss <= step);
  return index < 0 ? steps.length : index;
}
function balancedRankSteps(group) {
  const members = group || [];
  const quality = (video) => {
    const file = primaryFile(video);
    return Number(file?.bitRate || 0) * (CODEC_FACTORS[normalizeCodec(file?.videoCodec)] || 1);
  };
  const best = /* @__PURE__ */ new Map();
  for (const video of members) {
    const pixels = fileResolution(primaryFile(video));
    const current = best.get(pixels) || { quality: 0, duration: 0 };
    current.quality = Math.max(current.quality, quality(video));
    current.duration = Math.max(current.duration, Number(primaryFile(video)?.duration || 0));
    best.set(pixels, current);
  }
  return [
    { name: "resolution", value: (v) => fileResolution(primaryFile(v)), descending: true },
    { name: "picture", value: (v) => bucket(quality(v), best.get(fileResolution(primaryFile(v)))?.quality, [0.02, 0.12, 0.3]), descending: false },
    { name: "length", value: (v) => bucket(Number(primaryFile(v)?.duration || 0), best.get(fileResolution(primaryFile(v)))?.duration, [0.01, 0.05, 0.2], 2), descending: false },
    { name: "metadata", value: metadataCount, descending: true },
    { name: "disk space", value: (v) => Number(primaryFile(v)?.size || 0), descending: false },
    { name: "age", value: (v) => Date.parse(v?.createdAt || primaryFile(v)?.modTime || 0) || 0, descending: false },
    { name: "id", value: (v) => Number(v?.id || 0), descending: false }
  ];
}
function rankGroup(group, settings) {
  const normalized = normalizeSettings(settings);
  if (normalized.rankingMode === "custom") return [...group || []].sort((a, b) => compareVideos(a, b, normalized));
  const steps = balancedRankSteps(group);
  return [...group || []].sort((a, b) => {
    for (const step of steps) {
      const delta = step.value(a) - step.value(b);
      if (delta) return step.descending ? -delta : delta;
    }
    return 0;
  });
}
function keeperReason(group, settings) {
  const ranked = rankGroup(group, settings);
  if (ranked.length < 2) return { step: "single", text: "Only one candidate." };
  const steps = normalizeSettings(settings).rankingMode === "custom" ? normalizeSettings(settings).keeperRules.map((name) => ({ name, value: (v) => ruleValue(v, name, normalizeSettings(settings)), descending: true })) : balancedRankSteps(group);
  for (const step of steps) if (step.value(ranked[0]) !== step.value(ranked[1]))
    return { step: step.name, runnerUpId: ranked[1].id, text: `Kept #${ranked[0].id} over #${ranked[1].id}: ${step.name} was the first meaningful difference.` };
  return { step: "tie", text: "No measured property separated the candidates." };
}
function groupRisk(group) {
  const members = group || [];
  if (members.length < 2) return { score: 0, notes: [] };
  const durations = members.map((v) => Number(primaryFile(v)?.duration || 0));
  const shortest = Math.min(...durations), longest = Math.max(...durations);
  let factor = 1;
  const notes = [];
  if (members.length > 4) notes.push(`${members.length} videos in one group`);
  if (shortest > 0 && shortest < 30) {
    factor += 2;
    notes.push(`shortest clip is ${Math.round(shortest)}s`);
  }
  if (longest > 0 && (longest - shortest) / longest > 0.25) {
    factor++;
    notes.push("durations differ by over 25%");
  }
  if (new Set(members.map((v) => fileResolution(primaryFile(v)))).size > 1) {
    factor++;
    notes.push("mixed resolutions");
  }
  return { score: Math.round((members.length - 1) * factor), notes };
}
function autoSelectForDeletion(groups, settings) {
  const keepers = new Set((groups || []).map((group) => chooseKeeper(group, settings)?.id).filter((id) => id != null));
  return new Set(uniqueVideos((groups || []).flat()).filter((video) => !keepers.has(video.id)).map((video) => video.id));
}
function validateKeeperSafety(groups, selectedIds) {
  const selected = selectedIds instanceof Set ? selectedIds : new Set(selectedIds || []);
  return (groups || []).map((group, index) => ({ index, group, remaining: group.filter((video) => !selected.has(video.id)) })).filter((entry) => entry.group.some((video) => selected.has(video.id)) && entry.remaining.length === 0);
}
function ensureKeeperSafety(groups, selectedIds, settings) {
  const selected = new Set(selectedIds);
  for (const { group } of validateKeeperSafety(groups, selected)) {
    const keeper = chooseKeeper(group, settings);
    if (keeper) selected.delete(keeper.id);
  }
  return selected;
}
function selectedSummary(groups, selectedIds) {
  const selected = selectedIds instanceof Set ? selectedIds : new Set(selectedIds || []);
  const videos = uniqueVideos((groups || []).flat()).filter((video) => selected.has(video.id));
  const files = videos.flatMap((video) => video.files || []);
  return {
    videos: videos.length,
    files: files.length,
    bytes: files.reduce((total, file) => total + Number(file.size || 0), 0)
  };
}
function metadataCount(video) {
  let count = 0;
  for (const key of ["title", "code", "details", "director", "date", "studioId", "studioName", "captions", "imagePath", "rating"]) {
    const value = video?.[key];
    if (value !== null && value !== void 0 && value !== "" && value !== false) count++;
  }
  count += video?.tags?.length || 0;
  count += video?.performers?.length || 0;
  count += video?.urls?.length || 0;
  count += video?.remoteIds?.length || 0;
  count += Object.values(video?.customFields || {}).filter((value) => value !== null && value !== void 0 && value !== "").length;
  return count;
}
function primaryFile(video) {
  return [...video?.files || []].sort((a, b) => fileResolution(b) - fileResolution(a) || Number(b.size || 0) - Number(a.size || 0))[0] || null;
}
function formatBytes(value) {
  const bytes = Number(value || 0);
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let amount = bytes;
  let unit = -1;
  do {
    amount /= 1024;
    unit++;
  } while (amount >= 1024 && unit < units.length - 1);
  return `${amount >= 10 ? amount.toFixed(1) : amount.toFixed(2)} ${units[unit]}`;
}
function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds || 0)));
  const h = Math.floor(total / 3600);
  const m = Math.floor(total % 3600 / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}
function deletionProgress(progress) {
  const total = Math.max(0, Math.trunc(Number(progress?.total) || 0));
  if (total === 0) return null;
  const current = Math.min(total, Math.max(1, Math.trunc(Number(progress?.current) || 1)));
  return { current, total, digits: String(total).length };
}
function displayPath(value, maxLength = 144) {
  const path = String(value || "");
  return path.length <= maxLength ? path : `${path.slice(0, Math.max(1, maxLength - 3))}...`;
}
function parseDurationInput(value) {
  const text = String(value ?? "").trim();
  if (!text) return 0;
  if (/^\d+(?:\.\d+)?$/.test(text)) return Math.max(0, Number(text));
  const parts = text.split(":");
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => !/^\d+(?:\.\d+)?$/.test(part))) return null;
  const numbers = parts.map(Number);
  if (numbers.slice(1).some((part) => part >= 60)) return null;
  return parts.length === 2 ? numbers[0] * 60 + numbers[1] : numbers[0] * 3600 + numbers[1] * 60 + numbers[2];
}
function formatDurationInput(seconds) {
  const total = Math.max(0, Math.round(Number(seconds || 0)));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total % 3600 / 60);
  const remaining = total % 60;
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remaining).padStart(2, "0")}` : `${minutes}:${String(remaining).padStart(2, "0")}`;
}
function parsePageSizeInput(value, fallback = 25) {
  const text = String(value ?? "").trim();
  if (!/^\d+$/.test(text)) return clampNumber(fallback, 1, 1e4, 25);
  return clampNumber(text, 1, 1e4, 25);
}
function phashComparison(leftVideo, rightVideo, threshold = 0) {
  const left = primaryFile(leftVideo);
  const right = primaryFile(rightVideo);
  const distance = minimumPhashDistance(leftVideo, rightVideo);
  const leftSize = Number(left?.size || 0);
  const rightSize = Number(right?.size || 0);
  const leftResolution = `${Number(left?.width || 0)}x${Number(left?.height || 0)}`;
  const rightResolution = `${Number(right?.width || 0)}x${Number(right?.height || 0)}`;
  const leftCodec = normalizeCodec(left?.videoCodec);
  const rightCodec = normalizeCodec(right?.videoCodec);
  const leftDuration = Number(left?.duration || 0);
  const rightDuration = Number(right?.duration || 0);
  const sizeDifference = rightSize - leftSize;
  const durationDifference = Number((rightDuration - leftDuration).toFixed(1));
  return {
    phash: { matches: distance !== null && distance <= Number(threshold || 0), value: distance === null ? "unavailable" : String(distance) },
    size: { matches: leftSize === rightSize, value: leftSize === rightSize ? "matches" : `${formatBytesOneDecimal(Math.abs(sizeDifference))} ${sizeDifference > 0 ? "larger" : "smaller"}` },
    resolution: { matches: leftResolution === rightResolution, value: leftResolution === rightResolution ? "matches" : `${leftResolution} vs ${rightResolution}` },
    codec: { matches: leftCodec === rightCodec, value: leftCodec === rightCodec ? "matches" : `codec ${left?.videoCodec || "unknown"} vs codec ${right?.videoCodec || "unknown"}` },
    duration: { matches: durationDifference === 0, value: durationDifference === 0 ? "matches" : `${formatSeconds(Math.abs(durationDifference))} ${durationDifference > 0 ? "longer" : "shorter"}` }
  };
}
function metadataCopyCount(target, source) {
  let count = 0;
  for (const field of ["title", "code", "details", "director", "date", "studioId", "captions"]) {
    if (!isPopulated(target?.[field]) && isPopulated(source?.[field])) count++;
  }
  count += missingPrimitiveCount(target?.urls, source?.urls);
  count += missingRelationCount(target?.tags, source?.tags);
  count += missingRelationCount(target?.performers, source?.performers);
  count += missingRelationCount(target?.galleries, source?.galleries);
  count += missingRelationCount(target?.groups, source?.groups);
  count += missingObjectCount(target?.remoteIds, source?.remoteIds);
  const targetFields = target?.customFields || {};
  count += Object.entries(source?.customFields || {}).filter(([key, value]) => !isPopulated(targetFields[key]) && isPopulated(value)).length;
  if (!isPopulated(target?.imagePath) && isPopulated(source?.imagePath)) count++;
  return count;
}
function compareVideos(left, right, settings) {
  for (const rule of settings.keeperRules) {
    const delta = ruleValue(right, rule, settings) - ruleValue(left, rule, settings);
    if (delta !== 0 && Number.isFinite(delta)) return delta;
  }
  return Number(left.id || 0) - Number(right.id || 0);
}
function ruleValue(video, rule, settings) {
  const file = primaryFile(video);
  if (rule === "metadata") return metadataCount(video);
  if (rule === "resolution") return fileResolution(file);
  if (rule === "duration") return Number(file?.duration || 0);
  if (rule === "codec") {
    const codec = normalizeCodec(file?.videoCodec);
    const index = settings.preferredCodecs.map(normalizeCodec).indexOf(codec);
    return index < 0 ? -1e3 : settings.preferredCodecs.length - index;
  }
  if (rule === "bitrate") return Number(file?.bitRate || 0);
  if (rule === "size") return Number(file?.size || 0);
  const time = Date.parse(file?.modTime || 0) || 0;
  if (rule === "oldest") return -time;
  if (rule === "newest") return time;
  return 0;
}
function fileResolution(file) {
  return Number(file?.width || 0) * Number(file?.height || 0);
}
function normalizeCodec(value) {
  const codec = String(value || "").trim().toLowerCase().replace(/[._-]/g, "");
  if (["h265", "hevc"].includes(codec)) return "hevc";
  if (["h264", "avc", "avc1"].includes(codec)) return "h264";
  if (["vp8", "vp80"].includes(codec)) return "vp8";
  if (["vp9", "vp90"].includes(codec)) return "vp9";
  if (["av1", "av01"].includes(codec)) return "av1";
  if (["mpeg1", "mpeg1video"].includes(codec)) return "mpeg1";
  if (["mpeg2", "mpeg2video"].includes(codec)) return "mpeg2";
  return codec;
}
function normalizeContainer(value, path) {
  const explicit = String(value || "").trim().toLowerCase().replace(/^\./, "");
  if (explicit) return explicit;
  const match = String(path || "").match(/\.([a-z0-9]+)$/i);
  return match ? match[1].toLowerCase() : "";
}
function minimumPhashDistance(leftVideo, rightVideo) {
  const left = phashes(leftVideo);
  const right = phashes(rightVideo);
  let minimum = null;
  for (const leftHash of left) {
    for (const rightHash of right) {
      try {
        let value = BigInt(`0x${leftHash}`) ^ BigInt(`0x${rightHash}`);
        let count = 0;
        while (value > 0n) {
          count += Number(value & 1n);
          value >>= 1n;
        }
        if (minimum === null || count < minimum) minimum = count;
      } catch {
      }
    }
  }
  return minimum;
}
function partitionPhashGroups(groups, settings) {
  const output = [];
  for (const source of groups || []) {
    const videos = uniqueVideos(source).sort((a, b) => Number(a.id) - Number(b.id));
    const candidates = videos.map((seed, seedIndex) => {
      const cluster = [seed];
      for (const video of videos.slice(seedIndex + 1)) {
        if (cluster.every((other) => {
          const distance = minimumPhashDistance(video, other);
          const durationDelta = Math.abs(Number(primaryFile(video)?.duration || 0) - Number(primaryFile(other)?.duration || 0));
          return distance !== null && distance <= settings.phashDistance && durationDelta <= settings.maxDurationDelta;
        })) cluster.push(video);
      }
      return cluster;
    }).filter((cluster) => cluster.length > 1);
    output.push(...candidates.filter((cluster, index) => !candidates.some((other, otherIndex) => otherIndex !== index && cluster.length < other.length && cluster.every((video) => other.some((item) => item.id === video.id)))));
  }
  return output.sort((a, b) => Number(a[0]?.id) - Number(b[0]?.id));
}
function formatBytesOneDecimal(value) {
  const bytes = Number(value || 0);
  if (bytes < 1024) return `${bytes.toFixed(1)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let amount = bytes;
  let unit = -1;
  do {
    amount /= 1024;
    unit++;
  } while (amount >= 1024 && unit < units.length - 1);
  return `${amount.toFixed(1)} ${units[unit]}`;
}
function formatSeconds(value) {
  const seconds = Number(value || 0);
  return `${Number.isInteger(seconds) ? seconds : seconds.toFixed(1)} ${seconds === 1 ? "second" : "seconds"}`;
}
function isPopulated(value) {
  return value !== null && value !== void 0 && (typeof value !== "string" || value.trim() !== "");
}
function missingPrimitiveCount(target, source) {
  const existing = new Set((target || []).map((value) => JSON.stringify(value)));
  return new Set((source || []).map((value) => JSON.stringify(value)).filter((value) => !existing.has(value))).size;
}
function missingRelationCount(target, source) {
  const existing = new Set((target || []).map((value) => String(value?.id ?? value?.groupId ?? value)));
  return new Set((source || []).map((value) => String(value?.id ?? value?.groupId ?? value)).filter((value) => !existing.has(value))).size;
}
function missingObjectCount(target, source) {
  const existing = new Set((target || []).map((value) => JSON.stringify(value)));
  return new Set((source || []).map((value) => JSON.stringify(value)).filter((value) => !existing.has(value))).size;
}
function phashes(video) {
  return (video?.files || []).flatMap((file) => file.fingerprints || []).filter((fingerprint) => String(fingerprint.type || "").toLowerCase() === "phash").map((fingerprint) => String(fingerprint.value || "").trim().replace(/^0x/i, "")).filter((value) => /^[0-9a-f]+$/i.test(value));
}
function searchableText(video) {
  return [
    video?.title,
    video?.code,
    video?.details,
    video?.director,
    video?.studioName,
    ...(video?.tags || []).flatMap((item) => [item?.name, item]),
    ...(video?.performers || []).flatMap((item) => [item?.name, item]),
    ...(video?.files || []).flatMap((file) => [file.path, file.basename, file.videoCodec, file.audioCodec, file.format])
  ].filter(Boolean).join(" ").toLowerCase();
}
function mergeOverlappingGroups(groups) {
  const remaining = (groups || []).map(uniqueVideos).filter((group) => group.length > 1);
  const merged = [];
  while (remaining.length > 0) {
    let current = remaining.shift();
    let changed = true;
    while (changed) {
      changed = false;
      const ids = new Set(current.map((video) => video.id));
      for (let index = remaining.length - 1; index >= 0; index--) {
        if (remaining[index].some((video) => ids.has(video.id))) {
          current = uniqueVideos(current.concat(remaining.splice(index, 1)[0]));
          changed = true;
        }
      }
    }
    merged.push(current.sort((a, b) => Number(a.id) - Number(b.id)));
  }
  return merged.sort((a, b) => Number(a[0]?.id) - Number(b[0]?.id));
}
function uniqueVideos(videos) {
  return [...new Map((videos || []).map((video) => [video.id, video])).values()];
}
function uniqueStrings(values, fallback) {
  const source = Array.isArray(values) ? values : fallback;
  return [...new Set((source || []).map((value) => String(value).trim()).filter(Boolean))];
}
function normalizePath(value) {
  return String(value || "").trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}
function isUnderPath(value, roots) {
  const path = normalizePath(value);
  return roots.some((root) => path === root || path.startsWith(`${root}/`));
}
function matchesFolderScope(video, paths, mode) {
  if (mode === "all" || paths.length === 0) return true;
  const inside = (video?.files || []).some((file) => isUnderPath(file.path, paths));
  return mode === "exclude" ? !inside : inside;
}
function clampNumber(value, min, max, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

// src/api.js
var SETTINGS_URL = "/api/ext/duplicate-manager/settings";
var ACCESS_TOKEN_KEY = "cove_access_token";
var REFRESH_TOKEN_KEY = "cove_refresh_token";
var SHARE_TOKEN_KEY = "cove_share_token";
var SHARE_PASSWORD_KEY = "cove_share_password";
var REFRESH_BEFORE_EXPIRY_MS = 6e4;
var refreshInFlight = null;
var AuthenticationRequiredError = class extends Error {
  constructor(message = "Authentication is required.") {
    super(message);
    this.name = "AuthenticationRequiredError";
    this.code = "AUTHENTICATION_REQUIRED";
  }
};
var ApiRequestError = class extends Error {
  constructor(status, message, body = null) {
    super(message || `API request failed with status ${status}.`);
    this.name = "ApiRequestError";
    this.status = status;
    this.body = body;
  }
};
async function request(path, options = {}) {
  const response = await authenticatedFetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers || {} }
  });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!response.ok) throw new ApiRequestError(response.status, body?.message || body?.detail || body || response.statusText, body);
  return body;
}
async function authenticatedFetch(path, options = {}) {
  await ensureFreshAccessToken();
  const initial = readAuthState();
  let response = await fetchWithAuth(path, options, initial);
  if (response.status !== 401) return response;
  if (initial.shareToken) return failAuthentication("The Cove share session is no longer authorized.");
  const latest = readAuthState();
  if (latest.accessToken && latest.accessToken !== initial.accessToken) {
    response = await fetchWithAuth(path, options, latest);
    if (response.status !== 401) return response;
  }
  if (!latest.refreshToken) return failAuthentication();
  await refreshAccessToken(latest.accessToken, latest.refreshToken);
  response = await fetchWithAuth(path, options, readAuthState());
  if (response.status === 401) return failAuthentication();
  return response;
}
async function ensureFreshAccessToken() {
  const auth = readAuthState();
  if (auth.shareToken || !auth.accessToken || !auth.refreshToken || !tokenExpiresSoon(auth.accessToken)) return;
  await refreshAccessToken(auth.accessToken, auth.refreshToken);
}
async function refreshAccessToken(expectedAccessToken, expectedRefreshToken) {
  const latest = readAuthState();
  if (latest.accessToken && latest.accessToken !== expectedAccessToken && !tokenExpiresSoon(latest.accessToken)) return latest.accessToken;
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const before = readAuthState();
    if (before.accessToken && before.accessToken !== expectedAccessToken && !tokenExpiresSoon(before.accessToken)) return before.accessToken;
    const refreshToken = before.refreshToken || expectedRefreshToken;
    if (!refreshToken) throw new AuthenticationRequiredError();
    let response;
    try {
      response = await fetch("/api/auth/refresh", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken })
      });
    } catch {
      throw new AuthenticationRequiredError("Cove authentication could not be refreshed.");
    }
    if (!response.ok) {
      const changed = readAuthState();
      if (changed.accessToken && changed.accessToken !== before.accessToken && !tokenExpiresSoon(changed.accessToken)) return changed.accessToken;
      throw new AuthenticationRequiredError("Cove authentication could not be refreshed.");
    }
    const body = await response.json();
    if (!body?.token) throw new AuthenticationRequiredError("Cove did not return a refreshed access token.");
    writeStoredToken(ACCESS_TOKEN_KEY, body.token);
    writeStoredToken(REFRESH_TOKEN_KEY, body.refreshToken || refreshToken);
    return body.token;
  })();
  try {
    return await refreshInFlight;
  } finally {
    refreshInFlight = null;
  }
}
function fetchWithAuth(path, options, auth) {
  const headers = new Headers(options.headers || {});
  if (auth.shareToken) {
    headers.set("X-Share-Token", auth.shareToken);
    if (auth.sharePassword) headers.set("X-Share-Password", auth.sharePassword);
  } else if (auth.accessToken && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${auth.accessToken}`);
  }
  return fetch(path, { ...options, credentials: "same-origin", headers });
}
function readAuthState() {
  return {
    accessToken: readStoredToken("localStorage", ACCESS_TOKEN_KEY),
    refreshToken: readStoredToken("localStorage", REFRESH_TOKEN_KEY),
    shareToken: readStoredToken("sessionStorage", SHARE_TOKEN_KEY),
    sharePassword: readStoredToken("sessionStorage", SHARE_PASSWORD_KEY)
  };
}
function readStoredToken(storageName, key) {
  try {
    return globalThis[storageName]?.getItem(key) || null;
  } catch {
    return null;
  }
}
function writeStoredToken(key, value) {
  try {
    if (value) globalThis.localStorage?.setItem(key, value);
    else globalThis.localStorage?.removeItem(key);
  } catch {
  }
}
function tokenExpiresSoon(token, now = Date.now()) {
  try {
    const payload = token.split(".")[1];
    if (!payload) return false;
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(payload.length / 4) * 4, "=");
    const decoded = JSON.parse(globalThis.atob(normalized));
    return Number(decoded.exp || 0) * 1e3 <= now + REFRESH_BEFORE_EXPIRY_MS;
  } catch {
    return false;
  }
}
function failAuthentication(message) {
  try {
    globalThis.window?.dispatchEvent(new CustomEvent("cove-auth-required"));
  } catch {
  }
  throw new AuthenticationRequiredError(message);
}
function loadSettings() {
  return request(SETTINGS_URL);
}
function saveSettings(settings) {
  return request(SETTINGS_URL, { method: "PUT", body: JSON.stringify(settings) });
}
var cleanupOperations = /* @__PURE__ */ new Map();
async function startVideoDeletionJob(items, options = {}) {
  const prepared = await request("/api/ext/duplicate-manager/videos/cleanup-searches", {
    method: "POST",
    body: JSON.stringify({ items, ...options })
  });
  if (!prepared?.searchId || !Array.isArray(prepared.groups)) throw new Error("Cove did not return a cleanup search.");
  const operation = { ...prepared, total: items.length, failed: [], coreJobId: null };
  cleanupOperations.set(prepared.searchId, operation);
  const batches = options.overwriteConflictingMetadata && options.copyMetadata ? prepared.groups.map((group) => ({ groups: [group], metadata: group.metadata })) : [{ groups: prepared.groups }];
  for (const batch of batches) {
    try {
      const result = await request(`/api/videos/duplicate-searches/${prepared.searchId}/resolve`, {
        method: "POST",
        body: JSON.stringify({
          groupIds: batch.groups.map((group) => group.id),
          action: options.copyMetadata ? "merge" : "remove",
          deleteFiles: options.deleteFiles === true,
          deleteGenerated: options.deleteGenerated === true,
          ...options.copyMetadata && batch.metadata ? { metadata: batch.metadata } : {}
        })
      });
      if (result?.queuedGroupCount !== batch.groups.length) throw new Error("Cove did not queue every reviewed group for cleanup.");
      operation.coreJobId = result.jobId || operation.coreJobId;
      for (const group of batch.groups) group.queued = true;
    } catch (reason) {
      for (const group of batch.groups) {
        group.queued = true;
        group.queueError = reason.message;
      }
    }
  }
  return getVideoDeletionJob(prepared.searchId);
}
async function getVideoDeletionJob(operationId) {
  const operation = cleanupOperations.get(operationId);
  if (!operation) throw new Error("The cleanup operation is no longer cached. Check Cove's Jobs and duplicate searches for its result.");
  const completedIds = [], failed = [...operation.failed];
  let pending = false;
  for (let offset = 0; offset < operation.groups.length; offset += 50) {
    const batch = operation.groups.slice(offset, offset + 50).filter((group) => group.queued);
    if (!batch.length) continue;
    const result = await request(`/api/videos/duplicate-searches/${operationId}/groups?perPage=50&ids=${batch.map((group) => group.id).join(",")}`);
    const lookup = new Map((result?.items || []).map((group) => [group.id, group]));
    for (const group of batch) {
      const current = lookup.get(group.id);
      if (!current) {
        for (const sourceId of group.sourceIds) failed.push({ sourceId, stage: "deletion", message: "The cleanup group is no longer available." });
        continue;
      }
      const remaining = new Set((current.videos || []).map((video) => video.id));
      for (const sourceId of group.sourceIds) {
        if (!remaining.has(sourceId)) completedIds.push(sourceId);
        else if (current.status === "failed" || current.status === "resolved" || current.status === "unresolved" || current.status === "ignored")
          failed.push({ sourceId, stage: "deletion", message: current.error || group.queueError || "Cove retained this video. Review it before retrying." });
        else pending = true;
      }
    }
  }
  return {
    operationId,
    coreJobId: operation.coreJobId,
    total: operation.total,
    processed: completedIds.length + failed.length,
    completedIds,
    failed,
    warnings: [],
    status: pending ? "running" : failed.length ? completedIds.length ? "partial" : "failed" : "complete",
    stage: pending ? "deletion" : "complete"
  };
}
function findDuplicateImages({ page = 1, pageSize = 25, minBytes = 0 } = {}) {
  return request(`/api/ext/duplicate-manager/images/duplicates?page=${page}&pageSize=${pageSize}&minBytes=${minBytes}`);
}
function findPhotoDuplicates(options) {
  return request("/api/ext/duplicate-manager/images/find-duplicates", {
    method: "POST",
    body: JSON.stringify({
      matchType: options.matchType,
      fingerprintAlgorithm: options.fingerprintAlgorithm,
      phashDistance: options.phashDistance,
      includePaths: options.folderMode === "include" ? options.includedPaths : [],
      excludePaths: options.folderMode === "exclude" ? options.includedPaths : []
    })
  });
}
function startImageBatchDeletionJob(groups) {
  return request("/api/ext/duplicate-manager/images/batch-deletion-jobs", {
    method: "POST",
    body: JSON.stringify({ groups })
  });
}
function getImageDeletionJob(operationId) {
  return request(`/api/ext/duplicate-manager/images/deletion-jobs/${encodeURIComponent(operationId)}`);
}
async function findDuplicates(options, {
  onProgress = () => {
  },
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  pollInterval = 1e3,
  resumeSearchId = null
} = {}) {
  const body = {
    matchType: options.matchType,
    distance: options.matchType === "cover" ? options.coverPhashDistance ?? 8 : options.matchType === "phash" ? options.phashDistance : 0,
    includeCoverPhash: options.matchType === "cover" && options.includeCoverPhash === true,
    durationDiff: options.matchType === "duration" ? options.exactDurationDelta ?? 0 : options.matchType === "title" ? options.titleDurationDelta ?? 10 : options.maxDurationDelta,
    compareSameFolder: options.compareSameFolder !== false,
    minimumDuration: options.minimumDuration || 0,
    minimumTitleLength: options.minimumTitleLength || 0,
    hideDifferentCovers: options.matchType === "title" && options.hideDifferentCovers === true,
    includePaths: options.folderMode === "include" ? options.includedPaths || [] : [],
    excludePaths: options.folderMode === "exclude" ? options.includedPaths || [] : []
  };
  const cacheKey = `duplicate-manager-search:${searchOwnerKey()}:${JSON.stringify(body)}`;
  let started = resumeSearchId ? { searchId: resumeSearchId, jobId: null } : null;
  if (!resumeSearchId) {
    try {
      started = JSON.parse(globalThis.sessionStorage?.getItem(cacheKey) || "null");
    } catch {
    }
  }
  if (!started?.searchId || !resumeSearchId && !started?.jobId) {
    started = await request("/api/ext/duplicate-manager/videos/duplicate-searches", { method: "POST", body: JSON.stringify(body) });
    if (!started?.searchId || !started?.jobId) throw new Error("Cove did not return search and job identifiers.");
    try {
      globalThis.sessionStorage?.setItem(cacheKey, JSON.stringify(started));
    } catch {
    }
  }
  onProgress({ ...started, status: "pending" });
  const base = `/api/videos/duplicate-searches/${encodeURIComponent(started.searchId)}`;
  let terminal = false;
  try {
    while (true) {
      const summary = await request(base);
      started.jobId = summary.jobId || started.jobId;
      onProgress({ ...summary, searchId: started.searchId, jobId: started.jobId });
      if (summary.status === "completed") break;
      if (["failed", "cancelled", "interrupted"].includes(summary.status)) {
        terminal = true;
        throw new Error(summary.error || `Duplicate search ${summary.status}.`);
      }
      if (!["pending", "running"].includes(summary.status)) throw new Error("Cove returned an unknown duplicate search status.");
      await wait(pollInterval);
    }
    const groups = [];
    for (let page = 1; ; page++) {
      const result = await request(`${base}/groups?page=${page}&perPage=50&status=unresolved`);
      if (!Array.isArray(result?.items)) throw new Error("Cove returned an invalid duplicate group page.");
      groups.push(...result.items.map((group) => group.videos || []).filter((group) => group.length > 1));
      onProgress({ ...started, status: "loading", loadedGroups: (page - 1) * 50 + result.items.length, totalGroups: result.totalCount });
      if (page * 50 >= result.totalCount) break;
      if (!result.items.length) throw new Error("Cove returned an incomplete duplicate group page.");
    }
    try {
      globalThis.sessionStorage?.removeItem(cacheKey);
    } catch {
    }
    return groups;
  } catch (reason) {
    if (terminal || reason instanceof ApiRequestError && [404, 410].includes(reason.status)) {
      try {
        globalThis.sessionStorage?.removeItem(cacheKey);
      } catch {
      }
    }
    throw reason;
  }
}
function searchOwnerKey() {
  const auth = readAuthState();
  const token = auth.shareToken || auth.accessToken;
  if (!token) return "session";
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(globalThis.atob(part.padEnd(Math.ceil(part.length / 4) * 4, "=")));
    return `${auth.shareToken ? "share" : "user"}:${payload.sub || payload.nameid || payload["http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier"] || payload.jti || token}`;
  } catch {
    return `${auth.shareToken ? "share" : "access"}:${token}`;
  }
}
function cancelDuplicateSearch(jobId) {
  return request(`/api/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" });
}
function loadFolders(path) {
  return request(`/api/metadata/library-folders${path ? `?path=${encodeURIComponent(path)}` : ""}`);
}
function loadTranscodeResolutions(videoId) {
  return request(`/api/stream/video/${videoId}/resolutions`);
}
function mediaUrl(path, params = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== void 0 && value !== null && value !== "") query.set(key, String(value));
  }
  let shareToken = null;
  let sharePassword = null;
  let accessToken = null;
  try {
    shareToken = sessionStorage.getItem(SHARE_TOKEN_KEY);
    sharePassword = sessionStorage.getItem(SHARE_PASSWORD_KEY);
    accessToken = localStorage.getItem(ACCESS_TOKEN_KEY);
  } catch {
  }
  if (shareToken) {
    query.set("share_token", shareToken);
    if (sharePassword) query.set("share_password", sharePassword);
  } else if (accessToken) {
    query.set("access_token", accessToken);
  }
  const suffix = query.toString();
  return `${path}${suffix ? `?${suffix}` : ""}`;
}
var mediaUrls = {
  screenshot: (id, version) => mediaUrl(`/api/stream/video/${id}/screenshot`, { v: version }),
  preview: (id) => mediaUrl(`/api/stream/video/${id}/preview`),
  stream: (id) => mediaUrl(`/api/stream/video/${id}`),
  transcode: (id, start = 0, resolution) => mediaUrl(`/api/stream/video/${id}/transcode`, {
    resolution,
    start: Number(start) > 0 ? start : void 0
  })
};

// src/review.js
var blankFilters = { title: "", path: "", titleMode: "match", pathMode: "match" };
function matchVideos(videos, filters) {
  const rules = [];
  for (const field of ["title", "path"]) {
    if (!filters[field]) continue;
    let re;
    try {
      re = new RegExp(filters[field], "i");
    } catch (error) {
      throw new Error(field + " regex: " + error.message);
    }
    const negative = filters[field + "Mode"] === "exclude";
    rules.push((video) => {
      const values = field === "title" ? [video.title ?? ""] : video.paths;
      return values.length > 0 && values.some((value) => re.test(value)) !== negative;
    });
  }
  return videos.filter((video) => rules.every((rule) => rule(video))).map((video) => video.id);
}
function runRegex(groups, filters, done) {
  const videos = /* @__PURE__ */ new Map();
  for (const group of groups) for (const video of group) {
    videos.set(video.id, {
      id: video.id,
      title: video.title,
      paths: (video.files || []).map((file) => file.path).filter(Boolean)
    });
  }
  const code = "const match = " + matchVideos.toString() + "; onmessage = e => { try { postMessage({ ids: match(...e.data) }); } catch (err) { postMessage({ error: err.message }); } };";
  const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  let worker, timer;
  function stop() {
    clearTimeout(timer);
    worker?.terminate();
    URL.revokeObjectURL(url);
  }
  function finish(result) {
    stop();
    done(result);
  }
  try {
    worker = new Worker(url);
    worker.onmessage = (e) => finish(e.data);
    worker.onerror = () => finish({ error: "Regex worker unavailable." });
    timer = setTimeout(() => finish({ error: "Regex timed out. Simplify the expression." }), 5e3);
    worker.postMessage([[...videos.values()], filters]);
  } catch (error) {
    finish({ error: error.message });
  }
  return stop;
}
var fields = {
  title: "Title",
  code: "Code",
  details: "Details",
  director: "Director",
  date: "Date",
  studio: "Studio",
  performers: "Performers",
  urls: "URLs",
  remoteIds: "Remote IDs",
  organized: "Organized status",
  spriteSheets: "Sprite sheets",
  phash: "Video pHash",
  videoPreviews: "Previews",
  md5: "MD5 checksums"
};
function describeClear(settings) {
  const clear = [], keep = [];
  for (const [key, label] of Object.entries(fields)) (settings[key] ? clear : keep).push(label);
  if (settings.tags) {
    clear.push(settings.alsoClearAiTags ? "All tags including AI" : "Non-AI tags");
    if (!settings.alsoClearAiTags) keep.push("AI Tagging tags");
  } else keep.push("All tags");
  if (settings.cover) clear.push(settings.thumbnails ? "Saved cover" : "Saved cover (restore default frame)");
  else keep.push("Saved cover");
  if (settings.thumbnails) clear.push("All thumbnails including generated cover and VR cards");
  else keep.push(settings.cover ? "Other thumbnails and VR cards" : "Generated cover and thumbnails");
  return { clear, keep };
}
async function clearAndIdentify(ids, settings, identify, onStage, send = request, wait = () => new Promise((resolve) => setTimeout(resolve, 1500))) {
  const videoIds = [...new Set(ids)];
  if (!videoIds.length || videoIds.length > 1e4 || videoIds.some((id) => !Number.isSafeInteger(id) || id <= 0))
    throw new Error("Select between 1 and 10,000 videos.");
  if (!settings || !describeClear(settings).clear.length) throw new Error("No fields selected for clearing.");
  const post = (body) => ({ method: "POST", body: JSON.stringify(body) });
  const queued = await send("/api/ext/clear-all-metadata/clear", post({ entityIds: videoIds, settings }));
  if (!queued?.jobId) throw new Error("Missing clear job ID. Check Cove Jobs before retrying.");
  onStage(identify ? "Clearing metadata. Keep this tab open until Identify is queued." : "Clearing metadata in Cove Jobs.");
  for (; ; ) {
    await wait();
    let job;
    try {
      job = await send("/api/jobs/" + encodeURIComponent(queued.jobId));
    } catch (error) {
      throw new Error("Lost contact with the clear job. Check Cove Jobs before retrying. " + error.message);
    }
    if (job.status === "completed" && !job.unitsFailed) break;
    if (!["running", "pending"].includes(job.status))
      throw new Error("Clearing did not fully complete. Some videos may have changed. Check Cove Jobs and rerun the search.");
  }
  if (identify) {
    try {
      const response = await send("/api/metadata/identify", post({ videoIds }));
      if (!response?.jobId) throw new Error("Missing Identify job ID.");
    } catch (error) {
      return "Metadata cleared. Could not confirm Identify was queued. Check Cove Jobs. " + error.message;
    }
  }
}

// src/session.js
var state = {
  rawGroups: null,
  searchSettings: null,
  query: "",
  page: 1,
  selectedIds: /* @__PURE__ */ new Set(),
  deletion: null,
  dismissedGroupKeys: /* @__PURE__ */ new Set(),
  stale: false
};
function getSession() {
  return state;
}
function clearSession() {
  state.rawGroups = null;
  state.searchSettings = null;
  state.query = "";
  state.page = 1;
  state.selectedIds = /* @__PURE__ */ new Set();
  state.deletion = null;
  state.dismissedGroupKeys = /* @__PURE__ */ new Set();
  state.stale = false;
}

// src/deletionJob.js
var TERMINAL_STATUSES = /* @__PURE__ */ new Set(["complete", "partial", "failed", "cancelled"]);
function buildDeletionQueue(plans, { overwriteConflicts = false } = {}) {
  const queuedIds = /* @__PURE__ */ new Set();
  const queue = [];
  for (const plan of plans || []) {
    const sources = [...plan.sources || []].sort((left, right) => {
      const delta = metadataCount(right) - metadataCount(left);
      return overwriteConflicts ? -delta : delta;
    });
    for (const source of sources) {
      if (!source?.id || queuedIds.has(source.id)) continue;
      queuedIds.add(source.id);
      queue.push({ targetId: plan.target.id, sourceId: source.id });
    }
  }
  return queue;
}
async function runDeletionJob({
  queue,
  options,
  onProgress = () => {
  },
  startJob = startVideoDeletionJob,
  loadJob = getVideoDeletionJob,
  wait = delay,
  pollInterval = 750
} = {}) {
  const started = await startJob([...queue || []], options || {});
  return waitForDeletionJob(started, { loadJob, onProgress, wait, pollInterval });
}
async function runImageBatchDeletionJob({
  groups,
  onProgress = () => {
  },
  startJob = startImageBatchDeletionJob,
  loadJob = getImageDeletionJob,
  wait = delay,
  pollInterval = 750
} = {}) {
  const started = await startJob(groups || []);
  return waitForDeletionJob(started, { loadJob, onProgress, wait, pollInterval });
}
async function waitForDeletionJob(started, {
  loadJob,
  onProgress = () => {
  },
  wait = delay,
  pollInterval = 750
} = {}) {
  if (!started?.operationId) throw new Error("Cove did not return a deletion job id.");
  let snapshot = started;
  while (true) {
    onProgress(deletionJobProgress(snapshot));
    if (TERMINAL_STATUSES.has(snapshot.status)) return deletionJobResult(snapshot);
    await wait(pollInterval);
    snapshot = await loadJob(started.operationId);
  }
}
function deletionJobProgress(snapshot) {
  const total = Math.max(0, Math.trunc(Number(snapshot?.total) || 0));
  const processed = Math.min(total, Math.max(0, Math.trunc(Number(snapshot?.processed) || 0)));
  return {
    operationId: snapshot?.operationId,
    coreJobId: snapshot?.coreJobId,
    stage: snapshot?.stage || "queued",
    current: total === 0 ? 0 : Math.min(total, processed + (TERMINAL_STATUSES.has(snapshot?.status) ? 0 : 1)),
    total,
    completed: snapshot?.completedIds?.length || 0,
    failed: snapshot?.failed?.length || 0,
    warnings: snapshot?.warnings?.length || 0,
    sourceId: snapshot?.currentSourceId ?? null,
    targetId: snapshot?.currentTargetId ?? null
  };
}
function deletionJobResult(snapshot) {
  return {
    ...snapshot,
    status: snapshot?.status || "failed",
    completedIds: [...snapshot?.completedIds || []],
    failed: [...snapshot?.failed || []],
    warnings: [...snapshot?.warnings || []]
  };
}
function removeVideoIdsFromGroups(groups, ids) {
  const removed = ids instanceof Set ? ids : new Set(ids || []);
  return (groups || []).map((group) => group.filter((video) => !removed.has(video.id))).filter((group) => group.length > 1);
}
function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

// src/index.jsx
var { useEffect, useMemo, useRef, useState } = React;
function MetadataDialog({ ids, onCancel, onConfirm }) {
  const [settings, setSettings] = useState(null);
  const [identify, setIdentify] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    request("/api/ext/clear-all-metadata/settings").then((value) => {
      if (typeof value?.tags !== "boolean" || typeof value?.cover !== "boolean") throw new Error("Missing clear settings.");
      setSettings(value);
    }).catch((reason) => setError("Check that Clear All Metadata is installed and enabled. " + reason.message));
  }, []);
  const fields2 = settings && describeClear(settings);
  return /* @__PURE__ */ React.createElement(Modal, { title: "Clear metadata?", onClose: onCancel }, /* @__PURE__ */ React.createElement("p", null, "Clear metadata for ", /* @__PURE__ */ React.createElement("strong", null, ids.length.toLocaleString(), " selected videos"), " across all pages? Manual edits to these fields will also be lost."), error ? /* @__PURE__ */ React.createElement("p", { role: "alert" }, error) : !fields2 ? /* @__PURE__ */ React.createElement("p", null, "Loading Clear All Metadata settings...") : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("p", { className: "dm-dialog-message" }, /* @__PURE__ */ React.createElement("strong", null, "Clear"), " \xB7 ", fields2.clear.join(", ") || "Nothing selected"), /* @__PURE__ */ React.createElement("p", { className: "dm-dialog-message" }, /* @__PURE__ */ React.createElement("strong", null, "Keep"), " \xB7 ", ["Video records", "Media files", "Ratings", "Watch history", ...fields2.keep].join(", ")), /* @__PURE__ */ React.createElement("label", { className: "dm-checkbox-row" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: identify, onChange: (event) => setIdentify(event.target.checked) }), /* @__PURE__ */ React.createElement("span", null, "Identify after clearing metadata", /* @__PURE__ */ React.createElement("small", null, "Use Cove Identify for these videos after clearing succeeds. Keep this tab open until Identify is queued.")))), ids.length > 1e4 && /* @__PURE__ */ React.createElement("p", null, "Clear All Metadata accepts up to 10,000 videos at once. Narrow the selection."), /* @__PURE__ */ React.createElement("div", { className: "dm-dialog-actions" }, /* @__PURE__ */ React.createElement("button", { className: "dm-secondary", onClick: onCancel }, "Cancel"), /* @__PURE__ */ React.createElement(
    "button",
    {
      className: "dm-danger",
      disabled: !fields2?.clear.length || ids.length > 1e4,
      onClick: () => onConfirm(ids, settings, identify)
    },
    identify ? "Clear and identify" : "Clear metadata"
  )));
}
function CoverIndexPanel() {
  const [coverage, setCoverage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const url = "/api/ext/duplicate-manager/cover-index";
  async function refresh() {
    setBusy(true);
    setError("");
    try {
      setCoverage(await request(url));
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    refresh();
  }, []);
  async function queue() {
    setBusy(true);
    setError("");
    try {
      await request(url, { method: "POST" });
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }
  const number = (value) => value.toLocaleString();
  return /* @__PURE__ */ React.createElement("section", { className: "dm-cover-index" }, /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("strong", null, "Library cover index"), coverage && /* @__PURE__ */ React.createElement("div", null, number(coverage.indexed), " of ", number(coverage.total), " videos indexed | ", number(coverage.visual), " with pHash"), coverage && /* @__PURE__ */ React.createElement("small", null, number(coverage.saved), " saved covers | ", number(coverage.screenshots), " screenshot sources | ", number(coverage.total - coverage.saved - coverage.screenshots), " without a source"), /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("small", null, "Build uses the whole library. Track progress in Cove Jobs.")), error && /* @__PURE__ */ React.createElement("div", { role: "alert" }, error)), /* @__PURE__ */ React.createElement("button", { disabled: busy, onClick: refresh, title: "Refresh coverage", "aria-label": "Refresh coverage" }, /* @__PURE__ */ React.createElement(RefreshCw, { size: 16 })), /* @__PURE__ */ React.createElement("button", { disabled: busy, onClick: queue }, "Build cover index"));
}
function CoverControls({ settings, update }) {
  return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("label", { className: "dm-checkbox-row dm-folder-match" }, /* @__PURE__ */ React.createElement(
    "input",
    {
      type: "checkbox",
      checked: settings.includeCoverPhash,
      disabled: !settings.buildCoverPhashIndex,
      onChange: (event) => update({ includeCoverPhash: event.target.checked })
    }
  ), /* @__PURE__ */ React.createElement("span", null, "Also display cover pHash matches", /* @__PURE__ */ React.createElement("small", null, settings.buildCoverPhashIndex ? "Include visually similar covers. Review before deleting." : "Enable Build cover pHash index in extension settings."))), settings.includeCoverPhash && /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Maximum cover pHash distance"), /* @__PURE__ */ React.createElement(
    "input",
    {
      type: "number",
      min: "0",
      max: "64",
      step: "1",
      value: settings.coverPhashDistance,
      onChange: (event) => update({ coverPhashDistance: Number(event.target.value) })
    }
  )));
}
function confirmDurationMatch() {
  return window.confirm("Duration matching compares file lengths within the chosen delta. Unrelated videos can have similar lengths and will be grouped together. Review every match carefully before deleting anything. Continue?");
}
function DuplicateManagerPage({ onNavigate }) {
  const session = getSession();
  const initialUrlSearch = useRef(duplicateSearchFromUrl(typeof window === "undefined" ? "" : window.location.search)).current;
  const initialSettings = useRef(normalizeSettings({ ...session.searchSettings || DEFAULT_SETTINGS, ...initialUrlSearch.settings })).current;
  const autoSearchStarted = useRef(false);
  const durationMatchConfirmed = useRef(false);
  const [settings, setSettings] = useState(initialSettings);
  const [appliedSettings, setAppliedSettings] = useState(session.searchSettings ? normalizeSettings(session.searchSettings) : null);
  const [rawGroups, setRawGroups] = useState(session.rawGroups);
  const [query, setQuery] = useState(initialUrlSearch.hasSearchParams ? initialUrlSearch.query : session.query);
  const [page, setPage] = useState(initialUrlSearch.hasSearchParams ? initialUrlSearch.page : session.page);
  const [selectedIds, setSelectedIds] = useState(new Set(session.selectedIds));
  const [loading, setLoading] = useState(false);
  const [searchProgress, setSearchProgress] = useState(null);
  const [error, setError] = useState("");
  const [compareGroup, setCompareGroup] = useState(null);
  const [clearIds, setClearIds] = useState(null);
  const [clearNotice, setClearNotice] = useState("");
  const [clearing, setClearing] = useState(!!session.metadataPending);
  useEffect(() => {
    if (!clearing) return;
    const timer = setInterval(() => {
      if (session.metadataPending) return;
      setClearing(false);
      setRawGroups(session.rawGroups);
      setSelectedIds(new Set(session.selectedIds));
    }, 500);
    return () => clearInterval(timer);
  }, [clearing]);
  const [filters, setFilters] = useState(blankFilters);
  const [regexResult, setRegexResult] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleteStatus, setDeleteStatus] = useState(session.deletion?.status || "idle");
  const [deleteNotice, setDeleteNotice] = useState(session.deletion?.notice || "");
  const [deleteProgress, setDeleteProgress] = useState(session.deletion?.progress || null);
  const [deleteResult, setDeleteResult] = useState(session.deletion?.result || null);
  const [folderOpen, setFolderOpen] = useState(false);
  const [dismissedGroupKeys, setDismissedGroupKeys] = useState(new Set(session.dismissedGroupKeys || []));
  const [settingsReady, setSettingsReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    loadSettings().then((value) => {
      if (cancelled) return;
      const next = normalizeSettings({ ...session.searchSettings || value, ...initialUrlSearch.settings });
      setSettings(next);
      setSettingsReady(true);
      if (next.mediaType === "videos" && initialUrlSearch.hasSearchParams && !autoSearchStarted.current) {
        autoSearchStarted.current = true;
        runSearch(next, initialUrlSearch.page, initialUrlSearch.searchId);
      }
    }).catch((reason) => {
      if (cancelled) return;
      setError(reason.message);
      setSettingsReady(true);
      if (initialSettings.mediaType === "videos" && initialUrlSearch.hasSearchParams && !autoSearchStarted.current) {
        autoSearchStarted.current = true;
        runSearch(initialSettings, initialUrlSearch.page, initialUrlSearch.searchId);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    if (!settingsReady || typeof window === "undefined") return;
    const search = duplicateSearchToUrl(window.location.search, settings, page, query);
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${search}${window.location.hash}`);
  }, [settings, page, query, settingsReady]);
  useEffect(() => {
    const operation = session.deletion;
    if (!operation?.promise || operation.status !== "pending") return;
    let active = true;
    const timer = setInterval(() => {
      if (active && operation.progress) setDeleteProgress({ ...operation.progress });
    }, 250);
    operation.promise.then((result) => {
      if (!active) return;
      setDeleteStatus(result?.status || operation.status || "complete");
      setDeleteResult(result || operation.result || null);
      setDeleteNotice(operation.notice || "");
    }).catch((reason) => {
      if (!active) return;
      setRawGroups(session.rawGroups);
      setDeleteStatus("failed");
      setError(reason.message || "Deletion job failed unexpectedly.");
    });
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    session.query = query;
    session.page = page;
    session.selectedIds = new Set(selectedIds);
  }, [query, page, selectedIds]);
  const preparedGroups = useMemo(() => rawGroups ? prepareGroups(rawGroups, appliedSettings || settings) : [], [rawGroups, appliedSettings]);
  const groups = useMemo(() => preparedGroups.filter((group) => !dismissedGroupKeys.has(groupKey(group))), [preparedGroups, dismissedGroupKeys]);
  const coverMode = (appliedSettings || settings).matchType === "cover";
  const filtering = coverMode && !!(filters.path || filters.title);
  useEffect(() => {
    if (!filtering) return;
    let stop;
    const timer = setTimeout(() => {
      stop = runRegex(groups, filters, (result) => setRegexResult({ groups, filters, error: result.error, hits: new Set(result.ids) }));
    }, 250);
    return () => {
      clearTimeout(timer);
      stop?.();
    };
  }, [groups, filters, filtering]);
  const currentRegex = regexResult?.groups === groups && regexResult.filters === filters ? regexResult : null;
  const hits = filtering ? currentRegex?.hits : null;
  const filteredGroups = useMemo(
    () => filterGroups(groups, query).filter((group) => !filtering || group.some((video) => hits?.has(video.id))).sort((left, right) => groupRisk(right, appliedSettings || settings).score - groupRisk(left, appliedSettings || settings).score),
    [groups, query, appliedSettings, settings, hits, filtering]
  );
  const matchingIds = useMemo(() => new Set(filteredGroups.flat().map((v) => v.id).filter((id) => !filtering || hits?.has(id))), [filteredGroups, filtering, hits]);
  function changeFilter(patch) {
    setFilters((current) => ({ ...current, ...patch }));
    setPage(1);
    setSelectedIds(/* @__PURE__ */ new Set());
  }
  const totalPages = Math.max(1, Math.ceil(filteredGroups.length / settings.pageSize));
  const visibleGroups = filteredGroups.slice((Math.min(page, totalPages) - 1) * settings.pageSize, Math.min(page, totalPages) * settings.pageSize);
  const summary = useMemo(() => selectedSummary(groups, selectedIds), [groups, selectedIds]);
  const unsafeGroups = useMemo(() => validateKeeperSafety(groups, selectedIds), [groups, selectedIds]);
  const deletionPending = deleteStatus === "pending" || clearing;
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);
  async function runSearch(options = settings, resultPage = 1, resumeSearchId = null) {
    if (deletionPending) return;
    let searchSettings = normalizeSettings(options);
    if (searchSettings.matchType === "duration" && !durationMatchConfirmed.current) {
      if (!confirmDurationMatch()) return;
      durationMatchConfirmed.current = true;
    }
    setLoading(true);
    setClearNotice("");
    setSearchProgress(null);
    setError("");
    try {
      const result = await findDuplicates(searchSettings, { resumeSearchId, onProgress: (progress) => {
        setSearchProgress(progress);
        if (resumeSearchId && progress.includePaths) {
          const include = progress.includePaths || [], exclude = progress.excludePaths || [];
          const restoredType = String(progress.matchType).toLowerCase();
          searchSettings = normalizeSettings({
            ...searchSettings,
            matchType: restoredType === "durationfolder" ? "duration" : restoredType === "titlecover" ? "title" : restoredType === "coverphash" ? "cover" : restoredType,
            includeCoverPhash: restoredType === "coverphash",
            coverPhashDistance: restoredType === "coverphash" ? progress.distance : searchSettings.coverPhashDistance,
            hideDifferentCovers: restoredType === "titlecover",
            compareSameFolder: restoredType === "durationfolder" ? true : restoredType === "duration" ? false : searchSettings.compareSameFolder,
            phashDistance: restoredType === "phash" ? progress.distance : searchSettings.phashDistance,
            maxDurationDelta: restoredType === "phash" ? progress.durationDiff : searchSettings.maxDurationDelta,
            exactDurationDelta: restoredType.startsWith("duration") ? progress.durationDiff : searchSettings.exactDurationDelta,
            minimumTitleLength: restoredType.startsWith("title") ? progress.distance : searchSettings.minimumTitleLength,
            titleDurationDelta: restoredType.startsWith("title") ? progress.durationDiff : searchSettings.titleDurationDelta,
            minimumDuration: progress.minimumDuration,
            folderMode: include.length ? "include" : exclude.length ? "exclude" : "all",
            includedPaths: include.length ? include : exclude
          });
          setSettings(searchSettings);
        }
        if (progress.searchId && typeof window !== "undefined") {
          const params = new URLSearchParams(window.location.search);
          params.set("search", progress.searchId);
          window.history.replaceState(window.history.state, "", `${window.location.pathname}?${params}${window.location.hash}`);
        }
      } });
      setRawGroups(result);
      setSelectedIds(/* @__PURE__ */ new Set());
      setDismissedGroupKeys(/* @__PURE__ */ new Set());
      setPage(Math.max(1, Math.trunc(Number(resultPage)) || 1));
      session.rawGroups = result;
      const snapshot = { ...searchSettings, includedPaths: [...searchSettings.includedPaths] };
      setAppliedSettings(snapshot);
      session.searchSettings = snapshot;
      session.selectedIds = /* @__PURE__ */ new Set();
      session.dismissedGroupKeys = /* @__PURE__ */ new Set();
      session.stale = false;
    } catch (reason) {
      setError(reason.message || "Duplicate search failed.");
    } finally {
      setLoading(false);
    }
  }
  function updateSettings(patch) {
    if (patch.matchType === "duration" && settings.matchType !== "duration") {
      if (!confirmDurationMatch()) return;
      durationMatchConfirmed.current = true;
    }
    if (patch.matchType && patch.matchType !== "duration") durationMatchConfirmed.current = false;
    setSettings((current) => normalizeSettings({ ...current, ...patch }));
  }
  function toggleSelected(id) {
    if (deletionPending) return;
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function selectRecommended(targetGroups = filteredGroups, skipHighRisk = false) {
    if (deletionPending) return;
    if (skipHighRisk && (appliedSettings || settings).matchType === "phash")
      targetGroups = targetGroups.filter((group) => groupRisk(group).score < 10);
    const targetIds = new Set(targetGroups.flat().map((video) => video.id));
    const ranking = appliedSettings || settings;
    const recommended = [...autoSelectForDeletion(targetGroups, ranking)].filter((id) => !filtering || hits?.has(id));
    setSelectedIds((current) => ensureKeeperSafety(
      groups,
      new Set([...current].filter((id) => !targetIds.has(id)).concat([...recommended])),
      ranking
    ));
  }
  function clearSelected(targetGroups = filteredGroups) {
    if (deletionPending) return;
    const targetIds = new Set(targetGroups.flat().map((video) => video.id));
    setSelectedIds((current) => new Set([...current].filter((id) => !targetIds.has(id))));
  }
  function dismissGroup(group) {
    if (deletionPending) return;
    const next = new Set(dismissedGroupKeys).add(groupKey(group));
    const remainingIds = new Set(preparedGroups.filter((candidate) => !next.has(groupKey(candidate))).flat().map((video) => video.id));
    setDismissedGroupKeys(next);
    setSelectedIds((current) => new Set([...current].filter((id) => remainingIds.has(id))));
    session.dismissedGroupKeys = next;
  }
  async function confirmClear(ids, snapshot, identify) {
    setClearIds(null);
    if (deletionPending || session.metadataPending) return;
    session.metadataPending = true;
    setClearing(true);
    setError("");
    setClearNotice("Queueing metadata cleanup...");
    try {
      const warning = await clearAndIdentify(ids, snapshot, identify, setClearNotice);
      const remaining = removeVideoIdsFromGroups(rawGroups, ids);
      session.rawGroups = remaining;
      session.selectedIds = /* @__PURE__ */ new Set();
      setRawGroups(remaining);
      setSelectedIds(/* @__PURE__ */ new Set());
      if (warning) setError(warning);
      setClearNotice(warning ? "" : "Cleared metadata for " + ids.length + " videos. " + (identify ? "Identify queued in Cove Jobs. " : "") + "Rerun the search for updated matches.");
    } catch (reason) {
      setClearNotice("");
      setSelectedIds(/* @__PURE__ */ new Set());
      setError(reason.message);
    } finally {
      session.metadataPending = false;
      setClearing(false);
    }
  }
  async function confirmDelete(options) {
    const ids = [...selectedIds];
    if (deletionPending || ids.length === 0 || unsafeGroups.length > 0) return;
    setConfirmOpen(false);
    setDeleteStatus("pending");
    setDeleteNotice("");
    setDeleteResult(null);
    setError("");
    const idSet = new Set(ids);
    const plans = groups.filter((group) => group.some((video) => idSet.has(video.id))).map((group) => ({
      target: chooseKeeper(group.filter((video) => !idSet.has(video.id)), appliedSettings || settings),
      sources: group.filter((video) => idSet.has(video.id))
    }));
    const queue = buildDeletionQueue(plans, { overwriteConflicts: options.overwriteConflictingMetadata });
    const operation = { status: "pending", ids, progress: { stage: options.copyMetadata ? "metadata" : "deleting", current: 1, total: queue.length, completed: 0, failed: 0, warnings: 0 }, result: null, notice: "", promise: null };
    setDeleteProgress({ ...operation.progress });
    session.selectedIds = new Set(ids);
    operation.promise = runDeletionJob({
      queue,
      options,
      onProgress: (progress) => {
        operation.progress = progress;
        setDeleteProgress({ ...progress });
      }
    }).then((result) => {
      operation.status = result.status;
      operation.result = result;
      operation.notice = deletionResultNotice(result);
      const nextGroups = removeVideoIdsFromGroups(session.rawGroups || rawGroups, result.completedIds);
      const nextSelected = new Set(session.selectedIds);
      for (const sourceId of result.completedIds) nextSelected.delete(sourceId);
      session.rawGroups = nextGroups;
      session.selectedIds = nextSelected;
      session.deletion = operation;
      session.stale = result.status !== "complete";
      setRawGroups(nextGroups);
      setSelectedIds(new Set(nextSelected));
      return result;
    }).catch((reason) => {
      operation.status = "failed";
      operation.error = reason.message || "Deletion job failed unexpectedly.";
      session.deletion = operation;
      session.stale = true;
      throw reason;
    });
    session.deletion = operation;
    try {
      const result = await operation.promise;
      setDeleteStatus(result.status);
      setDeleteResult(result);
      setDeleteNotice(operation.notice);
    } catch (reason) {
      setDeleteStatus("failed");
      setError(reason.message || "Deletion job failed unexpectedly.");
    }
  }
  function resetSession() {
    clearSession();
    setRawGroups(null);
    setAppliedSettings(null);
    setSelectedIds(/* @__PURE__ */ new Set());
    setQuery("");
    setFilters(blankFilters);
    setClearNotice("");
    setPage(1);
    setDeleteStatus("idle");
    setDeleteNotice("");
    setDeleteProgress(null);
    setDeleteResult(null);
    setDismissedGroupKeys(/* @__PURE__ */ new Set());
  }
  if (settings.mediaType === "photos")
    return /* @__PURE__ */ React.createElement(
      PhotoFinder,
      {
        settings,
        updateSettings,
        settingsReady,
        autoSearch: initialUrlSearch.hasSearchParams,
        query,
        setQuery,
        page,
        setPage
      }
    );
  return /* @__PURE__ */ React.createElement("div", { className: "dm-page" }, /* @__PURE__ */ React.createElement("header", { className: "dm-header" }, /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { className: "dm-title" }, /* @__PURE__ */ React.createElement(Copy, { size: 23 }), /* @__PURE__ */ React.createElement("h1", null, "Duplicate Manager")), /* @__PURE__ */ React.createElement("p", null, "Compare, select, and remove duplicate videos in one operation.")), rawGroups && /* @__PURE__ */ React.createElement("button", { className: "dm-icon-button", disabled: deletionPending, title: "Clear cached results", onClick: resetSession }, /* @__PURE__ */ React.createElement(RotateCcw, { size: 18 }))), /* @__PURE__ */ React.createElement("section", { className: "dm-controls" }, /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Match type"), /* @__PURE__ */ React.createElement("select", { value: settings.matchType, onChange: (event) => updateSettings({ matchType: event.target.value }) }, /* @__PURE__ */ React.createElement("option", { value: "fingerprint" }, "Exact fingerprint"), /* @__PURE__ */ React.createElement("option", { value: "phash" }, "Visual pHash"), /* @__PURE__ */ React.createElement("option", { value: "duration" }, "Exact duration"), /* @__PURE__ */ React.createElement("option", { value: "title" }, "Same title"), /* @__PURE__ */ React.createElement("option", { value: "cover" }, "Same cover"), /* @__PURE__ */ React.createElement("option", { value: "remoteid" }, "Same remote ID"))), /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Find duplicates in"), /* @__PURE__ */ React.createElement("select", { value: settings.mediaType, onChange: (event) => updateSettings({ mediaType: event.target.value }) }, /* @__PURE__ */ React.createElement("option", { value: "videos" }, "Videos"), /* @__PURE__ */ React.createElement("option", { value: "photos" }, "Photos"))), settings.matchType === "fingerprint" && /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Algorithm"), /* @__PURE__ */ React.createElement("select", { value: settings.fingerprintAlgorithm, onChange: (event) => updateSettings({ fingerprintAlgorithm: event.target.value }) }, /* @__PURE__ */ React.createElement("option", { value: "any" }, "MD5 or OSHash"), /* @__PURE__ */ React.createElement("option", { value: "md5" }, "MD5 only"), /* @__PURE__ */ React.createElement("option", { value: "oshash" }, "OSHash only"))), settings.matchType === "phash" && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Maximum pHash distance"), /* @__PURE__ */ React.createElement("input", { type: "number", min: "0", max: "64", value: settings.phashDistance, onChange: (event) => updateSettings({ phashDistance: Number(event.target.value) }) })), /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Duration delta (sec)"), /* @__PURE__ */ React.createElement("input", { type: "number", min: "0", value: settings.maxDurationDelta, onChange: (event) => updateSettings({ maxDurationDelta: Number(event.target.value) }) }))), settings.matchType === "duration" && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Duration delta (sec)"), /* @__PURE__ */ React.createElement("input", { type: "number", min: "0", step: "any", value: settings.exactDurationDelta, onChange: (event) => updateSettings({ exactDurationDelta: Number(event.target.value) }) })), /* @__PURE__ */ React.createElement("label", { className: "dm-checkbox-row dm-folder-match" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: settings.compareSameFolder, onChange: (event) => updateSettings({ compareSameFolder: event.target.checked }) }), /* @__PURE__ */ React.createElement("span", null, "Compare files only at same level", /* @__PURE__ */ React.createElement("small", null, "Match files in the same immediate parent folder.")))), settings.matchType === "cover" && /* @__PURE__ */ React.createElement(CoverControls, { settings, update: updateSettings }), settings.mediaType === "videos" && settings.matchType === "title" && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Minimum title length"), /* @__PURE__ */ React.createElement("input", { type: "number", min: "0", max: "4096", step: "1", value: settings.minimumTitleLength, onChange: (event) => updateSettings({ minimumTitleLength: Number(event.target.value) }) })), /* @__PURE__ */ React.createElement("label", { className: "dm-checkbox-row" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: settings.hideDifferentCovers, onChange: (event) => updateSettings({ hideDifferentCovers: event.target.checked }) }), /* @__PURE__ */ React.createElement("span", null, "Hide results with different covers", /* @__PURE__ */ React.createElement("small", null, "Require identical saved cover contents. Missing covers are excluded."))), /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Maximum duration delta (sec)"), /* @__PURE__ */ React.createElement("input", { type: "number", min: "0", max: "86400", step: "any", value: settings.titleDurationDelta, onChange: (event) => updateSettings({ titleDurationDelta: Number(event.target.value) }) }))), /* @__PURE__ */ React.createElement(DurationInput, { label: "Minimum length", value: settings.minimumDuration, onChange: (minimumDuration) => updateSettings({ minimumDuration }) }), /* @__PURE__ */ React.createElement(FolderScopeControl, { settings, onChange: updateSettings, onPick: () => setFolderOpen(true) }), /* @__PURE__ */ React.createElement("button", { className: "dm-primary", disabled: loading || deletionPending, onClick: () => runSearch() }, loading ? /* @__PURE__ */ React.createElement(Loader2, { className: "dm-spin", size: 17 }) : /* @__PURE__ */ React.createElement(Search, { size: 17 }), loading ? "Searching" : "Find duplicates")), settings.matchType === "cover" && /* @__PURE__ */ React.createElement(CoverIndexPanel, null), loading && /* @__PURE__ */ React.createElement("div", { className: "dm-alert" }, /* @__PURE__ */ React.createElement(Loader2, { className: "dm-spin", size: 17 }), /* @__PURE__ */ React.createElement("span", null, searchProgress?.status === "loading" ? `Loading duplicate groups: ${searchProgress.loadedGroups} of ${searchProgress.totalGroups}` : `Background search ${searchProgress?.status || "starting"}. This may take a while.`), searchProgress?.jobId && searchProgress.status !== "loading" && /* @__PURE__ */ React.createElement("button", { onClick: () => cancelDuplicateSearch(searchProgress.jobId).catch((reason) => setError(reason.message)) }, "Cancel search")), error && /* @__PURE__ */ React.createElement("div", { className: "dm-alert dm-error" }, /* @__PURE__ */ React.createElement(AlertTriangle, { size: 17 }), /* @__PURE__ */ React.createElement("span", null, error), /* @__PURE__ */ React.createElement("button", { onClick: () => setError("") }, /* @__PURE__ */ React.createElement(X, { size: 15 }))), deleteNotice && /* @__PURE__ */ React.createElement("div", { className: "dm-alert dm-warning" }, /* @__PURE__ */ React.createElement(AlertTriangle, { size: 17 }), /* @__PURE__ */ React.createElement("span", null, deleteNotice), /* @__PURE__ */ React.createElement("button", { onClick: () => setDeleteNotice("") }, /* @__PURE__ */ React.createElement(X, { size: 15 }))), deleteStatus === "pending" && /* @__PURE__ */ React.createElement("div", { className: "dm-alert" }, /* @__PURE__ */ React.createElement(Loader2, { className: "dm-spin", size: 17 }), /* @__PURE__ */ React.createElement(DeletionProgress, { progress: deleteProgress })), deleteStatus === "complete" && /* @__PURE__ */ React.createElement("div", { className: "dm-alert dm-success" }, /* @__PURE__ */ React.createElement(Check, { size: 17 }), "Deletion finished. ", deleteResult?.completedIds?.length || 0, " videos deleted."), deleteStatus === "partial" && /* @__PURE__ */ React.createElement("div", { className: "dm-alert dm-warning" }, /* @__PURE__ */ React.createElement(AlertTriangle, { size: 17 }), "Deletion finished with errors. ", deleteResult?.completedIds?.length || 0, " deleted; ", deleteResult?.failed?.length || 0, " kept."), deleteStatus === "failed" && /* @__PURE__ */ React.createElement("div", { className: "dm-alert dm-error" }, /* @__PURE__ */ React.createElement(AlertTriangle, { size: 17 }), "The deletion job failed. ", deleteResult?.error || "Review Cove's Jobs panel for details."), deleteStatus === "cancelled" && /* @__PURE__ */ React.createElement("div", { className: "dm-alert dm-warning" }, /* @__PURE__ */ React.createElement(AlertTriangle, { size: 17 }), "The deletion job was cancelled. Completed deletions were kept."), deleteStatus === "auth_required" && /* @__PURE__ */ React.createElement("div", { className: "dm-alert dm-error" }, /* @__PURE__ */ React.createElement(AlertTriangle, { size: 17 }), "Authentication could not be refreshed. ", deleteResult?.completedIds?.length || 0, " deleted; ", deleteResult?.failed?.length || 0, " previously failed; ", deleteResult?.interrupted ? 1 : 0, " interrupted; ", deleteResult?.notAttemptedIds?.length || 0, " not attempted."), clearNotice && !clearing && /* @__PURE__ */ React.createElement("div", { className: "dm-alert", role: "status" }, clearNotice), rawGroups && coverMode && /* @__PURE__ */ React.createElement("section", { className: "dm-regex" }, ["path", "title"].map((field) => /* @__PURE__ */ React.createElement("div", { key: field }, /* @__PURE__ */ React.createElement("label", null, field === "path" ? "Path" : "Title", /* @__PURE__ */ React.createElement("select", { disabled: deletionPending, value: filters[field + "Mode"], onChange: (event) => changeFilter({ [field + "Mode"]: event.target.value }) }, /* @__PURE__ */ React.createElement("option", { value: "match" }, "Matches regex"), /* @__PURE__ */ React.createElement("option", { value: "exclude" }, "Doesn't match regex"))), /* @__PURE__ */ React.createElement(
    "input",
    {
      "aria-label": field + " regex",
      disabled: deletionPending,
      value: filters[field],
      spellCheck: false,
      placeholder: field === "path" ? "e.g. archive|imports" : "e.g. ^Scene [0-9]+",
      onChange: (event) => changeFilter({ [field]: event.target.value })
    }
  ))), /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("button", { className: "dm-secondary", disabled: deletionPending || !filtering, onClick: () => changeFilter(blankFilters) }, "Reset regex"), /* @__PURE__ */ React.createElement(
    "button",
    {
      className: "dm-primary",
      disabled: deletionPending || !filtering || !matchingIds.size,
      onClick: () => setSelectedIds(new Set(matchingIds))
    },
    "Select matches",
    filtering ? " (" + matchingIds.size + ")" : ""
  )), /* @__PURE__ */ React.createElement("small", null, "Case-insensitive. Both filters apply to the same video. Groups stay visible for comparison. Changing filters clears selection."), filtering && !currentRegex && /* @__PURE__ */ React.createElement("small", null, "Filtering..."), filtering && currentRegex?.error && /* @__PURE__ */ React.createElement("small", { role: "alert" }, currentRegex.error)), rawGroups && /* @__PURE__ */ React.createElement("div", { className: "dm-result-toolbar" }, /* @__PURE__ */ React.createElement("div", { className: "dm-search" }, /* @__PURE__ */ React.createElement(Search, { size: 16 }), /* @__PURE__ */ React.createElement("input", { value: query, disabled: clearing, onChange: (event) => {
    if (coverMode) setSelectedIds(/* @__PURE__ */ new Set());
    setQuery(event.target.value);
    setPage(1);
  }, placeholder: "Filter title, path, performer, studio, tag, or codec" })), /* @__PURE__ */ React.createElement(PageSizeControl, { value: settings.pageSize, onChange: (pageSize) => updateSettings({ pageSize }) }), /* @__PURE__ */ React.createElement("button", { className: "dm-secondary", disabled: deletionPending, onClick: () => selectRecommended(filteredGroups, true) }, "Select safe recommendations"), /* @__PURE__ */ React.createElement("button", { className: "dm-secondary", disabled: deletionPending, onClick: () => clearSelected(filteredGroups) }, "Clear selection")), rawGroups && /* @__PURE__ */ React.createElement("div", { className: "dm-summary" }, /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("strong", null, filteredGroups.length), " groups"), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("strong", null, filteredGroups.reduce((sum, group) => sum + group.length, 0)), " videos"), /* @__PURE__ */ React.createElement("span", { className: "dm-summary-selected" }, /* @__PURE__ */ React.createElement("strong", null, summary.videos), " selected, ", formatBytes(summary.bytes))), rawGroups && (!filtering || currentRegex && !currentRegex.error) && filteredGroups.length === 0 && /* @__PURE__ */ React.createElement("div", { className: "dm-empty" }, /* @__PURE__ */ React.createElement(Check, { size: 44 }), /* @__PURE__ */ React.createElement("h2", null, "No duplicate groups"), /* @__PURE__ */ React.createElement("p", null, "Change the filters or run a different match.")), /* @__PURE__ */ React.createElement("div", { className: "dm-groups" }, visibleGroups.map((group, index) => /* @__PURE__ */ React.createElement(
    DuplicateGroup,
    {
      key: group.map((video) => video.id).join("-"),
      group,
      number: (page - 1) * settings.pageSize + index + 1,
      settings,
      matchSettings: appliedSettings || settings,
      hits,
      selectedIds,
      onToggle: toggleSelected,
      onSelectRecommended: () => selectRecommended([group], false),
      onDismiss: () => dismissGroup(group),
      onCompare: () => setCompareGroup(group),
      onNavigate
    }
  ))), rawGroups && filteredGroups.length > 0 && /* @__PURE__ */ React.createElement(Pagination, { page, totalPages, onChange: setPage }), summary.videos > 0 && /* @__PURE__ */ React.createElement("div", { className: "dm-delete-bar" }, /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("strong", null, summary.videos, " videos selected"), /* @__PURE__ */ React.createElement("span", null, summary.files, " files, ", formatBytes(summary.bytes))), unsafeGroups.length > 0 && /* @__PURE__ */ React.createElement("span", { className: "dm-safety" }, /* @__PURE__ */ React.createElement(AlertTriangle, { size: 15 }), "Keep one video per group to enable deletion."), clearing && /* @__PURE__ */ React.createElement("span", { role: "status" }, clearNotice), /* @__PURE__ */ React.createElement("button", { className: "dm-secondary", disabled: deletionPending || loading, onClick: () => setClearIds([...new Set(groups.flat().map((video) => video.id).filter((id) => selectedIds.has(id)))]) }, "Clear metadata"), /* @__PURE__ */ React.createElement("button", { className: "dm-danger", disabled: unsafeGroups.length > 0 || deletionPending || loading, onClick: () => setConfirmOpen(true) }, /* @__PURE__ */ React.createElement(Trash2, { size: 17 }), "Delete selected")), compareGroup && /* @__PURE__ */ React.createElement(CompareDialog, { group: compareGroup, matchSettings: appliedSettings || settings, selectedIds, onToggle: toggleSelected, onClose: () => setCompareGroup(null) }), clearIds && /* @__PURE__ */ React.createElement(MetadataDialog, { ids: clearIds, onCancel: () => setClearIds(null), onConfirm: confirmClear }), confirmOpen && /* @__PURE__ */ React.createElement(DeleteDialog, { summary, defaults: settings, onCancel: () => setConfirmOpen(false), onConfirm: confirmDelete }), folderOpen && /* @__PURE__ */ React.createElement(FolderDialog, { mode: settings.folderMode, selected: settings.includedPaths, onCancel: () => setFolderOpen(false), onApply: (paths) => {
    updateSettings({ includedPaths: paths });
    setFolderOpen(false);
  } }));
}
function DuplicateGroup({ group, hits, number, settings, matchSettings, selectedIds, onToggle, onSelectRecommended, onDismiss, onCompare, onNavigate }) {
  const keeper = chooseKeeper(group, settings);
  const risk = groupRisk(group);
  const reason = keeperReason(group, settings);
  return /* @__PURE__ */ React.createElement("section", { className: "dm-group" }, /* @__PURE__ */ React.createElement("header", null, /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("strong", null, "Group ", number), /* @__PURE__ */ React.createElement("span", null, group.length, " videos"), matchSettings.matchType === "duration" && /* @__PURE__ */ React.createElement("span", null, "Duration delta: ", matchSettings.exactDurationDelta, " s", matchSettings.compareSameFolder ? " \xB7 same folder" : ""), risk.score > 0 && /* @__PURE__ */ React.createElement("span", { title: risk.notes.join("; ") }, "risk ", risk.score), /* @__PURE__ */ React.createElement("span", { title: reason.text }, reason.step)), /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("button", { className: "dm-secondary", onClick: onCompare }, /* @__PURE__ */ React.createElement(Columns2, { size: 15 }), "Compare"), /* @__PURE__ */ React.createElement("button", { className: "dm-secondary", onClick: onSelectRecommended }, "Keep recommended"), /* @__PURE__ */ React.createElement("button", { className: "dm-icon-button", title: "Remove this comparison", "aria-label": "Remove this comparison", onClick: onDismiss }, /* @__PURE__ */ React.createElement(X, { size: 16 })))), /* @__PURE__ */ React.createElement("div", { className: "dm-video-grid" }, group.map((video) => /* @__PURE__ */ React.createElement(VideoCard, { key: video.id, regexHit: hits?.has(video.id), video, reference: keeper, phashThreshold: matchSettings.matchType === "phash" ? matchSettings.phashDistance : null, selected: selectedIds.has(video.id), recommended: keeper?.id === video.id, onToggle: () => onToggle(video.id), onOpen: () => onNavigate({ page: "video", id: video.id }) }))));
}
function VideoCard({ video, regexHit, reference, phashThreshold, selected, recommended, onToggle, onOpen }) {
  const file = primaryFile(video);
  const copyCount = recommended ? 0 : metadataCopyCount(reference, video);
  const [previewing, setPreviewing] = useState(false);
  return /* @__PURE__ */ React.createElement("article", { className: `dm-video-card ${selected ? "dm-selected" : ""}` }, /* @__PURE__ */ React.createElement("div", { className: "dm-media", onMouseEnter: () => setPreviewing(true), onMouseLeave: () => setPreviewing(false) }, /* @__PURE__ */ React.createElement("button", { className: `dm-check ${selected ? "dm-check-on" : ""}`, "aria-label": selected ? "Deselect video" : "Select video", onClick: onToggle }, selected && /* @__PURE__ */ React.createElement(Check, { size: 14 })), recommended && /* @__PURE__ */ React.createElement("span", { className: "dm-keeper" }, "Recommended keeper"), /* @__PURE__ */ React.createElement("img", { src: mediaUrls.screenshot(video.id, video.updatedAt), alt: "", loading: "lazy" }), previewing && /* @__PURE__ */ React.createElement("video", { src: mediaUrls.preview(video.id), autoPlay: true, muted: true, loop: true, playsInline: true, preload: "none" })), /* @__PURE__ */ React.createElement("div", { className: "dm-video-info" }, regexHit && /* @__PURE__ */ React.createElement("strong", { className: "dm-regex-hit" }, "Regex match"), /* @__PURE__ */ React.createElement("a", { className: "dm-video-title", href: `/video/${video.id}`, onClick: (event) => {
    if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      onOpen();
    }
  } }, video.title || file?.basename || `Video #${video.id}`), /* @__PURE__ */ React.createElement("div", { className: "dm-facts" }, /* @__PURE__ */ React.createElement("span", null, file ? `${file.width || 0}x${file.height || 0}` : "No file"), /* @__PURE__ */ React.createElement("span", null, file?.videoCodec || "unknown codec"), /* @__PURE__ */ React.createElement("span", null, formatDuration(file?.duration)), /* @__PURE__ */ React.createElement("span", null, formatBytes(file?.size)), /* @__PURE__ */ React.createElement("span", null, Math.round(Number(file?.bitRate || 0) / 1e3), " kbps"), /* @__PURE__ */ React.createElement("span", null, metadataCount(video), " metadata")), phashThreshold !== null && !recommended && /* @__PURE__ */ React.createElement(PhashSummary, { left: reference, right: video, threshold: phashThreshold }), copyCount > 0 && /* @__PURE__ */ React.createElement("p", { className: "dm-metadata-copy" }, /* @__PURE__ */ React.createElement(Copy, { size: 13 }), copyCount, " metadata will be copied"), /* @__PURE__ */ React.createElement("p", { className: "dm-file-path", title: file?.path }, displayPath(file?.path || "No path"))));
}
function Pagination({ page, totalPages, onChange }) {
  return /* @__PURE__ */ React.createElement("nav", { className: "dm-pagination" }, /* @__PURE__ */ React.createElement("button", { className: "dm-icon-button", disabled: page <= 1, onClick: () => onChange(page - 1) }, /* @__PURE__ */ React.createElement(ArrowLeft, { size: 17 })), /* @__PURE__ */ React.createElement("span", null, "Page ", page, " of ", totalPages), /* @__PURE__ */ React.createElement("button", { className: "dm-icon-button", disabled: page >= totalPages, onClick: () => onChange(page + 1) }, /* @__PURE__ */ React.createElement(ArrowRight, { size: 17 })));
}
function releaseMediaSource(video) {
  if (!video) return;
  video.pause();
  video.removeAttribute("src");
  video.load();
}
function CompareDialog({ group, matchSettings, selectedIds, onToggle, onClose }) {
  const [leftId, setLeftId] = useState(group[0].id);
  const [rightId, setRightId] = useState(group[1].id);
  const [wipe, setWipe] = useState(50);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [leftStart, setLeftStart] = useState(0);
  const [rightStart, setRightStart] = useState(0);
  const [leftSourceEpoch, setLeftSourceEpoch] = useState(0);
  const [rightSourceEpoch, setRightSourceEpoch] = useState(0);
  const [leftTranscodeActive, setLeftTranscodeActive] = useState(false);
  const [rightTranscodeActive, setRightTranscodeActive] = useState(false);
  const [leftReady, setLeftReady] = useState(false);
  const [rightReady, setRightReady] = useState(false);
  const [leftForceTranscode, setLeftForceTranscode] = useState(false);
  const [rightForceTranscode, setRightForceTranscode] = useState(false);
  const [leftResolution, setLeftResolution] = useState({ videoId: null, ready: false, candidates: [], attempt: 0 });
  const [rightResolution, setRightResolution] = useState({ videoId: null, ready: false, candidates: [], attempt: 0 });
  const [pendingPlay, setPendingPlay] = useState(false);
  const [seeking, setSeeking] = useState(false);
  const [playbackError, setPlaybackError] = useState("");
  const left = group.find((video) => video.id === Number(leftId)) || group[0];
  const right = group.find((video) => video.id === Number(rightId)) || group[1];
  const leftRef = useRef(null);
  const rightRef = useRef(null);
  const stageRef = useRef(null);
  const seekTimerRef = useRef(null);
  const playRequestRef = useRef(0);
  const startingRef = useRef(false);
  const leftPlaybackBase = comparisonPlayback(left);
  const rightPlaybackBase = comparisonPlayback(right);
  const leftPlayback = { ...leftPlaybackBase, transcode: leftPlaybackBase.transcode || leftForceTranscode };
  const rightPlayback = { ...rightPlaybackBase, transcode: rightPlaybackBase.transcode || rightForceTranscode };
  const leftResolutionReady = leftResolution.videoId === left.id && leftResolution.ready;
  const rightResolutionReady = rightResolution.videoId === right.id && rightResolution.ready;
  const leftResolutionValue = leftResolution.candidates[leftResolution.attempt] ?? null;
  const rightResolutionValue = rightResolution.candidates[rightResolution.attempt] ?? null;
  const leftSource = leftPlayback.transcode ? leftTranscodeActive && leftResolutionReady ? mediaUrls.transcode(left.id, leftStart, leftResolutionValue) : null : mediaUrls.stream(left.id);
  const rightSource = rightPlayback.transcode ? rightTranscodeActive && rightResolutionReady ? mediaUrls.transcode(right.id, rightStart, rightResolutionValue) : null : mediaUrls.stream(right.id);
  const duration = Math.min(Number(primaryFile(left)?.duration || 0), Number(primaryFile(right)?.duration || 0));
  function pauseBoth() {
    const a = leftRef.current;
    const b = rightRef.current;
    a?.pause();
    b?.pause();
  }
  function localTime(absolute, start, transcoded) {
    return Math.max(0, Number(absolute || 0) - (transcoded ? Number(start || 0) : 0));
  }
  function absoluteTime(video, start, transcoded) {
    return Number(video?.currentTime || 0) + (transcoded ? Number(start || 0) : 0);
  }
  function align(video, absolute, start, transcoded) {
    if (!video || video.readyState < 1) return;
    const target = localTime(absolute, start, transcoded);
    if (Math.abs(Number(video.currentTime || 0) - target) > 0.08) video.currentTime = target;
  }
  function requestPlay() {
    if (seeking) return;
    setPlaybackError("");
    setPendingPlay(true);
    if (leftPlayback.transcode && !leftTranscodeActive) {
      setLeftReady(false);
      setLeftSourceEpoch((value) => value + 1);
      setLeftTranscodeActive(true);
    } else if (!leftPlayback.transcode) {
      setLeftReady(leftRef.current?.readyState >= 3);
    }
    if (rightPlayback.transcode && !rightTranscodeActive) {
      setRightReady(false);
      setRightSourceEpoch((value) => value + 1);
      setRightTranscodeActive(true);
    } else if (!rightPlayback.transcode) {
      setRightReady(rightRef.current?.readyState >= 3);
    }
  }
  function pause() {
    const a = leftRef.current;
    const b = rightRef.current;
    const target = playing && a ? absoluteTime(a, leftStart, leftPlayback.transcode) : time;
    playRequestRef.current++;
    pauseBoth();
    setTime(target);
    if (leftPlayback.transcode && leftTranscodeActive) {
      releaseMediaSource(a);
      setLeftReady(false);
      setLeftStart(target);
      setLeftTranscodeActive(false);
    }
    if (rightPlayback.transcode && rightTranscodeActive) {
      releaseMediaSource(b);
      setRightReady(false);
      setRightStart(target);
      setRightTranscodeActive(false);
    }
    setPendingPlay(false);
    setPlaying(false);
  }
  function seek(value) {
    const next = Math.max(0, Math.min(duration || 0, Number(value)));
    const resume = playing || pendingPlay;
    playRequestRef.current++;
    pauseBoth();
    setPlaying(false);
    setPendingPlay(resume);
    setTime(next);
    setSeeking(true);
    setLeftReady(false);
    setRightReady(false);
    setPlaybackError("");
    clearTimeout(seekTimerRef.current);
    seekTimerRef.current = setTimeout(() => {
      const a = leftRef.current;
      const b = rightRef.current;
      if (leftPlayback.transcode) {
        releaseMediaSource(a);
        setLeftReady(false);
        setLeftTranscodeActive(false);
      } else {
        align(a, next, 0, false);
        setLeftReady(a?.readyState >= 3);
      }
      if (rightPlayback.transcode) {
        releaseMediaSource(b);
        setRightReady(false);
        setRightTranscodeActive(false);
      } else {
        align(b, next, 0, false);
        setRightReady(b?.readyState >= 3);
      }
      seekTimerRef.current = setTimeout(() => {
        if (leftPlayback.transcode) {
          setLeftStart(next);
          if (resume) {
            setLeftSourceEpoch((value2) => value2 + 1);
            setLeftTranscodeActive(true);
          }
        }
        if (rightPlayback.transcode) {
          setRightStart(next);
          if (resume) {
            setRightSourceEpoch((value2) => value2 + 1);
            setRightTranscodeActive(true);
          }
        }
        setSeeking(false);
      }, 75);
    }, 120);
  }
  function markWaiting(side) {
    if (side === "left") setLeftReady(false);
    else setRightReady(false);
    if (playing || pendingPlay) {
      pauseBoth();
      setPlaying(false);
      setPendingPlay(true);
    }
  }
  function handleLeftTimeUpdate(event) {
    if (!playing) return;
    const absolute = absoluteTime(event.currentTarget, leftStart, leftPlayback.transcode);
    setTime(absolute);
    const other = rightRef.current;
    const otherAbsolute = absoluteTime(other, rightStart, rightPlayback.transcode);
    if (other?.readyState >= 2 && Math.abs(absolute - otherAbsolute) > 0.2) {
      align(other, absolute, rightStart, rightPlayback.transcode);
    }
  }
  function handleMediaError(side) {
    const isLeft = side === "left";
    const playback = isLeft ? leftPlayback : rightPlayback;
    const video = isLeft ? leftRef.current : rightRef.current;
    const start = isLeft ? leftStart : rightStart;
    const absolute = absoluteTime(video, start, playback.transcode);
    if (!playback.transcode) {
      const resume = playing || pendingPlay;
      playRequestRef.current++;
      pauseBoth();
      releaseMediaSource(video);
      setPlaying(false);
      setPendingPlay(resume);
      if (isLeft) {
        setLeftReady(false);
        setLeftStart(absolute);
        setLeftForceTranscode(true);
        setLeftTranscodeActive(resume);
      } else {
        setRightReady(false);
        setRightStart(absolute);
        setRightForceTranscode(true);
        setRightTranscodeActive(resume);
      }
      return;
    }
    const resolution = isLeft ? leftResolution : rightResolution;
    if (resolution.attempt + 1 < resolution.candidates.length) {
      const resume = playing || pendingPlay;
      playRequestRef.current++;
      pauseBoth();
      setPlaying(false);
      setPendingPlay(resume);
      setTime(absolute);
      setPlaybackError("");
      if (isLeft) {
        setLeftReady(false);
        setLeftResolution((current) => ({ ...current, attempt: current.attempt + 1 }));
        setLeftSourceEpoch((value) => value + 1);
      } else {
        setRightReady(false);
        setRightResolution((current) => ({ ...current, attempt: current.attempt + 1 }));
        setRightSourceEpoch((value) => value + 1);
      }
      return;
    }
    pause();
    setPlaybackError(`Video ${isLeft ? "A" : "B"} could not be transcoded. Check Cove's FFmpeg settings.`);
  }
  function moveWipe(event) {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect?.width) return;
    setWipe(Math.max(0, Math.min(100, (event.clientX - rect.left) / rect.width * 100)));
  }
  function startWipe(event) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    moveWipe(event);
  }
  useEffect(() => {
    pauseBoth();
    playRequestRef.current++;
    setPlaying(false);
    setPendingPlay(false);
    setSeeking(false);
    setTime(0);
    setLeftStart(0);
    setRightStart(0);
    setLeftSourceEpoch(0);
    setRightSourceEpoch(0);
    setLeftTranscodeActive(false);
    setRightTranscodeActive(false);
    setLeftReady(false);
    setRightReady(false);
    setLeftForceTranscode(false);
    setRightForceTranscode(false);
    setPlaybackError("");
  }, [leftId, rightId]);
  useEffect(() => {
    if (!leftPlayback.transcode) return;
    let cancelled = false;
    setLeftResolution({ videoId: left.id, ready: false, candidates: [], attempt: 0 });
    loadTranscodeResolutions(left.id).then((values) => {
      if (!cancelled) setLeftResolution({ videoId: left.id, ready: true, candidates: transcodeResolutionCandidates(values), attempt: 0 });
    }).catch(() => {
      if (!cancelled) setLeftResolution({ videoId: left.id, ready: true, candidates: [null], attempt: 0 });
    });
    return () => {
      cancelled = true;
    };
  }, [left.id, leftPlayback.transcode]);
  useEffect(() => {
    if (!rightPlayback.transcode) return;
    let cancelled = false;
    setRightResolution({ videoId: right.id, ready: false, candidates: [], attempt: 0 });
    loadTranscodeResolutions(right.id).then((values) => {
      if (!cancelled) setRightResolution({ videoId: right.id, ready: true, candidates: transcodeResolutionCandidates(values), attempt: 0 });
    }).catch(() => {
      if (!cancelled) setRightResolution({ videoId: right.id, ready: true, candidates: [null], attempt: 0 });
    });
    return () => {
      cancelled = true;
    };
  }, [right.id, rightPlayback.transcode]);
  useEffect(() => {
    if (!pendingPlay || !leftReady || !rightReady || startingRef.current) return;
    const a = leftRef.current;
    const b = rightRef.current;
    if (!a || !b) return;
    const request2 = ++playRequestRef.current;
    startingRef.current = true;
    align(a, time, leftStart, leftPlayback.transcode);
    align(b, time, rightStart, rightPlayback.transcode);
    Promise.all([a.play(), b.play()]).then(() => {
      if (request2 !== playRequestRef.current) return;
      setPendingPlay(false);
      setPlaying(true);
    }).catch((reason) => {
      if (request2 !== playRequestRef.current) return;
      pauseBoth();
      setPendingPlay(false);
      setPlaying(false);
      setPlaybackError(reason?.message || "The comparison could not start playback.");
    }).finally(() => {
      startingRef.current = false;
    });
  }, [pendingPlay, leftReady, rightReady, time, leftStart, rightStart, leftId, rightId]);
  useEffect(() => () => {
    clearTimeout(seekTimerRef.current);
    playRequestRef.current++;
    for (const video of [leftRef.current, rightRef.current]) {
      if (!video) continue;
      video.pause();
      video.removeAttribute("src");
      video.load();
    }
  }, []);
  return /* @__PURE__ */ React.createElement(Modal, { title: "Compare duplicates", onClose, wide: true }, /* @__PURE__ */ React.createElement("div", { className: "dm-compare-selects" }, /* @__PURE__ */ React.createElement("label", null, "Video A", /* @__PURE__ */ React.createElement("select", { value: left.id, onChange: (event) => {
    releaseMediaSource(leftRef.current);
    setLeftTranscodeActive(false);
    setLeftForceTranscode(false);
    setLeftId(Number(event.target.value));
  } }, group.filter((video) => video.id !== right.id).map((video) => /* @__PURE__ */ React.createElement("option", { key: video.id, value: video.id }, video.title || primaryFile(video)?.basename || `Video #${video.id}`)))), /* @__PURE__ */ React.createElement("label", null, "Video B", /* @__PURE__ */ React.createElement("select", { value: right.id, onChange: (event) => {
    releaseMediaSource(rightRef.current);
    setRightTranscodeActive(false);
    setRightForceTranscode(false);
    setRightId(Number(event.target.value));
  } }, group.filter((video) => video.id !== left.id).map((video) => /* @__PURE__ */ React.createElement("option", { key: video.id, value: video.id }, video.title || primaryFile(video)?.basename || `Video #${video.id}`))))), /* @__PURE__ */ React.createElement("div", { className: "dm-compare-stage", ref: stageRef }, /* @__PURE__ */ React.createElement("video", { key: `${left.id}-${leftPlayback.transcode ? `${leftStart}-${leftResolutionValue || "source"}-${leftSourceEpoch}` : "direct"}`, ref: leftRef, src: leftSource || void 0, muted: true, playsInline: true, preload: leftPlayback.transcode ? "auto" : "metadata", onCanPlay: () => setLeftReady(true), onWaiting: () => markWaiting("left"), onTimeUpdate: handleLeftTimeUpdate, onError: () => handleMediaError("left"), onEnded: () => pause() }), /* @__PURE__ */ React.createElement("div", { className: "dm-compare-overlay", style: { clipPath: `inset(0 0 0 ${wipe}%)` } }, /* @__PURE__ */ React.createElement("video", { key: `${right.id}-${rightPlayback.transcode ? `${rightStart}-${rightResolutionValue || "source"}-${rightSourceEpoch}` : "direct"}`, ref: rightRef, src: rightSource || void 0, muted: true, playsInline: true, preload: rightPlayback.transcode ? "auto" : "metadata", onCanPlay: () => setRightReady(true), onWaiting: () => markWaiting("right"), onError: () => handleMediaError("right") })), /* @__PURE__ */ React.createElement("span", { className: "dm-label-a" }, "A"), /* @__PURE__ */ React.createElement("span", { className: "dm-label-b" }, "B"), /* @__PURE__ */ React.createElement("button", { className: "dm-wipe-handle", "aria-label": "Drag to compare videos", title: "Drag to compare", style: { left: `${wipe}%` }, onPointerDown: startWipe, onPointerMove: (event) => event.currentTarget.hasPointerCapture(event.pointerId) && moveWipe(event) }, /* @__PURE__ */ React.createElement("span", null))), playbackError && /* @__PURE__ */ React.createElement("div", { className: "dm-alert dm-error" }, /* @__PURE__ */ React.createElement(AlertTriangle, { size: 16 }), /* @__PURE__ */ React.createElement("span", null, playbackError)), /* @__PURE__ */ React.createElement("div", { className: "dm-compare-controls" }, /* @__PURE__ */ React.createElement("button", { className: "dm-icon-button", disabled: seeking, onClick: () => playing || pendingPlay ? pause() : requestPlay() }, playing ? /* @__PURE__ */ React.createElement(Pause, { size: 18 }) : pendingPlay || seeking ? /* @__PURE__ */ React.createElement(Loader2, { className: "dm-spin", size: 18 }) : /* @__PURE__ */ React.createElement(Play, { size: 18 })), /* @__PURE__ */ React.createElement("span", null, formatDuration(time)), /* @__PURE__ */ React.createElement("input", { type: "range", min: "0", max: Math.max(duration, 1), step: "0.1", value: Math.min(time, duration || 1), onChange: (event) => seek(event.target.value) }), /* @__PURE__ */ React.createElement("span", null, formatDuration(duration)), seeking ? /* @__PURE__ */ React.createElement("span", null, "Setting seek point") : pendingPlay && (!leftReady || !rightReady) && /* @__PURE__ */ React.createElement("span", null, "Preparing playback")), matchSettings.matchType === "phash" && /* @__PURE__ */ React.createElement("div", { className: "dm-compare-phash" }, /* @__PURE__ */ React.createElement(PhashSummary, { left, right, threshold: matchSettings.phashDistance })), /* @__PURE__ */ React.createElement("div", { className: "dm-compare-details" }, /* @__PURE__ */ React.createElement(CompareDetails, { label: "A", video: left, selected: selectedIds.has(left.id), onToggle: () => onToggle(left.id) }), /* @__PURE__ */ React.createElement(CompareDetails, { label: "B", video: right, selected: selectedIds.has(right.id), onToggle: () => onToggle(right.id) })));
}
function CompareDetails({ label, video, selected, onToggle }) {
  const file = primaryFile(video);
  return /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("strong", null, label, ": ", video.title || file?.basename || `Video #${video.id}`), /* @__PURE__ */ React.createElement("p", null, file?.width || 0, "x", file?.height || 0, " \xB7 ", file?.videoCodec || "unknown", " \xB7 ", Math.round(Number(file?.bitRate || 0) / 1e3), " kbps \xB7 ", formatBytes(file?.size), " \xB7 ", metadataCount(video), " metadata"), /* @__PURE__ */ React.createElement("p", { className: "dm-file-path", title: file?.path }, displayPath(file?.path)), /* @__PURE__ */ React.createElement("label", { className: "dm-compare-delete" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: selected, onChange: onToggle }), "Mark for deletion"));
}
function PhashSummary({ left, right, threshold }) {
  if (!left || !right) return null;
  const comparison = phashComparison(left, right, threshold);
  const rows = [
    ["pHash distance", comparison.phash],
    ["Size difference", comparison.size],
    ["Resolution", comparison.resolution],
    ["Codec", comparison.codec],
    ["Duration", comparison.duration]
  ];
  return /* @__PURE__ */ React.createElement("div", { className: "dm-phash-summary" }, rows.map(([label, result]) => /* @__PURE__ */ React.createElement("div", { key: label, className: result.matches ? "dm-match" : "dm-mismatch" }, result.matches ? /* @__PURE__ */ React.createElement(Check, { size: 13 }) : /* @__PURE__ */ React.createElement(X, { size: 13 }), /* @__PURE__ */ React.createElement("span", null, label, ": ", result.value))));
}
function DeleteDialog({ summary, defaults, onCancel, onConfirm }) {
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [deleteGenerated, setDeleteGenerated] = useState(true);
  const [copyMetadata, setCopyMetadata] = useState(defaults.copyMissingMetadata);
  const [overwriteMetadata, setOverwriteMetadata] = useState(defaults.overwriteConflictingMetadata);
  return /* @__PURE__ */ React.createElement(Modal, { title: "Delete selected duplicates", onClose: onCancel }, /* @__PURE__ */ React.createElement("p", { className: "dm-dialog-message" }, "Delete ", summary.videos, " video records affecting ", summary.files, " files (", formatBytes(summary.bytes), ")? At least one video will remain in each affected group."), /* @__PURE__ */ React.createElement("label", { className: "dm-checkbox-row" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: deleteFiles, onChange: (event) => setDeleteFiles(event.target.checked) }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("strong", null, "Delete source file from disk (this will permanently remove the file)"), /* @__PURE__ */ React.createElement("small", null, "This cannot be undone."))), /* @__PURE__ */ React.createElement("label", { className: "dm-checkbox-row" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: deleteGenerated, onChange: (event) => setDeleteGenerated(event.target.checked) }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("strong", null, "Delete generated files"), /* @__PURE__ */ React.createElement("small", null, "Remove Cove thumbnails, previews, sprites, and other generated artifacts."))), /* @__PURE__ */ React.createElement("label", { className: "dm-checkbox-row" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: copyMetadata, onChange: (event) => setCopyMetadata(event.target.checked) }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("strong", null, "Copy missing metadata from deleted files"), /* @__PURE__ */ React.createElement("small", null, "Merge titles, editable metadata, relationships, and markers. Segments also copy when video lengths differ by at most one second."))), /* @__PURE__ */ React.createElement("label", { className: "dm-checkbox-row" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: overwriteMetadata, disabled: !copyMetadata, onChange: (event) => setOverwriteMetadata(event.target.checked) }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("strong", null, "Overwrite conflicting metadata"), /* @__PURE__ */ React.createElement("small", null, "Prefer metadata from deleted files when both videos have a value."))), /* @__PURE__ */ React.createElement("div", { className: "dm-dialog-actions" }, /* @__PURE__ */ React.createElement("button", { className: "dm-secondary", onClick: onCancel }, "Cancel"), /* @__PURE__ */ React.createElement("button", { className: "dm-danger", onClick: () => onConfirm({ deleteFiles, deleteGenerated, copyMetadata, overwriteConflictingMetadata: copyMetadata && overwriteMetadata }) }, /* @__PURE__ */ React.createElement(Trash2, { size: 16 }), "Delete ", summary.videos, " videos")));
}
function PhotoDeleteDialog({ summary, onCancel, onConfirm }) {
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [deleteGenerated, setDeleteGenerated] = useState(true);
  const [copyMetadata, setCopyMetadata] = useState(true);
  const [overwriteMetadata, setOverwriteMetadata] = useState(false);
  return /* @__PURE__ */ React.createElement(Modal, { title: "Delete selected duplicate photos", onClose: onCancel }, /* @__PURE__ */ React.createElement("p", { className: "dm-dialog-message" }, "Resolve ", summary.groups, " duplicate photo groups, merging ", summary.photos, " duplicate photo records into their keepers. ", summary.files, " matched files can be removed from disk. At least one photo file will remain in each group."), /* @__PURE__ */ React.createElement("label", { className: "dm-checkbox-row" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: deleteFiles, onChange: (event) => setDeleteFiles(event.target.checked) }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("strong", null, "Delete matched source files from disk (this will permanently remove the files)"), /* @__PURE__ */ React.createElement("small", null, "If unchecked, those files stay attached to the keeper and may still appear as duplicates. This cannot be undone when checked."))), /* @__PURE__ */ React.createElement("label", { className: "dm-checkbox-row" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: deleteGenerated, onChange: (event) => setDeleteGenerated(event.target.checked) }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("strong", null, "Delete generated files"), /* @__PURE__ */ React.createElement("small", null, "Remove generated thumbnails and other files for deleted photo records."))), /* @__PURE__ */ React.createElement("label", { className: "dm-checkbox-row" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: copyMetadata, onChange: (event) => setCopyMetadata(event.target.checked) }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("strong", null, "Copy missing metadata from deleted photos"), /* @__PURE__ */ React.createElement("small", null, "Merge titles, editable metadata, relationships, and markers into each keeper."))), /* @__PURE__ */ React.createElement("label", { className: "dm-checkbox-row" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: overwriteMetadata, disabled: !copyMetadata, onChange: (event) => setOverwriteMetadata(event.target.checked) }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("strong", null, "Overwrite conflicting metadata"), /* @__PURE__ */ React.createElement("small", null, "Prefer text, date, and studio values from deleted photos when both have a value."))), summary.fileOnlyGroups > 0 && !deleteFiles && /* @__PURE__ */ React.createElement("p", { className: "dm-dialog-message" }, summary.fileOnlyGroups, " group", summary.fileOnlyGroups === 1 ? "" : "s", " contain matching files already attached to the same photo record. Select file deletion to resolve those groups."), /* @__PURE__ */ React.createElement("div", { className: "dm-dialog-actions" }, /* @__PURE__ */ React.createElement("button", { className: "dm-secondary", onClick: onCancel }, "Cancel"), /* @__PURE__ */ React.createElement("button", { className: "dm-danger", disabled: summary.fileOnlyGroups > 0 && !deleteFiles, onClick: () => onConfirm({ deleteFiles, deleteGenerated, copyMetadata, overwriteConflictingMetadata: copyMetadata && overwriteMetadata }) }, /* @__PURE__ */ React.createElement(Trash2, { size: 16 }), "Clean ", summary.groups, " groups")));
}
function FolderScopeControl({ settings, onChange, onPick, settingsView = false }) {
  const setMode = (folderMode) => onChange(folderMode === "all" ? { folderMode, includedPaths: [] } : { folderMode });
  return /* @__PURE__ */ React.createElement("div", { className: `dm-folder-scope ${settingsView ? "dm-folder-scope-settings" : ""}` }, /* @__PURE__ */ React.createElement("div", { className: "dm-folder-modes", role: "group", "aria-label": "Folder mode" }, [["all", "All"], ["include", "Include"], ["exclude", "Exclude"]].map(([mode, label]) => /* @__PURE__ */ React.createElement("button", { key: mode, type: "button", className: settings.folderMode === mode ? "dm-folder-mode-active" : "", "aria-pressed": settings.folderMode === mode, onClick: () => setMode(mode) }, label))), /* @__PURE__ */ React.createElement("button", { type: "button", className: "dm-secondary dm-folder-button", disabled: settings.folderMode === "all", onClick: onPick }, /* @__PURE__ */ React.createElement(Folder, { size: 16 }), settings.folderMode === "all" ? "All folders" : settings.includedPaths.length ? `${settings.includedPaths.length} folders` : "Choose folders"));
}
function FolderDialog({ mode, selected, onCancel, onApply }) {
  const [paths, setPaths] = useState([...selected]);
  const [roots, setRoots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    loadFolders().then(setRoots).catch((reason) => setError(reason.message || "Could not load folders.")).finally(() => setLoading(false));
  }, []);
  function toggle(path) {
    setPaths((values) => values.includes(path) ? values.filter((value) => value !== path) : [...values, path]);
  }
  return /* @__PURE__ */ React.createElement(Modal, { title: `${mode === "exclude" ? "Exclude" : "Include"} folders`, onClose: onCancel }, /* @__PURE__ */ React.createElement("div", { className: "dm-folder-heading" }, /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("strong", null, mode === "exclude" ? "Excluded folders" : "Included folders"), /* @__PURE__ */ React.createElement("p", null, "Select one or more library folders.")), paths.length > 0 && /* @__PURE__ */ React.createElement("button", { onClick: () => setPaths([]) }, "Clear")), /* @__PURE__ */ React.createElement("div", { className: "dm-folder-tree" }, loading ? /* @__PURE__ */ React.createElement("p", null, /* @__PURE__ */ React.createElement(Loader2, { className: "dm-spin", size: 15 }), "Loading folders") : error ? /* @__PURE__ */ React.createElement("p", { className: "dm-folder-error" }, error) : roots.map((entry) => /* @__PURE__ */ React.createElement(FolderNode, { key: entry.path, entry, depth: 0, selected: paths, onToggle: toggle }))), /* @__PURE__ */ React.createElement("div", { className: "dm-dialog-actions" }, /* @__PURE__ */ React.createElement("button", { className: "dm-secondary", onClick: onCancel }, "Cancel"), /* @__PURE__ */ React.createElement("button", { className: "dm-primary", onClick: () => onApply(paths) }, /* @__PURE__ */ React.createElement(Check, { size: 16 }), "Apply")));
}
function FolderNode({ entry, depth, selected, onToggle }) {
  const [expanded, setExpanded] = useState(false);
  const [children, setChildren] = useState(null);
  const [loading, setLoading] = useState(false);
  function toggleExpanded() {
    const next = !expanded;
    setExpanded(next);
    if (next && entry.hasChildren && children === null) {
      setLoading(true);
      loadFolders(entry.path).then(setChildren).catch(() => setChildren([])).finally(() => setLoading(false));
    }
  }
  return /* @__PURE__ */ React.createElement("div", { className: "dm-folder-node" }, /* @__PURE__ */ React.createElement("div", { className: "dm-folder-row", style: { paddingLeft: `${depth * 16 + 4}px` } }, entry.hasChildren ? /* @__PURE__ */ React.createElement("button", { "aria-label": expanded ? "Collapse folder" : "Expand folder", onClick: toggleExpanded }, expanded ? /* @__PURE__ */ React.createElement(ChevronDown, { size: 14 }) : /* @__PURE__ */ React.createElement(ChevronRight, { size: 14 })) : /* @__PURE__ */ React.createElement("span", { className: "dm-folder-spacer" }), /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: selected.includes(entry.path), onChange: () => onToggle(entry.path) }), /* @__PURE__ */ React.createElement("span", { title: entry.path }, entry.name || entry.path))), expanded && (loading ? /* @__PURE__ */ React.createElement("p", { className: "dm-folder-child-status", style: { paddingLeft: `${depth * 16 + 38}px` } }, "Loading...") : (children || []).map((child) => /* @__PURE__ */ React.createElement(FolderNode, { key: child.path, entry: child, depth: depth + 1, selected, onToggle }))));
}
function PageSizeControl({ value, onChange, settingsLabel = false }) {
  const presets = [10, 25, 50, 100];
  const inputRef = useRef(null);
  const [customSelected, setCustomSelected] = useState(!presets.includes(Number(value)));
  const [text, setText] = useState(String(value));
  const custom = customSelected || !presets.includes(Number(value));
  useEffect(() => {
    setText(String(value));
  }, [value]);
  useEffect(() => {
    if (!customSelected || !inputRef.current) return;
    inputRef.current.focus();
    inputRef.current.select();
  }, [customSelected]);
  function commit() {
    const next = parsePageSizeInput(text, value);
    setText(String(next));
    onChange(next);
  }
  return /* @__PURE__ */ React.createElement("div", { className: `dm-page-size ${settingsLabel ? "dm-page-size-settings" : ""}` }, settingsLabel && /* @__PURE__ */ React.createElement("span", null, "Groups per page"), /* @__PURE__ */ React.createElement("select", { "aria-label": "Groups per page", value: custom ? "custom" : String(value), onChange: (event) => {
    if (event.target.value === "custom") setCustomSelected(true);
    else {
      setCustomSelected(false);
      onChange(Number(event.target.value));
    }
  } }, presets.map((size) => /* @__PURE__ */ React.createElement("option", { key: size, value: size }, size, settingsLabel ? "" : " groups")), /* @__PURE__ */ React.createElement("option", { value: "custom" }, "Custom")), custom && /* @__PURE__ */ React.createElement("input", { ref: inputRef, "aria-label": "Custom groups per page", type: "number", min: "1", max: "10000", value: text, onChange: (event) => setText(event.target.value), onBlur: commit, onKeyDown: (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commit();
      event.currentTarget.blur();
    }
  } }));
}
function DurationInput({ label, value, onChange }) {
  const [text, setText] = useState(formatDurationInput(value));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    setText(formatDurationInput(value));
  }, [value]);
  function commit() {
    const parsed = parseDurationInput(text);
    if (parsed === null) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    onChange(parsed);
    setText(formatDurationInput(parsed));
  }
  return /* @__PURE__ */ React.createElement("label", { className: invalid ? "dm-duration-invalid" : "" }, /* @__PURE__ */ React.createElement("span", null, label), /* @__PURE__ */ React.createElement("input", { type: "text", inputMode: "numeric", value: text, placeholder: "0:00", title: "Seconds, MM:SS, or HH:MM:SS", onChange: (event) => setText(event.target.value), onBlur: commit, onKeyDown: (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commit();
    }
  } }));
}
function Modal({ title, onClose, wide, children }) {
  return /* @__PURE__ */ React.createElement("div", { className: "dm-modal-backdrop", role: "presentation", onMouseDown: (event) => {
    if (event.target === event.currentTarget) onClose();
  } }, /* @__PURE__ */ React.createElement("div", { className: `dm-modal ${wide ? "dm-modal-wide" : ""}`, role: "dialog", "aria-modal": "true", "aria-label": title }, /* @__PURE__ */ React.createElement("header", null, /* @__PURE__ */ React.createElement("h2", null, title), /* @__PURE__ */ React.createElement("button", { className: "dm-icon-button", onClick: onClose }, /* @__PURE__ */ React.createElement(X, { size: 18 }))), children));
}
function PhotoFinder({ settings, updateSettings, settingsReady, autoSearch, query, setQuery, page, setPage }) {
  const [result, setResult] = useState(null);
  const [keepers, setKeepers] = useState({});
  const [selectedKeys, setSelectedKeys] = useState(/* @__PURE__ */ new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [progress, setProgress] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [folderOpen, setFolderOpen] = useState(false);
  const autoStarted = useRef(false);
  async function search() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const found = await findPhotoDuplicates(settings);
      setResult(found);
      setKeepers({});
      setSelectedKeys(/* @__PURE__ */ new Set());
      setPage(1);
    } catch (reason) {
      setError(reason.message || "Photo search failed.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (settingsReady && autoSearch && !autoStarted.current) {
      autoStarted.current = true;
      search();
    }
  }, [settingsReady]);
  const groups = (result?.groups || []).filter((group) => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return terms.every((term) => group.images.some((image) => `${image.title || ""} ${image.file.path}`.toLowerCase().includes(term)));
  });
  const pages = Math.max(1, Math.ceil(groups.length / settings.pageSize));
  const visible = groups.slice((Math.min(page, pages) - 1) * settings.pageSize, Math.min(page, pages) * settings.pageSize);
  const selectedGroups = (result?.groups || []).filter((group) => selectedKeys.has(photoGroupKey(group)));
  const selectedPlans = selectedGroups.map((group) => photoCleanupPlan(group, keepers[photoGroupKey(group)] || group.recommendedKeeperFileId)).filter(Boolean);
  const selectedPhotos = selectedPlans.reduce((total, plan) => total + plan.sourceImageIds.length, 0);
  const selectedFiles = selectedPlans.reduce((total, plan) => total + plan.fileIds.length, 0);
  function selectRecommended() {
    const recommended = Object.fromEntries(groups.filter((group) => photoCleanupPlan(group, group.recommendedKeeperFileId)).map((group) => [photoGroupKey(group), group.recommendedKeeperFileId]));
    setKeepers((current) => ({ ...current, ...recommended }));
    setSelectedKeys((current) => /* @__PURE__ */ new Set([...current, ...Object.keys(recommended)]));
  }
  function cleanGroups(targetGroups) {
    const plans = targetGroups.map((group) => photoCleanupPlan(group, keepers[photoGroupKey(group)] || group.recommendedKeeperFileId)).filter(Boolean);
    if (!plans.length) return;
    const sourceCount = plans.reduce((total, plan) => total + plan.sourceImageIds.length, 0);
    const fileCount = plans.reduce((total, plan) => total + plan.fileIds.length, 0);
    setConfirmation({ plans, targetGroups, summary: {
      groups: plans.length,
      photos: sourceCount,
      files: fileCount,
      fileOnlyGroups: plans.filter((plan) => plan.sourceImageIds.length === 0).length
    } });
  }
  async function confirmDelete(options) {
    const { plans, targetGroups } = confirmation;
    setConfirmation(null);
    setBusy(true);
    setError("");
    setNotice("");
    setProgress({ current: 1, total: plans.length, completed: 0, failed: 0 });
    try {
      const cleanup = await runImageBatchDeletionJob({ groups: plans.map((plan) => ({ ...plan, ...options })), onProgress: setProgress });
      const cleaned = cleanup.completedIds?.length || 0;
      if (cleaned) setNotice(options.deleteFiles ? `Cleaned ${cleaned} photo group${cleaned === 1 ? "" : "s"}.` : `Merged ${cleaned} photo group${cleaned === 1 ? "" : "s"}. Matched files remain attached to their keepers.`);
      if (cleanup.status !== "complete") setError(cleanup.failed?.map((failure) => `Photo #${failure.sourceId}: ${failure.message}`).join("; ") || cleanup.error || "Some photo groups could not be cleaned.");
      const completedIds = new Set(cleanup.completedIds || []);
      setResult((current) => current && { ...current, groups: current.groups.filter((group) => !group.images.some((image) => completedIds.has(image.id))) });
      try {
        const found = await findPhotoDuplicates(settings);
        setResult(found);
        setSelectedKeys(/* @__PURE__ */ new Set());
        setKeepers({});
        setPage(1);
      } catch (reason) {
        const completedKeys = new Set(targetGroups.filter((group) => group.images.some((image) => completedIds.has(image.id))).map(photoGroupKey));
        setSelectedKeys((current) => new Set([...current].filter((key) => !completedKeys.has(key))));
        setError((current) => `${current ? `${current} ` : ""}Results could not refresh: ${reason.message || "Search failed"}.`);
      }
    } catch (reason) {
      setError(reason.message || "Photo cleanup failed. Run the search again to refresh the groups.");
    } finally {
      setProgress(null);
      setBusy(false);
    }
  }
  return /* @__PURE__ */ React.createElement("div", { className: "dm-page" }, /* @__PURE__ */ React.createElement("header", { className: "dm-header" }, /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { className: "dm-title" }, /* @__PURE__ */ React.createElement(Copy, { size: 23 }), /* @__PURE__ */ React.createElement("h1", null, "Duplicate Manager")), /* @__PURE__ */ React.createElement("p", null, "Find and review duplicate photos. Metadata is copied to the keeper during cleanup."))), /* @__PURE__ */ React.createElement("section", { className: "dm-controls" }, /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Match type"), /* @__PURE__ */ React.createElement("select", { value: settings.matchType, onChange: (event) => updateSettings({ matchType: event.target.value }) }, /* @__PURE__ */ React.createElement("option", { value: "fingerprint" }, "Exact fingerprint"), /* @__PURE__ */ React.createElement("option", { value: "phash" }, "Visual pHash"), /* @__PURE__ */ React.createElement("option", { value: "title" }, "Same title (or filename if untitled)"), /* @__PURE__ */ React.createElement("option", { value: "filename" }, "Same filename"))), /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Find duplicates in"), /* @__PURE__ */ React.createElement("select", { value: settings.mediaType, onChange: (event) => updateSettings({ mediaType: event.target.value }) }, /* @__PURE__ */ React.createElement("option", { value: "videos" }, "Videos"), /* @__PURE__ */ React.createElement("option", { value: "photos" }, "Photos"))), settings.matchType === "fingerprint" && /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Algorithm"), /* @__PURE__ */ React.createElement("select", { value: settings.fingerprintAlgorithm, onChange: (event) => updateSettings({ fingerprintAlgorithm: event.target.value }) }, /* @__PURE__ */ React.createElement("option", { value: "any" }, "MD5 or OSHash"), /* @__PURE__ */ React.createElement("option", { value: "md5" }, "MD5 only"), /* @__PURE__ */ React.createElement("option", { value: "oshash" }, "OSHash only"))), settings.matchType === "phash" && /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Maximum pHash distance"), /* @__PURE__ */ React.createElement("input", { type: "number", min: "0", max: "64", value: settings.phashDistance, onChange: (event) => updateSettings({ phashDistance: Number(event.target.value) }) })), /* @__PURE__ */ React.createElement(FolderScopeControl, { settings, onChange: updateSettings, onPick: () => setFolderOpen(true) }), /* @__PURE__ */ React.createElement("button", { className: "dm-primary", disabled: busy, onClick: search }, busy ? /* @__PURE__ */ React.createElement(Loader2, { className: "dm-spin", size: 17 }) : /* @__PURE__ */ React.createElement(Search, { size: 17 }), busy ? "Working" : "Find duplicates")), error && /* @__PURE__ */ React.createElement("div", { className: "dm-alert dm-error" }, /* @__PURE__ */ React.createElement(AlertTriangle, { size: 17 }), error), notice && /* @__PURE__ */ React.createElement("div", { className: "dm-alert" }, /* @__PURE__ */ React.createElement(Check, { size: 17 }), notice), progress && /* @__PURE__ */ React.createElement("div", { className: "dm-alert" }, /* @__PURE__ */ React.createElement(Loader2, { className: "dm-spin", size: 17 }), "Cleaning photo group ", progress.current, " of ", progress.total, " (", progress.completed, " complete, ", progress.failed, " failed)"), result && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { className: "dm-result-toolbar" }, /* @__PURE__ */ React.createElement("div", { className: "dm-search" }, /* @__PURE__ */ React.createElement(Search, { size: 16 }), /* @__PURE__ */ React.createElement("input", { value: query, onChange: (event) => {
    setQuery(event.target.value);
    setPage(1);
  }, placeholder: "Filter photo title or path" })), /* @__PURE__ */ React.createElement(PageSizeControl, { value: settings.pageSize, onChange: (pageSize) => updateSettings({ pageSize }) })), /* @__PURE__ */ React.createElement("div", { className: "dm-summary" }, /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("strong", null, groups.length), " groups"), /* @__PURE__ */ React.createElement("span", null, "Page ", Math.min(page, pages), " of ", pages), /* @__PURE__ */ React.createElement("button", { className: "dm-secondary", disabled: busy || groups.length === 0, onClick: selectRecommended }, "Select all recommended"), /* @__PURE__ */ React.createElement("button", { className: "dm-secondary", disabled: busy || selectedKeys.size === 0, onClick: () => setSelectedKeys(/* @__PURE__ */ new Set()) }, "Clear selection")), groups.length === 0 && /* @__PURE__ */ React.createElement("div", { className: "dm-empty" }, /* @__PURE__ */ React.createElement(Check, { size: 44 }), /* @__PURE__ */ React.createElement("h2", null, "No duplicate photo groups"), /* @__PURE__ */ React.createElement("p", null, "Change the filters or run a different match.")), /* @__PURE__ */ React.createElement("div", { className: "dm-groups" }, visible.map((group) => {
    const key = photoGroupKey(group);
    const keeperFileId = keepers[key] || group.recommendedKeeperFileId;
    const plan = photoCleanupPlan(group, keeperFileId);
    const dropCount = plan?.fileIds.length || 0;
    return /* @__PURE__ */ React.createElement("section", { className: "dm-group", key }, /* @__PURE__ */ React.createElement("header", null, /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("label", { className: "dm-checkbox-row" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: selectedKeys.has(key), disabled: busy || !plan, onChange: (event) => {
      const checked = event.target.checked;
      setSelectedKeys((current) => {
        const next = new Set(current);
        if (checked) next.add(key);
        else next.delete(key);
        return next;
      });
    } }), /* @__PURE__ */ React.createElement("strong", null, "Select this group")), /* @__PURE__ */ React.createElement("span", null, group.images.length, " matching photo files \xB7 Recommended keeper: highest resolution, then smallest file")), /* @__PURE__ */ React.createElement("button", { className: "dm-secondary", disabled: busy || !plan, onClick: () => cleanGroups([group]) }, "Clean this group (", dropCount, " file", dropCount === 1 ? "" : "s", ")")), /* @__PURE__ */ React.createElement("div", { className: "dm-video-grid" }, group.images.map((image) => /* @__PURE__ */ React.createElement("article", { className: `dm-video-card ${keeperFileId === image.file.id ? "dm-selected" : ""}`, key: image.file.id }, /* @__PURE__ */ React.createElement("div", { className: "dm-media" }, /* @__PURE__ */ React.createElement("button", { className: `dm-check ${keeperFileId === image.file.id ? "dm-check-on" : ""}`, "aria-label": `Keep photo file ${image.file.id}`, disabled: busy, onClick: () => {
      setKeepers((current) => ({ ...current, [key]: image.file.id }));
      setSelectedKeys((current) => new Set(current).add(key));
    } }, keeperFileId === image.file.id && /* @__PURE__ */ React.createElement(Check, { size: 14 })), keeperFileId === image.file.id && /* @__PURE__ */ React.createElement("span", { className: "dm-keeper" }, "Keeper"), /* @__PURE__ */ React.createElement("img", { src: `/api/stream/image/${image.id}/thumbnail?max=600`, alt: image.title || `Photo ${image.id}`, loading: "lazy" })), /* @__PURE__ */ React.createElement("div", { className: "dm-video-info" }, /* @__PURE__ */ React.createElement("a", { className: "dm-video-title", href: `/image/${image.id}` }, image.title || image.file.path.split(/[\\/]/).pop() || `Photo #${image.id}`), /* @__PURE__ */ React.createElement("div", { className: "dm-facts" }, /* @__PURE__ */ React.createElement("span", null, image.file.width, "\xD7", image.file.height), /* @__PURE__ */ React.createElement("span", null, formatBytes(image.file.size)), /* @__PURE__ */ React.createElement("span", null, image.fileCount, " file", image.fileCount === 1 ? "" : "s"), image.file.inArchive && /* @__PURE__ */ React.createElement("span", null, "Archive file")), /* @__PURE__ */ React.createElement("p", { className: "dm-file-path", title: image.file.path }, displayPath(image.file.path)))))));
  })), groups.length > 0 && /* @__PURE__ */ React.createElement(Pagination, { page: Math.min(page, pages), totalPages: pages, onChange: setPage })), selectedPlans.length > 0 && /* @__PURE__ */ React.createElement("div", { className: "dm-delete-bar" }, /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("strong", null, selectedPlans.length, " photo group", selectedPlans.length === 1 ? "" : "s", " selected"), /* @__PURE__ */ React.createElement("span", null, selectedPhotos, " duplicate photos, ", selectedFiles, " matched files")), /* @__PURE__ */ React.createElement("button", { className: "dm-danger", disabled: busy, onClick: () => cleanGroups(selectedGroups) }, /* @__PURE__ */ React.createElement(Trash2, { size: 17 }), "Clean selected groups")), confirmation && /* @__PURE__ */ React.createElement(PhotoDeleteDialog, { summary: confirmation.summary, onCancel: () => setConfirmation(null), onConfirm: confirmDelete }), folderOpen && /* @__PURE__ */ React.createElement(FolderDialog, { mode: settings.folderMode, selected: settings.includedPaths, onCancel: () => setFolderOpen(false), onApply: (includedPaths) => {
    updateSettings({ includedPaths });
    setFolderOpen(false);
  } }));
}
function DuplicateImagesPage() {
  const [result, setResult] = useState(null);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [keepers, setKeepers] = useState({});
  const [confirmation, setConfirmation] = useState(null);
  const [notice, setNotice] = useState("");
  async function load(next = page) {
    setBusy(true);
    setError("");
    try {
      const value = await findDuplicateImages({ page: next, pageSize: 25 });
      setResult(value);
      setPage(next);
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    load(1);
  }, []);
  function clean(group) {
    const keeperId = keepers[group.hash] || group.keeperFileId;
    const keeper = group.files.find((file) => file.id === keeperId) || group.files[0];
    const drop = group.files.filter((file) => file.id !== keeper.id && !file.inArchive);
    const sources = [...new Set(group.imageIds.filter((id) => Number.isInteger(id) && id > 0 && id !== keeper.imageId))];
    if (!drop.length && !sources.length) return;
    setConfirmation({
      targetImageId: keeper.imageId,
      sourceImageIds: sources,
      fileIds: drop.map((file) => file.id),
      summary: { groups: 1, photos: sources.length, files: drop.length, fileOnlyGroups: sources.length ? 0 : 1 }
    });
  }
  async function confirmDelete(options) {
    const plan = confirmation;
    setConfirmation(null);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const cleanup = await runImageBatchDeletionJob({ groups: [{
        targetImageId: plan.targetImageId,
        sourceImageIds: plan.sourceImageIds,
        fileIds: plan.fileIds,
        ...options
      }] });
      if (cleanup.status !== "complete") throw new Error(cleanup.failed?.[0]?.message || cleanup.error || "Duplicate image cleanup job failed.");
      setNotice(options.deleteFiles ? "Matched photo files were cleaned." : "Photo records were merged. Matched files remain attached to the keeper.");
      await load(page);
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }
  const pages = Math.max(1, Math.ceil((result?.total || 0) / 25));
  return /* @__PURE__ */ React.createElement("div", { className: "dm-page" }, /* @__PURE__ */ React.createElement("header", { className: "dm-header" }, /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { className: "dm-title" }, /* @__PURE__ */ React.createElement(Copy, { size: 23 }), /* @__PURE__ */ React.createElement("h1", null, "Duplicate Images")), /* @__PURE__ */ React.createElement("p", null, "Review exact pHash groups and choose whether to delete matched files. Archive entries are protected.")), /* @__PURE__ */ React.createElement("button", { className: "dm-primary", disabled: busy, onClick: () => load(page) }, busy ? "Working\u2026" : "Refresh")), error && /* @__PURE__ */ React.createElement("div", { className: "dm-alert dm-error" }, /* @__PURE__ */ React.createElement(AlertTriangle, { size: 17 }), error), notice && /* @__PURE__ */ React.createElement("div", { className: "dm-alert" }, /* @__PURE__ */ React.createElement(Check, { size: 17 }), notice), /* @__PURE__ */ React.createElement("div", { className: "dm-summary" }, /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("strong", null, result?.total || 0), " groups"), /* @__PURE__ */ React.createElement("span", null, "Page ", page, " of ", pages)), /* @__PURE__ */ React.createElement("div", { className: "dm-groups" }, (result?.groups || []).map((group) => /* @__PURE__ */ React.createElement("section", { className: "dm-group", key: group.hash }, /* @__PURE__ */ React.createElement("header", null, /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("strong", null, group.files.length, " copies"), /* @__PURE__ */ React.createElement("span", null, formatBytes(group.freeableBytes), " recoverable")), /* @__PURE__ */ React.createElement("button", { className: "dm-danger", disabled: busy, onClick: () => clean(group) }, "Clean reviewed group")), /* @__PURE__ */ React.createElement("div", { className: "dm-video-grid" }, group.files.map((file) => /* @__PURE__ */ React.createElement("article", { className: `dm-video-card ${(keepers[group.hash] || group.keeperFileId) === file.id ? "dm-selected" : ""}`, key: file.id }, /* @__PURE__ */ React.createElement("div", { className: "dm-media" }, /* @__PURE__ */ React.createElement("button", { className: "dm-check", disabled: file.inArchive, onClick: () => setKeepers((value) => ({ ...value, [group.hash]: file.id })) }, /* @__PURE__ */ React.createElement(Check, { size: 14 })), /* @__PURE__ */ React.createElement("img", { src: `/api/stream/image/${file.imageId}/thumbnail?max=400`, alt: "", loading: "lazy" })), /* @__PURE__ */ React.createElement("div", { className: "dm-video-info" }, /* @__PURE__ */ React.createElement("strong", null, file.width, "\xD7", file.height), /* @__PURE__ */ React.createElement("div", { className: "dm-facts" }, /* @__PURE__ */ React.createElement("span", null, formatBytes(file.size)), file.inArchive && /* @__PURE__ */ React.createElement("span", null, "archive\u2014protected")), /* @__PURE__ */ React.createElement("p", { className: "dm-file-path", title: file.path }, displayPath(file.path))))))))), /* @__PURE__ */ React.createElement("nav", { className: "dm-pagination" }, /* @__PURE__ */ React.createElement("button", { disabled: page <= 1 || busy, onClick: () => load(page - 1) }, /* @__PURE__ */ React.createElement(ArrowLeft, { size: 17 })), /* @__PURE__ */ React.createElement("span", null, "Page ", page, " of ", pages), /* @__PURE__ */ React.createElement("button", { disabled: page >= pages || busy, onClick: () => load(page + 1) }, /* @__PURE__ */ React.createElement(ArrowRight, { size: 17 }))), confirmation && /* @__PURE__ */ React.createElement(PhotoDeleteDialog, { summary: confirmation.summary, onCancel: () => setConfirmation(null), onConfirm: confirmDelete }));
}
function DuplicateManagerSettingsPanel() {
  const [settings, setSettings] = useState(normalizeSettings(DEFAULT_SETTINGS));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [folderOpen, setFolderOpen] = useState(false);
  useEffect(() => {
    loadSettings().then((value) => setSettings(normalizeSettings(value))).catch((reason) => setMessage(reason.message)).finally(() => setLoading(false));
  }, []);
  function update(patch) {
    if (patch.matchType === "duration" && settings.matchType !== "duration" && !confirmDurationMatch()) return;
    setSettings((current) => normalizeSettings({ ...current, ...patch }));
  }
  function moveRule(index, delta) {
    const rules = [...settings.keeperRules];
    const target = index + delta;
    if (target < 0 || target >= rules.length) return;
    [rules[index], rules[target]] = [rules[target], rules[index]];
    update({ keeperRules: rules });
  }
  function removeRule(index) {
    update({ keeperRules: settings.keeperRules.filter((_, itemIndex) => itemIndex !== index) });
  }
  async function save() {
    setSaving(true);
    setMessage("");
    try {
      setSettings(normalizeSettings(await saveSettings(settings)));
      setMessage("Settings saved.");
    } catch (reason) {
      setMessage(reason.message);
    } finally {
      setSaving(false);
    }
  }
  async function buildIndex() {
    setSaving(true);
    setMessage("");
    try {
      setSettings(normalizeSettings(await saveSettings(settings)));
      await request("/api/ext/duplicate-manager/cover-index", { method: "POST" });
    } catch (error) {
      setMessage(error.message);
    } finally {
      setSaving(false);
    }
  }
  if (loading) return /* @__PURE__ */ React.createElement("div", { className: "dm-settings-loading" }, /* @__PURE__ */ React.createElement(Loader2, { className: "dm-spin" }), "Loading Duplicate Manager settings");
  const availableRules = Object.keys(RULE_LABELS).filter((rule) => !settings.keeperRules.includes(rule));
  return /* @__PURE__ */ React.createElement("div", { className: "dm-settings" }, /* @__PURE__ */ React.createElement("div", { className: "dm-settings-heading" }, /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("h3", null, /* @__PURE__ */ React.createElement(Settings2, { size: 19 }), "Duplicate Manager"), /* @__PURE__ */ React.createElement("p", null, "Defaults used when the improved Duplicate Finder opens.")), /* @__PURE__ */ React.createElement("button", { className: "dm-primary", disabled: saving, onClick: save }, saving ? /* @__PURE__ */ React.createElement(Loader2, { className: "dm-spin", size: 16 }) : /* @__PURE__ */ React.createElement(Save, { size: 16 }), "Save")), /* @__PURE__ */ React.createElement("div", { className: "dm-settings-grid" }, /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Default match type"), /* @__PURE__ */ React.createElement("select", { value: settings.matchType, onChange: (event) => update({ matchType: event.target.value }) }, /* @__PURE__ */ React.createElement("option", { value: "fingerprint" }, "Exact fingerprint"), /* @__PURE__ */ React.createElement("option", { value: "phash" }, "Visual pHash"), settings.mediaType === "videos" && /* @__PURE__ */ React.createElement("option", { value: "duration" }, "Exact duration"), /* @__PURE__ */ React.createElement("option", { value: "title" }, settings.mediaType === "photos" ? "Same title (or filename if untitled)" : "Same title"), settings.mediaType === "photos" && /* @__PURE__ */ React.createElement("option", { value: "filename" }, "Same filename"), settings.mediaType === "videos" && /* @__PURE__ */ React.createElement("option", { value: "cover" }, "Same cover"), settings.mediaType === "videos" && /* @__PURE__ */ React.createElement("option", { value: "remoteid" }, "Same remote ID"))), /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Find duplicates in"), /* @__PURE__ */ React.createElement("select", { value: settings.mediaType, onChange: (event) => update({ mediaType: event.target.value }) }, /* @__PURE__ */ React.createElement("option", { value: "videos" }, "Videos"), /* @__PURE__ */ React.createElement("option", { value: "photos" }, "Photos"))), settings.matchType === "fingerprint" && /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Exact algorithm"), /* @__PURE__ */ React.createElement("select", { value: settings.fingerprintAlgorithm, onChange: (event) => update({ fingerprintAlgorithm: event.target.value }) }, /* @__PURE__ */ React.createElement("option", { value: "any" }, "MD5 or OSHash"), /* @__PURE__ */ React.createElement("option", { value: "md5" }, "MD5"), /* @__PURE__ */ React.createElement("option", { value: "oshash" }, "OSHash"))), settings.matchType === "phash" && /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Maximum pHash distance"), /* @__PURE__ */ React.createElement("input", { type: "number", min: "0", max: "64", value: settings.phashDistance, onChange: (event) => update({ phashDistance: Number(event.target.value) }) })), settings.mediaType === "videos" && settings.matchType === "phash" && /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Duration delta"), /* @__PURE__ */ React.createElement("input", { type: "number", min: "0", value: settings.maxDurationDelta, onChange: (event) => update({ maxDurationDelta: Number(event.target.value) }) })), settings.mediaType === "videos" && settings.matchType === "duration" && /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Duration delta (sec)"), /* @__PURE__ */ React.createElement("input", { type: "number", min: "0", step: "any", value: settings.exactDurationDelta, onChange: (event) => update({ exactDurationDelta: Number(event.target.value) }) })), settings.matchType === "cover" && /* @__PURE__ */ React.createElement(CoverControls, { settings, update }), settings.mediaType === "videos" && settings.matchType === "title" && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Minimum title length"), /* @__PURE__ */ React.createElement("input", { type: "number", min: "0", max: "4096", step: "1", value: settings.minimumTitleLength, onChange: (event) => update({ minimumTitleLength: Number(event.target.value) }) })), /* @__PURE__ */ React.createElement("label", { className: "dm-checkbox-row" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: settings.hideDifferentCovers, onChange: (event) => update({ hideDifferentCovers: event.target.checked }) }), /* @__PURE__ */ React.createElement("span", null, "Hide results with different covers", /* @__PURE__ */ React.createElement("small", null, "Require identical saved cover contents. Missing covers are excluded."))), /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("span", null, "Maximum duration delta (sec)"), /* @__PURE__ */ React.createElement("input", { type: "number", min: "0", max: "86400", step: "any", value: settings.titleDurationDelta, onChange: (event) => update({ titleDurationDelta: Number(event.target.value) }) }))), settings.mediaType === "videos" && /* @__PURE__ */ React.createElement(DurationInput, { label: "Minimum length", value: settings.minimumDuration, onChange: (minimumDuration) => update({ minimumDuration }) }), /* @__PURE__ */ React.createElement(PageSizeControl, { settingsLabel: true, value: settings.pageSize, onChange: (pageSize) => update({ pageSize }) })), settings.mediaType === "videos" && settings.matchType === "duration" && /* @__PURE__ */ React.createElement("label", { className: "dm-checkbox-row" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: settings.compareSameFolder, onChange: (event) => update({ compareSameFolder: event.target.checked }) }), /* @__PURE__ */ React.createElement("span", null, "Compare files only at same level", /* @__PURE__ */ React.createElement("small", null, "Match files in the same immediate parent folder."))), settings.mediaType === "photos" && /* @__PURE__ */ React.createElement("section", null, /* @__PURE__ */ React.createElement("h4", null, "Photo keeper"), /* @__PURE__ */ React.createElement("p", null, "The recommended keeper has the highest resolution. At equal resolution, the smaller file wins. Missing metadata is copied during cleanup.")), settings.mediaType === "videos" && /* @__PURE__ */ React.createElement("section", null, /* @__PURE__ */ React.createElement("h4", null, "Ranking mode"), /* @__PURE__ */ React.createElement("p", null, "Balanced explains codec-aware quality decisions; custom uses your ordered rules."), /* @__PURE__ */ React.createElement("select", { value: settings.rankingMode, onChange: (event) => update({ rankingMode: event.target.value }) }, /* @__PURE__ */ React.createElement("option", { value: "balanced" }, "Balanced quality (recommended)"), /* @__PURE__ */ React.createElement("option", { value: "custom" }, "Custom rule order"))), settings.mediaType === "videos" && /* @__PURE__ */ React.createElement("section", null, /* @__PURE__ */ React.createElement("h4", null, "Preferred codecs"), /* @__PURE__ */ React.createElement("p", null, "Used by custom ranking, best to worst."), /* @__PURE__ */ React.createElement("input", { value: settings.preferredCodecs.join(", "), onChange: (event) => update({ preferredCodecs: event.target.value.split(",").map((value) => value.trim()).filter(Boolean) }) })), /* @__PURE__ */ React.createElement("section", null, /* @__PURE__ */ React.createElement("h4", null, "Cover index"), /* @__PURE__ */ React.createElement("p", null, "Index saved covers and fallback screenshots across the library. Cove Jobs shows progress and lets you cancel. Run again to resume."), /* @__PURE__ */ React.createElement("label", { className: "dm-checkbox-row" }, /* @__PURE__ */ React.createElement(
    "input",
    {
      type: "checkbox",
      checked: settings.autoUpdateCoverIndex,
      onChange: (event) => update({ autoUpdateCoverIndex: event.target.checked })
    }
  ), /* @__PURE__ */ React.createElement("span", null, "Automatically update after scans, identification and scraping jobs")), /* @__PURE__ */ React.createElement("label", { className: "dm-checkbox-row" }, /* @__PURE__ */ React.createElement(
    "input",
    {
      type: "checkbox",
      checked: settings.buildCoverPhashIndex,
      onChange: (event) => update({ buildCoverPhashIndex: event.target.checked })
    }
  ), /* @__PURE__ */ React.createElement("span", null, "Build cover pHash index", /* @__PURE__ */ React.createElement("small", null, "Enables visual matching. Exact fingerprints are always indexed."))), /* @__PURE__ */ React.createElement("button", { className: "dm-primary", disabled: saving, onClick: buildIndex }, "Save and build cover index")), /* @__PURE__ */ React.createElement("section", null, /* @__PURE__ */ React.createElement("h4", null, "Default folder scope"), /* @__PURE__ */ React.createElement("p", null, "Search all folders, only selected folders, or everything except selected folders."), /* @__PURE__ */ React.createElement(FolderScopeControl, { settings, onChange: update, onPick: () => setFolderOpen(true), settingsView: true })), settings.mediaType === "videos" && /* @__PURE__ */ React.createElement("section", null, /* @__PURE__ */ React.createElement("h4", null, "Metadata transfer"), /* @__PURE__ */ React.createElement("p", null, "Defaults used when confirming bulk deletion."), /* @__PURE__ */ React.createElement("label", { className: "dm-checkbox-row" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: settings.copyMissingMetadata, onChange: (event) => update({ copyMissingMetadata: event.target.checked }) }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("strong", null, "Copy missing metadata from deleted files"), /* @__PURE__ */ React.createElement("small", null, "Merge missing editable metadata, relationships, ratings, markers, and cover artwork into the keeper. Segments copy when video lengths differ by at most one second."))), /* @__PURE__ */ React.createElement("label", { className: "dm-checkbox-row" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: settings.overwriteConflictingMetadata, disabled: !settings.copyMissingMetadata, onChange: (event) => update({ overwriteConflictingMetadata: event.target.checked }) }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("strong", null, "Overwrite conflicting metadata"), /* @__PURE__ */ React.createElement("small", null, "Prefer metadata from deleted files when both videos have a value.")))), settings.mediaType === "videos" && settings.rankingMode === "custom" && /* @__PURE__ */ React.createElement("section", null, /* @__PURE__ */ React.createElement("h4", null, "Keeper priority"), /* @__PURE__ */ React.createElement("p", null, "Rules are evaluated top to bottom."), /* @__PURE__ */ React.createElement("div", { className: "dm-rule-list" }, settings.keeperRules.map((rule, index) => /* @__PURE__ */ React.createElement("div", { key: rule }, /* @__PURE__ */ React.createElement("span", null, index + 1, ". ", RULE_LABELS[rule]), /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("button", { className: "dm-icon-button", disabled: index === 0, onClick: () => moveRule(index, -1) }, /* @__PURE__ */ React.createElement(ArrowUp, { size: 15 })), /* @__PURE__ */ React.createElement("button", { className: "dm-icon-button", disabled: index === settings.keeperRules.length - 1, onClick: () => moveRule(index, 1) }, /* @__PURE__ */ React.createElement(ArrowDown, { size: 15 })), /* @__PURE__ */ React.createElement("button", { className: "dm-icon-button", onClick: () => removeRule(index) }, /* @__PURE__ */ React.createElement(X, { size: 15 })))))), availableRules.length > 0 && /* @__PURE__ */ React.createElement("select", { value: "", onChange: (event) => event.target.value && update({ keeperRules: [...settings.keeperRules, event.target.value] }) }, /* @__PURE__ */ React.createElement("option", { value: "" }, "Add tie-break rule..."), availableRules.map((rule) => /* @__PURE__ */ React.createElement("option", { key: rule, value: rule }, RULE_LABELS[rule])))), message && /* @__PURE__ */ React.createElement("div", { className: `dm-alert ${message === "Settings saved." ? "dm-success" : "dm-error"}` }, message), folderOpen && /* @__PURE__ */ React.createElement(FolderDialog, { mode: settings.folderMode, selected: settings.includedPaths, onCancel: () => setFolderOpen(false), onApply: (includedPaths) => {
    update({ includedPaths });
    setFolderOpen(false);
  } }));
}
var index_default = { components: { DuplicateManagerPage, DuplicateImagesPage, DuplicateManagerSettingsPanel } };
function DeletionProgress({ progress }) {
  const value = deletionProgress(progress);
  if (!value) return /* @__PURE__ */ React.createElement(React.Fragment, null, "Preparing deletion. This might take a while.");
  return /* @__PURE__ */ React.createElement(React.Fragment, null, "Deleting video ", /* @__PURE__ */ React.createElement("span", { className: "dm-progress-number", style: { "--dm-progress-digits": value.digits } }, value.current), " of ", value.total, ". This might take a while.");
}
function deletionResultNotice(result) {
  if (!result) return "";
  const parts = [];
  if (result.warnings?.length) parts.push(`${result.warnings.length} metadata warning${result.warnings.length === 1 ? "" : "s"}`);
  if (result.failed?.length) parts.push(`${result.failed.length} video${result.failed.length === 1 ? " was" : "s were"} kept after an error`);
  if (result.status === "auth_required") parts.push(`video ${result.interrupted?.sourceId} was interrupted and ${result.notAttemptedIds.length} video${result.notAttemptedIds.length === 1 ? " was" : "s were"} not attempted`);
  return parts.length ? `${parts.join("; ")}.` : "";
}
function groupKey(group) {
  return (group || []).map((video) => Number(video.id)).sort((a, b) => a - b).join("-");
}
export {
  DuplicateImagesPage,
  DuplicateManagerPage,
  DuplicateManagerSettingsPanel,
  index_default as default
};
