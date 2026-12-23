import { buildMergedVideoUpdate, metadataCount, segmentSignature } from "./core.js";

const SETTINGS_URL = "/api/ext/duplicate-manager/settings";
const ACCESS_TOKEN_KEY = "cove_access_token";
const REFRESH_TOKEN_KEY = "cove_refresh_token";
const SHARE_TOKEN_KEY = "cove_share_token";
const SHARE_PASSWORD_KEY = "cove_share_password";
const REFRESH_BEFORE_EXPIRY_MS = 60_000;
let refreshInFlight = null;

export class AuthenticationRequiredError extends Error {
  constructor(message = "Authentication is required.") {
    super(message);
    this.name = "AuthenticationRequiredError";
    this.code = "AUTHENTICATION_REQUIRED";
  }
}

export class ApiRequestError extends Error {
  constructor(status, message, body = null) {
    super(message || `API request failed with status ${status}.`);
    this.name = "ApiRequestError";
    this.status = status;
    this.body = body;
  }
}

export function isAuthenticationRequired(reason) {
  return reason instanceof AuthenticationRequiredError || reason?.code === "AUTHENTICATION_REQUIRED";
}

export async function request(path, options = {}) {
  const response = await authenticatedFetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  const text = await response.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!response.ok) throw new ApiRequestError(response.status, body?.message || body?.detail || body || response.statusText, body);
  return body;
}

export async function authenticatedFetch(path, options = {}) {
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
        body: JSON.stringify({ refreshToken }),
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
    sharePassword: readStoredToken("sessionStorage", SHARE_PASSWORD_KEY),
  };
}

function readStoredToken(storageName, key) {
  try { return globalThis[storageName]?.getItem(key) || null; } catch { return null; }
}

function writeStoredToken(key, value) {
  try {
    if (value) globalThis.localStorage?.setItem(key, value);
    else globalThis.localStorage?.removeItem(key);
  } catch { /* Storage can be unavailable in restricted browser contexts. */ }
}

function tokenExpiresSoon(token, now = Date.now()) {
  try {
    const payload = token.split(".")[1];
    if (!payload) return false;
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(payload.length / 4) * 4, "=");
    const decoded = JSON.parse(globalThis.atob(normalized));
    return Number(decoded.exp || 0) * 1000 <= now + REFRESH_BEFORE_EXPIRY_MS;
  } catch { return false; }
}

function failAuthentication(message) {
  try { globalThis.window?.dispatchEvent(new CustomEvent("cove-auth-required")); } catch { /* Non-browser tests do not expose DOM events. */ }
  throw new AuthenticationRequiredError(message);
}

export function loadSettings() {
  return request(SETTINGS_URL);
}

export function saveSettings(settings) {
  return request(SETTINGS_URL, { method: "PUT", body: JSON.stringify(settings) });
}

export function mergeVideoEngagement(targetId, sourceIds) {
  return request("/api/ext/duplicate-manager/videos/engagement-merge", {
    method: "POST", body: JSON.stringify({ targetId, sourceIds }),
  });
}

// Review selections become durable core groups; core owns authorization, merging and deletion.
const cleanupOperations = new Map();

export async function startVideoDeletionJob(items, options = {}) {
  const prepared = await request("/api/ext/duplicate-manager/videos/cleanup-searches", {
    method: "POST", body: JSON.stringify({ items, ...options }),
  });
  if (!prepared?.searchId || !Array.isArray(prepared.groups)) throw new Error("Cove did not return a cleanup search.");
  const operation = { ...prepared, total: items.length, failed: [], coreJobId: null };
  cleanupOperations.set(prepared.searchId, operation);
  const batches = options.overwriteConflictingMetadata && options.copyMetadata
    ? prepared.groups.map(group => ({ groups: [group], metadata: group.metadata }))
    : [{ groups: prepared.groups }];
  for (const batch of batches) {
    try {
      const result = await request(`/api/videos/duplicate-searches/${prepared.searchId}/resolve`, {
        method: "POST", body: JSON.stringify({
          groupIds: batch.groups.map(group => group.id), action: options.copyMetadata ? "merge" : "remove",
          deleteFiles: options.deleteFiles === true, deleteGenerated: options.deleteGenerated === true,
          ...(options.copyMetadata && batch.metadata ? { metadata: batch.metadata } : {}),
        }),
      });
      if (result?.queuedGroupCount !== batch.groups.length) throw new Error("Cove did not queue every reviewed group for cleanup.");
      operation.coreJobId = result.jobId || operation.coreJobId;
      for (const group of batch.groups) group.queued = true;
    } catch (reason) {
      // A dropped response can still have queued work. Poll every submitted group to reconcile it.
      for (const group of batch.groups) { group.queued = true; group.queueError = reason.message; }
    }
  }
  return getVideoDeletionJob(prepared.searchId);
}

