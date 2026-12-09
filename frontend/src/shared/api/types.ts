export type Pagination = {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
};

export type ApiSuccess<T> = {
  data: T;
  pagination?: Pagination;
};

export type ApiErrorBody = {
  code: string;
  message: string;
  details?: unknown;
  requestId?: string;
};

export type ApiErrorResponse = {
  error: ApiErrorBody;
};
