using Umbraco.Cms.Core.Events;
using Umbraco.Cms.Core.Notifications;

namespace Website_V19.ReindexProbe;

/// <summary>
/// Counts completed index rebuilds, so the E2E suite can wait for Umbraco's built-in rebuild to finish.
/// </summary>
public sealed class ReindexProbeRebuildCompletedHandler : INotificationHandler<IndexRebuildCompletedNotification>
{
    private readonly ReindexProbeState state;

    /// <summary>
    /// Initializes a new instance of the <see cref="ReindexProbeRebuildCompletedHandler"/> class.
    /// </summary>
    /// <param name="state">The probe state.</param>
    public ReindexProbeRebuildCompletedHandler(ReindexProbeState state) => this.state = state;

    /// <inheritdoc />
    public void Handle(IndexRebuildCompletedNotification notification)
        => this.state.RecordCompletedRebuild(notification.IndexAlias);
}
