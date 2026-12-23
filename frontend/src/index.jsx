import React from "@cove/runtime/react";
import {
  AlertTriangle, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, ChevronDown,
  ChevronRight, Columns2, Copy, Folder, Loader2, Pause, Play, RefreshCw, RotateCcw,
  Save, Search, Settings2, Trash2, X,
} from "@cove/runtime/lucide-react";
import { request, cancelDuplicateSearch, findDuplicateImages, findDuplicates, findPhotoDuplicates, loadFolders, loadSettings, loadTranscodeResolutions, mediaUrls, saveSettings } from "./api.js";
import {
  DEFAULT_SETTINGS, RULE_LABELS, autoSelectForDeletion, chooseKeeper, comparisonPlayback,
  deletionProgress, duplicateSearchFromUrl, duplicateSearchToUrl, filterGroups, formatBytes,
  displayPath, ensureKeeperSafety, formatDuration, formatDurationInput, groupRisk, keeperReason, metadataCopyCount, metadataCount, normalizeSettings, parseDurationInput,
  parsePageSizeInput, phashComparison, photoCleanupPlan, photoGroupKey, prepareGroups, primaryFile, selectedSummary, transcodeResolutionCandidates, validateKeeperSafety,
} from "./core.js";
import { blankFilters, runRegex, describeClear, clearAndIdentify } from "./review.js";
import { clearSession, getSession } from "./session.js";
import { buildDeletionQueue, removeVideoIdsFromGroups, runDeletionJob, runImageBatchDeletionJob } from "./deletionJob.js";

const { useEffect, useMemo, useRef, useState } = React;

function MetadataDialog({ ids, onCancel, onConfirm }) {
  const [settings, setSettings] = useState(null);
  const [identify, setIdentify] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    request("/api/ext/clear-all-metadata/settings").then(value => {
      if (typeof value?.tags !== "boolean" || typeof value?.cover !== "boolean") throw new Error("Missing clear settings.");
      setSettings(value);
    }).catch(reason => setError("Check that Clear All Metadata is installed and enabled. " + reason.message));
  }, []);
  const fields = settings && describeClear(settings);
  return <Modal title="Clear metadata?" onClose={onCancel}>
    <p>Clear metadata for <strong>{ids.length.toLocaleString()} selected videos</strong> across all pages? Manual edits to these fields will also be lost.</p>
    {error ? <p role="alert">{error}</p> : !fields ? <p>Loading Clear All Metadata settings...</p> : <>
      <p className="dm-dialog-message"><strong>Clear</strong> &middot; {fields.clear.join(", ") || "Nothing selected"}</p>
      <p className="dm-dialog-message"><strong>Keep</strong> &middot; {["Video records", "Media files", "Ratings", "Watch history", ...fields.keep].join(", ")}</p>
      <label className="dm-checkbox-row"><input type="checkbox" checked={identify} onChange={event => setIdentify(event.target.checked)} />
        <span>Identify after clearing metadata<small>Use Cove Identify for these videos after clearing succeeds. Keep this tab open until Identify is queued.</small></span>
      </label>
    </>}
    {ids.length > 10000 && <p>Clear All Metadata accepts up to 10,000 videos at once. Narrow the selection.</p>}
    <div className="dm-dialog-actions"><button className="dm-secondary" onClick={onCancel}>Cancel</button>
      <button className="dm-danger" disabled={!fields?.clear.length || ids.length > 10000}
        onClick={() => onConfirm(ids, settings, identify)}>{identify ? "Clear and identify" : "Clear metadata"}</button></div>
  </Modal>;
}

