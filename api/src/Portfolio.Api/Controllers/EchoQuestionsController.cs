using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Portfolio.Api.Contracts;
using Portfolio.Api.Services;
using Portfolio.Domain.Entities;
using Portfolio.Infrastructure.Persistence;

namespace Portfolio.Api.Controllers;

/// <summary>
/// The questions visitors ask Echo, so the studio can show what people want to know. Only the studio can
/// read them. The same people are skipped as for visits: bots, data-centre browsers and the studio owner.
/// </summary>
[ApiController]
public class EchoQuestionsController(AppDbContext db) : ControllerBase
{
    private static readonly HashSet<string> AnsweredByKinds = ["rules", "ai", "suggestion"];
    /// <summary>Same as visits: about 13 months.</summary>
    private static readonly TimeSpan Keep = TimeSpan.FromDays(400);

    [HttpPost("api/echo/log")]
    [EnableRateLimiting("track")]
    public async Task<IActionResult> Log(EchoLogRequest body, CancellationToken ct)
    {
        var ua = Request.Headers.UserAgent.ToString();
        if (VisitTracker.IsBot(ua) || Request.Cookies.ContainsKey(SessionCookie.Name)) return NoContent();
        var networkCountry = VisitTracker.Country(Request.Headers["X-Visitor-Country"].ToString());
        if (VisitTracker.IsDataCentreVisit(Request.Headers["X-Visitor-Org"].ToString(), networkCountry, body.Tz))
            return NoContent();

        var question = Clean(body.Question, 500);
        if (question.Length == 0) return NoContent();
        var answeredBy = (body.AnsweredBy ?? "").Trim().ToLowerInvariant();
        if (!AnsweredByKinds.Contains(answeredBy)) answeredBy = "rules";

        db.EchoQuestions.Add(new EchoQuestion
        {
            At = DateTime.UtcNow,
            Question = question,
            Answer = Clean(body.Answer, 1000),
            AnsweredBy = answeredBy,
            Session = VisitTracker.Session(body.Session),
            Country = VisitTracker.Country(networkCountry, body.Tz),
            Device = VisitTracker.Device(ua),
        });
        await db.SaveChangesAsync(ct);

        if (Random.Shared.Next(200) == 0)
        {
            var cutoff = DateTime.UtcNow - Keep;
            await db.EchoQuestions.Where(q => q.At < cutoff).ExecuteDeleteAsync(ct);
        }
        return NoContent();
    }

    /// <summary>Recent questions, newest first, with the most asked ones and how they were answered.</summary>
    [HttpGet("api/admin/echo/questions")]
    [Authorize(Roles = "admin")]
    public async Task<IActionResult> List([FromQuery] int days = 30, [FromQuery] int take = 300, CancellationToken ct = default)
    {
        days = Math.Clamp(days, 1, 400);
        take = Math.Clamp(take, 1, 1000);
        var since = DateTime.UtcNow.Date.AddDays(1 - days);
        var rows = await db.EchoQuestions.AsNoTracking().Where(q => q.At >= since)
            .OrderByDescending(q => q.At)
            .Select(q => new { q.At, q.Question, q.Answer, q.AnsweredBy, q.Session, q.Country, q.Device })
            .ToListAsync(ct);

        return Ok(new
        {
            total = rows.Count,
            conversations = rows.Select(r => r.Session.Length > 0 ? r.Session : r.At.ToString("O")).Distinct().Count(),
            answeredBy = rows.GroupBy(r => r.AnsweredBy).ToDictionary(g => g.Key, g => g.Count()),
            // The questions people type most, ignoring case and punctuation (tapped suggestions left out).
            top = rows.Where(r => r.AnsweredBy != "suggestion")
                .GroupBy(r => Normalise(r.Question))
                .Where(g => g.Key.Length > 0)
                .Select(g => new { question = g.First().Question, n = g.Count() })
                .Where(x => x.n > 1)
                .OrderByDescending(x => x.n).Take(10),
            items = rows.Take(take).Select(r => new
            {
                at = r.At,
                question = r.Question,
                answer = r.Answer,
                answeredBy = r.AnsweredBy,
                country = r.Country,
                device = r.Device,
                conversation = r.Session,
            }),
        });
    }

    /// <summary>Deletes every saved question.</summary>
    [HttpDelete("api/admin/echo/questions")]
    [Authorize(Roles = "admin")]
    public async Task<IActionResult> Clear(CancellationToken ct) =>
        Ok(new { deleted = await db.EchoQuestions.ExecuteDeleteAsync(ct) });

    private static string Clean(string? s, int max)
    {
        var t = string.Join(' ', (s ?? "").Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        t = new string(t.Where(c => !char.IsControl(c)).ToArray());
        return t.Length > max ? t[..max] : t;
    }

    private static string Normalise(string q) =>
        new string(q.ToLowerInvariant().Where(c => char.IsLetterOrDigit(c) || c == ' ').ToArray()).Trim();
}
