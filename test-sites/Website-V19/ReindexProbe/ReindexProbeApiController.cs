using Asp.Versioning;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Umbraco.Cms.Api.Common.Attributes;
using Umbraco.Cms.Api.Management.Controllers;
using Umbraco.Cms.Web.Common.Authorization;
using Umbraco.Cms.Web.Common.Routing;

namespace Website_V19.ReindexProbe;

/// <summary>
/// Test-only API to drive the reindex probe from the E2E suite.
/// </summary>
[ApiController]
[ApiVersion("1.0")]
[BackOfficeRoute(ReindexProbeComposer.ApiName + "/api/v{version:apiVersion}")]
[Authorize(Policy = AuthorizationPolicies.SectionAccessSettings)]
[MapToApi(ReindexProbeComposer.ApiName)]
public sealed class ReindexProbeApiController : ManagementApiControllerBase
{
    private readonly ReindexProbeState state;

    /// <summary>
    /// Initializes a new instance of the <see cref="ReindexProbeApiController"/> class.
    /// </summary>
    /// <param name="state">The probe state.</param>
    public ReindexProbeApiController(ReindexProbeState state) => this.state = state;

    /// <summary>
    /// Sets the value the probe indexer writes.
    /// </summary>
    /// <param name="model">The new value.</param>
    /// <returns>OK.</returns>
    [HttpPut("value")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public IActionResult SetValue(ReindexProbeValueModel model)
    {
        this.state.Value = model.Value;
        return this.Ok();
    }

    /// <summary>
    /// Gets how many rebuilds of the index have completed since the site started.
    /// </summary>
    /// <param name="indexAlias">The index alias.</param>
    /// <returns>The count.</returns>
    [HttpGet("rebuilds/{indexAlias}")]
    [ProducesResponseType<ReindexProbeRebuildsModel>(StatusCodes.Status200OK)]
    public IActionResult GetCompletedRebuilds(string indexAlias)
        => this.Ok(new ReindexProbeRebuildsModel(this.state.GetCompletedRebuilds(indexAlias)));

    /// <summary>
    /// Gets how often the probe indexer has collected index values for the content item.
    /// </summary>
    /// <param name="contentKey">The content key.</param>
    /// <returns>The count.</returns>
    [HttpGet("indexer-calls/{contentKey:guid}")]
    [ProducesResponseType<ReindexProbeIndexerCallsModel>(StatusCodes.Status200OK)]
    public IActionResult GetIndexerCalls(Guid contentKey)
        => this.Ok(new ReindexProbeIndexerCallsModel(this.state.GetIndexerCalls(contentKey)));
}

/// <summary>
/// Response of <see cref="ReindexProbeApiController.GetIndexerCalls"/>.
/// </summary>
/// <param name="Calls">The number of indexer calls.</param>
public sealed record ReindexProbeIndexerCallsModel(int Calls);

/// <summary>
/// Request body for <see cref="ReindexProbeApiController.SetValue"/>.
/// </summary>
/// <param name="Value">The probe value.</param>
public sealed record ReindexProbeValueModel(string Value);

/// <summary>
/// Response of <see cref="ReindexProbeApiController.GetCompletedRebuilds"/>.
/// </summary>
/// <param name="Completed">The number of completed rebuilds.</param>
public sealed record ReindexProbeRebuildsModel(int Completed);
