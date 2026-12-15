"use client";

import { updateBattle, deleteBattle, reorderBattles } from "@/lib/admin/dance-actions";
import { fieldInputClasses } from "@/components/admin/Field";
import ReorderableList from "@/components/admin/ReorderableList";
import DeleteButton from "@/components/admin/DeleteButton";
import { DANCE_RECORD_CATEGORIES } from "@/lib/dance-record";
import type { BattleRow } from "@/lib/supabase/types";

export default function BattlesList({ battles }: { battles: BattleRow[] }) {
  if (battles.length === 0) {
    return <p className="text-body-sm text-ink-faint">Nothing here yet.</p>;
  }
  return (
    <ReorderableList
      items={battles}
      onReorder={reorderBattles}
      renderRow={(item) => (
        <div className="flex items-center gap-3">
          <form
            action={updateBattle.bind(null, item.id)}
            className="grid flex-1 grid-cols-[80px_1fr_1fr_130px_auto] items-center gap-3"
          >
            <input name="year" aria-label="Year" defaultValue={item.year} className={fieldInputClasses} />
            <input name="event" aria-label="Event" defaultValue={item.event} className={fieldInputClasses} />
            <input
              name="result"
              aria-label="Result or role"
              defaultValue={item.result ?? ""}
              className={fieldInputClasses}
            />
            <select
              name="category"
              aria-label="Section"
              defaultValue={item.category ?? "achievement"}
              className={fieldInputClasses}
            >
              {DANCE_RECORD_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="text-body-sm font-medium text-ink-muted hover:text-ink"
            >
              Save
            </button>
          </form>
          <DeleteButton action={deleteBattle.bind(null, item.id)} />
        </div>
      )}
    />
  );
}
