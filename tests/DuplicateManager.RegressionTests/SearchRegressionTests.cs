using Cove.Core.Entities;
using Cove.Core.Events;
using Cove.Data.Services;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Cove.Core.Interfaces;
using Cove.Data;
using Cove.DuplicateManager;
using Cove.DuplicateManager.Search;
using Microsoft.EntityFrameworkCore;

internal static class SearchRegressionTests
{
    internal static async Task RunAsync()
    {
        var budget = new DuplicateSearchMemoryBudget();
        for (var row = 0; row < 150_000; row++) budget.Reserve(1000, 1000, true);
        Check(DuplicateSearchMemoryBudget.NormalizeIds(Enumerable.Range(1, 100_001)).Length == 100_001,
            "Candidates above 100k were truncated.");
        Check(CoverPolicy.KeepTarget("saved-keeper", ["saved-source"]), "Curated keeper was replaced.");
        Check(CoverPolicy.KeepTarget("saved-keeper", [null]), "Generated source replaced curated keeper.");
        Check(!CoverPolicy.KeepTarget(null, [null, "saved-source"]), "Curated donor was lost.");
        Check(CoverPolicy.KeepTarget(null, [null]), "Generated frame was promoted to curated cover.");

        await using var db = new CoveContext(new DbContextOptionsBuilder<CoveContext>().UseSqlite("Data Source=:memory:").Options);
        await db.Database.OpenConnectionAsync();
        await db.Database.EnsureCreatedAsync();
        db.Videos.Add(new Video { Id = 1, Title = "Video 1" });
        await db.SaveChangesAsync();
        await using (var provider = new ServiceCollection().BuildServiceProvider())
        await using (var coordinator = new BlobReferenceTransactionCoordinator(new BlobReferenceCoordinator(),
            provider, NullLogger<BlobReferenceTransactionCoordinator>.Instance))
        {
            db.Videos.Add(new Video { Id = 200000, Title = "Wrong", Code = "keep", ImageBlobId = "saved",
                Captions = "caption", Organized = true, Urls = [new VideoUrl { Url = "https://example.org" }] });
            await db.SaveChangesAsync();
            Check(await DuplicateManagerExtension.ClearAsync(db, coordinator, 200000,
                settings: new ClearSettings { Title = true, Urls = true, Organized = true }), "Clear did not run.");
            var cleared = await db.Videos.AsNoTracking().Include(v => v.Urls).SingleAsync(v => v.Id == 200000);
            Check(cleared.Title == null && cleared.Code == "keep" && cleared.Captions == "caption"
                && cleared.ImageBlobId == "saved" && !cleared.Organized && cleared.Urls.Count == 0,
                "Selective clearing changed protected fields or left metadata behind.");
            cleared.VideoTags = [new VideoTag { TagId = 1 }, new VideoTag { TagId = 2 }];
            DuplicateManagerExtension.Reset(cleared, new ClearSettings { Tags = true, Cover = true }, new HashSet<int> { 2 });
            Check(cleared.VideoTags.Single().TagId == 2 && cleared.ImageBlobId == null, "AI tag or cover reset failed.");
            db.ChangeTracker.Clear();
            await db.Videos.Where(v => v.Id == 200000).ExecuteDeleteAsync();
            Console.WriteLine("Standalone metadata clearing and preserved fields passed.");
        }
        // Clone a valid seed row in SQL so this checks the actual candidate/row boundary
        // without spending minutes in unrelated per-entity denormalization hooks.
        var connection = db.Database.GetDbConnection();
        using var schema = connection.CreateCommand(); schema.CommandText = "PRAGMA table_info(videos)";
        var columns = new List<string>();
        using (var reader = await schema.ExecuteReaderAsync())
            while (await reader.ReadAsync()) columns.Add(reader.GetString(1));
        Check(columns.Count > 0, "Video schema was unavailable.");
        static string Quote(string value) => "\"" + value.Replace("\"", "\"\"") + "\"";
        var expressions = columns.Select(column => column.Equals("id", StringComparison.OrdinalIgnoreCase) ? "n"
            : column.Equals("title", StringComparison.OrdinalIgnoreCase) ? "CASE WHEN n=100001 THEN 'Video 1' ELSE 'Video ' || n END"
            : "template." + Quote(column));
        using var populate = connection.CreateCommand();
        populate.CommandText = "WITH RECURSIVE seq(n) AS (SELECT 2 UNION ALL SELECT n+1 FROM seq WHERE n<100001) "
            + "INSERT INTO videos (" + string.Join(",", columns.Select(Quote)) + ") SELECT "
            + string.Join(",", expressions) + " FROM seq CROSS JOIN videos template WHERE template.id=1";
        await populate.ExecuteNonQueryAsync();
        await db.Database.ExecuteSqlRawAsync("UPDATE videos SET MaxDuration = 60");
        db.ChangeTracker.Clear();
        var jobs = new CapturingJobs();
        foreach (var type in new[] { "scan", "identify", "bulk-scrape", "duplicate-cover-index", "duplicate-search" })
        {
            var completed = new JobEvent(EventType.ScanCompleted, type, "", 1);
            Check(DuplicateManagerExtension.ShouldRefresh(completed, jobs) == !type.StartsWith("duplicate-"),
                $"Unexpected cover refresh for {type}.");
        }
        var queued = await new DuplicateSearchJobService(db, jobs, null!).StartAsync(
            new JobOwner("user:1"), null, new DuplicateSearchStartRequest("title"), null, CancellationToken.None);
        Check(jobs.Owner?.Key == "user:1", "Search job owner was not preserved.");
        Check(queued.JobId == "search-job", "Search job id was not persisted.");
        var execution = new DuplicateSearchExecutionService(db, jobs, new CoveConfiguration());
        await execution.ExecuteAsync(queued.SearchId, null, new SilentProgress(), CancellationToken.None);
        var search = await db.DuplicateSearches.AsNoTracking().SingleAsync();
        Check(search.Status == DuplicateSearchStatus.Completed, "Large title search failed.");
        Check(search.CandidateCount == 100_001, "Large search did not consider every video.");
        var matched = await db.DuplicateSearchItems.AsNoTracking().Select(item => item.VideoId).Order().ToArrayAsync();
        Check(matched.SequenceEqual([1, 100_001]), "Cross-boundary duplicate was lost.");
        Console.WriteLine("Search passed with 100,001 videos and metadata rows; cover policy and owner checks passed.");

        db.Folders.Add(new Folder { Id = 1, Path = "/visual" });
        db.VideoFiles.AddRange(Enumerable.Range(1, 350).Select(id => new VideoFile
        {
            Id = id, VideoId = id, ParentFolderId = 1, Basename = $"{id}.mp4", Duration = 10,
            Fingerprints = [new FileFingerprint { Type = "phash", Value = "0000000000000000" }],
        }));
        await db.SaveChangesAsync(); db.ChangeTracker.Clear();
        var denseSearch = new DuplicateSearch { MatchType = "phash", Distance = 0, DurationDifference = 5 };
        db.DuplicateSearches.Add(denseSearch); await db.SaveChangesAsync();
        await execution.ExecuteAsync(denseSearch.Id, Enumerable.Range(1, 350).ToArray(), new SilentProgress(), CancellationToken.None);
        var denseItems = await db.DuplicateSearchItems.AsNoTracking().Where(item => item.Group!.SearchId == denseSearch.Id).ToListAsync();
        Check(denseItems.Select(item => item.VideoId).Distinct().Count() == 350, "Dense visual matches were truncated.");
        Check((await db.DuplicateSearches.AsNoTracking().SingleAsync(row => row.Id == denseSearch.Id)).Status == DuplicateSearchStatus.Completed,
            "Visual search above 25,000 matching pairs failed.");
        Console.WriteLine("Dense visual search with 61,075 matching pairs passed.");

        Check(DuplicateSearchJobService.NormalizeMatchType("exact-duration") == "duration", "Exact duration match type was not normalized.");
        db.Folders.AddRange(
            new Folder { Id = 2, Path = "/visual/child", ParentFolderId = 1 },
            new Folder { Id = 3, Path = "/elsewhere" });
        db.VideoFiles.AddRange(new[]
        {
            (351, 42.0, 1), (352, 42.05, 1), (353, 42.2, 1), (354, 0.0, 1),
            (355, 42.0, 1), (355, 45.0, 1), (356, 45.0, 1),
            (357, 42.06, 2), (358, 42.07, 3),
        }.Select((item, index) => new VideoFile
        {
            Id = 351 + index, VideoId = item.Item1, ParentFolderId = item.Item3,
            Basename = $"duration-{index}.mp4", Duration = item.Item2,
        }));
        await db.SaveChangesAsync(); db.ChangeTracker.Clear();
        var durationIds = Enumerable.Range(351, 8).ToArray();
        var searchService = new DuplicateSearchJobService(db, jobs, null!);
        var sameFolderSearch = await searchService.StartAsync(null, null,
            new DuplicateSearchStartRequest("duration", DurationDiff: 0.1), durationIds, CancellationToken.None);
        Check((await db.DuplicateSearches.AsNoTracking().SingleAsync(row => row.Id == sameFolderSearch.SearchId)).MatchType == "durationFolder",
            "Same-folder setting was not persisted with the search.");
        await execution.ExecuteAsync(sameFolderSearch.SearchId, durationIds, new SilentProgress(), CancellationToken.None);
        var sameFolderGroups = await db.DuplicateSearchGroups.AsNoTracking()
            .Where(group => group.SearchId == sameFolderSearch.SearchId)
            .Select(group => group.Items.Select(item => item.VideoId).OrderBy(id => id).ToArray())
            .ToArrayAsync();
        Check(sameFolderGroups.Length == 2 && sameFolderGroups.Any(group => group.SequenceEqual([351, 352]))
            && sameFolderGroups.Any(group => group.SequenceEqual([355, 356])),
            "Same-folder duration search crossed a folder boundary or exceeded its delta.");
        var allFolderSearch = await searchService.StartAsync(null, null,
            new DuplicateSearchStartRequest("duration", DurationDiff: 0.1, CompareSameFolder: false), durationIds, CancellationToken.None);
        await execution.ExecuteAsync(allFolderSearch.SearchId, durationIds, new SilentProgress(), CancellationToken.None);
        var allFolderGroups = await db.DuplicateSearchGroups.AsNoTracking()
            .Where(group => group.SearchId == allFolderSearch.SearchId)
            .Select(group => group.Items.Select(item => item.VideoId).OrderBy(id => id).ToArray())
            .ToArrayAsync();
        Check(allFolderGroups.Length == 2 && allFolderGroups.Any(group => group.SequenceEqual([351, 352, 357, 358]))
            && allFolderGroups.Any(group => group.SequenceEqual([355, 356])),
            "Unrestricted duration search did not compare files across folders.");
        Console.WriteLine("Duration delta, immediate-folder scope and multi-file isolation passed.");

        await db.Database.ExecuteSqlRawAsync("UPDATE videos SET title = CASE WHEN id IN (351,352,353) THEN '  Matching   title  ' ELSE 'x' END, MaxDuration = CASE id WHEN 351 THEN 42 WHEN 352 THEN 42.05 WHEN 353 THEN 42.2 WHEN 354 THEN 42 WHEN 355 THEN 42 ELSE 0 END WHERE id BETWEEN 351 AND 358");
        var titleSearch = await searchService.StartAsync(null, null,
            new DuplicateSearchStartRequest("title", DurationDiff: 0.1, MinimumTitleLength: 10), durationIds, CancellationToken.None);
        db.ChangeTracker.Clear();
        await execution.ExecuteAsync(titleSearch.SearchId, durationIds, new SilentProgress(), CancellationToken.None);
        var titleMatches = await db.DuplicateSearchItems.AsNoTracking()
            .Where(item => item.Group!.SearchId == titleSearch.SearchId).Select(item => item.VideoId).Order().ToArrayAsync();
        Check(titleMatches.SequenceEqual([351, 352]), "Title filters failed to reject short titles, missing durations, or duration chains.");
        Check((await db.DuplicateSearches.AsNoTracking().SingleAsync(row => row.Id == titleSearch.SearchId)).Distance == 10,
            "Minimum title length was not persisted.");
        Console.WriteLine("Title length and bounded duration filters passed.");

        await db.Database.ExecuteSqlRawAsync("UPDATE videos SET title = 'Matching title', MaxDuration = CASE WHEN id=358 THEN 60 ELSE 42 END, ImageBlobId = CASE id WHEN 351 THEN 'cover-a' WHEN 352 THEN 'cover-b' WHEN 353 THEN 'other-cover' WHEN 354 THEN 'other-cover' WHEN 356 THEN 'missing-cover' WHEN 357 THEN 'unreadable-cover' WHEN 358 THEN 'cover-a' ELSE NULL END WHERE id BETWEEN 351 AND 358");
        var covers = new TestCoverBlobs();
        var coverSearch = await searchService.StartAsync(null, null,
            new DuplicateSearchStartRequest("title", DurationDiff: 0.1, MinimumTitleLength: 10, HideDifferentCovers: true), durationIds, CancellationToken.None);
        db.ChangeTracker.Clear();
        Check((await db.DuplicateSearches.AsNoTracking().SingleAsync(row => row.Id == coverSearch.SearchId)).MatchType == "titleCover",
            "Cover filter was not persisted.");
        var cacheDir = Directory.CreateTempSubdirectory("cover-test-").FullName;
        var coverExecution = new DuplicateSearchExecutionService(db, jobs, new CoveConfiguration(), covers, new CoverIndex(cacheDir));
        await coverExecution.ExecuteAsync(coverSearch.SearchId, durationIds, new SilentProgress(), CancellationToken.None);
        var coverGroups = await db.DuplicateSearchGroups.AsNoTracking().Where(group => group.SearchId == coverSearch.SearchId)
            .Select(group => group.Items.Select(item => item.VideoId).OrderBy(id => id).ToArray()).ToArrayAsync();
        Check(coverGroups.Length == 2 && coverGroups.Any(group => group.SequenceEqual([351, 352]))
            && coverGroups.Any(group => group.SequenceEqual([353, 354])),
            "Cover matching lost identical uploads or included different, missing, unreadable, or out-of-duration covers.");
        Check(covers.ReadCount == 5, "Cover contents were read more than once per blob.");
        var unfiltered = await searchService.StartAsync(null, null,
            new DuplicateSearchStartRequest("title", DurationDiff: 0.1, MinimumTitleLength: 10), durationIds, CancellationToken.None);
        await execution.ExecuteAsync(unfiltered.SearchId, durationIds, new SilentProgress(), CancellationToken.None);
        var unfilteredIds = await db.DuplicateSearchItems.AsNoTracking().Where(item => item.Group!.SearchId == unfiltered.SearchId)
            .Select(item => item.VideoId).Order().ToArrayAsync();
        Check(unfilteredIds.SequenceEqual(Enumerable.Range(351, 7)), "Disabled cover filter changed title matches.");
        Console.WriteLine("Optional cover-content filtering, separate uploads, missing covers and duration bounds passed.");

        await db.Database.ExecuteSqlRawAsync("UPDATE videos SET Title = NULL, MaxDuration = 650 WHERE Id = 358");
        var byCover = await searchService.StartAsync(null, null,
            new DuplicateSearchStartRequest("cover", DurationDiff: 0, MinimumTitleLength: 100), durationIds, CancellationToken.None);
        await coverExecution.ExecuteAsync(byCover.SearchId, durationIds, new SilentProgress(), CancellationToken.None);
        var byCoverGroups = await db.DuplicateSearchGroups.AsNoTracking().Where(group => group.SearchId == byCover.SearchId)
            .Select(group => group.Items.Select(item => item.VideoId).OrderBy(id => id).ToArray()).ToArrayAsync();
        Check(byCoverGroups.Length == 2 && byCoverGroups.Any(group => group.SequenceEqual([351, 352, 358]))
            && byCoverGroups.Any(group => group.SequenceEqual([353, 354])), "Cover search depended on title or duration.");

        var index = new CoverIndex(cacheDir);
        var before = covers.ReadCount;
        var cached = await index.ReadAsync(["cover-a", "other-cover"], covers, true, new SilentProgress(), default, prune: true);
        Check(cached.Count == 2 && covers.ReadCount == before, "Cache was not persistent.");
        var original = await index.ReadAsync(["art"], covers, false, new SilentProgress(), default);
        Check(original["art"].Visual == null, "Disabled pHash was calculated.");
        var upgraded = await index.ReadAsync(["art", "art-copy"], covers, true, new SilentProgress(), default);
        Check(upgraded["art"].Exact != upgraded["art-copy"].Exact && upgraded["art"].Visual.HasValue
            && upgraded["art"].Visual == upgraded["art-copy"].Visual, "Visually identical images failed to match.");
        var clusters = DuplicateSearchExecutionService.CoverClusters([([1,2], 0UL), ([3], 255UL), ([4], 511UL)], 8, default)
            .Select(c => c.ToArray()).ToArray();
        Check(clusters.Length == 2 && clusters[0].SequenceEqual([1,2,3]), "Cover similarity chained beyond threshold.");
        var config = new CoveConfiguration { GeneratedPath = cacheDir };
        var screenshot = CoverSources.Screenshot(cacheDir, 355);
        Directory.CreateDirectory(Path.GetDirectoryName(screenshot)!);
        await using (var art = (await covers.GetBlobAsync("art"))!.Value.Stream)
        await using (var output = File.Create(screenshot)) await art.CopyToAsync(output);
        await db.Database.ExecuteSqlRawAsync("UPDATE videos SET ImageBlobId = 'art' WHERE Id = 351");
        var sources = await CoverSources.ResolveAsync(db, config, [351,355], default);
        Check(sources.Saved == 1 && sources.Videos.Count == 2, "Missing screenshot fallback.");
        var combined = await index.ReadAsync(sources.Videos.Values, covers, true, new SilentProgress(), default, sources: sources);
        Check(combined["art"] == combined[sources.Videos[355]] && combined["art"].Visual.HasValue, "Cross-source exact and visual matching failed.");
        var previous = File.GetLastWriteTimeUtc(screenshot);
        await using (var art = (await covers.GetBlobAsync("art-copy"))!.Value.Stream)
        await using (var output = File.Create(screenshot)) await art.CopyToAsync(output);
        File.SetLastWriteTimeUtc(screenshot, previous.AddMinutes(1));
        var changed = await CoverSources.ResolveAsync(db, config, [351,355], default);
        Check(!index.Snapshot(default).ContainsKey(changed.Videos[355]), "Stale screenshot still counted.");
        var refreshed = await index.ReadAsync(changed.Videos.Values, covers, true, new SilentProgress(), default, sources: changed, prune: true);
        Check(refreshed[changed.Videos[355]] == upgraded["art-copy"] && !index.Snapshot(default).ContainsKey(sources.Videos[355]), "Screenshot was not refreshed.");
        Directory.Delete(cacheDir, true);

        var chunks = DuplicateSearchExecutionService.SplitOversizedGroups([Enumerable.Range(1, 1001)]);
        Check(chunks.All(chunk => chunk.Length <= 50 && chunk.Contains(1)), "Large groups did not share a protected keeper.");
        var visual = DuplicateSearchExecutionService.FindPhashGroupsForTests([
            new DuplicatePHashCandidate(1, 10, 0), new DuplicatePHashCandidate(2, 10, 1),
            new DuplicatePHashCandidate(3, 30, 0),
        ], 1, 5);
        Check(visual.Groups.Count == 1 && visual.Groups[0].SequenceEqual([1, 2]), "Visual duration scope changed.");
        await CleanupRegressionTests.RunAsync(db);
        var cancelSearch = new DuplicateSearch { MatchType = "title" };
        db.DuplicateSearches.Add(cancelSearch); await db.SaveChangesAsync();
        using var cancellation = new CancellationTokenSource(); cancellation.Cancel();
        try { await execution.ExecuteAsync(cancelSearch.Id, null, new SilentProgress(), cancellation.Token); throw new Exception("Cancelled search ran."); }
        catch (OperationCanceledException) { }
        Check((await db.DuplicateSearches.AsNoTracking().SingleAsync(row => row.Id == cancelSearch.Id)).Status == DuplicateSearchStatus.Cancelled,
            "Cancelled status was not persisted.");
        Console.WriteLine("Group chunking, pHash duration and cancellation checks passed.");
    }

