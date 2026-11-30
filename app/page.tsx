import { redirect } from 'next/navigation';
import { cloudConfigured } from '../lib/supabase';

export default function Home() {
  redirect(cloudConfigured ? '/projects' : '/projects/local');
}
