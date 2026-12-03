import { Profile } from '@/components/portal/profile';
import { getI18nSettings } from '@/i18n/settings';

/** Own profile: details, language and time zone, password, signed-in devices. */
export default function ProfilePage() {
  return <Profile locales={getI18nSettings().enabledLocales} />;
}