function CoverIndexPanel() {
  const [coverage, setCoverage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const url = "/api/ext/duplicate-manager/cover-index";
  async function refresh() {
    setBusy(true);
    setError("");
    try { setCoverage(await request(url)); }
    catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  useEffect(() => { refresh(); }, []);
  async function queue() {
    setBusy(true);
    setError("");
    try { await request(url, { method: "POST" }); }
    catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  const number = value => value.toLocaleString();
  return <section className="dm-cover-index">
    <div><strong>Library cover index</strong>
      {coverage && <div>{number(coverage.indexed)} of {number(coverage.total)} videos indexed | {number(coverage.visual)} with pHash</div>}
      {coverage && <small>{number(coverage.saved)} saved covers | {number(coverage.screenshots)} screenshot sources | {number(coverage.total - coverage.saved - coverage.screenshots)} without a source</small>}
      <div><small>Build uses the whole library. Track progress in Cove Jobs.</small></div>
      {error && <div role="alert">{error}</div>}
    </div>
    <button disabled={busy} onClick={refresh} title="Refresh coverage" aria-label="Refresh coverage"><RefreshCw size={16} /></button>
    <button disabled={busy} onClick={queue}>Build cover index</button>
  </section>;
}

function CoverControls({ settings, update }) {
  return <>
    <label className="dm-checkbox-row dm-folder-match">
      <input type="checkbox" checked={settings.includeCoverPhash} disabled={!settings.buildCoverPhashIndex}
        onChange={event => update({ includeCoverPhash: event.target.checked })} />
      <span>Also display cover pHash matches<small>{settings.buildCoverPhashIndex
        ? "Include visually similar covers. Review before deleting."
        : "Enable Build cover pHash index in extension settings."}</small></span>
    </label>
    {settings.includeCoverPhash && <label><span>Maximum cover pHash distance</span>
      <input type="number" min="0" max="64" step="1" value={settings.coverPhashDistance}
        onChange={event => update({ coverPhashDistance: Number(event.target.value) })} />
    </label>}
  </>;
}

function confirmDurationMatch() {
  return window.confirm("Duration matching compares file lengths within the chosen delta. Unrelated videos can have similar lengths and will be grouped together. Review every match carefully before deleting anything. Continue?");
}

export function DuplicateManagerPage({ onNavigate }) {
  const session = getSession();
  const initialUrlSearch = useRef(duplicateSearchFromUrl(typeof window === "undefined" ? "" : window.location.search)).current;
  const initialSettings = useRef(normalizeSettings({ ...(session.searchSettings || DEFAULT_SETTINGS), ...initialUrlSearch.settings })).current;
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
      const next = normalizeSettings({ ...(session.searchSettings || value), ...initialUrlSearch.settings });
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
    return () => { cancelled = true; };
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
    return () => { active = false; clearInterval(timer); };
  }, []);

  useEffect(() => { session.query = query; session.page = page; session.selectedIds = new Set(selectedIds); }, [query, page, selectedIds]);

  const preparedGroups = useMemo(() => rawGroups ? prepareGroups(rawGroups, appliedSettings || settings) : [], [rawGroups, appliedSettings]);
  const groups = useMemo(() => preparedGroups.filter((group) => !dismissedGroupKeys.has(groupKey(group))), [preparedGroups, dismissedGroupKeys]);
  const coverMode = (appliedSettings || settings).matchType === "cover";
  const filtering = coverMode && !!(filters.path || filters.title);
  useEffect(() => {
    if (!filtering) return;
    let stop;
    const timer = setTimeout(() => {
      stop = runRegex(groups, filters, result => setRegexResult({ groups, filters, error: result.error, hits: new Set(result.ids) }));
    }, 250);
    return () => { clearTimeout(timer); stop?.(); };
  }, [groups, filters, filtering]);
  const currentRegex = regexResult?.groups === groups && regexResult.filters === filters ? regexResult : null;
  const hits = filtering ? currentRegex?.hits : null;
  const filteredGroups = useMemo(() => filterGroups(groups, query)
    .filter(group => !filtering || group.some(video => hits?.has(video.id))).sort((left, right) =>
    groupRisk(right, appliedSettings || settings).score - groupRisk(left, appliedSettings || settings).score),
  [groups, query, appliedSettings, settings, hits, filtering]);
  const matchingIds = useMemo(() => new Set(filteredGroups.flat().map(v => v.id).filter(id => !filtering || hits?.has(id))), [filteredGroups, filtering, hits]);
  function changeFilter(patch) {
    setFilters(current => ({ ...current, ...patch }));
    setPage(1);
    setSelectedIds(new Set());
  }
  const totalPages = Math.max(1, Math.ceil(filteredGroups.length / settings.pageSize));
  const visibleGroups = filteredGroups.slice((Math.min(page, totalPages) - 1) * settings.pageSize, Math.min(page, totalPages) * settings.pageSize);
  const summary = useMemo(() => selectedSummary(groups, selectedIds), [groups, selectedIds]);
  const unsafeGroups = useMemo(() => validateKeeperSafety(groups, selectedIds), [groups, selectedIds]);
  const deletionPending = deleteStatus === "pending" || clearing;

  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [page, totalPages]);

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
          searchSettings = normalizeSettings({ ...searchSettings,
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
            includedPaths: include.length ? include : exclude,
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
      setSelectedIds(new Set());
      setDismissedGroupKeys(new Set());
      setPage(Math.max(1, Math.trunc(Number(resultPage)) || 1));
      session.rawGroups = result;
      const snapshot = { ...searchSettings, includedPaths: [...searchSettings.includedPaths] };
      setAppliedSettings(snapshot);
      session.searchSettings = snapshot;
      session.selectedIds = new Set();
      session.dismissedGroupKeys = new Set();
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
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function selectRecommended(targetGroups = filteredGroups, skipHighRisk = false) {
    if (deletionPending) return;
    if (skipHighRisk && (appliedSettings || settings).matchType === "phash")
      targetGroups = targetGroups.filter((group) => groupRisk(group).score < 10);
    const targetIds = new Set(targetGroups.flat().map((video) => video.id));
    const ranking = appliedSettings || settings;
    const recommended = [...autoSelectForDeletion(targetGroups, ranking)].filter(id => !filtering || hits?.has(id));
    setSelectedIds((current) => ensureKeeperSafety(groups,
      new Set([...current].filter((id) => !targetIds.has(id)).concat([...recommended])), ranking));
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
      session.selectedIds = new Set();
      setRawGroups(remaining);
      setSelectedIds(new Set());
      if (warning) setError(warning);
      setClearNotice(warning ? "" : "Cleared metadata for " + ids.length + " videos. " + (identify ? "Identify queued in Cove Jobs. " : "") + "Rerun the search for updated matches.");
    } catch (reason) {
      setClearNotice("");
      setSelectedIds(new Set());
      setError(reason.message);
    } finally { session.metadataPending = false; setClearing(false); }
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
      sources: group.filter((video) => idSet.has(video.id)),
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
      },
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
    setSelectedIds(new Set());
    setQuery("");
    setFilters(blankFilters);
    setClearNotice("");
    setPage(1);
    setDeleteStatus("idle");
    setDeleteNotice("");
    setDeleteProgress(null);
    setDeleteResult(null);
    setDismissedGroupKeys(new Set());
  }

  if (settings.mediaType === "photos")
    return <PhotoFinder settings={settings} updateSettings={updateSettings} settingsReady={settingsReady} autoSearch={initialUrlSearch.hasSearchParams}
      query={query} setQuery={setQuery} page={page} setPage={setPage} />;

  return <div className="dm-page">
    <header className="dm-header">
      <div><div className="dm-title"><Copy size={23} /><h1>Duplicate Manager</h1></div><p>Compare, select, and remove duplicate videos in one operation.</p></div>
      {rawGroups && <button className="dm-icon-button" disabled={deletionPending} title="Clear cached results" onClick={resetSession}><RotateCcw size={18} /></button>}
    </header>

    <section className="dm-controls">
      <label><span>Match type</span><select value={settings.matchType} onChange={(event) => updateSettings({ matchType: event.target.value })}><option value="fingerprint">Exact fingerprint</option><option value="phash">Visual pHash</option><option value="duration">Exact duration</option><option value="title">Same title</option><option value="cover">Same cover</option><option value="remoteid">Same remote ID</option></select></label>
      <label><span>Find duplicates in</span><select value={settings.mediaType} onChange={(event) => updateSettings({ mediaType: event.target.value })}><option value="videos">Videos</option><option value="photos">Photos</option></select></label>
      {settings.matchType === "fingerprint" && <label><span>Algorithm</span><select value={settings.fingerprintAlgorithm} onChange={(event) => updateSettings({ fingerprintAlgorithm: event.target.value })}><option value="any">MD5 or OSHash</option><option value="md5">MD5 only</option><option value="oshash">OSHash only</option></select></label>}
      {settings.matchType === "phash" && <>
        <label><span>Maximum pHash distance</span><input type="number" min="0" max="64" value={settings.phashDistance} onChange={(event) => updateSettings({ phashDistance: Number(event.target.value) })} /></label>
        <label><span>Duration delta (sec)</span><input type="number" min="0" value={settings.maxDurationDelta} onChange={(event) => updateSettings({ maxDurationDelta: Number(event.target.value) })} /></label>
      </>}
      {settings.matchType === "duration" && <>
        <label><span>Duration delta (sec)</span><input type="number" min="0" step="any" value={settings.exactDurationDelta} onChange={(event) => updateSettings({ exactDurationDelta: Number(event.target.value) })} /></label>
        <label className="dm-checkbox-row dm-folder-match"><input type="checkbox" checked={settings.compareSameFolder} onChange={(event) => updateSettings({ compareSameFolder: event.target.checked })} /><span>Compare files only at same level<small>Match files in the same immediate parent folder.</small></span></label>
      </>}
      {settings.matchType === "cover" && <CoverControls settings={settings} update={updateSettings} />}
      {settings.mediaType === "videos" && settings.matchType === "title" && <>
        <label><span>Minimum title length</span><input type="number" min="0" max="4096" step="1" value={settings.minimumTitleLength} onChange={(event) => updateSettings({ minimumTitleLength: Number(event.target.value) })} /></label>
        <label className="dm-checkbox-row"><input type="checkbox" checked={settings.hideDifferentCovers} onChange={(event) => updateSettings({ hideDifferentCovers: event.target.checked })} /><span>Hide results with different covers<small>Require identical saved cover contents. Missing covers are excluded.</small></span></label>
        <label><span>Maximum duration delta (sec)</span><input type="number" min="0" max="86400" step="any" value={settings.titleDurationDelta} onChange={(event) => updateSettings({ titleDurationDelta: Number(event.target.value) })} /></label>
      </>}
      <DurationInput label="Minimum length" value={settings.minimumDuration} onChange={(minimumDuration) => updateSettings({ minimumDuration })} />
      <FolderScopeControl settings={settings} onChange={updateSettings} onPick={() => setFolderOpen(true)} />
      <button className="dm-primary" disabled={loading || deletionPending} onClick={() => runSearch()}>{loading ? <Loader2 className="dm-spin" size={17} /> : <Search size={17} />}{loading ? "Searching" : "Find duplicates"}</button>
    </section>

    {settings.matchType === "cover" && <CoverIndexPanel />}
    {loading && <div className="dm-alert"><Loader2 className="dm-spin" size={17} /><span>{searchProgress?.status === "loading" ? `Loading duplicate groups: ${searchProgress.loadedGroups} of ${searchProgress.totalGroups}` : `Background search ${searchProgress?.status || "starting"}. This may take a while.`}</span>{searchProgress?.jobId && searchProgress.status !== "loading" && <button onClick={() => cancelDuplicateSearch(searchProgress.jobId).catch(reason => setError(reason.message))}>Cancel search</button>}</div>}
    {error && <div className="dm-alert dm-error"><AlertTriangle size={17} /><span>{error}</span><button onClick={() => setError("")}><X size={15} /></button></div>}
    {deleteNotice && <div className="dm-alert dm-warning"><AlertTriangle size={17} /><span>{deleteNotice}</span><button onClick={() => setDeleteNotice("")}><X size={15} /></button></div>}
    {deleteStatus === "pending" && <div className="dm-alert"><Loader2 className="dm-spin" size={17} /><DeletionProgress progress={deleteProgress} /></div>}
    {deleteStatus === "complete" && <div className="dm-alert dm-success"><Check size={17} />Deletion finished. {deleteResult?.completedIds?.length || 0} videos deleted.</div>}
    {deleteStatus === "partial" && <div className="dm-alert dm-warning"><AlertTriangle size={17} />Deletion finished with errors. {deleteResult?.completedIds?.length || 0} deleted; {deleteResult?.failed?.length || 0} kept.</div>}
    {deleteStatus === "failed" && <div className="dm-alert dm-error"><AlertTriangle size={17} />The deletion job failed. {deleteResult?.error || "Review Cove's Jobs panel for details."}</div>}
    {deleteStatus === "cancelled" && <div className="dm-alert dm-warning"><AlertTriangle size={17} />The deletion job was cancelled. Completed deletions were kept.</div>}
    {deleteStatus === "auth_required" && <div className="dm-alert dm-error"><AlertTriangle size={17} />Authentication could not be refreshed. {deleteResult?.completedIds?.length || 0} deleted; {deleteResult?.failed?.length || 0} previously failed; {deleteResult?.interrupted ? 1 : 0} interrupted; {deleteResult?.notAttemptedIds?.length || 0} not attempted.</div>}

    {clearNotice && !clearing && <div className="dm-alert" role="status">{clearNotice}</div>}
    {rawGroups && coverMode && <section className="dm-regex">
      {["path", "title"].map(field => <div key={field}>
        <label>{field === "path" ? "Path" : "Title"}
          <select disabled={deletionPending} value={filters[field + "Mode"]} onChange={event => changeFilter({ [field + "Mode"]: event.target.value })}>
            <option value="match">Matches regex</option><option value="exclude">Doesn't match regex</option>
          </select>
        </label>
        <input aria-label={field + " regex"} disabled={deletionPending} value={filters[field]} spellCheck={false}
          placeholder={field === "path" ? "e.g. archive|imports" : "e.g. ^Scene [0-9]+"}
          onChange={event => changeFilter({ [field]: event.target.value })} />
      </div>)}
      <div><button className="dm-secondary" disabled={deletionPending || !filtering} onClick={() => changeFilter(blankFilters)}>Reset regex</button>
        <button className="dm-primary" disabled={deletionPending || !filtering || !matchingIds.size}
          onClick={() => setSelectedIds(new Set(matchingIds))}>Select matches{filtering ? " (" + matchingIds.size + ")" : ""}</button></div>
      <small>Case-insensitive. Both filters apply to the same video. Groups stay visible for comparison. Changing filters clears selection.</small>
      {filtering && !currentRegex && <small>Filtering...</small>}
      {filtering && currentRegex?.error && <small role="alert">{currentRegex.error}</small>}
    </section>}
    {rawGroups && <div className="dm-result-toolbar">
      <div className="dm-search"><Search size={16} /><input value={query} disabled={clearing} onChange={(event) => { if (coverMode) setSelectedIds(new Set()); setQuery(event.target.value); setPage(1); }} placeholder="Filter title, path, performer, studio, tag, or codec" /></div>
      <PageSizeControl value={settings.pageSize} onChange={(pageSize) => updateSettings({ pageSize })} />
      <button className="dm-secondary" disabled={deletionPending} onClick={() => selectRecommended(filteredGroups, true)}>Select safe recommendations</button>
      <button className="dm-secondary" disabled={deletionPending} onClick={() => clearSelected(filteredGroups)}>Clear selection</button>
    </div>}

    {rawGroups && <div className="dm-summary">
      <span><strong>{filteredGroups.length}</strong> groups</span><span><strong>{filteredGroups.reduce((sum, group) => sum + group.length, 0)}</strong> videos</span>
      <span className="dm-summary-selected"><strong>{summary.videos}</strong> selected, {formatBytes(summary.bytes)}</span>
    </div>}

    {rawGroups && (!filtering || (currentRegex && !currentRegex.error)) && filteredGroups.length === 0 && <div className="dm-empty"><Check size={44} /><h2>No duplicate groups</h2><p>Change the filters or run a different match.</p></div>}

    <div className="dm-groups">{visibleGroups.map((group, index) => <DuplicateGroup
      key={group.map((video) => video.id).join("-")}
      group={group}
      number={(page - 1) * settings.pageSize + index + 1}
      settings={settings}
      matchSettings={appliedSettings || settings}
      hits={hits}
      selectedIds={selectedIds}
      onToggle={toggleSelected}
      onSelectRecommended={() => selectRecommended([group], false)}
      onDismiss={() => dismissGroup(group)}
      onCompare={() => setCompareGroup(group)}
      onNavigate={onNavigate}
    />)}</div>

    {rawGroups && filteredGroups.length > 0 && <Pagination page={page} totalPages={totalPages} onChange={setPage} />}

    {summary.videos > 0 && <div className="dm-delete-bar">
      <div><strong>{summary.videos} videos selected</strong><span>{summary.files} files, {formatBytes(summary.bytes)}</span></div>
      {unsafeGroups.length > 0 && <span className="dm-safety"><AlertTriangle size={15} />Keep one video per group to enable deletion.</span>}
      {clearing && <span role="status">{clearNotice}</span>}
      <button className="dm-secondary" disabled={deletionPending || loading} onClick={() => setClearIds([...new Set(groups.flat().map(video => video.id).filter(id => selectedIds.has(id)))])}>Clear metadata</button>
      <button className="dm-danger" disabled={unsafeGroups.length > 0 || deletionPending || loading} onClick={() => setConfirmOpen(true)}><Trash2 size={17} />Delete selected</button>
    </div>}

    {compareGroup && <CompareDialog group={compareGroup} matchSettings={appliedSettings || settings} selectedIds={selectedIds} onToggle={toggleSelected} onClose={() => setCompareGroup(null)} />}
    {clearIds && <MetadataDialog ids={clearIds} onCancel={() => setClearIds(null)} onConfirm={confirmClear} />}
    {confirmOpen && <DeleteDialog summary={summary} defaults={settings} onCancel={() => setConfirmOpen(false)} onConfirm={confirmDelete} />}
    {folderOpen && <FolderDialog mode={settings.folderMode} selected={settings.includedPaths} onCancel={() => setFolderOpen(false)} onApply={(paths) => { updateSettings({ includedPaths: paths }); setFolderOpen(false); }} />}
  </div>;
}

