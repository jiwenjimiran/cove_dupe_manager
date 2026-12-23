import test from "node:test";
import assert from "node:assert/strict";
import { matchVideos, clearAndIdentify, describeClear } from "../src/review.js";

const videos = [
  { id: 1, title: "Scene 78", paths: ["D:/archive/a.mp4","D:/new/a.mp4"] },
  { id: 2, title: "Other", paths: ["D:/new/b.mp4"] },
  { id: 3, title: null, paths: [] },
];

test("both regex rules must hit the same video, across all full paths", () => {
  assert.deepEqual(matchVideos(videos, { title: "^scene [0-9]+$", path: "/NEW/" }), [1]);
  assert.deepEqual(matchVideos(videos, { title: "^scene", path: "archive", pathMode: "exclude" }), []);
  assert.deepEqual(matchVideos(videos, { title: "^scene", titleMode: "exclude", path: "archive", pathMode: "exclude" }), [2]);
  assert.deepEqual(matchVideos(videos, { title: "^$" }), [3]);
  assert.throws(() => matchVideos(videos, { path: "[" }), /path regex/);
});

const settings = { title: true, cover: true, tags: true, alsoClearAiTags: false, thumbnails: false };
const noop = () => {};
test("the confirmation describes the actual cover and tag policy", () => {
  const fields = describeClear(settings);
  assert.ok(fields.keep.includes("AI Tagging tags"));
  assert.ok(fields.clear.includes("Non-AI tags"));
  assert.ok(fields.clear.includes("Saved cover (restore default frame)"));
  assert.ok(describeClear({ ...settings, cover: false }).keep.includes("Generated cover and thumbnails"));
});

test("identify waits for successful clearing and receives only the deduplicated selection", async () => {
  const calls = [];
  const states = ["pending", "running", "completed"];
  await clearAndIdentify([1,2,1], settings, true, noop, async (path, options) => {
    calls.push([path, options && JSON.parse(options.body)]);
    return options ? { jobId: "job" } : { status: states.shift() };
  }, noop);
  assert.deepEqual(calls[0], ["/api/ext/duplicate-manager/videos/clear-metadata", { entityIds: [1,2], settings }]);
  assert.equal(calls.length, 5);
  assert.deepEqual(calls.at(-1), ["/api/metadata/identify", { videoIds: [1,2] }]);
});
test("failed, cancelled, partial or unrequested identification never sends an identify request", async () => {
  for (const job of [{ status: "failed" }, { status: "cancelled" }, { status: "completed", unitsFailed: 1 }, { status: "completed" }]) {
    const calls = [];
    const identify = job.status !== "completed" || !!job.unitsFailed;
    const work = clearAndIdentify([3], settings, identify, noop, async path => {
      calls.push(path);
      return calls.length === 1 ? { jobId: "abc" } : job;
    }, noop);
    if (identify) await assert.rejects(work); else await work;
    assert.deepEqual(calls, ["/api/ext/duplicate-manager/videos/clear-metadata", "/api/jobs/abc"]);
  }
});
test("empty and oversized selections cannot launch library-wide actions", async () => {
  let sent = false;
  for (const ids of [[], [0], Array.from({length: 10001}, (_, i) => i + 1)])
    await assert.rejects(clearAndIdentify(ids, settings, true, noop, () => { sent = true; }), /Select between/);
  assert.equal(sent, false);
});
