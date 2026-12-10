namespace BatterySwapping.Core;

// Initial reset snapshot only. Keep the profile in sync with Web3D bmsModel.js.
public static class SimulationCharging
{
    static readonly (decimal Soc, decimal Voltage)[] CellCurve =
    [
        (0,2.5m), (5,3.1m), (10,3.2m), (20,3.25m), (50,3.3m),
        (80,3.35m), (90,3.4m), (95,3.45m), (98,3.52m), (99,3.58m), (100,3.65m)
    ];

    public static (decimal Current, decimal Voltage) Initial(decimal soc, decimal soh, decimal capacity, bool blocked)
    {
        soc = Math.Clamp(soc, 0, 100);
        decimal restVoltage = 23 * CellCurve[^1].Voltage;
        for (int i = 1; i < CellCurve.Length; i++)
        {
            var low = CellCurve[i - 1];
            var high = CellCurve[i];
            if (soc > high.Soc) continue;
            restVoltage = 23 * (low.Voltage + (high.Voltage - low.Voltage) * (soc - low.Soc) / (high.Soc - low.Soc));
            break;
        }
        decimal design = capacity > 0 ? capacity : 30;
        decimal resistance = .08m / Math.Max(.5m, Math.Clamp(soh, 0, 100) / 100);
        decimal current = blocked || soh <= 0 || soc >= 100 ? 0
            : Math.Min(Math.Min(15, .5m * design), Math.Max(0, (83.95m - restVoltage) / resistance));
        return (current, Math.Min(83.95m, restVoltage + current * resistance));
    }
}
