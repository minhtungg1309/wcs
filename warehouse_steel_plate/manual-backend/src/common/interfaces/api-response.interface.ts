export interface ApiSuccess<T> {
  success: true;
  data: T;
  message?: string;
  meta?: Record<string, unknown>;
}

export interface ApiFailure {
  success: false;
  error: { code: string; message: string; details?: string[] };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;