function DuplicateGroup({ group, hits, number, settings, matchSettings, selectedIds, onToggle, onSelectRecommended, onDismiss, onCompare, onNavigate }) {
  const keeper = chooseKeeper(group, settings);
  const risk = groupRisk(group);
  const reason = keeperReason(group, settings);
  return <section className="dm-group">
    <header><div><strong>Group {number}</strong><span>{group.length} videos</span>{matchSettings.matchType === "duration" && <span>Duration delta: {matchSettings.exactDurationDelta} s{matchSettings.compareSameFolder ? " · same folder" : ""}</span>}{risk.score > 0 && <span title={risk.notes.join("; ")}>risk {risk.score}</span>}<span title={reason.text}>{reason.step}</span></div><div>
      <button className="dm-secondary" onClick={onCompare}><Columns2 size={15} />Compare</button>
      <button className="dm-secondary" onClick={onSelectRecommended}>Keep recommended</button>
      <button className="dm-icon-button" title="Remove this comparison" aria-label="Remove this comparison" onClick={onDismiss}><X size={16} /></button>
    </div></header>
    <div className="dm-video-grid">{group.map((video) => <VideoCard key={video.id} regexHit={hits?.has(video.id)} video={video} reference={keeper} phashThreshold={matchSettings.matchType === "phash" ? matchSettings.phashDistance : null} selected={selectedIds.has(video.id)} recommended={keeper?.id === video.id} onToggle={() => onToggle(video.id)} onOpen={() => onNavigate({ page: "video", id: video.id })} />)}</div>
  </section>;
}

function VideoCard({ video, regexHit, reference, phashThreshold, selected, recommended, onToggle, onOpen }) {
  const file = primaryFile(video);
  const copyCount = recommended ? 0 : metadataCopyCount(reference, video);
  const [previewing, setPreviewing] = useState(false);
  return <article className={`dm-video-card ${selected ? "dm-selected" : ""}`}>
    <div className="dm-media" onMouseEnter={() => setPreviewing(true)} onMouseLeave={() => setPreviewing(false)}>
      <button className={`dm-check ${selected ? "dm-check-on" : ""}`} aria-label={selected ? "Deselect video" : "Select video"} onClick={onToggle}>{selected && <Check size={14} />}</button>
      {recommended && <span className="dm-keeper">Recommended keeper</span>}
      <img src={mediaUrls.screenshot(video.id, video.updatedAt)} alt="" loading="lazy" />
      {previewing && <video src={mediaUrls.preview(video.id)} autoPlay muted loop playsInline preload="none" />}
    </div>
    <div className="dm-video-info">
      {regexHit && <strong className="dm-regex-hit">Regex match</strong>}
      <a className="dm-video-title" href={`/video/${video.id}`} onClick={(event) => {
        if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
          event.preventDefault();
          onOpen();
        }
      }}>{video.title || file?.basename || `Video #${video.id}`}</a>
      <div className="dm-facts"><span>{file ? `${file.width || 0}x${file.height || 0}` : "No file"}</span><span>{file?.videoCodec || "unknown codec"}</span><span>{formatDuration(file?.duration)}</span><span>{formatBytes(file?.size)}</span><span>{Math.round(Number(file?.bitRate || 0) / 1000)} kbps</span><span>{metadataCount(video)} metadata</span></div>
      {phashThreshold !== null && !recommended && <PhashSummary left={reference} right={video} threshold={phashThreshold} />}
      {copyCount > 0 && <p className="dm-metadata-copy"><Copy size={13} />{copyCount} metadata will be copied</p>}
      <p className="dm-file-path" title={file?.path}>{displayPath(file?.path || "No path")}</p>
    </div>
  </article>;
}

