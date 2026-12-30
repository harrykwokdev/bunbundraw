import {
  BookmarkPlus, BookOpenText, BrainCircuit, ChartNoAxesColumn, Compass, FileText, Globe,
  Lightbulb, ListChecks, MessagesSquare, Microscope, NotepadText, Repeat2, ScanText,
  Scale, TextQuote, type LucideIcon,
} from 'lucide-react';
import { getModule } from '@researchflow/shared';

const icons: Record<string, LucideIcon> = {
  'pdf-input': FileText, 'text-input': NotepadText, 'web-fetch': Globe, 'arxiv-search': Microscope,
  'library-search': BookOpenText, 'library-save': BookmarkPlus, planner: Compass, analyze: ScanText,
  summarize: TextQuote, 'idea-gen': Lightbulb, evaluate: ChartNoAxesColumn, decide: ListChecks,
  critic: Scale, refine: Repeat2, ask: MessagesSquare,
};

export function ModuleIcon({ type, size = 16 }: { type: string; size?: number }) {
  const Icon = icons[type] ?? BrainCircuit;
  return <Icon aria-hidden size={size} color={icons[type] ? getModule(type).color : 'currentColor'} strokeWidth={1.9} />;
}