export async function getVideoDeletionJob(operationId) {
  const operation = cleanupOperations.get(operationId);
  if (!operation) throw new Error("The cleanup operation is no longer cached. Check Cove's Jobs and duplicate searches for its result.");
  const completedIds = [], failed = [...operation.failed];
  let pending = false;
  for (let offset = 0; offset < operation.groups.length; offset += 50) {
    const batch = operation.groups.slice(offset, offset + 50).filter(group => group.queued);
    if (!batch.length) continue;
    const result = await request(`/api/videos/duplicate-searches/${operationId}/groups?perPage=50&ids=${batch.map(group => group.id).join(",")}`);
    const lookup = new Map((result?.items || []).map(group => [group.id, group]));
    for (const group of batch) {
      const current = lookup.get(group.id);
      if (!current) {
        for (const sourceId of group.sourceIds) failed.push({ sourceId, stage: "deletion", message: "The cleanup group is no longer available." });
        continue;
      }
      const remaining = new Set((current.videos || []).map(video => video.id));
      for (const sourceId of group.sourceIds) {
        if (!remaining.has(sourceId)) completedIds.push(sourceId);
        else if (current.status === "failed" || current.status === "resolved" || current.status === "unresolved" || current.status === "ignored")
          failed.push({ sourceId, stage: "deletion", message: current.error || group.queueError || "Cove retained this video. Review it before retrying." });
        else pending = true;
      }
    }
  }
  return {
    operationId, coreJobId: operation.coreJobId, total: operation.total,
    processed: completedIds.length + failed.length, completedIds, failed, warnings: [],
    status: pending ? "running" : failed.length ? (completedIds.length ? "partial" : "failed") : "complete",
    stage: pending ? "deletion" : "complete",
  };
}

export function findDuplicateImages({ page = 1, pageSize = 25, minBytes = 0 } = {}) {
  return request(`/api/ext/duplicate-manager/images/duplicates?page=${page}&pageSize=${pageSize}&minBytes=${minBytes}`);
}

export function findPhotoDuplicates(options) {
  return request("/api/ext/duplicate-manager/images/find-duplicates", {
    method: "POST",
    body: JSON.stringify({
      matchType: options.matchType,
      fingerprintAlgorithm: options.fingerprintAlgorithm,
      phashDistance: options.phashDistance,
      includePaths: options.folderMode === "include" ? options.includedPaths : [],
      excludePaths: options.folderMode === "exclude" ? options.includedPaths : [],
    }),
  });
}

export function mergeImages(targetImageId, sourceImageIds) {
  return request("/api/ext/duplicate-manager/images/merge", {
    method: "POST", body: JSON.stringify({ targetImageId, sourceImageIds }),
  });
}

export function startImageDeletionJob(targetImageId, sourceImageIds, fileIds) {
  return request("/api/ext/duplicate-manager/images/deletion-jobs", {
    method: "POST",
    body: JSON.stringify({ targetImageId, sourceImageIds, fileIds }),
  });
}

export function startImageBatchDeletionJob(groups) {
  return request("/api/ext/duplicate-manager/images/batch-deletion-jobs", {
    method: "POST", body: JSON.stringify({ groups }),
  });
}

export function getImageDeletionJob(operationId) {
  return request(`/api/ext/duplicate-manager/images/deletion-jobs/${encodeURIComponent(operationId)}`);
}

export function pruneImageFiles(imageId, fileIds) {
  return request("/api/ext/duplicate-manager/images/prune", {
    method: "POST", body: JSON.stringify({ imageId, fileIds }),
  });
}

export function deleteImages(ids) {
  return request("/api/images/bulk", {
    method: "DELETE", body: JSON.stringify({ ids, deleteFiles: false, deleteGenerated: true }),
  });
}

