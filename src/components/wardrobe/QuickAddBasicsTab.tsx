import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Plus, Trash2 } from 'lucide-react';
import {
  QUICK_ADD_SWATCHES,
  QUICK_ADD_TEMPLATES,
  buildColorMeta,
  getQuickAddTemplateSrc,
  renderRecoloredTemplateBlobs,
  type QuickAddTemplate,
} from '../../data/quickAddTemplates';
import { addGarment } from '../../db/database';
import type { ColorProfile, GarmentItem } from '../../types/wardrobe';
import { useBlobUrl } from '../../hooks/useBlobUrl';

interface QueuedBasic {
  queueId: string;
  template: QuickAddTemplate;
  name: string;
  hex: string;
  colorName: string;
}

function QueuedThumb({ item }: { item: QueuedBasic }) {
  return (
    <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-white border border-[#E5E0D7] text-xs shrink-0">
      <span
        className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0"
        style={{ backgroundColor: item.hex }}
      />
      <span className="max-w-[120px] truncate">{item.name}</span>
    </div>
  );
}

interface QuickAddBasicsTabProps {
  colorProfile: ColorProfile | null;
  onSaved: (count: number) => void;
}

export function QuickAddBasicsTab({ colorProfile, onSaved }: QuickAddBasicsTabProps) {
  const [selected, setSelected] = useState<QuickAddTemplate>(QUICK_ADD_TEMPLATES[0]);
  const [selectedHex, setSelectedHex] = useState<string>(QUICK_ADD_TEMPLATES[0].defaultColorHex);
  const [nameDraft, setNameDraft] = useState<string>(QUICK_ADD_TEMPLATES[0].label);
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [queue, setQueue] = useState<QueuedBasic[]>([]);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const previewUrl = useBlobUrl(previewBlob ?? undefined);

  const swatchOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: { hex: string; name: string }[] = [];
    for (const sw of QUICK_ADD_SWATCHES) {
      const k = sw.hex.toUpperCase();
      if (!seen.has(k)) {
        seen.add(k);
        out.push(sw);
      }
    }
    if (colorProfile?.bestColors) {
      for (const sw of colorProfile.bestColors.slice(0, 6)) {
        const k = sw.hex.toUpperCase();
        if (!seen.has(k)) {
          seen.add(k);
          out.push({ hex: k, name: sw.name });
        }
      }
    }
    return out;
  }, [colorProfile]);

  useEffect(() => {
    let cancelled = false;
    setPreviewBusy(true);
    setErrorMsg(null);
    void renderRecoloredTemplateBlobs(selected, selectedHex, 512)
      .then(({ cutoutBlob }) => {
        if (!cancelled) setPreviewBlob(cutoutBlob);
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Could not render preview.');
        }
      })
      .finally(() => {
        if (!cancelled) setPreviewBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selected, selectedHex]);

  const handleSelectTemplate = (tpl: QuickAddTemplate) => {
    setSelected(tpl);
    setSelectedHex(tpl.defaultColorHex);
    setNameDraft(tpl.label);
  };

  const handleQueueCurrent = () => {
    const color = buildColorMeta(selectedHex);
    const displayName = nameDraft.trim() || `${color.name} ${selected.label}`;
    setQueue((prev) => [
      ...prev,
      {
        queueId: crypto.randomUUID(),
        template: selected,
        name: displayName,
        hex: color.hex,
        colorName: color.name,
      },
    ]);
  };

  const handleSaveAll = async () => {
    if (queue.length === 0) {
      // Save current selection immediately if user didn't click Queue first
      setSaving(true);
      setErrorMsg(null);
      try {
        const color = buildColorMeta(selectedHex);
        const blobs = await renderRecoloredTemplateBlobs(selected, color.hex);
        const now = Date.now();
        const item: GarmentItem = {
          id: crypto.randomUUID(),
          name: nameDraft.trim() || `${color.name} ${selected.label}`,
          category: selected.category,
          subcategory: selected.subcategory,
          volumeFit: selected.volumeFit,
          cutLength: selected.cutLength,
          sleeveLength: selected.sleeveLength,
          thermalWeight: selected.thermalWeight,
          texture: selected.texture,
          pattern: 'solid',
          seasons: selected.seasons,
          formality: selected.formality,
          colors: [color],
          isActive: true,
          imageMode: 'offline_cutout',
          originalBlob: blobs.originalBlob,
          cutoutBlob: blobs.cutoutBlob,
          thumbnailBlob: blobs.thumbnailBlob,
          createdAt: now,
          updatedAt: now,
        };
        await addGarment(item);
        onSaved(1);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to save basic item.');
      } finally {
        setSaving(false);
      }
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      let savedCount = 0;
      for (const q of queue) {
        const color = buildColorMeta(q.hex, q.colorName);
        const blobs = await renderRecoloredTemplateBlobs(q.template, color.hex);
        const now = Date.now();
        const item: GarmentItem = {
          id: crypto.randomUUID(),
          name: q.name,
          category: q.template.category,
          subcategory: q.template.subcategory,
          volumeFit: q.template.volumeFit,
          cutLength: q.template.cutLength,
          sleeveLength: q.template.sleeveLength,
          thermalWeight: q.template.thermalWeight,
          texture: q.template.texture,
          pattern: 'solid',
          seasons: q.template.seasons,
          formality: q.template.formality,
          colors: [color],
          isActive: true,
          imageMode: 'offline_cutout',
          originalBlob: blobs.originalBlob,
          cutoutBlob: blobs.cutoutBlob,
          thumbnailBlob: blobs.thumbnailBlob,
          createdAt: now + savedCount,
          updatedAt: now + savedCount,
        };
        await addGarment(item);
        savedCount += 1;
      }
      onSaved(savedCount);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save basics.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="font-editorial text-2xl font-semibold text-[#25231E]">
            Quick Add Basics
          </h3>
          <p className="text-xs text-[#686259]">
            Pick a studio silhouette, tint it to your real color, and build a starter closet in minutes — no photos needed.
          </p>
        </div>
      </div>

      {/* Template Grid */}
      <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-7 gap-2">
        {QUICK_ADD_TEMPLATES.map((tpl) => {
          const active = tpl.id === selected.id;
          return (
            <button
              key={tpl.id}
              type="button"
              onClick={() => handleSelectTemplate(tpl)}
              className={`rounded-xl border p-1.5 text-center transition-all cursor-pointer bg-white ${
                active
                  ? 'border-[#5F6857] ring-2 ring-[#5F6857]/30'
                  : 'border-[#E5E0D7] hover:border-[#C9BFAF]'
              }`}
            >
              <div className="aspect-square rounded-lg bg-[#F2ECE3] overflow-hidden mb-1">
                <img
                  src={getQuickAddTemplateSrc(tpl.file)}
                  alt={tpl.label}
                  className="w-full h-full object-contain p-1"
                  loading="lazy"
                />
              </div>
              <div className="text-[10px] font-medium text-[#25231E] leading-tight truncate">
                {tpl.label}
              </div>
            </button>
          );
        })}
      </div>

      {/* Live Preview & Color Picker */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 bg-white rounded-2xl border border-[#E5E0D7] p-4 sm:p-5">
        <div className="relative aspect-square rounded-2xl bg-[#F2ECE3] border border-[#E3DBD0] overflow-hidden flex items-center justify-center">
          {previewUrl ? (
            <img src={previewUrl} alt={nameDraft} className="w-full h-full object-contain" />
          ) : (
            <Loader2 className="w-6 h-6 animate-spin text-[#5F6857]" />
          )}
          {previewBusy && (
            <div className="absolute top-2 right-2 px-2 py-1 rounded-full bg-white/85 text-[10px] text-[#5E584F] flex items-center gap-1">
              <Loader2 className="w-3 h-3 animate-spin" />
              Tinting…
            </div>
          )}
        </div>

        <div className="space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div>
              <label
                htmlFor="quick-add-name"
                className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1"
              >
                Item Name
              </label>
              <input
                id="quick-add-name"
                type="text"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#FAF9F6] border border-[#DED8CE] text-sm text-[#25231E]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] uppercase tracking-wider text-[#5E584F]">
                  Color ({buildColorMeta(selectedHex).name})
                </span>
                <label className="text-[11px] text-[#5F6857] underline cursor-pointer">
                  Custom
                  <input
                    type="color"
                    value={selectedHex}
                    onChange={(e) => setSelectedHex(e.target.value.toUpperCase())}
                    className="sr-only"
                  />
                </label>
              </div>
              <div className="grid grid-cols-6 sm:grid-cols-8 gap-2">
                {swatchOptions.map((sw) => {
                  const isSel = sw.hex.toUpperCase() === selectedHex.toUpperCase();
                  return (
                    <button
                      key={sw.hex}
                      type="button"
                      title={sw.name}
                      aria-label={sw.name}
                      onClick={() => setSelectedHex(sw.hex.toUpperCase())}
                      className={`aspect-square rounded-full border transition-transform cursor-pointer ${
                        isSel
                          ? 'ring-2 ring-[#5F6857] ring-offset-2 scale-105 border-black/20'
                          : 'border-black/15 hover:scale-105'
                      }`}
                      style={{ backgroundColor: sw.hex }}
                    />
                  );
                })}
              </div>
            </div>

            <div className="text-xs text-[#686259] bg-[#FAF7F2] border border-[#EAE4DA] rounded-xl px-3 py-2">
              Pre-tagged as <strong>{selected.subcategory}</strong> · {selected.volumeFit} fit ·{' '}
              {selected.texture.replace(/_/g, ' ')} · {selected.formality.replace(/_/g, ' ')}
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              onClick={handleQueueCurrent}
              className="btn-parchment inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add to Batch
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveAll()}
              className="btn-sage inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-medium cursor-pointer disabled:opacity-50 flex-1 justify-center"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              {queue.length > 0
                ? `Save ${queue.length} Basic${queue.length === 1 ? '' : 's'} to Closet`
                : 'Save to Closet'}
            </button>
          </div>
        </div>
      </div>

      {/* Queued Batch */}
      {queue.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-[#5E584F]">
            <span>Batch queue ({queue.length})</span>
            <button
              type="button"
              onClick={() => setQueue([])}
              className="inline-flex items-center gap-1 text-[#9A422B] hover:underline cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              Clear
            </button>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {queue.map((item) => (
              <div key={item.queueId} className="relative flex items-center">
                <QueuedThumb item={item} />
                <button
                  type="button"
                  onClick={() => setQueue((prev) => prev.filter((q) => q.queueId !== item.queueId))}
                  aria-label={`Remove ${item.name}`}
                  className="ml-1 text-[#8C8477] hover:text-[#9A422B] text-xs cursor-pointer"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {errorMsg && (
        <p className="text-xs text-[#9A422B] bg-[#FCF2EE] border border-[#E9C9BE] rounded-xl px-3 py-2">
          {errorMsg}
        </p>
      )}
    </div>
  );
}
