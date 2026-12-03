-- CreateEnum
CREATE TYPE "admin_scope_type" AS ENUM ('PROPERTY', 'HUB');

-- CreateTable
CREATE TABLE "user_department_memberships" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "department_id" UUID NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "position" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_department_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_scopes" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "scope_type" "admin_scope_type" NOT NULL,
    "scope_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_scopes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "user_department_memberships_department_id_idx" ON "user_department_memberships"("department_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_department_memberships_user_id_department_id_key" ON "user_department_memberships"("user_id", "department_id");

-- CreateIndex
CREATE INDEX "admin_scopes_scope_type_scope_id_idx" ON "admin_scopes"("scope_type", "scope_id");

-- CreateIndex
CREATE UNIQUE INDEX "admin_scopes_user_id_scope_type_scope_id_key" ON "admin_scopes"("user_id", "scope_type", "scope_id");

-- AddForeignKey
ALTER TABLE "user_department_memberships" ADD CONSTRAINT "user_department_memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_department_memberships" ADD CONSTRAINT "user_department_memberships_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_scopes" ADD CONSTRAINT "admin_scopes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
