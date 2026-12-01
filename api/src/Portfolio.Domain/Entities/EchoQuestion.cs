namespace Portfolio.Domain.Entities;

/// <summary>
/// A question a visitor asked Echo, and what it answered, shown only in the studio. Kept like visits:
/// no name, no IP address, no cookie; just the words, when, and the visitor's country and device.
/// </summary>
public class EchoQuestion
{
    public long Id { get; set; }
    public DateTime At { get; set; }
    public string Question { get; set; } = "";
    /// <summary>The answer as plain text, shortened.</summary>
    public string Answer { get; set; } = "";
    /// <summary>"rules" (built-in answers), "ai" (Gemini) or "suggestion" (a suggested question was tapped).</summary>
    public string AnsweredBy { get; set; } = "rules";
    /// <summary>The visit's random per-tab id, to group one conversation.</summary>
    public string Session { get; set; } = "";
    public string Country { get; set; } = "";
    public string Device { get; set; } = "";
}
