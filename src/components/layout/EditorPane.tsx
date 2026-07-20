import type { ReactNode } from 'react';
import { Chip } from '@/components/ui/Chip';
import { Panel } from '@/components/ui/Panel';
import { nodeColor, type DemoNode } from '@/lib/demoData';
import type { ViewMode } from '@/components/layout/TopBar';

export interface EditorPaneProps {
  note: DemoNode;
  /**
   * Current preview mode. In `player` mode GM-only blocks are replaced with a
   * neutral "something is hidden here" marker.
   *
   * NOTE: this is presentation only. The real protection is that a player's
   * session never receives gm_only content from Convex at all (spec §2d).
   */
  mode: ViewMode;
  onOpenWikiLink?: (title: string) => void;
}

/**
 * The centre pane: note header, metadata pills, and the note body.
 *
 * Deliberately the *least* doodled surface in the app — spec §3 puts the
 * hand-drawn treatment on chrome and graph only, so the prose stays clean and
 * readable at 15px/1.7 in Nunito.
 */
export function EditorPane({ note, mode, onOpenWikiLink }: EditorPaneProps) {
  return (
    <article>
      <header className="flex items-start gap-3">
        <h1 className="m-0 font-hand text-[32px] font-bold leading-[1.1]">{note.title}</h1>
        <Chip
          variant="type"
          className="mt-1.5"
          style={{ backgroundColor: nodeColor(note) }}
        >
          {note.type}
        </Chip>
      </header>

      {note.fields && note.fields.length > 0 && (
        <div className="mb-[18px] mt-3 flex flex-wrap gap-2.5">
          {note.fields.map((field) => (
            <Chip key={field.label} variant="field" label={field.label}>
              {field.value}
            </Chip>
          ))}
        </div>
      )}

      <Panel
        variant="plain"
        padding="none"
        className="max-w-[620px] px-6 py-5 text-[15px] leading-[1.7]"
      >
        <Section title="Overview">
          <p className="m-0 mb-[13px]">
            Luka is a first-year trainee at{' '}
            <WikiLink title="The Academy" onOpen={onOpenWikiLink} />, recruited into the{' '}
            <WikiLink title="Bellato Federation" onOpen={onOpenWikiLink} /> after a border
            skirmish. Quick with a plan, slower to trust.
          </p>
        </Section>

        <Section title="Relationships">
          <p className="m-0 mb-[13px]">
            A bunk-row rivalry with <WikiLink title="Ilay" onOpen={onOpenWikiLink} /> keeps
            sharpening into something closer to loyalty. Mentored, reluctantly, by{' '}
            <WikiLink title="Warden Vos" onOpen={onOpenWikiLink} />.
          </p>
        </Section>

        {mode === 'gm' ? (
          <GmSecret>
            Vos is grooming Luka as a double agent — the &ldquo;border skirmish&rdquo; was
            staged by the Federation. Players don&rsquo;t know yet.
          </GmSecret>
        ) : (
          <p className="my-3.5 rounded-blob-sm border-[1.5px] border-dashed border-border px-3 py-2 font-hand text-[13px] text-text-dim">
            🔒 Some notes on this page are hidden in Player view.
          </p>
        )}

        <Section title="Notes">
          <p className="m-0">
            Carries a cracked <WikiLink title="signal-token" onOpen={onOpenWikiLink} /> from
            the old settlement. Won&rsquo;t say where from.
          </p>
        </Section>
      </Panel>
    </article>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h2 className="mb-2 mt-0.5 font-hand text-[18px] font-bold">{title}</h2>
      {children}
    </>
  );
}

/**
 * A `[[wiki link]]`.
 *
 * A real button, not the mockup's href-less <a> — it navigates within the app,
 * and an anchor without an href is not focusable or announced as a link.
 */
function WikiLink({
  title,
  onOpen,
}: {
  title: string;
  onOpen?: (title: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen?.(title)}
      // Wiki links use the warm accent so they read as "connected thing".
      className="cursor-pointer border-0 border-b-[1.5px] border-dotted border-warn bg-transparent p-0 font-body text-[15px] text-warn hover:bg-warn/10"
    >
      [[{title}]]
    </button>
  );
}

/**
 * A GM-only block inside otherwise-shared note content.
 *
 * Hatching + a 🔒 tag, never a fill colour — visibility must not consume one of
 * the two meaningful colour channels (spec §4).
 */
function GmSecret({ children }: { children: ReactNode }) {
  return (
    <aside className="bg-hatched relative my-4 rounded border-2 border-dashed border-warn px-4 py-3">
      <span className="rotate-jot-3 absolute -top-[11px] left-3.5 rounded-[10px] bg-warn px-2.5 py-px font-hand text-[11px] font-bold text-white">
        🔒 GM only
      </span>
      <p className="mb-0 mt-1.5 text-sm">{children}</p>
    </aside>
  );
}
