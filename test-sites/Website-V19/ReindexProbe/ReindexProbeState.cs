using System.Collections.Concurrent;

namespace Website_V19.ReindexProbe;

/// <summary>
/// Test-only state for the reindex probe: the value every document's <c>reindexProbe</c> field
/// carries, and how many built-in index rebuilds have completed per index alias.
/// </summary>
public sealed class ReindexProbeState
{
    private readonly ConcurrentDictionary<string, int> completedRebuilds = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentDictionary<Guid, int> indexerCalls = new();
    private volatile string value = "initial";

    /// <summary>
    /// Gets or sets the value the probe indexer writes into the <c>reindexProbe</c> field.
    /// </summary>
    public string Value
    {
        get => this.value;
        set => this.value = value;
    }

    /// <summary>
    /// Gets how many rebuilds of the index have completed since the site started.
    /// </summary>
    /// <param name="indexAlias">The index alias.</param>
    /// <returns>The number of completed rebuilds.</returns>
    public int GetCompletedRebuilds(string indexAlias)
        => this.completedRebuilds.TryGetValue(indexAlias, out var count) ? count : 0;

    /// <summary>
    /// Records a completed rebuild of the index.
    /// </summary>
    /// <param name="indexAlias">The index alias.</param>
    public void RecordCompletedRebuild(string indexAlias)
        => this.completedRebuilds.AddOrUpdate(indexAlias, 1, (_, count) => count + 1);

    /// <summary>
    /// Gets how often the probe indexer has collected index values for the content item since the
    /// site started. Values served from Umbraco Search's cache never reach the indexer.
    /// </summary>
    /// <param name="contentKey">The content key.</param>
    /// <returns>The number of indexer calls.</returns>
    public int GetIndexerCalls(Guid contentKey)
        => this.indexerCalls.TryGetValue(contentKey, out var count) ? count : 0;

    /// <summary>
    /// Records that the probe indexer collected index values for the content item.
    /// </summary>
    /// <param name="contentKey">The content key.</param>
    public void RecordIndexerCall(Guid contentKey)
        => this.indexerCalls.AddOrUpdate(contentKey, 1, (_, count) => count + 1);
}
