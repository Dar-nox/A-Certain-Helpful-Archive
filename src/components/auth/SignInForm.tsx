import { useState, type FormEvent } from 'react';
import { useAuthActions } from '@convex-dev/auth/react';
import { Button } from '@/components/ui/Button';

/**
 * Password sign-in / sign-up.
 *
 * Deliberately minimal — no password reset, no OAuth, no email verification.
 * Convex Auth's Password provider supports all three, but each needs an email
 * transport configured on the deployment, and none of them are on the path to
 * "a GM and their players can open the vault".
 *
 * Swapping in OAuth later is additive: add providers to `convex/auth.ts` and a
 * button here. Nothing downstream cares, because everything downstream depends
 * on `getAuthUserId()` returning an `Id<'users'>`, not on how the user proved
 * who they are.
 */
type Flow = 'signIn' | 'signUp';

export function SignInForm() {
  const { signIn } = useAuthActions();
  const [flow, setFlow] = useState<Flow>('signIn');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);

    const formData = new FormData(event.currentTarget);
    formData.set('flow', flow);

    try {
      await signIn('password', formData);
    } catch {
      // Convex Auth returns a deliberately vague error for bad credentials so
      // the form cannot be used to enumerate which emails have accounts. Keep
      // it vague here too rather than guessing at a more specific cause.
      setError(
        flow === 'signIn'
          ? 'Could not sign in. Check your email and password.'
          : 'Could not create that account. The email may already be in use, or the password may be too short.',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="bg-ruled flex h-full items-center justify-center p-6">
      <div className="bg-panel rounded-blob-lg rotate-jot-1 border-border w-full max-w-sm border-2 p-7 shadow-sm">
        <h1 className="font-hand text-text mb-1 text-2xl">A Certain Helpful Archive</h1>
        <p className="font-body text-text-dim mb-6 text-sm">
          {flow === 'signIn'
            ? 'Sign in to open your world.'
            : 'Create an account to start a world.'}
        </p>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <label className="font-body text-text flex flex-col gap-1 text-sm">
            Email
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              className="bg-panel-alt rounded-blob-sm border-border text-text focus-visible:outline-character border-[1.5px] px-3 py-2 focus-visible:outline-2"
            />
          </label>

          <label className="font-body text-text flex flex-col gap-1 text-sm">
            Password
            <input
              name="password"
              type="password"
              // Tells the browser to offer a generated password on sign-up and
              // the saved one on sign-in — the wrong hint here makes managers
              // silently do nothing.
              autoComplete={flow === 'signIn' ? 'current-password' : 'new-password'}
              required
              className="bg-panel-alt rounded-blob-sm border-border text-text focus-visible:outline-character border-[1.5px] px-3 py-2 focus-visible:outline-2"
            />
          </label>

          {error !== null && (
            <p role="alert" className="font-body text-warn text-sm">
              {error}
            </p>
          )}

          <Button type="submit" variant="accept" size="block" disabled={pending}>
            {pending ? 'Working…' : flow === 'signIn' ? 'Sign in' : 'Create account'}
          </Button>
        </form>

        <button
          type="button"
          onClick={() => {
            setFlow(flow === 'signIn' ? 'signUp' : 'signIn');
            setError(null);
          }}
          className="font-hand text-text-dim hover:text-text mt-4 w-full cursor-pointer text-sm underline"
        >
          {flow === 'signIn'
            ? 'No account yet? Create one'
            : 'Already have an account? Sign in'}
        </button>
      </div>
    </div>
  );
}
