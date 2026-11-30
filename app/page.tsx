import { redirect } from 'next/navigation';
import { hosted } from '../lib/hosted';
import { cloudConfigured } from '../lib/supabase';

export default function Home() {
  redirect(hosted || cloudConfigured ? '/projects' : '/projects/local');
}