function Pagination({ page, totalPages, onChange }) {
  return <nav className="dm-pagination"><button className="dm-icon-button" disabled={page <= 1} onClick={() => onChange(page - 1)}><ArrowLeft size={17} /></button><span>Page {page} of {totalPages}</span><button className="dm-icon-button" disabled={page >= totalPages} onClick={() => onChange(page + 1)}><ArrowRight size={17} /></button></nav>;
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
  const leftSource = leftPlayback.transcode
    ? leftTranscodeActive && leftResolutionReady ? mediaUrls.transcode(left.id, leftStart, leftResolutionValue) : null
    : mediaUrls.stream(left.id);
  const rightSource = rightPlayback.transcode
    ? rightTranscodeActive && rightResolutionReady ? mediaUrls.transcode(right.id, rightStart, rightResolutionValue) : null
    : mediaUrls.stream(right.id);
  const duration = Math.min(Number(primaryFile(left)?.duration || 0), Number(primaryFile(right)?.duration || 0));

  function pauseBoth() {
    const a = leftRef.current; const b = rightRef.current;
    a?.pause(); b?.pause();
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
    const a = leftRef.current; const b = rightRef.current;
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
      const a = leftRef.current; const b = rightRef.current;
      if (leftPlayback.transcode) { releaseMediaSource(a); setLeftReady(false); setLeftTranscodeActive(false); }
      else { align(a, next, 0, false); setLeftReady(a?.readyState >= 3); }
      if (rightPlayback.transcode) { releaseMediaSource(b); setRightReady(false); setRightTranscodeActive(false); }
      else { align(b, next, 0, false); setRightReady(b?.readyState >= 3); }
      // Give the browser time to cancel both old HTTP responses so Cove releases their two
      // transcode semaphore slots before the replacement requests are issued.
      seekTimerRef.current = setTimeout(() => {
        if (leftPlayback.transcode) {
          setLeftStart(next);
          if (resume) { setLeftSourceEpoch((value) => value + 1); setLeftTranscodeActive(true); }
        }
        if (rightPlayback.transcode) {
          setRightStart(next);
          if (resume) { setRightSourceEpoch((value) => value + 1); setRightTranscodeActive(true); }
        }
        setSeeking(false);
      }, 75);
    }, 120);
  }
  function markWaiting(side) {
    if (side === "left") setLeftReady(false); else setRightReady(false);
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
    setWipe(Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100)));
  }
  function startWipe(event) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    moveWipe(event);
  }
  useEffect(() => {
    pauseBoth();
    playRequestRef.current++;
    setPlaying(false); setPendingPlay(false); setSeeking(false); setTime(0); setLeftStart(0); setRightStart(0); setLeftSourceEpoch(0); setRightSourceEpoch(0); setLeftTranscodeActive(false); setRightTranscodeActive(false);
    setLeftReady(false); setRightReady(false); setLeftForceTranscode(false); setRightForceTranscode(false); setPlaybackError("");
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
    return () => { cancelled = true; };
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
    return () => { cancelled = true; };
  }, [right.id, rightPlayback.transcode]);
  useEffect(() => {
    if (!pendingPlay || !leftReady || !rightReady || startingRef.current) return;
    const a = leftRef.current; const b = rightRef.current;
    if (!a || !b) return;
    const request = ++playRequestRef.current;
    startingRef.current = true;
    align(a, time, leftStart, leftPlayback.transcode);
    align(b, time, rightStart, rightPlayback.transcode);
    Promise.all([a.play(), b.play()]).then(() => {
      if (request !== playRequestRef.current) return;
      setPendingPlay(false);
      setPlaying(true);
    }).catch((reason) => {
      if (request !== playRequestRef.current) return;
      pauseBoth();
      setPendingPlay(false);
      setPlaying(false);
      setPlaybackError(reason?.message || "The comparison could not start playback.");
    }).finally(() => { startingRef.current = false; });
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

  return <Modal title="Compare duplicates" onClose={onClose} wide>
    <div className="dm-compare-selects"><label>Video A<select value={left.id} onChange={(event) => { releaseMediaSource(leftRef.current); setLeftTranscodeActive(false); setLeftForceTranscode(false); setLeftId(Number(event.target.value)); }}>{group.filter((video) => video.id !== right.id).map((video) => <option key={video.id} value={video.id}>{video.title || primaryFile(video)?.basename || `Video #${video.id}`}</option>)}</select></label><label>Video B<select value={right.id} onChange={(event) => { releaseMediaSource(rightRef.current); setRightTranscodeActive(false); setRightForceTranscode(false); setRightId(Number(event.target.value)); }}>{group.filter((video) => video.id !== left.id).map((video) => <option key={video.id} value={video.id}>{video.title || primaryFile(video)?.basename || `Video #${video.id}`}</option>)}</select></label></div>
    <div className="dm-compare-stage" ref={stageRef}>
      <video key={`${left.id}-${leftPlayback.transcode ? `${leftStart}-${leftResolutionValue || "source"}-${leftSourceEpoch}` : "direct"}`} ref={leftRef} src={leftSource || undefined} muted playsInline preload={leftPlayback.transcode ? "auto" : "metadata"} onCanPlay={() => setLeftReady(true)} onWaiting={() => markWaiting("left")} onTimeUpdate={handleLeftTimeUpdate} onError={() => handleMediaError("left")} onEnded={() => pause()} />
      <div className="dm-compare-overlay" style={{ clipPath: `inset(0 0 0 ${wipe}%)` }}><video key={`${right.id}-${rightPlayback.transcode ? `${rightStart}-${rightResolutionValue || "source"}-${rightSourceEpoch}` : "direct"}`} ref={rightRef} src={rightSource || undefined} muted playsInline preload={rightPlayback.transcode ? "auto" : "metadata"} onCanPlay={() => setRightReady(true)} onWaiting={() => markWaiting("right")} onError={() => handleMediaError("right")} /></div>
      <span className="dm-label-a">A</span><span className="dm-label-b">B</span>
      <button className="dm-wipe-handle" aria-label="Drag to compare videos" title="Drag to compare" style={{ left: `${wipe}%` }} onPointerDown={startWipe} onPointerMove={(event) => event.currentTarget.hasPointerCapture(event.pointerId) && moveWipe(event)}><span /></button>
    </div>
    {playbackError && <div className="dm-alert dm-error"><AlertTriangle size={16} /><span>{playbackError}</span></div>}
    <div className="dm-compare-controls"><button className="dm-icon-button" disabled={seeking} onClick={() => playing || pendingPlay ? pause() : requestPlay()}>{playing ? <Pause size={18} /> : pendingPlay || seeking ? <Loader2 className="dm-spin" size={18} /> : <Play size={18} />}</button><span>{formatDuration(time)}</span><input type="range" min="0" max={Math.max(duration, 1)} step="0.1" value={Math.min(time, duration || 1)} onChange={(event) => seek(event.target.value)} /><span>{formatDuration(duration)}</span>{seeking ? <span>Setting seek point</span> : pendingPlay && (!leftReady || !rightReady) && <span>Preparing playback</span>}</div>
    {matchSettings.matchType === "phash" && <div className="dm-compare-phash"><PhashSummary left={left} right={right} threshold={matchSettings.phashDistance} /></div>}
    <div className="dm-compare-details"><CompareDetails label="A" video={left} selected={selectedIds.has(left.id)} onToggle={() => onToggle(left.id)} /><CompareDetails label="B" video={right} selected={selectedIds.has(right.id)} onToggle={() => onToggle(right.id)} /></div>
  </Modal>;
}

function CompareDetails({ label, video, selected, onToggle }) {
  const file = primaryFile(video);
  return <div><strong>{label}: {video.title || file?.basename || `Video #${video.id}`}</strong><p>{file?.width || 0}x{file?.height || 0} · {file?.videoCodec || "unknown"} · {Math.round(Number(file?.bitRate || 0) / 1000)} kbps · {formatBytes(file?.size)} · {metadataCount(video)} metadata</p><p className="dm-file-path" title={file?.path}>{displayPath(file?.path)}</p><label className="dm-compare-delete"><input type="checkbox" checked={selected} onChange={onToggle} />Mark for deletion</label></div>;
}

function PhashSummary({ left, right, threshold }) {
  if (!left || !right) return null;
  const comparison = phashComparison(left, right, threshold);
  const rows = [
    ["pHash distance", comparison.phash],
    ["Size difference", comparison.size],
    ["Resolution", comparison.resolution],
    ["Codec", comparison.codec],
    ["Duration", comparison.duration],
  ];
  return <div className="dm-phash-summary">{rows.map(([label, result]) => <div key={label} className={result.matches ? "dm-match" : "dm-mismatch"}>{result.matches ? <Check size={13} /> : <X size={13} />}<span>{label}: {result.value}</span></div>)}</div>;
}

function DeleteDialog({ summary, defaults, onCancel, onConfirm }) {
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [deleteGenerated, setDeleteGenerated] = useState(true);
  const [copyMetadata, setCopyMetadata] = useState(defaults.copyMissingMetadata);
  const [overwriteMetadata, setOverwriteMetadata] = useState(defaults.overwriteConflictingMetadata);
  return <Modal title="Delete selected duplicates" onClose={onCancel}>
    <p className="dm-dialog-message">Delete {summary.videos} video records affecting {summary.files} files ({formatBytes(summary.bytes)})? At least one video will remain in each affected group.</p>
    <label className="dm-checkbox-row"><input type="checkbox" checked={deleteFiles} onChange={(event) => setDeleteFiles(event.target.checked)} /><span><strong>Delete source file from disk (this will permanently remove the file)</strong><small>This cannot be undone.</small></span></label>
    <label className="dm-checkbox-row"><input type="checkbox" checked={deleteGenerated} onChange={(event) => setDeleteGenerated(event.target.checked)} /><span><strong>Delete generated files</strong><small>Remove Cove thumbnails, previews, sprites, and other generated artifacts.</small></span></label>
    <label className="dm-checkbox-row"><input type="checkbox" checked={copyMetadata} onChange={(event) => setCopyMetadata(event.target.checked)} /><span><strong>Copy missing metadata from deleted files</strong><small>Merge titles, editable metadata, relationships, and markers. Segments also copy when video lengths differ by at most one second.</small></span></label>
    <label className="dm-checkbox-row"><input type="checkbox" checked={overwriteMetadata} disabled={!copyMetadata} onChange={(event) => setOverwriteMetadata(event.target.checked)} /><span><strong>Overwrite conflicting metadata</strong><small>Prefer metadata from deleted files when both videos have a value.</small></span></label>
    <div className="dm-dialog-actions"><button className="dm-secondary" onClick={onCancel}>Cancel</button><button className="dm-danger" onClick={() => onConfirm({ deleteFiles, deleteGenerated, copyMetadata, overwriteConflictingMetadata: copyMetadata && overwriteMetadata })}><Trash2 size={16} />Delete {summary.videos} videos</button></div>
  </Modal>;
}

function PhotoDeleteDialog({ summary, onCancel, onConfirm }) {
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [deleteGenerated, setDeleteGenerated] = useState(true);
  const [copyMetadata, setCopyMetadata] = useState(true);
  const [overwriteMetadata, setOverwriteMetadata] = useState(false);
  return <Modal title="Delete selected duplicate photos" onClose={onCancel}>
    <p className="dm-dialog-message">Resolve {summary.groups} duplicate photo groups, merging {summary.photos} duplicate photo records into their keepers. {summary.files} matched files can be removed from disk. At least one photo file will remain in each group.</p>
    <label className="dm-checkbox-row"><input type="checkbox" checked={deleteFiles} onChange={(event) => setDeleteFiles(event.target.checked)} /><span><strong>Delete matched source files from disk (this will permanently remove the files)</strong><small>If unchecked, those files stay attached to the keeper and may still appear as duplicates. This cannot be undone when checked.</small></span></label>
    <label className="dm-checkbox-row"><input type="checkbox" checked={deleteGenerated} onChange={(event) => setDeleteGenerated(event.target.checked)} /><span><strong>Delete generated files</strong><small>Remove generated thumbnails and other files for deleted photo records.</small></span></label>
    <label className="dm-checkbox-row"><input type="checkbox" checked={copyMetadata} onChange={(event) => setCopyMetadata(event.target.checked)} /><span><strong>Copy missing metadata from deleted photos</strong><small>Merge titles, editable metadata, relationships, and markers into each keeper.</small></span></label>
    <label className="dm-checkbox-row"><input type="checkbox" checked={overwriteMetadata} disabled={!copyMetadata} onChange={(event) => setOverwriteMetadata(event.target.checked)} /><span><strong>Overwrite conflicting metadata</strong><small>Prefer text, date, and studio values from deleted photos when both have a value.</small></span></label>
    {summary.fileOnlyGroups > 0 && !deleteFiles && <p className="dm-dialog-message">{summary.fileOnlyGroups} group{summary.fileOnlyGroups === 1 ? "" : "s"} contain matching files already attached to the same photo record. Select file deletion to resolve those groups.</p>}
    <div className="dm-dialog-actions"><button className="dm-secondary" onClick={onCancel}>Cancel</button><button className="dm-danger" disabled={summary.fileOnlyGroups > 0 && !deleteFiles} onClick={() => onConfirm({ deleteFiles, deleteGenerated, copyMetadata, overwriteConflictingMetadata: copyMetadata && overwriteMetadata })}><Trash2 size={16} />Clean {summary.groups} groups</button></div>
  </Modal>;
}

function FolderScopeControl({ settings, onChange, onPick, settingsView = false }) {
  const setMode = (folderMode) => onChange(folderMode === "all" ? { folderMode, includedPaths: [] } : { folderMode });
  return <div className={`dm-folder-scope ${settingsView ? "dm-folder-scope-settings" : ""}`}>
    <div className="dm-folder-modes" role="group" aria-label="Folder mode">
      {[['all', 'All'], ['include', 'Include'], ['exclude', 'Exclude']].map(([mode, label]) => <button key={mode} type="button" className={settings.folderMode === mode ? "dm-folder-mode-active" : ""} aria-pressed={settings.folderMode === mode} onClick={() => setMode(mode)}>{label}</button>)}
    </div>
    <button type="button" className="dm-secondary dm-folder-button" disabled={settings.folderMode === "all"} onClick={onPick}><Folder size={16} />{settings.folderMode === "all" ? "All folders" : settings.includedPaths.length ? `${settings.includedPaths.length} folders` : "Choose folders"}</button>
  </div>;
}

function FolderDialog({ mode, selected, onCancel, onApply }) {
  const [paths, setPaths] = useState([...selected]);
  const [roots, setRoots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => { loadFolders().then(setRoots).catch((reason) => setError(reason.message || "Could not load folders.")).finally(() => setLoading(false)); }, []);
  function toggle(path) { setPaths((values) => values.includes(path) ? values.filter((value) => value !== path) : [...values, path]); }
  return <Modal title={`${mode === "exclude" ? "Exclude" : "Include"} folders`} onClose={onCancel}>
    <div className="dm-folder-heading"><div><strong>{mode === "exclude" ? "Excluded folders" : "Included folders"}</strong><p>Select one or more library folders.</p></div>{paths.length > 0 && <button onClick={() => setPaths([])}>Clear</button>}</div>
    <div className="dm-folder-tree">{loading ? <p><Loader2 className="dm-spin" size={15} />Loading folders</p> : error ? <p className="dm-folder-error">{error}</p> : roots.map((entry) => <FolderNode key={entry.path} entry={entry} depth={0} selected={paths} onToggle={toggle} />)}</div>
    <div className="dm-dialog-actions"><button className="dm-secondary" onClick={onCancel}>Cancel</button><button className="dm-primary" onClick={() => onApply(paths)}><Check size={16} />Apply</button></div>
  </Modal>;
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
  return <div className="dm-folder-node">
    <div className="dm-folder-row" style={{ paddingLeft: `${depth * 16 + 4}px` }}>
      {entry.hasChildren ? <button aria-label={expanded ? "Collapse folder" : "Expand folder"} onClick={toggleExpanded}>{expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button> : <span className="dm-folder-spacer" />}
      <label><input type="checkbox" checked={selected.includes(entry.path)} onChange={() => onToggle(entry.path)} /><span title={entry.path}>{entry.name || entry.path}</span></label>
    </div>
    {expanded && (loading ? <p className="dm-folder-child-status" style={{ paddingLeft: `${depth * 16 + 38}px` }}>Loading...</p> : (children || []).map((child) => <FolderNode key={child.path} entry={child} depth={depth + 1} selected={selected} onToggle={onToggle} />))}
  </div>;
}

function PageSizeControl({ value, onChange, settingsLabel = false }) {
  const presets = [10, 25, 50, 100];
  const inputRef = useRef(null);
  const [customSelected, setCustomSelected] = useState(!presets.includes(Number(value)));
  const [text, setText] = useState(String(value));
  const custom = customSelected || !presets.includes(Number(value));
  useEffect(() => { setText(String(value)); }, [value]);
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
  return <div className={`dm-page-size ${settingsLabel ? "dm-page-size-settings" : ""}`}>
    {settingsLabel && <span>Groups per page</span>}
    <select aria-label="Groups per page" value={custom ? "custom" : String(value)} onChange={(event) => { if (event.target.value === "custom") setCustomSelected(true); else { setCustomSelected(false); onChange(Number(event.target.value)); } }}>
      {presets.map((size) => <option key={size} value={size}>{size}{settingsLabel ? "" : " groups"}</option>)}
      <option value="custom">Custom</option>
    </select>
    {custom && <input ref={inputRef} aria-label="Custom groups per page" type="number" min="1" max="10000" value={text} onChange={(event) => setText(event.target.value)} onBlur={commit} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); event.currentTarget.blur(); } }} />}
  </div>;
}

