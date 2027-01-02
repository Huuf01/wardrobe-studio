import { useEffect, useRef, useState } from 'react';
import {
  ShieldCheck,
  Sparkles,
  Upload,
  Check,
  Plus,
  Loader2,
  X,
} from 'lucide-react';
import type {
  AISettings,
  ColorProfile,
  ColorUndertone,
  PaletteSwatch,
} from '../../types/wardrobe';
import { SEASON_12_PRESETS, presetToColorProfile } from '../../data/seasons12';
import { analyzeSelfiesWithAI, getActiveVisionProvider } from '../../services/ai';
import { saveColorProfile } from '../../db/database';
import { nearestColorName } from '../../services/color/cielab';

interface ColorPaletteStudioProps {
  colorProfile: ColorProfile | null;
  settings: AISettings;
  onGoSettings: () => void;
}

type SwatchGroupKey = 'bestColors' | 'neutrals' | 'avoidColors';

interface InMemorySelfie {
  id: string;
  file: File;
  previewUrl: string;
}

export function ColorPaletteStudio({
  colorProfile,
  settings,
  onGoSettings,
}: ColorPaletteStudioProps) {
  const [draft, setDraft] = useState<ColorProfile>(
    () => colorProfile ?? presetToColorProfile(SEASON_12_PRESETS[6], false),
  );
  const [selfies, setSelfies] = useState<InMemorySelfie[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const activeVision = getActiveVisionProvider(settings);

  useEffect(() => {
    if (colorProfile) {
      setDraft(colorProfile);
    }
  }, [colorProfile]);

  const selfiesRef = useRef<InMemorySelfie[]>(selfies);
  useEffect(() => {
    selfiesRef.current = selfies;
  }, [selfies]);

  // Revoke any in-memory preview URLs strictly on unmount — selfies are NEVER persisted
  useEffect(() => {
    return () => {
      selfiesRef.current.forEach((s) => URL.revokeObjectURL(s.previewUrl));
    };
  }, []);

  const discardSelfies = () => {
    setSelfies((prev) => {
      prev.forEach((s) => URL.revokeObjectURL(s.previewUrl));
      return [];
    });
  };

  const handleSelfieSelect = (files: FileList | null) => {
    if (!files) return;
    const incoming = Array.from(files)
      .filter((f) => f.type.startsWith('image/'))
      .slice(0, Math.max(0, 5 - selfies.length));
    const added = incoming.map((file) => ({
      id: crypto.randomUUID(),
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    setSelfies((prev) => [...prev, ...added]);
    setErrorMsg(null);
  };

  const handleAnalyzeSelfies = async () => {
    if (selfies.length < 3 || !activeVision) return;
    setAnalyzing(true);
    setErrorMsg(null);
    try {
      const result = await analyzeSelfiesWithAI(
        selfies.map((s) => s.file),
        settings,
      );
      setDraft({
        id: 'primary',
        seasonType: result.seasonType,
        undertone: result.undertone,
        contrast: result.contrast,
        chroma: result.chroma,
        bestColors: result.bestColors?.length ? result.bestColors : draft.bestColors,
        neutrals: result.neutrals?.length ? result.neutrals : draft.neutrals,
        avoidColors: result.avoidColors?.length ? result.avoidColors : draft.avoidColors,
        summary: result.summary || '',
        confirmedByUser: false,
        updatedAt: Date.now(),
      });
      // Strict privacy rule: immediately discard selfies after analysis
      discardSelfies();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Color analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const applyPreset = (seasonType: string) => {
    const preset = SEASON_12_PRESETS.find((p) => p.seasonType === seasonType);
    if (preset) {
      setDraft(presetToColorProfile(preset, false));
      setSavedNotice(false);
    }
  };

  const updateSwatch = (group: SwatchGroupKey, index: number, hex: string) => {
    const cleanHex = hex.toUpperCase();
    setDraft((prev) => ({
      ...prev,
      [group]: prev[group].map((sw, i) =>
        i === index ? { hex: cleanHex, name: nearestColorName(cleanHex) } : sw,
      ),
    }));
    setSavedNotice(false);
  };

  const removeSwatch = (group: SwatchGroupKey, index: number) => {
    setDraft((prev) => ({
      ...prev,
      [group]: prev[group].filter((_, i) => i !== index),
    }));
    setSavedNotice(false);
  };

  const addSwatch = (group: SwatchGroupKey) => {
    const defaults: Record<SwatchGroupKey, PaletteSwatch> = {
      bestColors: { hex: '#6B8C8A', name: 'Soft Petrol' },
      neutrals: { hex: '#948675', name: 'Driftwood' },
      avoidColors: { hex: '#141414', name: 'Harsh Black' },
    };
    setDraft((prev) => ({
      ...prev,
      [group]: [...prev[group], defaults[group]],
    }));
    setSavedNotice(false);
  };

  const handleConfirmSave = async () => {
    await saveColorProfile({ ...draft, confirmedByUser: true });
    // Ensure zero selfies remain in memory
    discardSelfies();
    setSavedNotice(true);
  };

  const renderSwatchGroup = (
    key: SwatchGroupKey,
    title: string,
  ) => (
    <div className="bg-white rounded-2xl border border-[#E5E0D7] p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-medium text-sm text-[#1F1D1A]">{title}</h3>
        <button
          onClick={() => addSwatch(key)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-dashed border-[#CBBFA8] text-xs text-[#5E574D] hover:bg-[#FAF9F6] cursor-pointer"
        >
          <Plus className="w-3 h-3" />
          Add
        </button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3">
        {draft[key].map((sw, idx) => (
          <div
            key={`${key}-${idx}`}
            className="group relative rounded-xl border border-[#EAE4DA] overflow-hidden bg-[#FAF9F6]"
          >
            <label
              className="block h-16 cursor-pointer relative focus-within:ring-2 focus-within:ring-[#25231E] focus-within:ring-inset"
              style={{ backgroundColor: sw.hex }}
            >
              <input
                type="color"
                value={sw.hex}
                onChange={(e) => updateSwatch(key, idx, e.target.value)}
                aria-label={`Pick color for ${sw.name}`}
                className="sr-only"
              />
            </label>
            <button
              onClick={() => removeSwatch(key, idx)}
              className="absolute top-1 right-1 min-w-6 min-h-6 w-6 h-6 rounded-full bg-black/65 text-white text-xs flex items-center justify-center opacity-90 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 focus-visible:opacity-100 cursor-pointer"
              aria-label={`Remove ${sw.name}`}
            >
              ×
            </button>
            <div className="px-2 py-1.5">
              <div className="text-[11px] font-medium truncate">{sw.name}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div>
        <h2 className="font-editorial text-3xl md:text-4xl font-semibold leading-none">
          Color Palette
        </h2>
      </div>

      {/* Selfie Analysis Card (Strictly In-Memory) */}
      <div className="bg-white rounded-3xl border border-[#E5E0D7] p-6 space-y-4 studio-card-shadow">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <h3 className="font-editorial text-2xl font-semibold">
              Analyze From Photos
            </h3>
            <p className="text-xs text-[#686259] mt-1">
              Upload 3–5 daylight photos. Processed in memory only and deleted immediately after analysis — never stored on your device or any server.
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#EEF3EC] border border-[#D4E0CE] text-[11px] text-[#384F30] shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" />
            Never saved
          </div>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            handleSelfieSelect(e.target.files);
            e.target.value = '';
          }}
        />

        <div className="flex flex-wrap items-center gap-3">
          {selfies.map((s) => (
            <div key={s.id} className="relative w-20 h-20 rounded-xl overflow-hidden border border-[#E5E0D7]">
              <img src={s.previewUrl} alt="Reference" className="w-full h-full object-cover" />
              <button
                onClick={() => {
                  URL.revokeObjectURL(s.previewUrl);
                  setSelfies((prev) => prev.filter((x) => x.id !== s.id));
                }}
                aria-label="Remove reference photo"
                className="absolute top-1 right-1 min-w-6 min-h-6 w-6 h-6 rounded-full bg-black/65 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
          {selfies.length < 5 && (
            <button
              onClick={() => fileRef.current?.click()}
              className="w-20 h-20 rounded-xl border border-dashed border-[#CBBFA8] bg-[#FAF9F6] flex flex-col items-center justify-center text-[#686259] hover:text-[#1F1D1A] hover:bg-[#F3EFE8] cursor-pointer"
            >
              <Upload className="w-4 h-4 mb-1" />
              <span className="text-[10px]">Add Photo</span>
            </button>
          )}
          <div className="flex-1 min-w-[200px] flex flex-col sm:items-end gap-1.5">
            {activeVision ? (
              <button
                onClick={() => void handleAnalyzeSelfies()}
                disabled={selfies.length < 3 || analyzing}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#1F1D1A] text-[#FAF9F6] text-sm font-medium hover:bg-[#34312C] disabled:opacity-45 cursor-pointer"
              >
                {analyzing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                Analyze
              </button>
            ) : (
              <button
                onClick={onGoSettings}
                className="px-4 py-2 rounded-full bg-[#F2EFE9] border border-[#E0DBD1] text-xs font-medium text-[#554F47] hover:bg-[#E9E4DB] cursor-pointer"
              >
                Connect AI in Settings
              </button>
            )}
          </div>
        </div>
        {errorMsg && (
          <p className="text-xs text-[#9A422B] bg-[#FCF2EE] border border-[#E9C9BE] rounded-xl px-3 py-2">
            {errorMsg}
          </p>
        )}
      </div>

      {/* 12-Season Preset Switcher + Profile Summary */}
      <div className="bg-white rounded-3xl border border-[#E5E0D7] p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <label
              htmlFor="palette-season-type"
              className="text-[11px] uppercase tracking-wider text-[#5E584F] block"
            >
              Season Type
            </label>
            <select
              id="palette-season-type"
              value={draft.seasonType}
              onChange={(e) => applyPreset(e.target.value)}
              className="px-3.5 py-2 rounded-xl bg-[#FAF9F6] border border-[#DED8CE] text-base font-editorial font-semibold min-w-[220px]"
            >
              {SEASON_12_PRESETS.map((p) => (
                <option key={p.seasonType} value={p.seasonType}>
                  {p.seasonType}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label
                htmlFor="palette-undertone"
                className="text-[10px] uppercase tracking-wider text-[#5E584F] block mb-1"
              >
                Undertone
              </label>
              <select
                id="palette-undertone"
                value={draft.undertone}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    undertone: e.target.value as ColorUndertone,
                  }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#FAF9F6] border border-[#E5E0D7] text-xs"
              >
                <option value="warm">Warm</option>
                <option value="cool">Cool</option>
                <option value="neutral">Neutral</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="palette-contrast"
                className="text-[10px] uppercase tracking-wider text-[#5E584F] block mb-1"
              >
                Contrast
              </label>
              <select
                id="palette-contrast"
                value={draft.contrast}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    contrast: e.target.value as ColorProfile['contrast'],
                  }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#FAF9F6] border border-[#E5E0D7] text-xs"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="palette-chroma"
                className="text-[10px] uppercase tracking-wider text-[#5E584F] block mb-1"
              >
                Chroma
              </label>
              <select
                id="palette-chroma"
                value={draft.chroma}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    chroma: e.target.value as ColorProfile['chroma'],
                  }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#FAF9F6] border border-[#E5E0D7] text-xs"
              >
                <option value="muted">Muted</option>
                <option value="medium">Medium</option>
                <option value="bright">Bright</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Swatch Boards */}
      {renderSwatchGroup('bestColors', 'Best Colors')}
      {renderSwatchGroup('neutrals', 'Core Neutrals')}
      {renderSwatchGroup('avoidColors', 'Colors to Avoid')}

      {/* Save Action Bar */}
      <div className="flex items-center justify-end gap-3 bg-white rounded-2xl border border-[#E5E0D7] px-5 py-4">
        {savedNotice && (
          <span className="text-xs font-medium text-[#34502A] mr-auto">Saved</span>
        )}
        <button
          onClick={() => void handleConfirmSave()}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#1F1D1A] text-[#FAF9F6] text-sm font-medium hover:bg-[#34312C] cursor-pointer"
        >
          <Check className="w-4 h-4" />
          Save Palette
        </button>
      </div>
    </div>
  );
}
