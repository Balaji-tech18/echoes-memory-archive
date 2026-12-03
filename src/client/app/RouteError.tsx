// Recovery screen for unexpected errors in the browser (Req 49.5): plain words, a reload action and
// the request ID when there is one, never technical details.
import { isRouteErrorResponse, useRouteError } from 'react-router';
import { ApiError } from '../api/client.ts';
import { EchoMark } from '../components/ui/Feedback.tsx';

export function RouteError() {
  const error = useRouteError();
  const requestId = error instanceof ApiError ? error.requestId : null;
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center px-6 text-center">
      <EchoMark className="mb-6 size-16 text-amber-700" />
      <h1 className="font-display text-2xl text-ink-900">{notFound ? 'We couldn’t find that page' : 'Something went wrong on this page'}</h1>
      <p className="mt-3 text-lg text-ink-700">{notFound ? 'The link may be old or mistyped.' : 'Nothing you saved was lost. Reloading usually fixes this.'}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <button type="button" onClick={() => window.location.reload()} className="min-h-11 rounded-input bg-amber-700 px-5 font-semibold text-ivory-50 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700">
          Reload the page
        </button>
        <a href="/home" className="flex min-h-11 items-center rounded-input border border-ink-500 px-5 font-semibold text-ink-900">
          Go to your archive
        </a>
      </div>
      {requestId && <p className="mt-6 font-mono text-xs text-ink-700">Reference: {requestId}</p>}
    </main>
  );
}
