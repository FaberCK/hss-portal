-- Phase 6a (plan.md section 13): department catalog per organization, property
-- assignments, user EID and e-mail change tokens.
--
-- Hand-written to keep data: every former per-property department becomes a
-- `property_departments` row with the SAME id, so memberships, DEPARTMENT grants
-- (`user_subsystem_grants.scope_id`) and audit history keep pointing at the same unit.
-- Catalog departments are merged by (organization_id, code): the name comes from the
-- oldest row, the department is ACTIVE if any live row was, and deleted only if every
-- row was.

-- 1. Catalog rows, computed from the per-property departments.
CREATE TEMPORARY TABLE "_department_catalog" AS
SELECT
    gen_random_uuid() AS "id",
    d."organization_id",
    d."code",
    (ARRAY_AGG(d."name" ORDER BY d."created_at", d."id"))[1] AS "name",
    CASE WHEN BOOL_OR(d."deleted_at" IS NULL AND d."status" = 'ACTIVE')
         THEN 'ACTIVE' ELSE 'INACTIVE' END AS "status",
    MIN(d."created_at") AS "created_at",
    MAX(d."updated_at") AS "updated_at",
    CASE WHEN BOOL_OR(d."deleted_at" IS NULL) THEN NULL ELSE MAX(d."deleted_at") END AS "deleted_at"
FROM "departments" d
GROUP BY d."organization_id", d."code";

-- 2. Assignments, keeping the old department ids.
CREATE TABLE "property_departments" (
    "id" UUID NOT NULL,
    "property_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "department_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),
    CONSTRAINT "property_departments_pkey" PRIMARY KEY ("id")
);

INSERT INTO "property_departments"
    ("id", "property_id", "organization_id", "department_id", "created_at", "updated_at", "deleted_at")
SELECT d."id", d."property_id", d."organization_id", c."id", d."created_at", d."updated_at", d."deleted_at"
FROM "departments" d
JOIN "_department_catalog" c ON c."organization_id" = d."organization_id" AND c."code" = d."code";

-- 3. Memberships point at assignments (same ids, so only the column is renamed).
ALTER TABLE "user_department_memberships" DROP CONSTRAINT "user_department_memberships_department_id_fkey";
DROP INDEX "user_department_memberships_department_id_idx";
DROP INDEX "user_department_memberships_user_id_department_id_key";
ALTER TABLE "user_department_memberships" RENAME COLUMN "department_id" TO "property_department_id";
CREATE INDEX "user_department_memberships_property_department_id_idx" ON "user_department_memberships"("property_department_id");
CREATE UNIQUE INDEX "user_department_memberships_user_id_property_department_id_key" ON "user_department_memberships"("user_id", "property_department_id");

-- 4. `departments` becomes the catalog. `parent_department_id` was always null, so the
--    self-reference does not block deleting the old rows.
ALTER TABLE "departments" DROP CONSTRAINT "departments_property_id_fkey";
DROP INDEX "departments_organization_id_idx";
DROP INDEX "departments_property_id_code_key";
DELETE FROM "departments";
ALTER TABLE "departments" DROP COLUMN "property_id";
INSERT INTO "departments"
    ("id", "organization_id", "parent_department_id", "name", "code", "status", "created_at", "updated_at", "deleted_at")
SELECT "id", "organization_id", NULL, "name", "code", "status"::"unit_status", "created_at", "updated_at", "deleted_at"
FROM "_department_catalog";
CREATE UNIQUE INDEX "departments_organization_id_code_key" ON "departments"("organization_id", "code");
DROP TABLE "_department_catalog";

-- 5. Assignment indexes and foreign keys.
CREATE INDEX "property_departments_department_id_idx" ON "property_departments"("department_id");
CREATE INDEX "property_departments_organization_id_idx" ON "property_departments"("organization_id");
CREATE UNIQUE INDEX "property_departments_property_id_department_id_key" ON "property_departments"("property_id", "department_id");
ALTER TABLE "property_departments" ADD CONSTRAINT "property_departments_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "property_departments" ADD CONSTRAINT "property_departments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "property_departments" ADD CONSTRAINT "property_departments_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "user_department_memberships" ADD CONSTRAINT "user_department_memberships_property_department_id_fkey" FOREIGN KEY ("property_department_id") REFERENCES "property_departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 6. EID: nullable in the database only for accounts created before Phase 6a.
ALTER TABLE "users" ADD COLUMN "eid" TEXT;
CREATE UNIQUE INDEX "users_eid_key" ON "users"("eid");

-- 7. E-mail change confirmations.
CREATE TABLE "email_change_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "new_email" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "requested_by" UUID,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "email_change_tokens_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "email_change_tokens_token_hash_key" ON "email_change_tokens"("token_hash");
CREATE INDEX "email_change_tokens_user_id_idx" ON "email_change_tokens"("user_id");
ALTER TABLE "email_change_tokens" ADD CONSTRAINT "email_change_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "email_change_tokens" ADD CONSTRAINT "email_change_tokens_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
