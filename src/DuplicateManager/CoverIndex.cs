using System.Security.Cryptography;
using Cove.Core.Interfaces;
using Microsoft.Data.Sqlite;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.Formats;
using SixLabors.ImageSharp.PixelFormats;
using SixLabors.ImageSharp.Processing;

namespace Cove.DuplicateManager;

public sealed class CoverIndex(string directory)
{
    internal record Entry(string Exact, ulong? Visual);
    private readonly SemaphoreSlim gate = new(1);

    internal Dictionary<string, Entry> Snapshot(CancellationToken ct)
    {
        var entries = new Dictionary<string, Entry>();
        var file = Path.Combine(directory, "covers-v1.sqlite");
        if (!File.Exists(file)) return entries;
        using var db = new SqliteConnection(new SqliteConnectionStringBuilder {
            DataSource = file, Pooling = false, Mode = SqliteOpenMode.ReadOnly }.ToString());
        db.Open();
        using var cmd = db.CreateCommand();
        cmd.CommandText = "SELECT id,ph FROM covers";
        using var reader = cmd.ExecuteReader();
        while (reader.Read())
        {
            ct.ThrowIfCancellationRequested();
            entries[reader.GetString(0)] = new("", reader.IsDBNull(1) ? null : unchecked((ulong)reader.GetInt64(1)));
        }
        return entries;
    }

    internal async Task<Dictionary<string, Entry>> ReadAsync(IEnumerable<string> keys, IBlobService blobs,
        bool buildVisual, IJobProgress progress, CancellationToken ct, bool prune = false,
        CoverSources? sources = null, IStreamService? streams = null)
    {
        var ids = keys.Distinct(StringComparer.Ordinal).ToArray();
        var result = new Dictionary<string, Entry>(ids.Length);
        await gate.WaitAsync(ct);
        try
        {
            Directory.CreateDirectory(directory);
            using var db = new SqliteConnection(new SqliteConnectionStringBuilder {
                DataSource = Path.Combine(directory, "covers-v1.sqlite"), Pooling = false }.ToString());
            db.Open();
            using var cmd = db.CreateCommand();
            cmd.CommandText = """
                CREATE TABLE IF NOT EXISTS covers(id TEXT PRIMARY KEY, sha TEXT NOT NULL, ph INTEGER, attempted INTEGER NOT NULL) WITHOUT ROWID;
                CREATE TEMP TABLE live(id TEXT PRIMARY KEY) WITHOUT ROWID;
                """;
            cmd.ExecuteNonQuery();
            int processed = 0, reused = 0, skipped = 0, unavailable = 0;
            foreach (var batch in ids.Chunk(128))
            {
                ct.ThrowIfCancellationRequested();
                cmd.Parameters.Clear();
                for (int i = 0; i < batch.Length; i++) cmd.Parameters.AddWithValue("$k" + i, batch[i]);
                var parameters = string.Join(",", Enumerable.Range(0, batch.Length).Select(i => "$k" + i));
                cmd.CommandText = $"SELECT id,sha,ph,attempted FROM covers WHERE id IN ({parameters})";
                var pending = new List<(string Id, Entry Value)>();
                using (var reader = cmd.ExecuteReader())
                    while (reader.Read())
                    {
                        if (buildVisual && reader.GetInt32(3) == 0) continue;
                        if (sources?.Clips.ContainsKey(reader.GetString(0)) == true) continue;
                        result[reader.GetString(0)] = new(reader.GetString(1), reader.IsDBNull(2) ? null : unchecked((ulong)reader.GetInt64(2)));
                        reused++;
                    }
                foreach (var id in batch)
                {
                    ct.ThrowIfCancellationRequested();
                    if (!result.ContainsKey(id))
                    {
                        var entry = await ComputeAsync(blobs, id, buildVisual, sources, streams, ct);
                        if (entry != null)
                        {
                            result[id] = entry;
                            pending.Add((id, entry));
                        }
                        else skipped++;
                    }
                    if (buildVisual && result.TryGetValue(id, out var item) && item.Visual == null) unavailable++;
                    processed++;
                    if (processed % 32 == 0 || processed == ids.Length)
                        progress.Report(0.1 + 0.65 * processed / ids.Length,
                            $"Covers {processed:N0}/{ids.Length:N0} | {reused:N0} reused | {skipped:N0} skipped | {unavailable:N0} exact only");
                }
                if (pending.Count == 0 && !prune) continue;
                using var tx = db.BeginTransaction();
                cmd.Transaction = tx;
                if (prune)
                {
                    cmd.CommandText = $"INSERT INTO live VALUES ({parameters.Replace(",", "),(")})";
                    cmd.ExecuteNonQuery();
                }
                cmd.CommandText = "INSERT OR REPLACE INTO covers VALUES ($id,$sha,$ph,$attempted)";
                foreach (var (id, value) in pending)
                {
                    cmd.Parameters.Clear();
                    cmd.Parameters.AddWithValue("$id", id);
                    cmd.Parameters.AddWithValue("$sha", value.Exact);
                    cmd.Parameters.AddWithValue("$ph", value.Visual is ulong ph ? unchecked((long)ph) : DBNull.Value);
                    cmd.Parameters.AddWithValue("$attempted", buildVisual);
                    cmd.ExecuteNonQuery();
                }
                tx.Commit();
                cmd.Transaction = null;
            }
            if (prune)
            {
                ct.ThrowIfCancellationRequested();
                cmd.Parameters.Clear();
                cmd.CommandText = "DELETE FROM covers WHERE id NOT IN (SELECT id FROM live)";
                cmd.ExecuteNonQuery();
            }
            return result;
        }
        finally { gate.Release(); }
    }