    private static void Check(bool condition, string message) { if (!condition) throw new InvalidOperationException(message); }
    private sealed class TestCoverBlobs : IBlobService
    {
        public int ReadCount { get; private set; }
        public Task<(Stream Stream, string ContentType)?> GetBlobAsync(string id, CancellationToken ct = default)
        {
            ct.ThrowIfCancellationRequested();
            ReadCount++;
            if (id == "unreadable-cover") throw new IOException("Unreadable cover");
            if (id == "missing-cover") return Task.FromResult<(Stream, string)?>(null);
            if (id.StartsWith("art"))
            {
                using var image = new SixLabors.ImageSharp.Image<SixLabors.ImageSharp.PixelFormats.L8>(32, 32);
                for (int x = 0; x < 32; x++) image[x, x] = new((byte)(x * 7));
                var stream = new MemoryStream();
                image.Save(stream, new SixLabors.ImageSharp.Formats.Png.PngEncoder());
                if (id == "art-copy") stream.WriteByte(0);
                stream.Position = 0;
                return Task.FromResult<(Stream, string)?>((stream, "image/png"));
            }
            var bytes = id == "other-cover" ? new byte[] { 9, 8, 7 } : new byte[] { 1, 2, 3 };
            return Task.FromResult<(Stream, string)?>((new MemoryStream(bytes), "image/jpeg"));
        }
        public Task<string> StoreBlobAsync(Stream data, string contentType, CancellationToken ct = default) => throw new NotSupportedException();
        public Task DeleteBlobAsync(string id, CancellationToken ct = default) => throw new NotSupportedException();
    }

    private sealed class SilentProgress : IJobProgress { public void Report(double progress, string? subTask = null) { } }
    private sealed class CapturingJobs : IJobService
    {
        public JobOwner? Owner { get; private set; }
        public string Enqueue(string type, string description, Func<IJobProgress, CancellationToken, Task> work, bool exclusive = true) => "search-job";
        public string EnqueueOwned(JobOwner owner, string type, string description, Func<IJobProgress, CancellationToken, Task> work,
            string? resultUrl = null, bool exclusive = true) { Owner = owner; return "search-job"; }
        public bool Cancel(string jobId) => false;
        public bool ReorderQueued(string jobId, string? beforeJobId) => false;
        public JobInfo? GetJob(string jobId) => new(jobId, jobId, "", JobStatus.Completed, 1, null, DateTime.UtcNow, DateTime.UtcNow, null);
        public IReadOnlyList<JobInfo> GetAllJobs() => [];
        public IReadOnlyList<JobInfo> GetJobHistory() => [];
    }
}
