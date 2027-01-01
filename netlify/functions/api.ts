import serverless from 'serverless-http';
import { createApiApp } from '../../serverApi.ts';

process.env.NETLIFY = process.env.NETLIFY || 'true';

let cachedHandler: ReturnType<typeof serverless> | null = null;
let initError: string | null = null;

function getHandler(): ReturnType<typeof serverless> | null {
  if (cachedHandler) return cachedHandler;
  if (initError) return null;
  try {
    const app = createApiApp();
    cachedHandler = serverless(app, {
      binary: [
        'application/vnd.android.package-archive',
        'application/octet-stream',
        'image/*',
        'audio/*',
        'video/*',
      ],
    });
    return cachedHandler;
  } catch (err) {
    initError = err instanceof Error ? err.message : 'Failed to initialize backend API handler.';
    console.error('[NETLIFY API INIT ERROR]', initError);
    return null;
  }
}

export const handler = async (event: any, context: any) => {
  const activeHandler = getHandler();
  if (!activeHandler) {
    return {
      statusCode: 500,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store, no-cache, must-revalidate',
      },
      body: JSON.stringify({
        ok: false,
        error: initError || 'Backend API initialization failed.',
        runtime: 'netlify-functions',
      }),
    };
  }

  try {
    const result = await activeHandler(event, context);
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unhandled serverless API error.';
    console.error('[NETLIFY API HANDLER ERROR]', message);
    return {
      statusCode: 500,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store, no-cache, must-revalidate',
      },
      body: JSON.stringify({
        ok: false,
        error: message,
        runtime: 'netlify-functions',
      }),
    };
  }
};
