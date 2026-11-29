import { themes } from '../../lib/templates';
import { Prototype } from './prototype';

export default function PrototypePage() {
  return <Prototype themes={themes.map(({ id, name, defaultPrintMode, palette }) => ({ id, name, defaultPrintMode, palette }))} />;
}
