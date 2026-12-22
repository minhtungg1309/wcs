import { SetMetadata } from '@nestjs/common';

export const SKIP_RESPONSE = 'http:skip-response';
/** Use for endpoints which own the Express response, such as file streams. */
export const SkipResponse = () => SetMetadata(SKIP_RESPONSE, true);
