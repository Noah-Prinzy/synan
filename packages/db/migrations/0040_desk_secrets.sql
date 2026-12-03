-- 0040 — desk secrets (D-42): one encrypted secret per credential, from which the holder's phone
-- derives the four-digit desk code shown at the wristband desk. Access comes from the schema's
-- default privileges for app_api (0005); app_scan is a member of app_api (GRANT app_api TO app_scan),
-- so the scan connection can read these rows too, as ciphertext: the data keys live only in the API
-- process. app_vault gets no grant here. Rows are written and decrypted only by the API.
CREATE TABLE "credential_desk_secrets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"secret_enc" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credential_desk_secrets_encrypted" CHECK ("credential_desk_secrets"."secret_enc" ~ '^ev1\.[A-Za-z0-9_-]{1,32}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$')
);
--> statement-breakpoint
ALTER TABLE "credential_desk_secrets" ADD CONSTRAINT "credential_desk_secrets_id_credentials_id_fk" FOREIGN KEY ("id") REFERENCES "public"."credentials"("id") ON DELETE cascade ON UPDATE no action;