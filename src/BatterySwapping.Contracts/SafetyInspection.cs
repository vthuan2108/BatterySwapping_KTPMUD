namespace BatterySwapping.Contracts;

public static class SafetyInspection
{
    public static bool IsComplete(string? report)
    {
        if (string.IsNullOrWhiteSpace(report) || report.Length > 1000) return false;
        var parts = report.Split(new[] { "Nguyên nhân:", "Thao tác:", "Kết quả:" }, StringSplitOptions.None);
        return parts.Length == 4 && parts[0].Trim().Length == 0 && parts.Skip(1).All(p => p.Trim().Length >= 5);
    }
}
