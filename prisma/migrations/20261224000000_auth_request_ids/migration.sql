CREATE TABLE "auth_request_ids" (
    "request_id" UUID PRIMARY KEY,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "auth_request_ids_received_at_idx" ON "auth_request_ids" ("received_at");
