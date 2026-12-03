import { redirect } from 'next/navigation';

/** `/admin` opens the structure section. */
export default function AdminIndexPage() {
  redirect('/admin/structure');
}
