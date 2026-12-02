SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF COL_LENGTH('dbo.BssSlotCooldowns', 'LastHotAt') IS NULL
    ALTER TABLE dbo.BssSlotCooldowns ADD LastHotAt datetimeoffset NULL;

IF COL_LENGTH('dbo.BssSlotCooldowns', 'StableUnder35Since') IS NULL
    ALTER TABLE dbo.BssSlotCooldowns ADD StableUnder35Since datetimeoffset NULL;

IF COL_LENGTH('dbo.BssSlotCooldowns', 'EmergencyCutoff') IS NULL
    ALTER TABLE dbo.BssSlotCooldowns ADD EmergencyCutoff bit NOT NULL CONSTRAINT DF_BssSlotCooldowns_Emergency DEFAULT 0;

IF COL_LENGTH('dbo.BssBatteryThermalState', 'PermanentLock') IS NULL
    ALTER TABLE dbo.BssBatteryThermalState ADD PermanentLock bit NOT NULL CONSTRAINT DF_BssThermal_Permanent DEFAULT 0;

IF COL_LENGTH('dbo.BssBatteryThermalState', 'EmergencyShutdown') IS NULL
    ALTER TABLE dbo.BssBatteryThermalState ADD EmergencyShutdown bit NOT NULL CONSTRAINT DF_BssThermal_Emergency DEFAULT 0;

COMMIT;
