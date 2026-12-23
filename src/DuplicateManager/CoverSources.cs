using System.Security.Cryptography;
using Cove.Core.Interfaces;
using Cove.Data;
using Microsoft.EntityFrameworkCore;

namespace Cove.DuplicateManager;

internal sealed class CoverSources
{
    internal readonly Dictionary<int,string> Videos = new();
    internal readonly Dictionary<string,string> Files = new();
    internal readonly Dictionary<string,int> Clips = new();
    internal int Total, Saved;

    internal static async Task<CoverSources> ResolveAsync(CoveContext db, CoveConfiguration config,
        int[]? ids, CancellationToken ct, IJobProgress? progress = null)
    {
        var sources = new CoverSources();
        var query = db.Videos.AsNoTracking().Select(v => new { v.Id, v.ImageBlobId, v.ParentVideoId, v.ClipStartSec });
        var total = ids?.Length ?? await query.CountAsync(ct);
        IEnumerable<int[]?> chunks = ids == null ? Enumerable.Repeat<int[]?>(null, 1) : ids.Chunk(4000).Cast<int[]?>();
        foreach (var chunk in chunks)
        {
            var page = chunk == null ? query : query.Where(v => chunk.Contains(v.Id));
            await foreach (var row in page.AsAsyncEnumerable().WithCancellation(ct))
            {
                if (++sources.Total % 2000 == 0)
                    progress?.Report(0.09 * sources.Total / Math.Max(1,total), $"Checking covers for {sources.Total:N0}/{total:N0} videos");
                if (!string.IsNullOrWhiteSpace(row.ImageBlobId))
                {
                    sources.Saved++;
                    sources.Videos[row.Id] = row.ImageBlobId;
                    continue;
                }
                var source = row.ParentVideoId ?? row.Id;
                if (row.ClipStartSec.HasValue)
                {
                    // Cove can extract a clip frame from a sprite. Resolve it through the host
                    // each time because the sprite and timestamped frame can change independently.
                    var clip = $"clip:{row.Id}";
                    sources.Clips[clip] = row.Id;
                    sources.Videos[row.Id] = clip;
                    continue;
                }
                var path = Screenshot(config.GeneratedPath, source);
                var stamp = Stamp(path);
                if (stamp == null) continue;
                var key = $"shot:{source}:{stamp}";
                sources.Files[key] = path;
                sources.Videos[row.Id] = key;
            }
        }
        return sources;
    }

    internal static string Screenshot(string root, int id)
    {
        var shard = Convert.ToHexStringLower(SHA256.HashData(BitConverter.GetBytes(id)))[..2];
        return Path.Combine(root, "screenshots", shard, $"{id}.jpg");
    }

    internal static string? Stamp(string path)
    {
        var file = new FileInfo(path);
        return file.Exists ? $"{file.LastWriteTimeUtc.Ticks}:{file.Length}" : null;
    }

    internal object Coverage(Dictionary<string,CoverIndex.Entry> entries) => new {
        total = Total, saved = Saved, screenshots = Videos.Count - Saved,
        indexed = Videos.Values.Count(entries.ContainsKey),
        visual = Videos.Values.Count(key => entries.GetValueOrDefault(key)?.Visual != null)
    };
}
