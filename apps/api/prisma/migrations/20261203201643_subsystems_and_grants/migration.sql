-- CreateEnum
CREATE TYPE "subsystem_status" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "grant_scope_type" AS ENUM ('ORGANIZATION', 'DIVISION', 'PROPERTY', 'HUB', 'DEPARTMENT');

-- CreateTable
CREATE TABLE "subsystems" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name_key" TEXT NOT NULL,
    "description_key" TEXT,
    "icon" TEXT,
    "base_path" TEXT NOT NULL,
    "status" "subsystem_status" NOT NULL DEFAULT 'ACTIVE',
    "supported_scopes" "grant_scope_type"[],
    "registered" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subsystems_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subsystem_permissions" (
    "id" UUID NOT NULL,
    "subsystem_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name_key" TEXT NOT NULL,
    "description_key" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subsystem_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subsystem_roles" (
    "id" UUID NOT NULL,
    "subsystem_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name_key" TEXT NOT NULL,
    "is_system" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subsystem_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subsystem_role_permissions" (
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,

    CONSTRAINT "subsystem_role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "user_subsystem_grants" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "subsystem_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "scope_type" "grant_scope_type" NOT NULL,
    "scope_id" UUID NOT NULL,
    "granted_by_id" UUID,
    "granted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3),

    CONSTRAINT "user_subsystem_grants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subsystems_key_key" ON "subsystems"("key");

-- CreateIndex
CREATE UNIQUE INDEX "subsystem_permissions_subsystem_id_code_key" ON "subsystem_permissions"("subsystem_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "subsystem_roles_subsystem_id_code_key" ON "subsystem_roles"("subsystem_id", "code");

-- CreateIndex
CREATE INDEX "subsystem_role_permissions_permission_id_idx" ON "subsystem_role_permissions"("permission_id");

-- CreateIndex
CREATE INDEX "user_subsystem_grants_user_id_idx" ON "user_subsystem_grants"("user_id");

-- CreateIndex
CREATE INDEX "user_subsystem_grants_scope_type_scope_id_idx" ON "user_subsystem_grants"("scope_type", "scope_id");

-- CreateIndex
CREATE INDEX "user_subsystem_grants_role_id_idx" ON "user_subsystem_grants"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_subsystem_grants_user_id_role_id_scope_type_scope_id_key" ON "user_subsystem_grants"("user_id", "role_id", "scope_type", "scope_id");

-- AddForeignKey
ALTER TABLE "subsystem_permissions" ADD CONSTRAINT "subsystem_permissions_subsystem_id_fkey" FOREIGN KEY ("subsystem_id") REFERENCES "subsystems"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subsystem_roles" ADD CONSTRAINT "subsystem_roles_subsystem_id_fkey" FOREIGN KEY ("subsystem_id") REFERENCES "subsystems"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subsystem_role_permissions" ADD CONSTRAINT "subsystem_role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "subsystem_roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subsystem_role_permissions" ADD CONSTRAINT "subsystem_role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "subsystem_permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_subsystem_grants" ADD CONSTRAINT "user_subsystem_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_subsystem_grants" ADD CONSTRAINT "user_subsystem_grants_granted_by_id_fkey" FOREIGN KEY ("granted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_subsystem_grants" ADD CONSTRAINT "user_subsystem_grants_subsystem_id_fkey" FOREIGN KEY ("subsystem_id") REFERENCES "subsystems"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_subsystem_grants" ADD CONSTRAINT "user_subsystem_grants_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "subsystem_roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
