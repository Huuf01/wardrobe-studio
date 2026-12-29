import { useState } from 'react';
import { Sparkles, LayoutGrid, Bookmark } from 'lucide-react';
import type {
  AISettings,
  ColorProfile,
  Formality,
  GarmentItem,
  Outfit,
  Season,
} from '../../types/wardrobe';
import type { PersonalStyleProfile } from '../../services/styling/personalStyleEngine';
import { OutfitSuggestionsView } from './OutfitSuggestionsView';
import { OutfitBuilderView } from './OutfitBuilderView';
import { SavedOutfitsView } from './SavedOutfitsView';

interface OutfitsHubProps {
  garments: GarmentItem[];
  outfits: Outfit[];
  colorProfile: ColorProfile | null;
  settings: AISettings;
  personalStyle: PersonalStyleProfile;
  onUpdatePersonalStyle: (next: PersonalStyleProfile) => void;
  onSavedToast: (msg: string) => void;
}

type OutfitsSubTab = 'suggestions' | 'builder' | 'saved';

export function OutfitsHub({
  garments,
  outfits,
  colorProfile,
  settings,
  personalStyle,
  onUpdatePersonalStyle,
  onSavedToast,
}: OutfitsHubProps) {
  const [subTab, setSubTab] = useState<OutfitsSubTab>('suggestions');
  const [builderDraft, setBuilderDraft] = useState<{
    outfitId?: string;
    name?: string;
    garmentIds: string[];
    seasons?: Season[];
    occasion?: Formality;
    stylingNotes?: string;
  } | null>(null);

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-editorial text-3xl md:text-4xl font-semibold leading-none">
            Outfits
          </h2>
        </div>

        <div className="inline-flex max-w-full overflow-x-auto no-scrollbar p-1 rounded-full bg-[#EFE9DF] border border-[#E3DBD0] self-start sm:self-auto">
          <button
            onClick={() => setSubTab('suggestions')}
            className={`inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer ${
              subTab === 'suggestions'
                ? 'bg-[#5F6857] text-[#FAF7F2] shadow-xs'
                : 'text-[#6A6459] hover:text-[#25231E]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Suggestions
          </button>
          <button
            onClick={() => setSubTab('builder')}
            className={`inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer ${
              subTab === 'builder'
                ? 'bg-[#5F6857] text-[#FAF7F2] shadow-xs'
                : 'text-[#6A6459] hover:text-[#25231E]'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span className="sm:hidden">Builder</span>
            <span className="hidden sm:inline">Outfit Builder</span>
          </button>
          <button
            onClick={() => setSubTab('saved')}
            className={`inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer ${
              subTab === 'saved'
                ? 'bg-[#5F6857] text-[#FAF7F2] shadow-xs'
                : 'text-[#6A6459] hover:text-[#25231E]'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            Saved ({outfits.length})
          </button>
        </div>
      </div>

      {subTab === 'suggestions' && (
        <OutfitSuggestionsView
          garments={garments}
          colorProfile={colorProfile}
          settings={settings}
          personalStyle={personalStyle}
          onUpdatePersonalStyle={onUpdatePersonalStyle}
          onOpenInBuilder={(garmentIds, title, season) => {
            setBuilderDraft({
              garmentIds,
              name: title,
              seasons: season ? [season] : undefined,
            });
            setSubTab('builder');
          }}
          onSavedToast={onSavedToast}
        />
      )}

      {subTab === 'builder' && (
        <OutfitBuilderView
          garments={garments}
          colorProfile={colorProfile}
          settings={settings}
          initialDraft={builderDraft}
          onClearInitialDraft={() => setBuilderDraft(null)}
          onSavedToast={onSavedToast}
        />
      )}

      {subTab === 'saved' && (
        <SavedOutfitsView
          outfits={outfits}
          garments={garments}
          onEditInBuilder={(o) => {
            setBuilderDraft({
              outfitId: o.id,
              name: o.name,
              garmentIds: o.garmentIds,
              seasons: o.seasons,
              occasion: o.occasion,
              stylingNotes: o.stylingNotes,
            });
            setSubTab('builder');
          }}
          onSavedToast={onSavedToast}
        />
      )}
    </div>
  );
}
