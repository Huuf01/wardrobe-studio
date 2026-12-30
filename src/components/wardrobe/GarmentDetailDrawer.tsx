import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  X,
  Trash2,
  Sparkles,
  Loader2,
  RotateCw,
  Plus,
} from 'lucide-react';
import {
  BOTTOM_RISE_OPTIONS,
  CATEGORY_LIST,
  CATEGORY_MAP,
  FORMALITY_OPTIONS,
  PATTERN_OPTIONS,
  SEASON_OPTIONS,
  TEXTURE_OPTIONS,
  VOLUME_FIT_OPTIONS,
  getCutOptionsForCategory,
  type AISettings,
  type BottomRise,
  type ClothingCategory,
  type ColorProfile,
  type CutLength,
  type FabricTexture,
  type Formality,
  type GarmentColor,
  type GarmentItem,
  type GarmentPattern,
  type ImageDisplayMode,
  type Season,
  type VolumeFit,
} from '../../types/wardrobe';
import { deleteGarment, saveColorProfile, updateGarment } from '../../db/database';
import { normalizeGarmentAIAnalysis } from '../../services/ai/normalize';
import {
  analyzeGarmentWithAI,
  generateAIFlatLay,
  getActiveImageEditProvider,
  getActiveVisionProvider,
} from '../../services/ai';
import {
  makeThumbnailBlob,
  rotateBlob90,
} from '../../services/image/studioCanvas';
import {
  evaluatePaletteMatch,
  inferUndertone,
  nearestColorName,
} from '../../services/color/cielab';
import { useBlobUrl } from '../../hooks/useBlobUrl';
import { useDialogA11y } from '../../hooks/useDialogA11y';
import { BeforeAfterSlider } from '../common/BeforeAfterSlider';

interface GarmentDetailDrawerProps {
  item: GarmentItem;
  colorProfile: ColorProfile | null;
  settings: AISettings;
  onClose: () => void;
}

