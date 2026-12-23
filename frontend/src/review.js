import { request } from "./api.js";

export const blankFilters = { title: "", path: "", titleMode: "match", pathMode: "match" };

// Self-contained so a pathological expression can be terminated off the UI thread.
export function matchVideos(videos, filters) {
  const rules = [];
  for (const field of ["title", "path"]) {
    if (!filters[field]) continue;
    let re;
    try { re = new RegExp(filters[field], "i"); }
    catch (error) { throw new Error(field + " regex: " + error.message); }
    const negative = filters[field + "Mode"] === "exclude";
    rules.push(video => {
      const values = field === "title" ? [video.title ?? ""] : video.paths;
      return values.length > 0 && values.some(value => re.test(value)) !== negative;
    });
  }
  return videos.filter(video => rules.every(rule => rule(video))).map(video => video.id);
}

export function runRegex(groups, filters, done) {
  const videos = new Map();
  for (const group of groups) for (const video of group) {
    videos.set(video.id, { id: video.id, title: video.title,
      paths: (video.files || []).map(file => file.path).filter(Boolean) });
  }
  const code = "const match = " + matchVideos.toString() + "; onmessage = e => { try { postMessage({ ids: match(...e.data) }); } catch (err) { postMessage({ error: err.message }); } };";
  const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  let worker, timer;
  function stop() { clearTimeout(timer); worker?.terminate(); URL.revokeObjectURL(url); }
  function finish(result) { stop(); done(result); }
  try {
    worker = new Worker(url);
    worker.onmessage = e => finish(e.data);
    worker.onerror = () => finish({ error: "Regex worker unavailable." });
    timer = setTimeout(() => finish({ error: "Regex timed out. Simplify the expression." }), 5000);
    worker.postMessage([[...videos.values()], filters]);
  } catch (error) { finish({ error: error.message }); }
  return stop;
}

export const clearFields = {
  title: "Title", code: "Code", details: "Details", director: "Director", date: "Date",
  studio: "Studio", performers: "Performers", urls: "URLs", remoteIds: "Remote IDs",
  organized: "Organized status", tags: "Non-AI tags", cover: "Saved cover (restore default frame)"
};

export function describeClear(settings) {
  const clear = [], keep = ["AI Tagging tags", "Video fingerprints", "Previews", "Sprite sheets"];
  for (const [key, label] of Object.entries(clearFields)) {
    if (settings[key]) clear.push(label);
    else keep.push(key === "cover" ? "Saved cover" : label);
  }
  keep.push(settings.cover ? "Other thumbnails and VR cards" : "Generated cover and thumbnails");
  return { clear, keep };
}

export async function clearAndIdentify(ids, settings, identify, onStage, send = request,
  wait = () => new Promise(resolve => setTimeout(resolve, 1500))) {
  const videoIds = [...new Set(ids)];
  if (!videoIds.length || videoIds.length > 10000 || videoIds.some(id => !Number.isSafeInteger(id) || id <= 0))
    throw new Error("Select between 1 and 10,000 videos.");
  if (!settings || !describeClear(settings).clear.length) throw new Error("No fields selected for clearing.");
  const post = body => ({ method: "POST", body: JSON.stringify(body) });
  const queued = await send("/api/ext/duplicate-manager/videos/clear-metadata", post({entityIds: videoIds, settings}));
  if (!queued?.jobId) throw new Error("Missing clear job ID. Check Cove Jobs before retrying.");
  onStage(identify ? "Clearing metadata. Keep this tab open until Identify is queued." : "Clearing metadata in Cove Jobs.");
  for (;;) {
    await wait();
    let job;
    try { job = await send("/api/jobs/" + encodeURIComponent(queued.jobId)); }
    catch (error) {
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
