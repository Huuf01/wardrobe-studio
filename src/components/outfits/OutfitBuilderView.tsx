import { useEffect, useMemo, useState } from 'react';
import {
  Undo2,
  Lock,
  Unlock,
  Shuffle,
  Download,
  Sparkles,
  Loader2,
  AlertTriangle,
  Shirt,
  X,
} from 'lucide-react';
import {
  FORMALITY_OPTIONS,
  SEASON_OPTIONS,
  type AISettings,
  type ClothingCategory,
  type ColorProfile,
  type Formality,
  type GarmentItem,
  type Outfit,
  type Season,
} from '../../types/wardrobe';
import { scoreOutfit } from '../../services/styling/rulesEngine';
import { exportLookbookPng } from '../../services/styling/lookbookExport';
import {
  buildCritiqueOutfitPrompt,
  type OutfitCritiqueResponse,
} from '../../services/styling/stylistPrompts';
import { getActiveVisionProvider, runAIStylistJson } from '../../services/ai';
import { addOutfit, updateOutfit } from '../../db/database';
import { triggerDownload } from '../../services/backup/zipBackup';
import { useBlobUrl } from '../../hooks/useBlobUrl';
import { OutfitCollage } from './OutfitCollage';

type SlotId = 'outerwear' | 'mid_layers' | 'base_top' | 'bottom' | 'shoes' | 'bag' | 'accessory';

const STRIP_CONFIG: {
  id: SlotId;
  label: string;
  categories: ClothingCategory[];
}[] = [
  { id: 'outerwear', label: 'Outerwear', categories: ['outerwear'] },
  { id: 'mid_layers', label: 'Mid Layers', categories: ['mid_layers'] },
  { id: 'base_top', label: 'Tops & Shirts', categories: ['tshirts_tops', 'shirts', 'dresses'] },
  { id: 'bottom', label: 'Bottoms', categories: ['pants', 'shorts_skirts'] },
  { id: 'shoes', label: 'Shoes', categories: ['shoes'] },
  { id: 'bag', label: 'Bags', categories: ['bags'] },
  { id: 'accessory', label: 'Accessories', categories: ['accessories'] },
];

function mapGarmentToSlot(g: GarmentItem): SlotId {
  if (g.category === 'outerwear') return 'outerwear';
  if (g.category === 'mid_layers') return 'mid_layers';
  if (g.category === 'tshirts_tops' || g.category === 'shirts' || g.category === 'dresses')
    return 'base_top';
  if (g.category === 'pants' || g.category === 'shorts_skirts') return 'bottom';
  if (g.category === 'shoes') return 'shoes';
  if (g.category === 'bags') return 'bag';
  return 'accessory';
}

function StripThumb({
  item,
  selected,
  onToggle,
}: {
  item: GarmentItem;
  selected: boolean;
  onToggle: () => void;
}) {
  const url = useBlobUrl(item.thumbnailBlob ?? item.originalBlob);
  return (
    <button
      type="button"
      onClick={onToggle}
      title={item.name}
      aria-label={`${selected ? 'Remove' : 'Select'} ${item.name}`}
      className={`shrink-0 w-16 h-16 rounded-full p-0.5 transition-all cursor-pointer ${
        selected
          ? 'ring-2 ring-[#5F6857] bg-[#E9EAE2] scale-105'
          : 'ring-1 ring-[#E3DBD0] bg-[#F2ECE3] hover:ring-[#A6AC9F]'
      }`}
    >
      <div className="w-full h-full rounded-full overflow-hidden bg-[#F2ECE3] flex items-center justify-center">
        {url ? (
          <img src={url} alt={item.name} className="w-full h-full object-cover" loading="lazy" />
        ) : (
          <Shirt className="w-5 h-5 text-[#9C9486]" />
        )}
      </div>
    </button>
  );
}

interface OutfitBuilderViewProps {
  garments: GarmentItem[];
  colorProfile: ColorProfile | null;
  settings: AISettings;
  initialDraft?: {
    outfitId?: string;
    name?: string;
    garmentIds: string[];
    seasons?: Season[];
    occasion?: Formality;
    stylingNotes?: string;
  } | null;
  onClearInitialDraft: () => void;
  onSavedToast: (msg: string) => void;
}