export async function findDuplicates(options, {
  onProgress = () => {}, wait = (ms) => new Promise(resolve => setTimeout(resolve, ms)), pollInterval = 1000, resumeSearchId = null,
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
    excludePaths: options.folderMode === "exclude" ? options.includedPaths || [] : [],
  };
  const cacheKey = `duplicate-manager-search:${searchOwnerKey()}:${JSON.stringify(body)}`;
  let started = resumeSearchId ? { searchId: resumeSearchId, jobId: null } : null;
  if (!resumeSearchId) {
    try { started = JSON.parse(globalThis.sessionStorage?.getItem(cacheKey) || "null"); } catch { /* Storage may be disabled. */ }
  }
  if (!started?.searchId || !resumeSearchId && !started?.jobId) {
    started = await request("/api/ext/duplicate-manager/videos/duplicate-searches", { method: "POST", body: JSON.stringify(body) });
    if (!started?.searchId || !started?.jobId) throw new Error("Cove did not return search and job identifiers.");
    try { globalThis.sessionStorage?.setItem(cacheKey, JSON.stringify(started)); } catch { /* Optional resume cache. */ }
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
      groups.push(...result.items.map(group => group.videos || []).filter(group => group.length > 1));
      onProgress({ ...started, status: "loading", loadedGroups: (page - 1) * 50 + result.items.length, totalGroups: result.totalCount });
      if (page * 50 >= result.totalCount) break;
      if (!result.items.length) throw new Error("Cove returned an incomplete duplicate group page.");
    }
    try { globalThis.sessionStorage?.removeItem(cacheKey); } catch { /* Optional resume cache. */ }
    return groups;
  } catch (reason) {
    if (terminal || reason instanceof ApiRequestError && [404, 410].includes(reason.status)) {
      try { globalThis.sessionStorage?.removeItem(cacheKey); } catch { /* Optional resume cache. */ }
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
  } catch { return `${auth.shareToken ? "share" : "access"}:${token}`; }
}

