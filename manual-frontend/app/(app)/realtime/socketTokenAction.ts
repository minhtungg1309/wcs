'use server';

import { cookies } from 'next/headers';
import { serverFetch } from '@/lib/serverFetch';

export async function getSocketToken(): Promise<string> {
  const accessToken = (await cookies()).get('accessToken')?.value;
  if (!accessToken) throw new Error('Authentication required');
  const response = await serverFetch<{ token: string }>('authorization/socket-token', {
    method: 'POST', headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store',
  });
  if (typeof response.token !== 'string' || !response.token) throw new Error('Invalid realtime ticket');
  return response.token;
}
