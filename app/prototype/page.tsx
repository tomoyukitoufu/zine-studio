import { redirect } from 'next/navigation';
import { hosted } from '../../lib/hosted';
import { themes } from '../../lib/templates';
import { Prototype } from './prototype';

export default function PrototypePage() {
  if (hosted) redirect('/projects');
  return <Prototype themes={themes.map(({ id, name, defaultPrintMode, palette }) => ({ id, name, defaultPrintMode, palette }))} />;
}