export function cancelDuplicateSearch(jobId) {
  return request(`/api/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" });
}

export function deleteVideos(ids, { deleteFiles, deleteGenerated }) {
  return request("/api/videos/destroy", {
    method: "POST",
    body: JSON.stringify({ ids, deleteFiles, deleteGenerated }),
  });
}

export async function deleteVideo(id, options) {
  const result = await deleteVideos([id], options);
  if (Number(result?.deleted || 0) === 1) return true;
  try {
    await getVideo(id);
    throw new Error(`Cove did not delete video ${id}.`);
  } catch (reason) {
    if (reason instanceof ApiRequestError && reason.status === 404) return true;
    throw reason;
  }
}

export function getVideo(id) {
  return request(`/api/videos/${id}`);
}

export function updateVideo(id, update) {
  return request(`/api/videos/${id}`, { method: "PUT", body: JSON.stringify(update) });
}

export function listSegments(videoId) {
  return request(`/api/videos/${videoId}/segments`);
}

export function createSegment(videoId, segment) {
  const fields = ["startSec", "endSec", "tagId", "kind", "refId", "payload", "sourceKey", "sourceRunId", "confidence", "title", "colorHint"];
  const body = Object.fromEntries(fields.filter((field) => segment?.[field] !== undefined).map((field) => [field, segment[field]]));
  return request(`/api/videos/${videoId}/segments`, { method: "POST", body: JSON.stringify(body) });
}

export function getRatings(videoId) {
  return request(`/api/videos/${videoId}/ratings`);
}

export function setRating(videoId, aspect, value) {
  return request(`/api/videos/${videoId}/rating`, { method: "POST", body: JSON.stringify({ aspect, value }) });
}

export async function copyVideoMetadata(targetId, sourceIds, { overwriteConflicts = false } = {}) {
  const ids = [targetId, ...(sourceIds || [])];
  const videos = await Promise.all(ids.map(getVideo));
  const segments = await Promise.all(ids.map(listSegments));
  const ratings = await Promise.all(ids.map(getRatings));
  const target = videos[0];
  const sourceRecords = videos.slice(1).map((video, index) => ({
    video,
    segments: segments[index + 1],
    ratings: ratings[index + 1],
  })).sort((left, right) => metadataCount(right.video) - metadataCount(left.video));
  const sources = sourceRecords.map((record) => record.video);
  const coverSources = (!target.imagePath || overwriteConflicts)
    ? [...sources].sort((left, right) => Number(Boolean(right.imagePath)) - Number(Boolean(left.imagePath)) || metadataCount(right) - metadataCount(left))
    : [];
  const warnings = [];
  await updateVideo(targetId, buildMergedVideoUpdate(target, sources, { overwriteConflicts }));
  let coverCopied = coverSources.length === 0;
  for (const coverSource of coverSources) {
    try {
      if (await copyVideoCoverImage(targetId, coverSource)) {
        coverCopied = true;
        break;
      }
    } catch {
      // Cover transfer is best-effort. Editable metadata, ratings, markers, and deletion can continue.
    }
  }
  if (!coverCopied) warnings.push(`Cover artwork could not be copied to video ${targetId}.`);

  const targetRatings = ratings[0]?.ratings || {};
  const sourceRatings = sourceRecords.map((record) => record.ratings?.ratings || {}).reverse();
  const mergedRatings = overwriteConflicts
    ? Object.assign({}, targetRatings, ...sourceRatings)
    : Object.assign({}, ...sourceRatings, targetRatings);
  for (const [aspect, value] of Object.entries(mergedRatings)) {
    if (overwriteConflicts || targetRatings[aspect] === undefined) await setRating(targetId, aspect, value);
  }

  const existing = new Set((segments[0] || []).map(segmentSignature));
  for (const segment of sourceRecords.flatMap((record) => record.segments || [])) {
    const signature = segmentSignature(segment);
    if (existing.has(signature)) continue;
    await createSegment(targetId, segment);
    existing.add(signature);
  }
  return { warnings };
}

export async function copyVideoCoverImage(targetId, source) {
  // This endpoint returns the original explicit cover when present, otherwise Cove's generated
  // screenshot. Fetch without max= so an explicit source blob is preserved at full resolution.
  const sourceUrl = `/api/videos/${source?.id}/image`;
  const response = await authenticatedFetch(sourceUrl);
  if (response.status === 404) return false;
  if (!response.ok) throw new Error(`Could not read cover image from video ${source?.id}.`);
  const blob = await response.blob();
  const form = new FormData();
  form.append("file", blob, `video-${source?.id}-cover`);
  const upload = await authenticatedFetch(`/api/videos/${targetId}/image`, { method: "POST", body: form });
  if (!upload.ok) {
    const message = await upload.text().catch(() => "");
    throw new Error(message || `Could not copy cover image to video ${targetId}.`);
  }
  return true;
}

export function loadFolders(path) {
  return request(`/api/metadata/library-folders${path ? `?path=${encodeURIComponent(path)}` : ""}`);
}

export function loadTranscodeResolutions(videoId) {
  return request(`/api/stream/video/${videoId}/resolutions`);
}

function mediaUrl(path, params = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") query.set(key, String(value));
  }

  let shareToken = null;
  let sharePassword = null;
  let accessToken = null;
  try {
    shareToken = sessionStorage.getItem(SHARE_TOKEN_KEY);
    sharePassword = sessionStorage.getItem(SHARE_PASSWORD_KEY);
    accessToken = localStorage.getItem(ACCESS_TOKEN_KEY);
  } catch { /* Storage can be unavailable in restricted browser contexts. */ }

  if (shareToken) {
    query.set("share_token", shareToken);
    if (sharePassword) query.set("share_password", sharePassword);
  } else if (accessToken) {
    query.set("access_token", accessToken);
  }

  const suffix = query.toString();
  return `${path}${suffix ? `?${suffix}` : ""}`;
}

export const mediaUrls = {
  screenshot: (id, version) => mediaUrl(`/api/stream/video/${id}/screenshot`, { v: version }),
  preview: (id) => mediaUrl(`/api/stream/video/${id}/preview`),
  stream: (id) => mediaUrl(`/api/stream/video/${id}`),
  transcode: (id, start = 0, resolution) => mediaUrl(`/api/stream/video/${id}/transcode`, {
    resolution,
    start: Number(start) > 0 ? start : undefined,
  }),
};
