namespace Cove.DuplicateManager;

public sealed record ClearSettings
{
    public bool Title { get; init; }
    public bool Code { get; init; }
    public bool Details { get; init; }
    public bool Director { get; init; }
    public bool Date { get; init; }
    public bool Studio { get; init; }
    public bool Performers { get; init; }
    public bool Tags { get; init; }
    public bool Urls { get; init; }
    public bool RemoteIds { get; init; }
    public bool Cover { get; init; }
    public bool Organized { get; init; }

    public string[] ProvenanceKeys() => new (bool Clear, string Key)[] {
        (Title, "title"), (Code, "code"), (Details, "details"), (Director, "director"),
        (Date, "date"), (Studio, "studio"), (Performers, "performers"), (Tags, "tags"),
        (Urls, "urls"), (RemoteIds, "remote_ids"), (Cover, "image_url"), (Organized, "organized")
    }.Where(item => item.Clear).Select(item => item.Key).ToArray();
}
