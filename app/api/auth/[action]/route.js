import { handleAuth } from '@/lib/authflow.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request, { params }) {
  const { action } = await params;
  return handleAuth('customer', action, request);
}
