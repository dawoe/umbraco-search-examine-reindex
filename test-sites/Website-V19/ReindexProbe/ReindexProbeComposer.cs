using Umbraco.Cms.Api.Common.OpenApi;
using Umbraco.Cms.Api.Management.OpenApi;
using Umbraco.Cms.Core.Composing;
using Umbraco.Cms.Core.DependencyInjection;
using Umbraco.Cms.Core.Notifications;
using Umbraco.Cms.Core.Search.Indexing;
using Umbraco.Extensions;

namespace Website_V19.ReindexProbe;

/// <summary>
/// Registers the test-only reindex probe used by the E2E freshness spec.
/// </summary>
public sealed class ReindexProbeComposer : IComposer
{
    /// <summary>
    /// The name of the probe's API and OpenAPI document.
    /// </summary>
    public const string ApiName = "reindex-probe";

    /// <inheritdoc />
    public void Compose(IUmbracoBuilder builder)
    {
        builder.Services.AddSingleton<ReindexProbeState>();
        builder.Services.AddTransient<IContentIndexer, ReindexProbeContentIndexer>();
        builder.AddNotificationHandler<IndexRebuildCompletedNotification, ReindexProbeRebuildCompletedHandler>();
        builder.AddBackOfficeOpenApiDocument(
            ApiName,
            document => document
                .WithTitle("Reindex probe (test only)")
                .WithBackOfficeAuthentication());
    }
}
