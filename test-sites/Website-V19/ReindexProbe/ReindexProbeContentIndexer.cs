using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Search.Indexing;

namespace Website_V19.ReindexProbe;

/// <summary>
/// Test-only content indexer that adds a <c>reindexProbe</c> field carrying the current probe value,
/// so the E2E suite can tell whether an index holds fresh or cached values.
/// </summary>
public sealed class ReindexProbeContentIndexer : IContentIndexer
{
    /// <summary>
    /// The name of the index field the probe writes.
    /// </summary>
    public const string FieldName = "reindexProbe";

    private readonly ReindexProbeState state;

    /// <summary>
    /// Initializes a new instance of the <see cref="ReindexProbeContentIndexer"/> class.
    /// </summary>
    /// <param name="state">The probe state.</param>
    public ReindexProbeContentIndexer(ReindexProbeState state) => this.state = state;

    /// <inheritdoc />
    public Task<IEnumerable<IndexField>> GetIndexFieldsAsync(IContentBase content, string?[] cultures, bool published, CancellationToken cancellationToken)
    {
        this.state.RecordIndexerCall(content.Key);
        return Task.FromResult<IEnumerable<IndexField>>(
        [
            new IndexField(FieldName, new IndexValue { Keywords = [this.state.Value] }, null, null),
        ]);
    }
}
