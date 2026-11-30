import { notFound } from 'next/navigation';
import { z } from 'zod';
import { CloudEditor } from './cloud-editor';
import '../cloud.css';
import '../local/editor.css';

export default async function BookPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return <CloudEditor id={id} />;
}
