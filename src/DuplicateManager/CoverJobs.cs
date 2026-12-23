using Cove.Core.Auth;
using Cove.Core.Events;
using Cove.Sdk;
using Cove.Core.Interfaces;
using Cove.Data;
using Cove.Plugins;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Cove.DuplicateManager;

public sealed partial class DuplicateManagerExtension
{
    private IDisposable? subscription;
    private CancellationTokenSource? debounce;
    private readonly object sync = new();
    private string? activeIndex;
    private bool stopped;

    public Task InitializeAsync(IServiceProvider services, CancellationToken ct = default)
    {
        var bus = services.GetRequiredService<IEventBus>();
        var jobs = services.GetRequiredService<IJobService>();
        var scopes = services.GetRequiredService<IServiceScopeFactory>();
        stopped = false;
        subscription?.Dispose();
        subscription = bus.Subscribe(evt =>
        {
            if (!ShouldRefresh(evt, jobs)) return;
            lock (sync)
            {
                if (stopped) return;
                debounce?.Cancel();
                debounce = new();
                _ = RefreshLaterAsync(jobs, scopes, debounce);
            }
        });
        return Task.CompletedTask;
    }

    internal static bool ShouldRefresh(CoveEvent evt, IJobService jobs)
    {
        if (evt.Type is EventType.VideoUpdated or EventType.VideoCreated or EventType.VideoDeleted) return true;
        if (evt.Type != EventType.ScanCompleted) return false;
        if (evt is not JobEvent job) return true;
        var type = jobs.GetJob(job.JobId)?.Type.ToLowerInvariant();
        return type != null && (type == "scan" || type.Contains("identif") || type.Contains("scrap"));
    }

    private async Task RefreshLaterAsync(IJobService jobs, IServiceScopeFactory scopes, CancellationTokenSource delay)
    {
        try
        {
            await Task.Delay(TimeSpan.FromSeconds(15), delay.Token);
            var settings = await LoadSettingsAsync(delay.Token);
            if (settings.AutoUpdateCoverIndex && !delay.IsCancellationRequested)
                QueueIndex(jobs, scopes, null, true);
        }
        catch (OperationCanceledException) when (delay.IsCancellationRequested) { }
        finally
        {
            lock (sync) if (debounce == delay) debounce = null;
            delay.Dispose();
        }
    }

    public Task ShutdownAsync(CancellationToken ct = default)
    {
        lock (sync)
        {
            stopped = true;
            debounce?.Cancel();
            subscription?.Dispose();
        }
        return Task.CompletedTask;
    }

    private string QueueIndex(IJobService jobs, IServiceScopeFactory scopes, JobOwner? owner, bool automatic)
    {
        lock (sync)
        {
            if (stopped) throw new InvalidOperationException("Extension is stopping.");
            if (activeIndex != null && jobs.GetJob(activeIndex)?.Status == JobStatus.Pending) return activeIndex;
            return activeIndex = jobs.EnqueueFor(owner, "duplicate-cover-index", "Updating duplicate cover index", async (progress, token) =>
            {
                var settings = await LoadSettingsAsync(token);
                if (automatic && !settings.AutoUpdateCoverIndex) return;
                await using var scope = scopes.CreateAsyncScope();
                var services = scope.ServiceProvider;
                progress.Report(0.01, "Reading saved cover IDs");
                var ids = await services.GetRequiredService<CoveContext>().Videos.AsNoTracking()
                    .Where(v => v.ImageBlobId != null && v.ImageBlobId != "")
                    .Select(v => v.ImageBlobId!).Distinct().ToListAsync(token);
                var entries = await services.GetRequiredService<CoverIndex>().ReadAsync(ids,
                    services.GetRequiredService<IBlobService>(), settings.BuildCoverPhashIndex, progress, token, prune: true);
                progress.Report(1, $"{entries.Count:N0} exact · {entries.Values.Count(e => e.Visual.HasValue):N0} pHashes · {ids.Count - entries.Count:N0} skipped");
            });
        }
    }

    private void MapCoverJobs(IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/ext/duplicate-manager/cover-index", (HttpContext http) =>
        {
            var services = http.RequestServices;
            var owner = JobOwner.FromPrincipal(services.GetRequiredService<ICurrentPrincipalAccessor>().Current);
            var jobId = QueueIndex(services.GetRequiredService<IJobService>(), services.GetRequiredService<IServiceScopeFactory>(), owner, false);
            return Results.Accepted(value: new { jobId });
        }).RequireCovePermission("videos.read").RequireCovePermission("jobs.run");
    }
}