export function GarmentDetailDrawer({
  item,
  colorProfile,
  settings,
  onClose,
}: GarmentDetailDrawerProps) {
  const [name, setName] = useState(item.name);
  const [category, setCategory] = useState<ClothingCategory>(item.category);
  const [subcategory, setSubcategory] = useState(item.subcategory);
  const [volumeFit, setVolumeFit] = useState<VolumeFit>(item.volumeFit);
  const [cutLength, setCutLength] = useState<CutLength>(item.cutLength);
  const [rise, setRise] = useState<BottomRise | undefined>(item.rise);
  const [texture, setTexture] = useState<FabricTexture>(item.texture);
  const [pattern, setPattern] = useState<GarmentPattern>(item.pattern);
  const [seasons, setSeasons] = useState<Season[]>(item.seasons);
  const [formality, setFormality] = useState<Formality>(item.formality);
  const [colors, setColors] = useState<GarmentColor[]>(item.colors);
  const [isActive, setIsActive] = useState(item.isActive);
  const [imageMode, setImageMode] = useState<ImageDisplayMode>(item.imageMode);
  const [originalBlob, setOriginalBlob] = useState<Blob>(item.originalBlob);
  const [cutoutBlob, setCutoutBlob] = useState<Blob | undefined>(item.cutoutBlob);
  const [aiFlatlayBlob, setAiFlatlayBlob] = useState<Blob | undefined>(item.aiFlatlayBlob);
  const [paletteAddedMsg, setPaletteAddedMsg] = useState<string | null>(null);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogA11y({ open: true, onClose, containerRef: dialogRef });

  // Sync local form fields if the item updates externally while open (e.g. via Cloud Sync)
  useEffect(() => {
    setName(item.name);
    setCategory(item.category);
    setSubcategory(item.subcategory);
    setVolumeFit(item.volumeFit);
    setCutLength(item.cutLength);
    setRise(item.rise);
    setTexture(item.texture);
    setPattern(item.pattern);
    setSeasons(item.seasons);
    setFormality(item.formality);
    setColors(item.colors);
    setIsActive(item.isActive);
    setImageMode(item.imageMode);
    setOriginalBlob(item.originalBlob);
    setCutoutBlob(item.cutoutBlob);
    setAiFlatlayBlob(item.aiFlatlayBlob);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, item.updatedAt]);

  const activeVision = getActiveVisionProvider(settings);
  const activeImageEdit = getActiveImageEditProvider(settings);

  const previewBlob =
    (imageMode === 'ai_flatlay' && aiFlatlayBlob) ||
    (imageMode === 'offline_cutout' && cutoutBlob) ||
    originalBlob;
  const previewUrl = useBlobUrl(previewBlob);

  const paletteMatch = useMemo(
    () => evaluatePaletteMatch(colors, colorProfile),
    [colors, colorProfile],
  );

  const handleSave = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const nextActiveBlob =
        (imageMode === 'ai_flatlay' && aiFlatlayBlob) ||
        (imageMode === 'offline_cutout' && cutoutBlob) ||
        originalBlob;
      const thumbBlob = await makeThumbnailBlob(nextActiveBlob);
      await updateGarment(item.id, {
        name: name.trim() || item.name,
        category,
        subcategory,
        volumeFit,
        cutLength,
        rise: category === 'pants' || category === 'shorts_skirts' ? rise : undefined,
        texture,
        pattern,
        seasons,
        formality,
        colors,
        isActive,
        imageMode,
        originalBlob,
        cutoutBlob,
        aiFlatlayBlob,
        thumbnailBlob: thumbBlob,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleRotate90 = async () => {
    setBusyMsg('Rotating…');
    setErrorMsg(null);
    try {
      const nextOrig = await rotateBlob90(originalBlob);
      const nextCut = cutoutBlob ? await rotateBlob90(cutoutBlob) : undefined;
      const nextFlat = aiFlatlayBlob ? await rotateBlob90(aiFlatlayBlob) : undefined;
      setOriginalBlob(nextOrig);
      setCutoutBlob(nextCut);
      setAiFlatlayBlob(nextFlat);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Rotate failed.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleRunAIAutoTag = async () => {
    setBusyMsg(`Analyzing with ${activeVision?.adapter.label}…`);
    setErrorMsg(null);
    try {
      const rawRes = await analyzeGarmentWithAI(originalBlob, settings);
      const res = normalizeGarmentAIAnalysis(rawRes);
      const nextCat = res.category && CATEGORY_MAP[res.category] ? res.category : category;
      setName(res.name || name);
      setCategory(nextCat);
      setSubcategory(res.subcategory || CATEGORY_MAP[nextCat].subcategories[0]);
      setVolumeFit(res.volumeFit || volumeFit);
      setCutLength(res.cutLength || cutLength);
      setTexture(res.texture || texture);
      setPattern(res.pattern || pattern);
      if (res.seasons?.length) setSeasons(res.seasons);
      setFormality(res.formality || formality);
      if (res.colors?.length) setColors(res.colors);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Auto-tag failed.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleGenerateFlatLay = async () => {
    setBusyMsg(`Generating studio flat-lay with ${activeImageEdit?.adapter.label}…`);
    setErrorMsg(null);
    try {
      const blob = await generateAIFlatLay(originalBlob, settings, category);
      setAiFlatlayBlob(blob);
      setImageMode('ai_flatlay');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI flat-lay failed.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleAddColorToPalette = async (target: 'neutrals' | 'bestColors') => {
    if (!colorProfile || colors.length === 0) return;
    const primary = colors[0];
    const exists = colorProfile[target].some(
      (sw) => sw.hex.toUpperCase() === primary.hex.toUpperCase(),
    );
    try {
      if (!exists) {
        await saveColorProfile({
          ...colorProfile,
          [target]: [...colorProfile[target], { hex: primary.hex.toUpperCase(), name: primary.name }],
        });
      }
      setPaletteAddedMsg(
        `Added ${primary.name} (${primary.hex}) to ${target === 'neutrals' ? 'Core Neutrals' : 'Best Colors'}.`,
      );
      setTimeout(() => setPaletteAddedMsg(null), 3000);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update color palette.');
    }
  };

  const handleDelete = async () => {
    if (!window.confirm(`Delete "${item.name}" from your wardrobe?`)) return;
    try {
      await deleteGarment(item.id);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete garment.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#1F1D1A]/40 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-[#FAF9F6] h-full border-l border-[#E5E0D7] shadow-2xl flex flex-col"
      >
        {/* Top bar */}
        <div className="px-5 py-4 border-b border-[#E5E0D7] bg-white flex items-center justify-between">
          <div>
            <p className="text-[11px] uppercase tracking-[0.12em] text-[#5E584F]">
              {CATEGORY_MAP[category]?.label}
            </p>
            <h2
              id={titleId}
              className="font-editorial text-2xl font-semibold leading-tight truncate max-w-[300px]"
            >
              {name}
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close garment details"
            className="p-2 rounded-xl text-[#5E584F] hover:bg-[#F2EFE9] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Studio Preview with Automatic Before/After Slider */}
          <div className="space-y-2.5">
            {aiFlatlayBlob && !busyMsg ? (
              <BeforeAfterSlider
                originalBlob={originalBlob}
                cleanedBlob={aiFlatlayBlob}
                cleanedLabel="Cleaned"
                alt={name}
              />
            ) : (
              <div className="relative aspect-square rounded-2xl bg-[#F2ECE3] border border-[#E3DBD0] overflow-hidden studio-card-shadow">
                {previewUrl && (
                  <img
                    src={previewUrl}
                    alt={name}
                    className="w-full h-full object-contain"
                  />
                )}
                {busyMsg && (
                  <div className="absolute inset-0 bg-[#FAF7F2]/80 backdrop-blur-xs flex flex-col items-center justify-center gap-2">
                    <Loader2 className="w-6 h-6 animate-spin text-[#5F6857]" />
                    <span className="text-xs font-medium">{busyMsg}</span>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#EFECE6] border border-[#E5E0D7]">
              {(
                [
                  { id: 'original', label: 'Original', enabled: true },
                  { id: 'ai_flatlay', label: 'Cleaned', enabled: Boolean(aiFlatlayBlob) },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  disabled={!m.enabled}
                  onClick={() => setImageMode(m.id)}
                  className={`py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 ${
                    imageMode === m.id || (m.id === 'original' && imageMode !== 'ai_flatlay')
                      ? 'bg-white text-[#1F1D1A] shadow-xs'
                      : 'text-[#686259] hover:text-[#1F1D1A]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => void handleRotate90()}
                disabled={Boolean(busyMsg)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#DED8CE] text-xs font-medium hover:bg-[#F5F2EC] cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Rotate
              </button>
              {activeVision && (
                <button
                  onClick={() => void handleRunAIAutoTag()}
                  disabled={Boolean(busyMsg)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#DED8CE] text-xs font-medium hover:bg-[#F5F2EC] cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#8B6F4E]" />
                  Auto-Tag
                </button>
              )}
              {activeImageEdit && (
                <button
                  onClick={() => void handleGenerateFlatLay()}
                  disabled={Boolean(busyMsg)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#DED8CE] text-xs font-medium hover:bg-[#F5F2EC] cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#8B6F4E]" />
                  Clean Photo
                </button>
              )}
            </div>

            {errorMsg && (
              <p className="text-xs text-[#9A422B] bg-[#FCF2EE] border border-[#E9C9BE] rounded-xl px-3 py-2">
                {errorMsg}
              </p>
            )}
          </div>

          {/* Palette Harmony Card */}
          {colorProfile && paletteMatch.tier !== 'no_palette' && (
            <div className="p-3.5 rounded-2xl bg-white border border-[#E5E0D7] space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-[#8A8277]">
                    Palette Harmony • {colorProfile.seasonType}
                  </p>
                  <p className="text-sm font-medium mt-0.5">{paletteMatch.label}</p>
                  {paletteMatch.matchedSwatchName && (
                    <p className="text-xs text-[#686259]">
                      Closest swatch: {paletteMatch.matchedSwatchName} (ΔE {paletteMatch.bestDistance})
                    </p>
                  )}
                </div>
                {paletteMatch.matchedSwatchHex ? (
                  <span
                    className="w-8 h-8 rounded-full border border-black/15 shrink-0"
                    style={{ backgroundColor: paletteMatch.matchedSwatchHex }}
                  />
                ) : colors[0] ? (
                  <span
                    className="w-8 h-8 rounded-full border border-black/15 shrink-0"
                    style={{ backgroundColor: colors[0].hex }}
                  />
                ) : null}
              </div>

              {colors[0] && (
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[#F0ECE4]">
                  <span className="text-[11px] text-[#686259]">
                    Looks great on you? Add {colors[0].name}:
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleAddColorToPalette('neutrals')}
                    className="px-2.5 py-1 rounded-lg bg-[#FAF9F6] border border-[#DED8CE] text-[11px] font-medium hover:bg-[#F2EFE9] cursor-pointer"
                  >
                    + Core Neutrals
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAddColorToPalette('bestColors')}
                    className="px-2.5 py-1 rounded-lg bg-[#FAF9F6] border border-[#DED8CE] text-[11px] font-medium hover:bg-[#F2EFE9] cursor-pointer"
                  >
                    + Best Colors
                  </button>
                </div>
              )}
              {paletteAddedMsg && (
                <p className="text-[11px] text-[#34502A]">{paletteAddedMsg}</p>
              )}
            </div>
          )}

          {/* Metadata Editor (no sizes, visual-only condition) */}
          <div className="space-y-4">
            <div>
              <label className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1">
                Name
              </label>
              <input
                type="text"
                aria-label="Garment name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E5E0D7] text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1">
                  Category
                </label>
                <select
                  aria-label="Garment category"
                  value={category}
                  onChange={(e) => {
                    const nextCat = e.target.value as ClothingCategory;
                    setCategory(nextCat);
                    setSubcategory(CATEGORY_MAP[nextCat].subcategories[0]);
                    const cutOpts = getCutOptionsForCategory(nextCat);
                    setCutLength(cutOpts.length > 0 ? cutOpts[0].id : 'na');
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-white border border-[#E5E0D7] text-sm"
                >
                  {CATEGORY_LIST.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1">
                  Subcategory
                </label>
                <select
                  aria-label="Garment subcategory"
                  value={subcategory}
                  onChange={(e) => setSubcategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white border border-[#E5E0D7] text-sm"
                >
                  {(CATEGORY_MAP[category] ?? CATEGORY_MAP.tshirts_tops).subcategories.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1">
                  Volume / Fit
                </label>
                <select
                  aria-label="Garment volume or fit"
                  value={volumeFit}
                  onChange={(e) => setVolumeFit(e.target.value as VolumeFit)}
                  className="w-full px-3 py-2 rounded-xl bg-white border border-[#E5E0D7] text-sm"
                >
                  {VOLUME_FIT_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1">
                  Cut / Length
                </label>
                <select
                  aria-label="Garment cut or length"
                  value={cutLength}
                  disabled={getCutOptionsForCategory(category).length === 0}
                  onChange={(e) => setCutLength(e.target.value as CutLength)}
                  className="w-full px-3 py-2 rounded-xl bg-white border border-[#E5E0D7] text-sm disabled:opacity-50"
                >
                  {getCutOptionsForCategory(category).length === 0 ? (
                    <option value="na">Not applicable</option>
                  ) : (
                    getCutOptionsForCategory(category).map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1">
                  Fabric / Texture
                </label>
                <select
                  aria-label="Garment fabric or texture"
                  value={texture}
                  onChange={(e) => setTexture(e.target.value as FabricTexture)}
                  className="w-full px-3 py-2 rounded-xl bg-white border border-[#E5E0D7] text-sm"
                >
                  {TEXTURE_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1">
                  Pattern / Print
                </label>
                <select
                  aria-label="Garment pattern or print"
                  value={pattern}
                  onChange={(e) => setPattern(e.target.value as GarmentPattern)}
                  className="w-full px-3 py-2 rounded-xl bg-white border border-[#E5E0D7] text-sm"
                >
                  {PATTERN_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1">
                Formality
              </label>
              <select
                aria-label="Garment formality"
                value={formality}
                onChange={(e) => setFormality(e.target.value as Formality)}
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#E5E0D7] text-sm"
              >
                {FORMALITY_OPTIONS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>

            {(category === 'pants' || category === 'shorts_skirts') && (
              <div>
                <label className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1">
                  Rise
                </label>
                <select
                  aria-label="Garment rise"
                  value={rise ?? ''}
                  onChange={(e) =>
                    setRise((e.target.value || undefined) as BottomRise | undefined)
                  }
                  className="w-full px-3 py-2 rounded-xl bg-white border border-[#E5E0D7] text-sm"
                >
                  <option value="">Not specified</option>
                  {BOTTOM_RISE_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="text-[11px] uppercase tracking-wider text-[#686259] block mb-1.5">
                Seasons
              </label>
              <div className="flex flex-wrap gap-2">
                {SEASON_OPTIONS.map((s) => {
                  const on = seasons.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() =>
                        setSeasons((prev) => {
                          if (prev.includes(s.id)) {
                            const next = prev.filter((x) => x !== s.id);
                            return next.length > 0 ? next : [s.id];
                          }
                          return [...prev, s.id];
                        })
                      }
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border cursor-pointer ${
                        on
                          ? 'bg-[#1F1D1A] text-[#FAF9F6] border-[#1F1D1A]'
                          : 'bg-white text-[#5E574D] border-[#E5E0D7]'
                      }`}
                    >
                      {s.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="text-[11px] uppercase tracking-wider text-[#686259] block mb-1.5">
                Colors
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {colors.map((c, idx) => (
                  <div
                    key={`${c.hex}-${idx}`}
                    className="inline-flex items-center gap-1.5 pl-1.5 pr-2 py-1 rounded-full bg-white border border-[#E5E0D7] text-xs"
                  >
                    <input
                      type="color"
                      value={c.hex}
                      onChange={(e) => {
                        const hex = e.target.value.toUpperCase();
                        setColors((prev) =>
                          prev.map((x, i) =>
                            i === idx
                              ? {
                                  hex,
                                  name: nearestColorName(hex),
                                  undertone: inferUndertone(hex),
                                }
                              : x,
                          ),
                        );
                      }}
                      className="w-5 h-5 rounded-full border-0 bg-transparent p-0 cursor-pointer"
                    />
                    <span>{c.name}</span>
                    {colors.length > 1 && (
                      <button
                        onClick={() => setColors((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label={`Remove color ${c.name}`}
                        className="min-w-6 min-h-6 w-6 h-6 inline-flex items-center justify-center rounded-full text-[#5E584F] hover:text-[#1F1D1A] hover:bg-[#EFE9DF] cursor-pointer"
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
                {colors.length < 3 && (
                  <button
                    onClick={() =>
                      setColors((prev) => [
                        ...prev,
                        { hex: '#6E747C', name: 'Slate Gray', undertone: 'cool' },
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-dashed border-[#CBBFA8] text-xs text-[#686259] cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Color
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-[#E5E0D7] bg-white flex items-center justify-between">
          <button
            onClick={() => void handleDelete()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-[#9A422B] hover:bg-[#FCF2EE] cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            Delete
          </button>
          <button
            onClick={() => void handleSave()}
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-full btn-sage text-sm font-medium disabled:opacity-50 cursor-pointer"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
