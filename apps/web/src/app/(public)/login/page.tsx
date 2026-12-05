import { LoginForm } from '@/components/auth/login-form';
import { type LoginReason, safeReturnTo } from '@/lib/return-to';

const REASONS: readonly LoginReason[] = [
  'expired',
  'signedOut',
  'passwordReset',
  'emailChanged',
  'invitationAccepted',
];

/** Sign-in page; `returnTo` and `reason` come from the redirect that led here. */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const reason = typeof params.reason === 'string' ? params.reason : undefined;
  return (
    <LoginForm
      returnTo={safeReturnTo(typeof params.returnTo === 'string' ? params.returnTo : undefined)}
      reason={REASONS.find((value) => value === reason)}
    />
  );
}
