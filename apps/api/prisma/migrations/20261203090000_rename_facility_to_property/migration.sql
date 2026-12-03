-- Renames the "facility" unit to "property" (owner decision 2026-12-03).
-- Pure renames: data, keys and relations are kept.

-- Tables
ALTER TABLE "facilities" RENAME TO "properties";
ALTER TABLE "hub_facilities" RENAME TO "hub_properties";

-- Columns
ALTER TABLE "departments" RENAME COLUMN "facility_id" TO "property_id";
ALTER TABLE "hub_properties" RENAME COLUMN "facility_id" TO "property_id";

-- Primary keys
ALTER TABLE "properties" RENAME CONSTRAINT "facilities_pkey" TO "properties_pkey";
ALTER TABLE "hub_properties" RENAME CONSTRAINT "hub_facilities_pkey" TO "hub_properties_pkey";

-- Foreign keys
ALTER TABLE "properties" RENAME CONSTRAINT "facilities_division_id_fkey" TO "properties_division_id_fkey";
ALTER TABLE "properties" RENAME CONSTRAINT "facilities_organization_id_fkey" TO "properties_organization_id_fkey";
ALTER TABLE "departments" RENAME CONSTRAINT "departments_facility_id_fkey" TO "departments_property_id_fkey";
ALTER TABLE "hub_properties" RENAME CONSTRAINT "hub_facilities_hub_id_fkey" TO "hub_properties_hub_id_fkey";
ALTER TABLE "hub_properties" RENAME CONSTRAINT "hub_facilities_facility_id_fkey" TO "hub_properties_property_id_fkey";

-- Indexes
ALTER INDEX "facilities_organization_id_idx" RENAME TO "properties_organization_id_idx";
ALTER INDEX "facilities_division_id_code_key" RENAME TO "properties_division_id_code_key";
ALTER INDEX "departments_facility_id_code_key" RENAME TO "departments_property_id_code_key";
ALTER INDEX "hub_facilities_facility_id_idx" RENAME TO "hub_properties_property_id_idx";

-- Audit entries keep working with the new action/entity names. Snapshots (before/after
-- JSON) are left as recorded.
UPDATE "audit_logs" SET "entity_type" = 'PROPERTY' WHERE "entity_type" = 'FACILITY';
UPDATE "audit_logs" SET "action" = replace("action", 'facility.', 'property.') WHERE "action" LIKE 'facility.%';
UPDATE "audit_logs" SET "action" = 'hub.properties_replaced' WHERE "action" = 'hub.facilities_replaced';
