import { type INestApplication } from '@nestjs/common';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';

/** Path (under the global `/api` prefix) where the API explorer is served. */
export const SWAGGER_PATH = 'api/docs';

/**
 * Builds the OpenAPI document from the controllers' decorators and the Zod DTOs.
 * Shared by `main.ts` and the e2e test that checks every route is documented.
 * @param app An initialized-or-not Nest application with `configureApp()` applied.
 */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Company portal API')
    .setDescription(
      'Module 0: organizational structure, users, access. Errors use the `{ code, message, details }` body; clients translate `code`.',
    )
    .setVersion('1')
    .build();
  return SwaggerModule.createDocument(app, config);
}

/**
 * Serves the API explorer at `/api/docs` (JSON at `/api/docs-json`). Only called outside
 * production: the document lists every management endpoint, which is not needed publicly.
 * @param app The Nest application before `listen()`.
 */
export function setupSwagger(app: INestApplication): void {
  SwaggerModule.setup(SWAGGER_PATH, app, () => buildOpenApiDocument(app));
}
