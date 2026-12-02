import { z } from 'zod';

/** Largest page a list endpoint returns; protects the database from unbounded queries. */
export const MAX_PAGE_SIZE = 100;

/** Page size used when the client does not ask for one. */
export const DEFAULT_PAGE_SIZE = 25;

/** Sort direction of list endpoints. */
export const sortOrderSchema = z.enum(['asc', 'desc']);

/**
 * Offset pagination, search and sorting parameters shared by list endpoints.
 * Query-string values arrive as strings, hence the coercion.
 */
export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  /** Case-insensitive substring match on name and code. */
  search: z.string().trim().min(1).max(100).optional(),
  order: sortOrderSchema.default('asc'),
});

/** Parsed {@link listQuerySchema}. */
export type ListQuery = z.output<typeof listQuerySchema>;

/**
 * Builds the response schema of a paginated list.
 * @param item Schema of one list item.
 */
export function paginatedSchema<T extends z.ZodType>(item: T) {
  return z.object({
    items: z.array(item),
    total: z.number().int().min(0),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
  });
}

/** Response of a paginated list endpoint. */
export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
