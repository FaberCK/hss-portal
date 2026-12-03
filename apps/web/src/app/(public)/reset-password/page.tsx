import { SetPasswordForm } from '@/components/auth/set-password-form';

/** Target of the password-reset e-mail link (`/reset-password#token=...`). */
export default function ResetPasswordPage() {
  return <SetPasswordForm mode="reset" />;
}