export function OutfitBuilderView({
  garments,
  colorProfile,
  settings,
  initialDraft,
  onClearInitialDraft,
  onSavedToast,
}: OutfitBuilderViewProps) {
  const [slots, setSlots] = useState<Partial<Record<SlotId, string>>>({});
  const [history, setHistory] = useState<Partial<Record<SlotId, string>>[]>([]);
  const [lockedSlots, setLockedSlots] = useState<Set<SlotId>>(new Set());

  const [editingOutfitId, setEditingOutfitId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('Untitled Look');
  const [seasons, setSeasons] = useState<Season[]>(['autumn']);
  const [occasion, setOccasion] = useState<Formality>('smart_casual');
  const [notes, setNotes] = useState('');
  const [critique, setCritique] = useState<OutfitCritiqueResponse | null>(null);
  const [critiquing, setCritiquing] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const activeGarments = useMemo(() => garments.filter((g) => g.isActive), [garments]);
  const garmentById = useMemo(
    () => new Map(garments.map((g) => [g.id, g])),
    [garments],
  );
  const activeAI = getActiveVisionProvider(settings);

  const applySlots = (next: Partial<Record<SlotId, string>>) => {
    setHistory((prev) => [...prev.slice(-15), slots]);
    setSlots(next);
    setCritique(null);
  };

  useEffect(() => {
    if (!initialDraft) return;
    const nextSlots: Partial<Record<SlotId, string>> = {};
    for (const id of initialDraft.garmentIds) {
      const g = garmentById.get(id);
      if (g) nextSlots[mapGarmentToSlot(g)] = g.id;
    }
    setSlots(nextSlots);
    setHistory([]);
    setLockedSlots(new Set());
    setEditingOutfitId(initialDraft.outfitId);
    setName(initialDraft.name || 'Custom Look');
    if (initialDraft.seasons?.length) setSeasons(initialDraft.seasons);
    if (initialDraft.occasion) setOccasion(initialDraft.occasion);
    setNotes(initialDraft.stylingNotes || '');
    setCritique(null);
    onClearInitialDraft();
  }, [initialDraft, garmentById, onClearInitialDraft]);

  const selectedGarments = useMemo(() => {
    const ids = Object.values(slots).filter((id): id is string => Boolean(id));
    return ids
      .map((id) => garmentById.get(id))
      .filter((g): g is GarmentItem => Boolean(g));
  }, [slots, garmentById]);

  const score = useMemo(
    () =>
      scoreOutfit(
        selectedGarments,
        colorProfile,
        settings.stylePreferences,
        seasons[0],
      ),
    [selectedGarments, colorProfile, settings.stylePreferences, seasons],
  );

  const handleUndo = () => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setSlots(prev);
    setCritique(null);
  };

  const handleToggleLock = (slotId: SlotId) => {
    setLockedSlots((prev) => {
      const next = new Set(prev);
      if (next.has(slotId)) next.delete(slotId);
      else next.add(slotId);
      return next;
    });
  };

  const handleShuffleUnlocked = () => {
    const next: Partial<Record<SlotId, string>> = { ...slots };
    for (const strip of STRIP_CONFIG) {
      if (lockedSlots.has(strip.id)) continue;
      const pool = activeGarments.filter((g) => strip.categories.includes(g.category));
      if (pool.length === 0) {
        delete next[strip.id];
        continue;
      }
      // Keep bags/accessories optional 50% of shuffles for cleaner looks
      if ((strip.id === 'bag' || strip.id === 'accessory') && Math.random() < 0.45) {
        delete next[strip.id];
        continue;
      }
      const picked = pool[Math.floor(Math.random() * pool.length)];
      next[strip.id] = picked.id;
    }
    applySlots(next);
  };

  const handleCritique = async () => {
    if (!activeAI || selectedGarments.length < 2) return;
    setCritiquing(true);
    setAiError(null);
    try {
      const prompt = buildCritiqueOutfitPrompt(
        selectedGarments,
        score,
        colorProfile,
        settings.stylePreferences,
      );
      const res = await runAIStylistJson<OutfitCritiqueResponse>(prompt, settings);
      setCritique(res);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI critique failed.');
    } finally {
      setCritiquing(false);
    }
  };

  const handleDownloadPng = async () => {
    if (selectedGarments.length === 0) return;
    setExporting(true);
    try {
      const subtitle = `${seasons.map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join(' / ')} • ${occasion.replace('_', ' ')}`;
      const blob = await exportLookbookPng(name.trim() || 'My Look', subtitle, selectedGarments);
      const slug = (name.trim() || 'look').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      triggerDownload(blob, `lookbook-${slug}.png`);
      onSavedToast('Downloaded editorial lookbook PNG.');
    } finally {
      setExporting(false);
    }
  };

  const handleSave = async () => {
    if (selectedGarments.length === 0) return;
    const trimmedName = name.trim() || 'Untitled Look';
    const nextNotes = notes.trim() || score.stylingCues.join(' ');
    const garmentIds = selectedGarments.map((g) => g.id);
    try {
      if (editingOutfitId) {
        await updateOutfit(editingOutfitId, {
          name: trimmedName,
          garmentIds,
          seasons,
          occasion,
          stylingNotes: nextNotes,
        });
        onSavedToast(`Updated "${trimmedName}".`);
      } else {
        const now = Date.now();
        const outfitData: Outfit = {
          id: crypto.randomUUID(),
          name: trimmedName,
          garmentIds,
          seasons,
          occasion,
          stylingNotes: nextNotes,
          createdAt: now,
          updatedAt: now,
        };
        await addOutfit(outfitData);
        setEditingOutfitId(outfitData.id);
        onSavedToast(`Saved "${outfitData.name}" to your lookbook.`);
      }
    } catch (err) {
      onSavedToast(err instanceof Error ? err.message : 'Failed to save outfit.');
    }
  };

  const getItem = (slotId: SlotId) => {
    const id = slots[slotId];
    return id ? garmentById.get(id) : undefined;
  };

  const activeSlotEntries = (['outerwear', 'mid_layers', 'base_top', 'bottom', 'shoes', 'bag', 'accessory'] as SlotId[])
    .map((id) => ({ id, item: getItem(id) }))
    .filter((x): x is { id: SlotId; item: GarmentItem } => Boolean(x.item));

  const bars = [
    { label: 'Proportions', value: score.proportions },
    { label: 'Texture & Pattern', value: score.texture },
    { label: 'Color Palette', value: score.palette },
    { label: 'Season & Formality', value: score.cohesion },
  ];

  if (activeGarments.length === 0) {
    return (
      <div className="bg-white rounded-3xl border border-[#E5E0D7] p-10 text-center space-y-2">
        <h3 className="font-editorial text-2xl font-semibold">Add clothes to start building</h3>
        <p className="text-sm text-[#5E584F]">
          Once you upload active garments to your wardrobe, you can mix and layer them here.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Column: Plinth Instant $0 Visual Preview + Horizontal Tap-to-Swap Strips */}
      <div className="lg:col-span-7 space-y-5">
        {/* Top Live 2D Split-Layer Look Canvas */}
        <div className="relative rounded-3xl bg-[#EAE6DF] border border-[#DDD4C6] p-4 sm:p-5 flex flex-col gap-3 studio-card-shadow">
          <div className="relative flex justify-center pr-12 sm:pr-14">
            <div className="w-full max-w-[340px]">
              <OutfitCollage
                garments={selectedGarments}
                size="lg"
                emptyState={
                  <p className="font-editorial text-2xl font-semibold text-[#25231E] px-4">
                    Tap items below to build
                  </p>
                }
              />
            </div>

            {/* 2 Floating Circular Action Buttons */}
            <div className="absolute right-0 bottom-2 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleUndo}
                disabled={history.length === 0}
                className="w-10 h-10 rounded-full bg-[#F3ECE2] border border-[#DDD4C6] shadow-sm flex items-center justify-center text-[#25231E] hover:bg-white disabled:opacity-40 cursor-pointer"
                title="Undo last swap"
                aria-label="Undo last swap"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleShuffleUnlocked}
                className="w-10 h-10 rounded-full bg-[#F3ECE2] border border-[#DDD4C6] shadow-sm flex items-center justify-center text-[#25231E] hover:bg-white cursor-pointer"
                title={
                  lockedSlots.size > 0
                    ? `Shuffle unlocked (${lockedSlots.size} locked)`
                    : 'Shuffle outfit'
                }
                aria-label={
                  lockedSlots.size > 0
                    ? `Shuffle unlocked (${lockedSlots.size} locked)`
                    : 'Shuffle outfit'
                }
              >
                <Shuffle className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Compact Lock / Remove Pill Chips for active slots */}
          {activeSlotEntries.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#DDD4C6]/80">
              {activeSlotEntries.map(({ id, item }) => {
                const locked = lockedSlots.has(id);
                if (activeGarments.length === 0) {
    return (
      <div className="bg-white rounded-3xl border border-[#E5E0D7] p-10 text-center space-y-2">
        <h3 className="font-editorial text-2xl font-semibold">Add clothes to start building</h3>
        <p className="text-sm text-[#5E584F]">
          Once you upload active garments to your wardrobe, you can mix and layer them here.
        </p>
      </div>
    );
  }

  return (
                  <div
                    key={id}
                    className={`inline-flex items-center gap-1 max-w-full pl-2.5 pr-1 py-1 rounded-full text-[11px] border transition-colors ${
                      locked
                        ? 'bg-[#E9EAE2] border-[#5F6857] text-[#2F3629]'
                        : 'bg-[#FAF7F2] border-[#D8D0C3] text-[#4F4941]'
                    }`}
                  >
                    <span className="max-w-[180px] sm:max-w-[135px] truncate font-medium">{item.name}</span>
                    <button
                      type="button"
                      onClick={() => handleToggleLock(id)}
                      className={`min-w-6 min-h-6 w-6 h-6 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                        locked
                          ? 'bg-[#5F6857] text-white'
                          : 'text-[#5E584F] hover:bg-[#E9EAE2] hover:text-[#25231E]'
                      }`}
                      title={locked ? 'Unlock piece' : 'Lock piece when shuffling'}
                      aria-label={locked ? `Unlock ${item.name}` : `Lock ${item.name}`}
                    >
                      {locked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => applySlots({ ...slots, [id]: undefined })}
                      className="min-w-6 min-h-6 w-6 h-6 rounded-full text-[#5E584F] hover:bg-[#FCF2EE] hover:text-[#9A422B] flex items-center justify-center cursor-pointer"
                      title={`Remove ${item.name}`}
                      aria-label={`Remove ${item.name}`}
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Horizontal Tap-to-Swap Garment Strips */}
        <div className="bg-white rounded-3xl border border-[#E3DBD0] p-5 space-y-4">
          {STRIP_CONFIG.map((strip) => {
            const choices = activeGarments.filter((g) => strip.categories.includes(g.category));
            if (choices.length === 0) return null;
            const currentId = slots[strip.id];
            const isLocked = lockedSlots.has(strip.id);

            if (activeGarments.length === 0) {
    return (
      <div className="bg-white rounded-3xl border border-[#E5E0D7] p-10 text-center space-y-2">
        <h3 className="font-editorial text-2xl font-semibold">Add clothes to start building</h3>
        <p className="text-sm text-[#5E584F]">
          Once you upload active garments to your wardrobe, you can mix and layer them here.
        </p>
      </div>
    );
  }

  return (
              <div key={strip.id} className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#25231E]">
                    {strip.label}
                  </span>
                  {currentId && (
                    <button
                      type="button"
                      onClick={() => handleToggleLock(strip.id)}
                      className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full cursor-pointer ${
                        isLocked
                          ? 'bg-[#5F6857] text-white'
                          : 'text-[#6A6459] hover:bg-[#F2ECE3]'
                      }`}
                    >
                      {isLocked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
                      {isLocked ? 'Locked' : 'Lock'}
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar py-1 px-0.5">
                  {choices.map((g) => (
                    <StripThumb
                      key={g.id}
                      item={g}
                      selected={currentId === g.id}
                      onToggle={() => {
                        const nextVal = currentId === g.id ? undefined : g.id;
                        applySlots({ ...slots, [strip.id]: nextVal });
                      }}
                    />
                  ))}
                </div>
              </div>
            );
          })}

          <button
            onClick={() => void handleSave()}
            disabled={selectedGarments.length === 0}
            className="w-full btn-sage py-3 text-sm font-medium disabled:opacity-45 cursor-pointer"
          >
            {editingOutfitId ? 'Update look' : 'Save look'}
          </button>
        </div>
      </div>

      {/* Right Column: Live Style Check & Details */}
      <div className="lg:col-span-5 space-y-4">
        <div className="bg-white rounded-3xl border border-[#E3DBD0] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-editorial text-2xl font-semibold">Live Style Check</h3>
            {selectedGarments.length > 0 && (
              <span
                className={`px-3 py-1 rounded-full text-sm font-semibold border ${
                  score.total >= 80
                    ? 'bg-[#E9EAE2] text-[#464F3E] border-[#C9CEC0]'
                    : score.total >= 62
                      ? 'bg-[#FBF3E7] text-[#80551E] border-[#E7CFA8]'
                      : 'bg-[#FCF2EE] text-[#9A422B] border-[#E8C5B8]'
                }`}
              >
                {score.total} / 100
              </span>
            )}
          </div>

          {selectedGarments.length === 0 ? (
            <p className="text-xs text-[#6A6459] py-2">
              Select pieces to check balance.
            </p>
          ) : (
            <>
              <div className="space-y-2.5">
                {bars.map((b) => (
                  <div key={b.label} className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[#5E574D]">
                      <span>{b.label}</span>
                      <span className="font-medium">{b.value}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#EFE9DF] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          b.value >= 80
                            ? 'bg-[#5F6857]'
                            : b.value >= 60
                              ? 'bg-[#94631E]'
                              : 'bg-[#B8593E]'
                        }`}
                        style={{ width: `${b.value}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {score.warnings.map((w, i) => (
                <div
                  key={i}
                  className="flex items-start gap-2 text-xs text-[#8E432A] bg-[#FCF2EE] border border-[#EBCBC0] rounded-xl p-3"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}

              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => void handleDownloadPng()}
                  disabled={exporting}
                  className="btn-parchment inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium cursor-pointer"
                >
                  {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  Lookbook PNG
                </button>
                {activeAI && selectedGarments.length >= 2 && (
                  <button
                    onClick={() => void handleCritique()}
                    disabled={critiquing}
                    className="btn-parchment inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium cursor-pointer"
                  >
                    {critiquing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-[#5F6857]" />}
                    Critique (AI)
                  </button>
                )}
              </div>

              {aiError && (
                <p className="text-xs text-[#9A422B] bg-[#FCF2EE] border border-[#E9C9BE] rounded-xl p-3">
                  {aiError}
                </p>
              )}

              {critique && (
                <div className="p-3.5 rounded-2xl bg-[#F3ECE2] border border-[#DDD4C6] space-y-2">
                  <p className="text-[10px] uppercase tracking-wider text-[#5F6857] font-semibold">
                    AI Stylist Verdict
                  </p>
                  <p className="font-editorial text-lg font-semibold leading-snug">
                    {critique.headline}
                  </p>
                  {critique.strengths?.length > 0 && (
                    <p className="text-xs text-[#464F3E]">
                      <strong>Works well:</strong> {critique.strengths.join(' ')}
                    </p>
                  )}
                  {critique.adjustments?.length > 0 && (
                    <p className="text-xs text-[#8E432A]">
                      <strong>Try tweaking:</strong> {critique.adjustments.join(' ')}
                    </p>
                  )}
                  {critique.howToWear?.length > 0 && (
                    <ul className="text-xs text-[#4F4941] list-disc list-inside pt-1">
                      {critique.howToWear.map((tip, i) => (
                        <li key={i}>{tip}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Look Name & Metadata */}
        <div className="bg-white rounded-3xl border border-[#E3DBD0] p-5 space-y-3">
          <h3 className="font-editorial text-xl font-semibold">Look Details</h3>
          <input
            type="text"
            aria-label="Outfit name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Outfit name (e.g. Rainy Day Trench)"
            className="w-full px-4 py-2 rounded-full bg-[#FAF7F2] border border-[#E3DBD0] text-sm placeholder:text-[#5E584F]"
          />
          <div className="flex flex-wrap gap-1.5">
            {SEASON_OPTIONS.map((s) => {
              const on = seasons.includes(s.id);
              if (activeGarments.length === 0) {
    return (
      <div className="bg-white rounded-3xl border border-[#E5E0D7] p-10 text-center space-y-2">
        <h3 className="font-editorial text-2xl font-semibold">Add clothes to start building</h3>
        <p className="text-sm text-[#5E584F]">
          Once you upload active garments to your wardrobe, you can mix and layer them here.
        </p>
      </div>
    );
  }

  return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() =>
                    setSeasons((prev) =>
                      prev.includes(s.id)
                        ? prev.length > 1
                          ? prev.filter((x) => x !== s.id)
                          : prev
                        : [...prev, s.id],
                    )
                  }
                  className={`px-3 py-1 rounded-full text-xs border cursor-pointer ${
                    on
                      ? 'bg-[#5F6857] text-[#FAF7F2] border-[#5F6857]'
                      : 'bg-white text-[#5E574D] border-[#E3DBD0]'
                  }`}
                >
                  {s.label}
                </button>
              );
            })}
          </div>
          <select
            aria-label="Outfit occasion"
            value={occasion}
            onChange={(e) => setOccasion(e.target.value as Formality)}
            className="w-full px-4 py-2 rounded-full bg-[#FAF7F2] border border-[#E3DBD0] text-xs"
          >
            {FORMALITY_OPTIONS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
          <textarea
            aria-label="Outfit styling notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            placeholder="Notes…"
            className="w-full px-3.5 py-2 rounded-2xl bg-[#FAF7F2] border border-[#E3DBD0] text-xs resize-none placeholder:text-[#5E584F]"
          />
        </div>
      </div>
    </div>
  );
}
