CREATE TABLE "private_files" (
  "key" TEXT PRIMARY KEY,
  "data" BYTEA NOT NULL CHECK (octet_length("data") <= 10485760)
);
