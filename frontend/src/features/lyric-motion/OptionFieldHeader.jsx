import React, { useState } from 'react';
import { Info } from 'lucide-react';

/**
 * Compact titled label with a 1-sentence inline description and tap-friendly `ⓘ` drawer
 * explaining exact visual effects on mobile and desktop without cluttering cards.
 */
export function OptionFieldHeader({ title, summary, detail }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="mb-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-black text-slate-900 leading-tight">{title}</span>
        {detail && (
          <button
            type="button"
            onClick={() => setOpen((prev) => !prev)}
            aria-label={`Info tentang ${title}`}
            aria-expanded={open}
            title={detail}
            className="w-6 h-6 shrink-0 rounded-md bg-slate-100 hover:bg-slate-200 border border-black flex items-center justify-center text-slate-900"
          >
            <Info className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      {summary && (
        <p className="text-[11px] font-medium text-slate-700 leading-snug mt-0.5">{summary}</p>
      )}
      {open && detail && (
        <div className="mt-1.5 p-2 rounded-lg bg-[#FFFBEB] border border-black text-[11px] font-medium text-slate-900 leading-relaxed">
          {detail}
        </div>
      )}
    </div>
  );
}
