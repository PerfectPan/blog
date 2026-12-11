import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { z } from 'zod';
import { SignupPage } from '../components/auth/signup-page';

const routeApi = getRouteApi('/signup');

function SignUpPage() {
  const { error } = routeApi.useSearch();
  return <SignupPage searchError={error} />;
}

export const Route = createFileRoute('/signup')({
  server: {
    handlers: {
      // Why: the hydrated signup form submits JSON directly to Better Auth.
      // Rejecting native POSTs with 405 keeps form-spam bots from using /signup
      // as a redirect or triggering unnecessary SSR work.
      POST: () =>
        new Response('Method Not Allowed', {
          status: 405,
          headers: { allow: 'GET, HEAD' }
        })
    }
  },
  // `error` is set by Better Auth when a GitHub sign-up fails.
  validateSearch: z.object({ error: z.string().optional() }),
  component: SignUpPage
});
