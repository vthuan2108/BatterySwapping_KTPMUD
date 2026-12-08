IF OBJECT_ID('dbo.BssIdentifierAudit') IS NULL
BEGIN
 CREATE TABLE dbo.BssIdentifierAudit(
  RequestId varchar(36) NOT NULL PRIMARY KEY,
  CustomerId int NOT NULL REFERENCES dbo.KhachHang(MaKH),
  Method varchar(4) NOT NULL,
  Action varchar(6) NOT NULL,
  Code varchar(128) NULL,
  ActorId int NOT NULL,
  CreatedAt datetimeoffset NOT NULL DEFAULT SYSDATETIMEOFFSET()
 );
END;
