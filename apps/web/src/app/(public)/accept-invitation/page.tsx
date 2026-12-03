import { SetPasswordForm } from '@/components/auth/set-password-form';

/** Target of the invitation e-mail link (`/accept-invitation#token=...`). */
export default function AcceptInvitationPage() {
  return <SetPasswordForm mode="invitation" />;
}
