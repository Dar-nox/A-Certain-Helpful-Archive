import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Panel } from '@/components/ui/Panel';
import type { AiMode, DemoSuggestion } from '@/lib/demoData';

export interface AiStickyNoteProps {
  suggestions: DemoSuggestion[];
  mode: AiMode;
  onModeChange: (mode: AiMode) => void;
  onAccept: () => void;
  onReject: () => void;
  className?: string;
}

const MODES: { value: AiMode; label: string }[] = [
  { value: 'organizer', label: 'Organizer' },
  { value: 'creative', label: 'Creative' },
];

/**
 * The floating AI panel: washi-taped lavender sticky note over the graph.
 *
 * Everything listed here is a *proposal*. Nothing enters canon until a human
 * accepts it (spec §2b) — hence the explicit Accept/Reject pair rather than any
 * auto-apply. The lavender palette marks AI output as a distinct voice from the
 * beige world content, so a suggestion is never mistaken for established lore.
 */
export function AiStickyNote({
  suggestions,
  mode,
  onModeChange,
  onAccept,
  onReject,
  className,
}: AiStickyNoteProps) {
  return (
    <Panel
      variant="ai"
      floating
      padding="md"
      aria-label="AI assistant suggestions"
      className={cn('washi-tape w-[236px] -rotate-[1.6deg]', className)}
    >
      <h2 className="mb-1.5 mt-0 font-hand text-[15px] text-ai-note-ink">AI Assistant</h2>

      <div role="group" aria-label="Assistant mode" className="mb-2.5 flex gap-1.5">
        {MODES.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={mode === option.value}
            onClick={() => onModeChange(option.value)}
            className="cursor-pointer border-0 bg-transparent p-0"
          >
            <Chip variant="mode" selected={mode === option.value}>
              {option.label}
            </Chip>
          </button>
        ))}
      </div>

      <ul className="m-0 list-none p-0 text-[12.5px] leading-[1.5]">
        {suggestions.map((suggestion) => (
          <li key={suggestion.id} className="my-1 flex flex-wrap items-center gap-1.5">
            {suggestion.kind === 'edge' && (
              <>
                <span className="font-bold text-confirm">+ edge</span>
                {suggestion.source}
                <Chip>{suggestion.label}</Chip>
                {suggestion.target}
              </>
            )}
            {suggestion.kind === 'node' && (
              <>
                <span className="font-bold text-confirm">+ node</span>
                <Chip>
                  {suggestion.title} ({suggestion.nodeType})
                </Chip>
              </>
            )}
            {suggestion.kind === 'conflict' && (
              <span className="flex flex-col gap-0.5">
                <span className="font-bold text-warn">⚠ conflict</span>
                <span className="text-text-dim">{suggestion.detail}</span>
              </span>
            )}
          </li>
        ))}
      </ul>

      <div className="mt-2.5 flex gap-2">
        <Button
          variant="accept"
          onClick={onAccept}
          aria-label={`Accept all ${suggestions.length} suggestions`}
        >
          Accept
        </Button>
        <Button
          variant="reject"
          onClick={onReject}
          aria-label={`Reject all ${suggestions.length} suggestions`}
        >
          Reject
        </Button>
      </div>
    </Panel>
  );
}
