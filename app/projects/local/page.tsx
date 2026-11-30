import { redirect } from 'next/navigation';
import { hosted } from '../../../lib/hosted';
import { Editor } from './editor';
import './editor.css';

export default function LocalProjectPage() {
  if (hosted) redirect('/projects');
  return <Editor />;
}