    private static async Task<Entry?> ComputeAsync(IBlobService blobs, string id, bool visual, CoverSources? sources, IStreamService? streams, CancellationToken ct)
    {
        try
        {
            Stream? input;
            if (sources != null && sources.Files.TryGetValue(id, out var path))
            {
                input = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete,
                    65536, FileOptions.SequentialScan | FileOptions.Asynchronous);
            }
            else if (sources != null && sources.Clips.TryGetValue(id, out var clipId))
                input = streams == null ? null : (await streams.GetVideoScreenshot(clipId, null, ct))?.stream;
            else
                input = (await blobs.GetBlobAsync(id, ct))?.Stream;
            if (input == null) return null;
            await using var stream = input;
            var sha = Convert.ToHexString(await SHA256.HashDataAsync(stream, ct));
            if (sources != null && sources.Files.TryGetValue(id, out var shot)
                && (CoverSources.Stamp(shot) is not string stamp || !id.EndsWith(":" + stamp, StringComparison.Ordinal))) return null;
            if (!visual || !stream.CanSeek) return new(sha, null);
            stream.Position = 0;
            try
            {
                using var image = await Image.LoadAsync<L8>(new DecoderOptions {
                    MaxFrames = 1, TargetSize = new Size(128, 128) }, stream, ct);
                image.Mutate(op => op.AutoOrient().Resize(32, 32));
                return new(sha, PerceptualHash(image));
            }
            catch (Exception ex) when (ex is ImageFormatException or NotSupportedException or ArgumentException)
            {
                return new(sha, null);
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return null; }
    }

    private static readonly double[,] Basis = MakeBasis();
    private static double[,] MakeBasis()
    {
        var basis = new double[8,32];
        for (int k = 0; k < 8; k++)
            for (int x = 0; x < 32; x++)
                basis[k,x] = Math.Cos(Math.PI * (2*x+1) * k / 64) * (k == 0 ? Math.Sqrt(0.5) : 1);
        return basis;
    }

    // Separable DCT, retaining only the low-frequency 8x8 block.
    internal static ulong PerceptualHash(Image<L8> image)
    {
        var rows = new double[32,8];
        var coefficients = new double[64];
        for (int y = 0; y < 32; y++)
            for (int x = 0; x < 32; x++)
            {
                var pixel = image[x,y].PackedValue;
                for (int u = 0; u < 8; u++) rows[y,u] += pixel * Basis[u,x];
            }
        for (int v = 0; v < 8; v++)
            for (int u = 0; u < 8; u++)
                for (int y = 0; y < 32; y++)
                    coefficients[v*8+u] += rows[y,u] * Basis[v,y];
        var median = coefficients.Order().ElementAt(31);
        ulong hash = 0;
        for (int i = 0; i < 64; i++)
            if (coefficients[i] > median) hash |= 1UL << i;
        return hash;
    }
}