function DurationInput({ label, value, onChange }) {
  const [text, setText] = useState(formatDurationInput(value));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => { setText(formatDurationInput(value)); }, [value]);
  function commit() {
    const parsed = parseDurationInput(text);
    if (parsed === null) { setInvalid(true); return; }
    setInvalid(false);
    onChange(parsed);
    setText(formatDurationInput(parsed));
  }
  return <label className={invalid ? "dm-duration-invalid" : ""}><span>{label}</span><input type="text" inputMode="numeric" value={text} placeholder="0:00" title="Seconds, MM:SS, or HH:MM:SS" onChange={(event) => setText(event.target.value)} onBlur={commit} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } }} /></label>;
}

function Modal({ title, onClose, wide, children }) {
  return <div className="dm-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div className={`dm-modal ${wide ? "dm-modal-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}><header><h2>{title}</h2><button className="dm-icon-button" onClick={onClose}><X size={18} /></button></header>{children}</div></div>;
}

function PhotoFinder({ settings, updateSettings, settingsReady, autoSearch, query, setQuery, page, setPage }) {
  const [result, setResult] = useState(null);
  const [keepers, setKeepers] = useState({});
  const [selectedKeys, setSelectedKeys] = useState(new Set());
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
      setSelectedKeys(new Set());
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
    return terms.every((term) => group.images.some((image) =>
      `${image.title || ""} ${image.file.path}`.toLowerCase().includes(term)));
  });
  const pages = Math.max(1, Math.ceil(groups.length / settings.pageSize));
  const visible = groups.slice((Math.min(page, pages) - 1) * settings.pageSize, Math.min(page, pages) * settings.pageSize);
  const selectedGroups = (result?.groups || []).filter((group) => selectedKeys.has(photoGroupKey(group)));
  const selectedPlans = selectedGroups.map((group) => photoCleanupPlan(group, keepers[photoGroupKey(group)] || group.recommendedKeeperFileId)).filter(Boolean);
  const selectedPhotos = selectedPlans.reduce((total, plan) => total + plan.sourceImageIds.length, 0);
  const selectedFiles = selectedPlans.reduce((total, plan) => total + plan.fileIds.length, 0);

  function selectRecommended() {
    const recommended = Object.fromEntries(groups.filter((group) => photoCleanupPlan(group, group.recommendedKeeperFileId))
      .map((group) => [photoGroupKey(group), group.recommendedKeeperFileId]));
    setKeepers((current) => ({ ...current, ...recommended }));
    setSelectedKeys((current) => new Set([...current, ...Object.keys(recommended)]));
  }

  function cleanGroups(targetGroups) {
    const plans = targetGroups.map((group) => photoCleanupPlan(group, keepers[photoGroupKey(group)] || group.recommendedKeeperFileId)).filter(Boolean);
    if (!plans.length) return;
    const sourceCount = plans.reduce((total, plan) => total + plan.sourceImageIds.length, 0);
    const fileCount = plans.reduce((total, plan) => total + plan.fileIds.length, 0);
    setConfirmation({ plans, targetGroups, summary: { groups: plans.length, photos: sourceCount, files: fileCount,
      fileOnlyGroups: plans.filter((plan) => plan.sourceImageIds.length === 0).length } });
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
      if (cleaned) setNotice(options.deleteFiles
        ? `Cleaned ${cleaned} photo group${cleaned === 1 ? "" : "s"}.`
        : `Merged ${cleaned} photo group${cleaned === 1 ? "" : "s"}. Matched files remain attached to their keepers.`);
      if (cleanup.status !== "complete") setError(cleanup.failed?.map((failure) => `Photo #${failure.sourceId}: ${failure.message}`).join("; ") || cleanup.error || "Some photo groups could not be cleaned.");
      const completedIds = new Set(cleanup.completedIds || []);
      setResult((current) => current && { ...current, groups: current.groups.filter((group) => !group.images.some((image) => completedIds.has(image.id))) });
      try {
        const found = await findPhotoDuplicates(settings);
        setResult(found);
        setSelectedKeys(new Set());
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

  return <div className="dm-page">
    <header className="dm-header"><div><div className="dm-title"><Copy size={23} /><h1>Duplicate Manager</h1></div><p>Find and review duplicate photos. Metadata is copied to the keeper during cleanup.</p></div></header>
    <section className="dm-controls">
      <label><span>Match type</span><select value={settings.matchType} onChange={(event) => updateSettings({ matchType: event.target.value })}><option value="fingerprint">Exact fingerprint</option><option value="phash">Visual pHash</option><option value="title">Same title (or filename if untitled)</option><option value="filename">Same filename</option></select></label>
      <label><span>Find duplicates in</span><select value={settings.mediaType} onChange={(event) => updateSettings({ mediaType: event.target.value })}><option value="videos">Videos</option><option value="photos">Photos</option></select></label>
      {settings.matchType === "fingerprint" && <label><span>Algorithm</span><select value={settings.fingerprintAlgorithm} onChange={(event) => updateSettings({ fingerprintAlgorithm: event.target.value })}><option value="any">MD5 or OSHash</option><option value="md5">MD5 only</option><option value="oshash">OSHash only</option></select></label>}
      {settings.matchType === "phash" && <label><span>Maximum pHash distance</span><input type="number" min="0" max="64" value={settings.phashDistance} onChange={(event) => updateSettings({ phashDistance: Number(event.target.value) })} /></label>}
      <FolderScopeControl settings={settings} onChange={updateSettings} onPick={() => setFolderOpen(true)} />
      <button className="dm-primary" disabled={busy} onClick={search}>{busy ? <Loader2 className="dm-spin" size={17} /> : <Search size={17} />}{busy ? "Working" : "Find duplicates"}</button>
    </section>
    {error && <div className="dm-alert dm-error"><AlertTriangle size={17} />{error}</div>}
    {notice && <div className="dm-alert"><Check size={17} />{notice}</div>}
    {progress && <div className="dm-alert"><Loader2 className="dm-spin" size={17} />Cleaning photo group {progress.current} of {progress.total} ({progress.completed} complete, {progress.failed} failed)</div>}
    {result && <><div className="dm-result-toolbar"><div className="dm-search"><Search size={16} /><input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Filter photo title or path" /></div><PageSizeControl value={settings.pageSize} onChange={(pageSize) => updateSettings({ pageSize })} /></div>
      <div className="dm-summary"><span><strong>{groups.length}</strong> groups</span><span>Page {Math.min(page, pages)} of {pages}</span><button className="dm-secondary" disabled={busy || groups.length === 0} onClick={selectRecommended}>Select all recommended</button><button className="dm-secondary" disabled={busy || selectedKeys.size === 0} onClick={() => setSelectedKeys(new Set())}>Clear selection</button></div>
      {groups.length === 0 && <div className="dm-empty"><Check size={44} /><h2>No duplicate photo groups</h2><p>Change the filters or run a different match.</p></div>}
      <div className="dm-groups">{visible.map((group) => {
        const key = photoGroupKey(group);
        const keeperFileId = keepers[key] || group.recommendedKeeperFileId;
        const plan = photoCleanupPlan(group, keeperFileId);
        const dropCount = plan?.fileIds.length || 0;
        return <section className="dm-group" key={key}>
          <header><div><label className="dm-checkbox-row"><input type="checkbox" checked={selectedKeys.has(key)} disabled={busy || !plan} onChange={(event) => { const checked = event.target.checked; setSelectedKeys((current) => { const next = new Set(current); if (checked) next.add(key); else next.delete(key); return next; }); }} /><strong>Select this group</strong></label><span>{group.images.length} matching photo files · Recommended keeper: highest resolution, then smallest file</span></div><button className="dm-secondary" disabled={busy || !plan} onClick={() => cleanGroups([group])}>Clean this group ({dropCount} file{dropCount === 1 ? "" : "s"})</button></header>
          <div className="dm-video-grid">{group.images.map((image) => <article className={`dm-video-card ${keeperFileId === image.file.id ? "dm-selected" : ""}`} key={image.file.id}>
            <div className="dm-media"><button className={`dm-check ${keeperFileId === image.file.id ? "dm-check-on" : ""}`} aria-label={`Keep photo file ${image.file.id}`} disabled={busy} onClick={() => { setKeepers((current) => ({ ...current, [key]: image.file.id })); setSelectedKeys((current) => new Set(current).add(key)); }}>{keeperFileId === image.file.id && <Check size={14} />}</button>{keeperFileId === image.file.id && <span className="dm-keeper">Keeper</span>}<img src={`/api/stream/image/${image.id}/thumbnail?max=600`} alt={image.title || `Photo ${image.id}`} loading="lazy" /></div>
            <div className="dm-video-info"><a className="dm-video-title" href={`/image/${image.id}`}>{image.title || image.file.path.split(/[\\/]/).pop() || `Photo #${image.id}`}</a><div className="dm-facts"><span>{image.file.width}×{image.file.height}</span><span>{formatBytes(image.file.size)}</span><span>{image.fileCount} file{image.fileCount === 1 ? "" : "s"}</span>{image.file.inArchive && <span>Archive file</span>}</div><p className="dm-file-path" title={image.file.path}>{displayPath(image.file.path)}</p></div>
          </article>)}</div>
        </section>;
      })}</div>
      {groups.length > 0 && <Pagination page={Math.min(page, pages)} totalPages={pages} onChange={setPage} />}
    </>}
    {selectedPlans.length > 0 && <div className="dm-delete-bar"><div><strong>{selectedPlans.length} photo group{selectedPlans.length === 1 ? "" : "s"} selected</strong><span>{selectedPhotos} duplicate photos, {selectedFiles} matched files</span></div><button className="dm-danger" disabled={busy} onClick={() => cleanGroups(selectedGroups)}><Trash2 size={17} />Clean selected groups</button></div>}
    {confirmation && <PhotoDeleteDialog summary={confirmation.summary} onCancel={() => setConfirmation(null)} onConfirm={confirmDelete} />}
    {folderOpen && <FolderDialog mode={settings.folderMode} selected={settings.includedPaths} onCancel={() => setFolderOpen(false)} onApply={(includedPaths) => { updateSettings({ includedPaths }); setFolderOpen(false); }} />}
  </div>;
}

export function DuplicateImagesPage() {
  const [result, setResult] = useState(null);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [keepers, setKeepers] = useState({});
  const [confirmation, setConfirmation] = useState(null);
  const [notice, setNotice] = useState("");
  async function load(next = page) {
    setBusy(true); setError("");
    try { const value = await findDuplicateImages({ page: next, pageSize: 25 }); setResult(value); setPage(next); }
    catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  useEffect(() => { load(1); }, []);
  function clean(group) {
    const keeperId = keepers[group.hash] || group.keeperFileId;
    const keeper = group.files.find((file) => file.id === keeperId) || group.files[0];
    const drop = group.files.filter((file) => file.id !== keeper.id && !file.inArchive);
    const sources = [...new Set(group.imageIds.filter((id) => Number.isInteger(id) && id > 0 && id !== keeper.imageId))];
    if (!drop.length && !sources.length) return;
    setConfirmation({ targetImageId: keeper.imageId, sourceImageIds: sources, fileIds: drop.map((file) => file.id),
      summary: { groups: 1, photos: sources.length, files: drop.length, fileOnlyGroups: sources.length ? 0 : 1 } });
  }
  async function confirmDelete(options) {
    const plan = confirmation;
    setConfirmation(null);
    setBusy(true); setError(""); setNotice("");
    try {
      const cleanup = await runImageBatchDeletionJob({ groups: [{ targetImageId: plan.targetImageId,
        sourceImageIds: plan.sourceImageIds, fileIds: plan.fileIds, ...options }] });
      if (cleanup.status !== "complete") throw new Error(cleanup.failed?.[0]?.message || cleanup.error || "Duplicate image cleanup job failed.");
      setNotice(options.deleteFiles ? "Matched photo files were cleaned." : "Photo records were merged. Matched files remain attached to the keeper.");
      await load(page);
    } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  const pages = Math.max(1, Math.ceil((result?.total || 0) / 25));
  return <div className="dm-page"><header className="dm-header"><div><div className="dm-title"><Copy size={23} /><h1>Duplicate Images</h1></div><p>Review exact pHash groups and choose whether to delete matched files. Archive entries are protected.</p></div><button className="dm-primary" disabled={busy} onClick={() => load(page)}>{busy ? "Working…" : "Refresh"}</button></header>
    {error && <div className="dm-alert dm-error"><AlertTriangle size={17} />{error}</div>}
    {notice && <div className="dm-alert"><Check size={17} />{notice}</div>}
    <div className="dm-summary"><span><strong>{result?.total || 0}</strong> groups</span><span>Page {page} of {pages}</span></div>
    <div className="dm-groups">{(result?.groups || []).map((group) => <section className="dm-group" key={group.hash}><header><div><strong>{group.files.length} copies</strong><span>{formatBytes(group.freeableBytes)} recoverable</span></div><button className="dm-danger" disabled={busy} onClick={() => clean(group)}>Clean reviewed group</button></header><div className="dm-video-grid">{group.files.map((file) => <article className={`dm-video-card ${(keepers[group.hash] || group.keeperFileId) === file.id ? "dm-selected" : ""}`} key={file.id}><div className="dm-media"><button className="dm-check" disabled={file.inArchive} onClick={() => setKeepers((value) => ({ ...value, [group.hash]: file.id }))}><Check size={14} /></button><img src={`/api/stream/image/${file.imageId}/thumbnail?max=400`} alt="" loading="lazy" /></div><div className="dm-video-info"><strong>{file.width}×{file.height}</strong><div className="dm-facts"><span>{formatBytes(file.size)}</span>{file.inArchive && <span>archive—protected</span>}</div><p className="dm-file-path" title={file.path}>{displayPath(file.path)}</p></div></article>)}</div></section>)}</div>
    <nav className="dm-pagination"><button disabled={page <= 1 || busy} onClick={() => load(page - 1)}><ArrowLeft size={17} /></button><span>Page {page} of {pages}</span><button disabled={page >= pages || busy} onClick={() => load(page + 1)}><ArrowRight size={17} /></button></nav>
    {confirmation && <PhotoDeleteDialog summary={confirmation.summary} onCancel={() => setConfirmation(null)} onConfirm={confirmDelete} />}
  </div>;
}

export function DuplicateManagerSettingsPanel() {
  const [settings, setSettings] = useState(normalizeSettings(DEFAULT_SETTINGS));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [folderOpen, setFolderOpen] = useState(false);
  useEffect(() => { loadSettings().then((value) => setSettings(normalizeSettings(value))).catch((reason) => setMessage(reason.message)).finally(() => setLoading(false)); }, []);
  function update(patch) {
    if (patch.matchType === "duration" && settings.matchType !== "duration" && !confirmDurationMatch()) return;
    setSettings((current) => normalizeSettings({ ...current, ...patch }));
  }
  function moveRule(index, delta) { const rules = [...settings.keeperRules]; const target = index + delta; if (target < 0 || target >= rules.length) return; [rules[index], rules[target]] = [rules[target], rules[index]]; update({ keeperRules: rules }); }
  function removeRule(index) { update({ keeperRules: settings.keeperRules.filter((_, itemIndex) => itemIndex !== index) }); }
  async function save() { setSaving(true); setMessage(""); try { setSettings(normalizeSettings(await saveSettings(settings))); setMessage("Settings saved."); } catch (reason) { setMessage(reason.message); } finally { setSaving(false); } }
  async function buildIndex() {
    setSaving(true);
    setMessage("");
    try {
      setSettings(normalizeSettings(await saveSettings(settings)));
      await request("/api/ext/duplicate-manager/cover-index", { method: "POST" });
    } catch (error) { setMessage(error.message); }
    finally { setSaving(false); }
  }
  if (loading) return <div className="dm-settings-loading"><Loader2 className="dm-spin" />Loading Duplicate Manager settings</div>;
  const availableRules = Object.keys(RULE_LABELS).filter((rule) => !settings.keeperRules.includes(rule));
  return <div className="dm-settings">
    <div className="dm-settings-heading"><div><h3><Settings2 size={19} />Duplicate Manager</h3><p>Defaults used when the improved Duplicate Finder opens.</p></div><button className="dm-primary" disabled={saving} onClick={save}>{saving ? <Loader2 className="dm-spin" size={16} /> : <Save size={16} />}Save</button></div>
    <div className="dm-settings-grid">
      <label><span>Default match type</span><select value={settings.matchType} onChange={(event) => update({ matchType: event.target.value })}><option value="fingerprint">Exact fingerprint</option><option value="phash">Visual pHash</option>{settings.mediaType === "videos" && <option value="duration">Exact duration</option>}<option value="title">{settings.mediaType === "photos" ? "Same title (or filename if untitled)" : "Same title"}</option>{settings.mediaType === "photos" && <option value="filename">Same filename</option>}{settings.mediaType === "videos" && <option value="cover">Same cover</option>}{settings.mediaType === "videos" && <option value="remoteid">Same remote ID</option>}</select></label>
      <label><span>Find duplicates in</span><select value={settings.mediaType} onChange={(event) => update({ mediaType: event.target.value })}><option value="videos">Videos</option><option value="photos">Photos</option></select></label>
      {settings.matchType === "fingerprint" && <label><span>Exact algorithm</span><select value={settings.fingerprintAlgorithm} onChange={(event) => update({ fingerprintAlgorithm: event.target.value })}><option value="any">MD5 or OSHash</option><option value="md5">MD5</option><option value="oshash">OSHash</option></select></label>}
      {settings.matchType === "phash" && <label><span>Maximum pHash distance</span><input type="number" min="0" max="64" value={settings.phashDistance} onChange={(event) => update({ phashDistance: Number(event.target.value) })} /></label>}
      {settings.mediaType === "videos" && settings.matchType === "phash" && <label><span>Duration delta</span><input type="number" min="0" value={settings.maxDurationDelta} onChange={(event) => update({ maxDurationDelta: Number(event.target.value) })} /></label>}
      {settings.mediaType === "videos" && settings.matchType === "duration" && <label><span>Duration delta (sec)</span><input type="number" min="0" step="any" value={settings.exactDurationDelta} onChange={(event) => update({ exactDurationDelta: Number(event.target.value) })} /></label>}
      {settings.matchType === "cover" && <CoverControls settings={settings} update={update} />}
      {settings.mediaType === "videos" && settings.matchType === "title" && <>
        <label><span>Minimum title length</span><input type="number" min="0" max="4096" step="1" value={settings.minimumTitleLength} onChange={(event) => update({ minimumTitleLength: Number(event.target.value) })} /></label>
        <label className="dm-checkbox-row"><input type="checkbox" checked={settings.hideDifferentCovers} onChange={(event) => update({ hideDifferentCovers: event.target.checked })} /><span>Hide results with different covers<small>Require identical saved cover contents. Missing covers are excluded.</small></span></label>
        <label><span>Maximum duration delta (sec)</span><input type="number" min="0" max="86400" step="any" value={settings.titleDurationDelta} onChange={(event) => update({ titleDurationDelta: Number(event.target.value) })} /></label>
      </>}
      {settings.mediaType === "videos" && <DurationInput label="Minimum length" value={settings.minimumDuration} onChange={(minimumDuration) => update({ minimumDuration })} />}
      <PageSizeControl settingsLabel value={settings.pageSize} onChange={(pageSize) => update({ pageSize })} />
    </div>
    {settings.mediaType === "videos" && settings.matchType === "duration" && <label className="dm-checkbox-row"><input type="checkbox" checked={settings.compareSameFolder} onChange={(event) => update({ compareSameFolder: event.target.checked })} /><span>Compare files only at same level<small>Match files in the same immediate parent folder.</small></span></label>}
    {settings.mediaType === "photos" && <section><h4>Photo keeper</h4><p>The recommended keeper has the highest resolution. At equal resolution, the smaller file wins. Missing metadata is copied during cleanup.</p></section>}
    {settings.mediaType === "videos" && <section><h4>Ranking mode</h4><p>Balanced explains codec-aware quality decisions; custom uses your ordered rules.</p><select value={settings.rankingMode} onChange={(event) => update({ rankingMode: event.target.value })}><option value="balanced">Balanced quality (recommended)</option><option value="custom">Custom rule order</option></select></section>}
    {settings.mediaType === "videos" && <section><h4>Preferred codecs</h4><p>Used by custom ranking, best to worst.</p><input value={settings.preferredCodecs.join(", ")} onChange={(event) => update({ preferredCodecs: event.target.value.split(",").map((value) => value.trim()).filter(Boolean) })} /></section>}
    <section>
      <h4>Cover index</h4>
      <p>Index saved covers and fallback screenshots across the library. Cove Jobs shows progress and lets you cancel. Run again to resume.</p>
      <label className="dm-checkbox-row"><input type="checkbox" checked={settings.autoUpdateCoverIndex}
        onChange={event => update({ autoUpdateCoverIndex: event.target.checked })} />
        <span>Automatically update after scans, identification and scraping jobs</span></label>
      <label className="dm-checkbox-row"><input type="checkbox" checked={settings.buildCoverPhashIndex}
        onChange={event => update({ buildCoverPhashIndex: event.target.checked })} />
        <span>Build cover pHash index<small>Enables visual matching. Exact fingerprints are always indexed.</small></span></label>
      <button className="dm-primary" disabled={saving} onClick={buildIndex}>Save and build cover index</button>
    </section>
    <section><h4>Default folder scope</h4><p>Search all folders, only selected folders, or everything except selected folders.</p><FolderScopeControl settings={settings} onChange={update} onPick={() => setFolderOpen(true)} settingsView /></section>
    {settings.mediaType === "videos" && <section><h4>Metadata transfer</h4><p>Defaults used when confirming bulk deletion.</p><label className="dm-checkbox-row"><input type="checkbox" checked={settings.copyMissingMetadata} onChange={(event) => update({ copyMissingMetadata: event.target.checked })} /><span><strong>Copy missing metadata from deleted files</strong><small>Merge missing editable metadata, relationships, ratings, markers, and cover artwork into the keeper. Segments copy when video lengths differ by at most one second.</small></span></label><label className="dm-checkbox-row"><input type="checkbox" checked={settings.overwriteConflictingMetadata} disabled={!settings.copyMissingMetadata} onChange={(event) => update({ overwriteConflictingMetadata: event.target.checked })} /><span><strong>Overwrite conflicting metadata</strong><small>Prefer metadata from deleted files when both videos have a value.</small></span></label></section>}
    {settings.mediaType === "videos" && settings.rankingMode === "custom" && <section><h4>Keeper priority</h4><p>Rules are evaluated top to bottom.</p><div className="dm-rule-list">{settings.keeperRules.map((rule, index) => <div key={rule}><span>{index + 1}. {RULE_LABELS[rule]}</span><div><button className="dm-icon-button" disabled={index === 0} onClick={() => moveRule(index, -1)}><ArrowUp size={15} /></button><button className="dm-icon-button" disabled={index === settings.keeperRules.length - 1} onClick={() => moveRule(index, 1)}><ArrowDown size={15} /></button><button className="dm-icon-button" onClick={() => removeRule(index)}><X size={15} /></button></div></div>)}</div>{availableRules.length > 0 && <select value="" onChange={(event) => event.target.value && update({ keeperRules: [...settings.keeperRules, event.target.value] })}><option value="">Add tie-break rule...</option>{availableRules.map((rule) => <option key={rule} value={rule}>{RULE_LABELS[rule]}</option>)}</select>}</section>}
    {message && <div className={`dm-alert ${message === "Settings saved." ? "dm-success" : "dm-error"}`}>{message}</div>}
    {folderOpen && <FolderDialog mode={settings.folderMode} selected={settings.includedPaths} onCancel={() => setFolderOpen(false)} onApply={(includedPaths) => { update({ includedPaths }); setFolderOpen(false); }} />}
  </div>;
}

export default { components: { DuplicateManagerPage, DuplicateImagesPage, DuplicateManagerSettingsPanel } };

function DeletionProgress({ progress }) {
  const value = deletionProgress(progress);
  if (!value) return <>Preparing deletion. This might take a while.</>;
  return <>Deleting video <span className="dm-progress-number" style={{ "--dm-progress-digits": value.digits }}>{value.current}</span> of {value.total}. This might take a while.</>;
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
