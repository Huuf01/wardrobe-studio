import { useEffect, useId, useRef, useState } from 'react';
import {
  X,
  Upload,
  Camera,
  Sparkles,
  Check,
  Loader2,
  AlertTriangle,
  Plus,
  Trash2,
  RotateCw,
  Zap,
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
import {
  makeThumbnailBlob,
  preloadBackgroundRemoval,
  processGarmentInstantFrame,
  processGarmentOffline,
  rotateBlob90,
} from '../../services/image/studioCanvas';
import {
  analyzeGarmentWithAI,
  generateAIFlatLay,
  getActiveImageEditProvider,
  getActiveVisionProvider,
} from '../../services/ai';
import { normalizeGarmentAIAnalysis } from '../../services/ai/normalize';
import { inferUndertone, nearestColorName } from '../../services/color/cielab';
import { addGarment } from '../../db/database';
import { useBlobUrl } from '../../hooks/useBlobUrl';
import { useDialogA11y } from '../../hooks/useDialogA11y';
import { BeforeAfterSlider } from '../common/BeforeAfterSlider';

interface AddGarmentModalProps {
  settings: AISettings;
  onClose: () => void;
  onSaved: (count: number) => void;
}

interface DraftGarment {
  queueId: string;
  fileName: string;
  file: File;
  status: 'queued' | 'processing' | 'ready' | 'error';
  progressLabel: string;
  errorMsg?: string;
  originalBlob?: Blob;
  cutoutBlob?: Blob;
  aiFlatlayBlob?: Blob;
  thumbnailBlob?: Blob;
  imageMode: ImageDisplayMode;
  name: string;
  category: ClothingCategory;
  subcategory: string;
  volumeFit: VolumeFit;
  cutLength: CutLength;
  rise?: BottomRise;
  texture: FabricTexture;
  pattern: GarmentPattern;
  seasons: Season[];
  formality: Formality;
  colors: GarmentColor[];
  aiNote?: string;
}

function makeDefaultDraft(file: File): DraftGarment {
  const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  return {
    queueId: crypto.randomUUID(),
    fileName: file.name,
    file,
    status: 'queued',
    progressLabel: 'Waiting…',
    imageMode: 'offline_cutout',
    name: cleanName || 'New Garment',
    category: 'tshirts_tops',
    subcategory: 'T-Shirt',
    volumeFit: 'regular',
    cutLength: 'standard',
    texture: 'cotton_jersey',
    pattern: 'solid',
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    formality: 'casual',
    colors: [],
  };
}

function PreviewImage({
  blob,
  alt,
}: {
  blob: Blob | undefined;
  alt: string;
}) {
  const url = useBlobUrl(blob);
  if (!url) {
    return (
      <div className="w-full h-full flex items-center justify-center text-xs text-[#5E584F]">
        Processing…
      </div>
    );
  }
  return <img src={url} alt={alt} className="w-full h-full object-contain" />;
}

export function AddGarmentModal({ settings, onClose, onSaved }: AddGarmentModalProps) {
  const [drafts, setDrafts] = useState<DraftGarment[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [awaitingBatchConfirm, setAwaitingBatchConfirm] = useState(false);
  const [batchUseAI, setBatchUseAI] = useState(true);
  const [uploadMode, setUploadMode] = useState<'cutout' | 'instant'>('cutout');
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isProcessingQueue, setIsProcessingQueue] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const unmountedRef = useRef(false);
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogA11y({ open: true, onClose, containerRef: dialogRef });

  const activeVision = getActiveVisionProvider(settings);
  const activeImageEdit = getActiveImageEditProvider(settings);
  const autoFlatLayEnabled = Boolean(settings.autoFlatLayOnUpload && activeImageEdit);
  const anyAIConfigured = Boolean(activeVision || autoFlatLayEnabled);

  const activeDraft = drafts[activeIndex] ?? null;

  // Preload lightweight quantized segmentation model once when modal opens
  useEffect(() => {
    unmountedRef.current = false;
    preloadBackgroundRemoval();
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  // Cleanup not needed for Blobs directly since useBlobUrl handles URL revocation.
  useEffect(() => {
    if (activeIndex >= drafts.length && drafts.length > 0) {
      setActiveIndex(drafts.length - 1);
    }
  }, [drafts.length, activeIndex]);

  const updateDraft = (queueId: string, patch: Partial<DraftGarment>) => {
    setDrafts((prev) =>
      prev.map((d) => (d.queueId === queueId ? { ...d, ...patch } : d)),
    );
  };

  const processQueue = async (items: DraftGarment[], allowAI: boolean) => {
    setIsProcessingQueue(true);
    let flatLayQuotaHit = false;
    let nextIdx = 0;

    const processSingle = async (draft: DraftGarment) => {
      if (unmountedRef.current) return;
      try {
        updateDraft(draft.queueId, {
          status: 'processing',
          progressLabel:
            uploadMode === 'instant'
              ? 'Formatting studio card…'
              : 'Removing background locally…',
          errorMsg: undefined,
        });

        const offline =
          uploadMode === 'instant'
            ? await processGarmentInstantFrame(draft.file, (msg) => {
                if (!unmountedRef.current) updateDraft(draft.queueId, { progressLabel: msg });
              })
            : await processGarmentOffline(draft.file, (msg) => {
                if (!unmountedRef.current) updateDraft(draft.queueId, { progressLabel: msg });
              });

        if (unmountedRef.current) return;

        let nextPatch: Partial<DraftGarment> = {
          originalBlob: offline.originalBlob,
          cutoutBlob: offline.cutoutBlob,
          thumbnailBlob: offline.thumbnailBlob,
          colors: offline.extractedColors,
          imageMode: uploadMode === 'instant' ? 'original' : 'offline_cutout',
        };
        updateDraft(draft.queueId, nextPatch);

        let detectedCategory: ClothingCategory = draft.category;
        const notes: string[] = [];

        if (allowAI && activeVision && !unmountedRef.current) {
          try {
            updateDraft(draft.queueId, {
              progressLabel: `Auto-tagging with ${activeVision.adapter.label}…`,
            });
            const rawAiMeta = await activeVision.adapter.analyzeGarment(
              offline.originalBlob,
              activeVision.apiKey,
              activeVision.model,
            );
            const aiMeta = normalizeGarmentAIAnalysis(rawAiMeta);
            detectedCategory =
              aiMeta.category && CATEGORY_MAP[aiMeta.category]
                ? aiMeta.category
                : draft.category;
            const validColors =
              Array.isArray(aiMeta.colors) && aiMeta.colors.length > 0
                ? aiMeta.colors
                : offline.extractedColors;
            nextPatch = {
              ...nextPatch,
              name: aiMeta.name || draft.name,
              category: detectedCategory,
              subcategory: aiMeta.subcategory || CATEGORY_MAP[detectedCategory].subcategories[0],
              volumeFit: aiMeta.volumeFit || 'regular',
              cutLength: aiMeta.cutLength || 'standard',
              texture: aiMeta.texture || 'cotton_jersey',
              pattern: aiMeta.pattern || 'solid',
              seasons:
                Array.isArray(aiMeta.seasons) && aiMeta.seasons.length > 0
                  ? aiMeta.seasons
                  : ['spring', 'summer', 'autumn', 'winter'],
              formality: aiMeta.formality || 'casual',
              colors: validColors,
            };
            updateDraft(draft.queueId, nextPatch);
          } catch (err) {
            notes.push(
              `Auto-tag skipped: ${err instanceof Error ? err.message : 'Unknown error'}`,
            );
          }
        }

        // Only auto-run AI Flat-Lay when explicitly opted in via Settings
        if (allowAI && autoFlatLayEnabled && activeImageEdit) {
          if (flatLayQuotaHit) {
            notes.push(
              'AI Flat-Lay skipped: API image quota reached — free Gemini keys require billing for image edits.',
            );
          } else {
            try {
              updateDraft(draft.queueId, {
                progressLabel: `Generating studio flat-lay with ${activeImageEdit.adapter.label}…`,
              });
              const flatLayBlob = await generateAIFlatLay(
                offline.originalBlob,
                settings,
                detectedCategory,
              );
              const flatThumb = await makeThumbnailBlob(flatLayBlob);
              nextPatch = {
                ...nextPatch,
                aiFlatlayBlob: flatLayBlob,
                thumbnailBlob: flatThumb,
                imageMode: 'ai_flatlay',
              };
              updateDraft(draft.queueId, nextPatch);
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Unknown error';
              if (/429|quota|limit:\s*0/i.test(msg)) {
                flatLayQuotaHit = true;
                notes.push(
                  'AI Flat-Lay skipped: API image quota reached — free Gemini keys require billing for image edits.',
                );
              } else {
                notes.push(`AI Flat-Lay skipped: ${msg}`);
              }
            }
          }
        }

        updateDraft(draft.queueId, {
          status: 'ready',
          progressLabel: 'Ready to review',
          aiNote: notes.length > 0 ? notes.join(' • ') : undefined,
        });
      } catch (err) {
        updateDraft(draft.queueId, {
          status: 'error',
          errorMsg: err instanceof Error ? err.message : 'Failed to process photo.',
          progressLabel: 'Error',
        });
      }
    };

    const workerCount = Math.min(2, items.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (nextIdx < items.length && !unmountedRef.current) {
        const current = items[nextIdx++];
        await processSingle(current);
      }
    });
    await Promise.all(workers);

    if (!unmountedRef.current) {
      setIsProcessingQueue(false);
    }
  };

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;

    const newDrafts = files.map(makeDefaultDraft);
    const startIdx = drafts.length;
    setDrafts((prev) => [...prev, ...newDrafts]);
    setActiveIndex(startIdx);

    // Cost guardrail: show a clear confirmation banner before batch AI runs
    if (newDrafts.length > 1 && anyAIConfigured) {
      setBatchUseAI(true);
      setAwaitingBatchConfirm(true);
    } else {
      void processQueue(newDrafts, anyAIConfigured);
    }
  };

  const handleConfirmBatch = (useAI: boolean) => {
    setAwaitingBatchConfirm(false);
    setBatchUseAI(useAI);
    const pending = drafts.filter((d) => d.status === 'queued');
    void processQueue(pending, useAI);
  };

  const handleRotateDraft = async (draft: DraftGarment) => {
    if (!draft.originalBlob) return;
    updateDraft(draft.queueId, { status: 'processing', progressLabel: 'Rotating 90°…' });
    try {
      const nextOrig = await rotateBlob90(draft.originalBlob);
      const nextCutout = draft.cutoutBlob ? await rotateBlob90(draft.cutoutBlob) : undefined;
      const nextFlat = draft.aiFlatlayBlob ? await rotateBlob90(draft.aiFlatlayBlob) : undefined;
      const activeBlob =
        (draft.imageMode === 'ai_flatlay' && nextFlat) ||
        (draft.imageMode === 'offline_cutout' && nextCutout) ||
        nextOrig;
      const nextThumb = await makeThumbnailBlob(activeBlob);
      updateDraft(draft.queueId, {
        originalBlob: nextOrig,
        cutoutBlob: nextCutout,
        aiFlatlayBlob: nextFlat,
        thumbnailBlob: nextThumb,
        status: 'ready',
        progressLabel: 'Ready to review',
      });
    } catch (err) {
      updateDraft(draft.queueId, {
        status: 'ready',
        aiNote: err instanceof Error ? err.message : 'Rotate failed.',
      });
    }
  };

  const handleRetryFlatLay = async (draft: DraftGarment) => {
    if (!draft.originalBlob || !activeImageEdit) return;
    updateDraft(draft.queueId, {
      status: 'processing',
      progressLabel: `Generating studio flat-lay with ${activeImageEdit.adapter.label}…`,
      aiNote: undefined,
    });
    try {
      const flatLay = await generateAIFlatLay(draft.originalBlob, settings, draft.category);
      const flatThumb = await makeThumbnailBlob(flatLay);
      updateDraft(draft.queueId, {
        aiFlatlayBlob: flatLay,
        thumbnailBlob: flatThumb,
        imageMode: 'ai_flatlay',
        status: 'ready',
        progressLabel: 'Ready to review',
      });
    } catch (err) {
      updateDraft(draft.queueId, {
        status: 'ready',
        aiNote: err instanceof Error ? err.message : 'Flat-lay failed.',
      });
    }
  };

  const handleRetryAutoTag = async (draft: DraftGarment) => {
    if (!draft.originalBlob || !activeVision) return;
    updateDraft(draft.queueId, {
      status: 'processing',
      progressLabel: `Analyzing with ${activeVision.adapter.label}…`,
      aiNote: undefined,
    });
    try {
      const rawAiMeta = await analyzeGarmentWithAI(draft.originalBlob, settings);
      const aiMeta = normalizeGarmentAIAnalysis(rawAiMeta);
      const cat = aiMeta.category && CATEGORY_MAP[aiMeta.category] ? aiMeta.category : draft.category;
      updateDraft(draft.queueId, {
        name: aiMeta.name || draft.name,
        category: cat,
        subcategory: aiMeta.subcategory || CATEGORY_MAP[cat].subcategories[0],
        volumeFit: aiMeta.volumeFit || draft.volumeFit,
        cutLength: aiMeta.cutLength || draft.cutLength,
        texture: aiMeta.texture || draft.texture,
        pattern: aiMeta.pattern || draft.pattern,
        seasons: aiMeta.seasons?.length ? aiMeta.seasons : draft.seasons,
        formality: aiMeta.formality || draft.formality,
        colors: aiMeta.colors?.length ? aiMeta.colors : draft.colors,
        status: 'ready',
        progressLabel: 'Ready to review',
      });
    } catch (err) {
      updateDraft(draft.queueId, {
        status: 'ready',
        aiNote: err instanceof Error ? err.message : 'Auto-tag failed.',
      });
    }
  };

  const toggleSeason = (draft: DraftGarment, season: Season) => {
    const exists = draft.seasons.includes(season);
    const next = exists
      ? draft.seasons.filter((s) => s !== season)
      : [...draft.seasons, season];
    updateDraft(draft.queueId, { seasons: next.length > 0 ? next : [season] });
  };

  const handleSaveAll = async () => {
    const readyDrafts = drafts.filter((d) => d.status === 'ready' && d.originalBlob);
    if (readyDrafts.length === 0) return;

    setIsSaving(true);
    setSaveError(null);
    let savedCount = 0;
    try {
      const now = Date.now();
      for (const d of readyDrafts) {
        const activeBlob =
          (d.imageMode === 'ai_flatlay' && d.aiFlatlayBlob) ||
          (d.imageMode === 'offline_cutout' && d.cutoutBlob) ||
          d.originalBlob!;
        const thumbBlob = d.thumbnailBlob ?? (await makeThumbnailBlob(activeBlob));

        const item: GarmentItem = {
          id: crypto.randomUUID(),
          name: d.name.trim() || 'Untitled Garment',
          category: d.category,
          subcategory: d.subcategory || CATEGORY_MAP[d.category].subcategories[0],
          volumeFit: d.volumeFit,
          cutLength: d.cutLength,
          rise:
            d.category === 'pants' || d.category === 'shorts_skirts'
              ? d.rise
              : undefined,
          texture: d.texture,
          pattern: d.pattern,
          seasons: d.seasons,
          formality: d.formality,
          colors:
            d.colors.length > 0
              ? d.colors
              : [{ hex: '#888888', name: 'Slate Gray', undertone: 'neutral' }],
          isActive: true,
          imageMode: d.imageMode,
          originalBlob: d.originalBlob!,
          cutoutBlob: d.cutoutBlob,
          aiFlatlayBlob: d.aiFlatlayBlob,
          thumbnailBlob: thumbBlob,
          createdAt: now,
          updatedAt: now,
        };
        await addGarment(item);
        savedCount += 1;
        setDrafts((prev) => prev.filter((x) => x.queueId !== d.queueId));
      }
      onSaved(savedCount);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save garments.';
      setSaveError(
        savedCount > 0
          ? `Saved ${savedCount} garment(s), then stopped: ${msg}. Remaining items stay ready to retry.`
          : `Could not save garments: ${msg}`,
      );
    } finally {
      setIsSaving(false);
    }
  };

  const readyCount = drafts.filter((d) => d.status === 'ready').length;
  const queuedCount = drafts.filter((d) => d.status === 'queued').length;

  const displayedBlob = activeDraft
    ? activeDraft.imageMode === 'ai_flatlay' && activeDraft.aiFlatlayBlob
      ? activeDraft.aiFlatlayBlob
      : activeDraft.imageMode === 'original'
        ? activeDraft.originalBlob
        : activeDraft.cutoutBlob ?? activeDraft.originalBlob
    : undefined;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1F1D1A]/50 backdrop-blur-xs flex items-center justify-center p-3 md:p-6"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="bg-[#FAF9F6] w-full max-w-5xl max-h-[92vh] rounded-3xl border border-[#E5E0D7] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E5E0D7] flex items-center justify-between bg-white">
          <div>
            <h2 id={titleId} className="font-editorial text-2xl font-semibold leading-none">
              Add Clothes
            </h2>
            <p className="text-xs text-[#686259] mt-1">
              Single upload or batch queue •{' '}
              {uploadMode === 'instant'
                ? 'Instant import (skip background removal)'
                : 'Fast smart cutout (isnet_quint8 + WebGPU)'}
              {autoFlatLayEnabled && activeImageEdit
                ? ` + ${activeImageEdit.adapter.label} flat-lay`
                : ''}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close Add Clothes"
            className="p-2 rounded-xl text-[#5E584F] hover:bg-[#F2EFE9] hover:text-[#1F1D1A] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Hidden Inputs */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            handleFilesSelected(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            handleFilesSelected(e.target.files);
            e.target.value = '';
          }}
        />

        {/* Batch AI Confirmation Banner */}
        {awaitingBatchConfirm && queuedCount > 0 && (
          <div className="px-6 py-3.5 bg-[#F8EFE4] border-b border-[#E6D0B4] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-[#6A471D]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <strong>{queuedCount} photos queued.</strong> AI processing will use{' '}
                {[
                  activeVision ? `${activeVision.adapter.label} (auto-tag)` : null,
                  autoFlatLayEnabled && activeImageEdit
                    ? `${activeImageEdit.adapter.label} (iron & flat-lay)`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' + ')}
                . Would you like to run AI on this batch or use free offline cutouts only?
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => handleConfirmBatch(false)}
                className="px-3 py-1.5 rounded-lg bg-white border border-[#DCC4A6] text-xs font-medium text-[#5C3F1C] hover:bg-[#FAF4EC] cursor-pointer"
              >
                Offline Only
              </button>
              <button
                onClick={() => handleConfirmBatch(true)}
                className="px-3 py-1.5 rounded-lg bg-[#1F1D1A] text-[#FAF9F6] text-xs font-medium hover:bg-[#34312C] cursor-pointer"
              >
                Run AI Batch ({queuedCount})
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 md:p-6">
          {drafts.length === 0 ? (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleFilesSelected(e.dataTransfer.files);
              }}
              className="border-2 border-dashed border-[#D8D0C3] rounded-3xl bg-white py-16 px-6 text-center space-y-5"
            >
              <div className="w-14 h-14 rounded-2xl bg-[#F2EFE9] mx-auto flex items-center justify-center text-[#8B6F4E]">
                <Upload className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-editorial text-2xl font-semibold">
                  Drop garment photos here
                </h3>
                <p className="text-sm text-[#686259] mt-1.5 max-w-md mx-auto">
                  Upload 1 item or select 10–100 at once. No models needed — we keep real colors and
                  authentic wear intact.
                </p>
              </div>
              <div className="inline-flex p-1 rounded-xl bg-[#EFECE6] border border-[#E5E0D7]">
                <button
                  type="button"
                  onClick={() => setUploadMode('cutout')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    uploadMode === 'cutout'
                      ? 'bg-white text-[#1F1D1A] shadow-xs'
                      : 'text-[#686259] hover:text-[#1F1D1A]'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Fast Smart Cutout
                </button>
                <button
                  type="button"
                  onClick={() => setUploadMode('instant')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    uploadMode === 'instant'
                      ? 'bg-white text-[#1F1D1A] shadow-xs'
                      : 'text-[#686259] hover:text-[#1F1D1A]'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5" />
                  Instant Import (Skip Cutout)
                </button>
              </div>
              <p className="text-[11px] text-[#8A8277]">
                {uploadMode === 'instant'
                  ? 'Best for 50–100+ items: saves in seconds. You can run Smart Cutout per item later.'
                  : 'Default: quantized WebGPU cutout with hardened alpha mask for crisp dark fabrics.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1F1D1A] text-[#FAF9F6] text-sm font-medium hover:bg-[#34312C] cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  Select Photos
                </button>
                <button
                  onClick={() => cameraInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white border border-[#DED8CE] text-[#1F1D1A] text-sm font-medium hover:bg-[#F5F2EC] cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  Take Photo
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Batch Queue Strip */}
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {drafts.map((d, idx) => (
                  <button
                    key={d.queueId}
                    onClick={() => setActiveIndex(idx)}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs whitespace-nowrap transition-colors cursor-pointer ${
                      idx === activeIndex
                        ? 'bg-[#1F1D1A] text-[#FAF9F6] border-[#1F1D1A]'
                        : 'bg-white text-[#554F47] border-[#E5E0D7] hover:border-[#C7BFAF]'
                    }`}
                  >
                    {d.status === 'processing' && <Loader2 className="w-3 h-3 animate-spin" />}
                    {d.status === 'ready' && <Check className="w-3 h-3 text-[#659E55]" />}
                    {d.status === 'error' && <AlertTriangle className="w-3 h-3 text-[#C25A3C]" />}
                    <span className="max-w-[120px] truncate">{d.name}</span>
                  </button>
                ))}
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-dashed border-[#CBBFA8] text-xs text-[#686259] hover:text-[#1F1D1A] hover:bg-white whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add More
                </button>
              </div>

              {activeDraft && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Left: Studio Preview & Automatic Before/After Slider */}
                  <div className="space-y-3">
                    {activeDraft.originalBlob &&
                    (activeDraft.aiFlatlayBlob || activeDraft.cutoutBlob) &&
                    activeDraft.status !== 'processing' ? (
                      <BeforeAfterSlider
                        originalBlob={activeDraft.originalBlob}
                        cleanedBlob={
                          activeDraft.imageMode === 'ai_flatlay' && activeDraft.aiFlatlayBlob
                            ? activeDraft.aiFlatlayBlob
                            : activeDraft.cutoutBlob ?? activeDraft.aiFlatlayBlob!
                        }
                        cleanedLabel={
                          activeDraft.imageMode === 'ai_flatlay' && activeDraft.aiFlatlayBlob
                            ? 'AI Flat-Lay'
                            : 'Cleaned Cutout'
                        }
                        alt={activeDraft.name}
                      />
                    ) : (
                      <div className="relative aspect-square bg-[#F2ECE3] rounded-2xl border border-[#E3DBD0] overflow-hidden studio-card-shadow">
                        <PreviewImage blob={displayedBlob} alt={activeDraft.name} />
                        {activeDraft.status === 'processing' && (
                          <div className="absolute inset-0 bg-[#FAF7F2]/75 backdrop-blur-xs flex flex-col items-center justify-center gap-2 text-center px-6">
                            <Loader2 className="w-6 h-6 animate-spin text-[#5F6857]" />
                            <span className="text-sm font-medium text-[#25231E]">
                              {activeDraft.progressLabel}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Plinth Primary Decision Pills */}
                    {activeDraft.originalBlob &&
                      (activeDraft.aiFlatlayBlob || activeDraft.cutoutBlob) && (
                        <div className="grid grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              updateDraft(activeDraft.queueId, {
                                imageMode: activeDraft.aiFlatlayBlob
                                  ? 'ai_flatlay'
                                  : 'offline_cutout',
                              })
                            }
                            className={`py-2.5 px-4 text-xs font-medium cursor-pointer rounded-full transition-colors ${
                              activeDraft.imageMode !== 'original'
                                ? 'bg-[#5F6857] text-[#FAF7F2]'
                                : 'bg-[#E9EAE2] text-[#464F3E] border border-[#CFD4C6]'
                            }`}
                          >
                            Use cleaned image
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateDraft(activeDraft.queueId, { imageMode: 'original' })
                            }
                            className={`py-2.5 px-4 text-xs font-medium cursor-pointer rounded-full transition-colors ${
                              activeDraft.imageMode === 'original'
                                ? 'bg-[#25231E] text-[#FAF7F2]'
                                : 'btn-parchment'
                            }`}
                          >
                            Keep original
                          </button>
                        </div>
                      )}

                    {/* Side-by-Side Image Mode Switcher */}
                    <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#EFECE6] border border-[#E5E0D7]">
                      {(
                        [
                          { id: 'original', label: 'Original', enabled: Boolean(activeDraft.originalBlob) },
                          { id: 'offline_cutout', label: 'Offline Cutout', enabled: Boolean(activeDraft.cutoutBlob) },
                          { id: 'ai_flatlay', label: 'AI Flat-Lay', enabled: Boolean(activeDraft.aiFlatlayBlob) },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          disabled={!m.enabled}
                          onClick={() => updateDraft(activeDraft.queueId, { imageMode: m.id })}
                          className={`py-2 px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                            activeDraft.imageMode === m.id
                              ? 'bg-white text-[#1F1D1A] shadow-xs'
                              : 'text-[#686259] hover:text-[#1F1D1A]'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>

                    {/* Optional On-Demand AI Actions */}
                    <div className="flex flex-wrap gap-2">
                      {activeDraft.originalBlob && activeDraft.status === 'ready' && (
                        <button
                          onClick={() => void handleRotateDraft(activeDraft)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#DED8CE] text-xs font-medium text-[#3E3A34] hover:bg-[#F5F2EC] cursor-pointer"
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                          Rotate 90°
                        </button>
                      )}
                      {activeVision && activeDraft.status === 'ready' && (
                        <button
                          onClick={() => void handleRetryAutoTag(activeDraft)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#DED8CE] text-xs font-medium text-[#3E3A34] hover:bg-[#F5F2EC] cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-[#8B6F4E]" />
                          Re-run AI Auto-Tag
                        </button>
                      )}
                      {activeImageEdit && activeDraft.status === 'ready' && (
                        <button
                          onClick={() => void handleRetryFlatLay(activeDraft)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#DED8CE] text-xs font-medium text-[#3E3A34] hover:bg-[#F5F2EC] cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-[#8B6F4E]" />
                          {activeDraft.aiFlatlayBlob ? 'Regenerate AI Flat-Lay' : 'Generate AI Flat-Lay'}
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setDrafts((prev) => prev.filter((x) => x.queueId !== activeDraft.queueId));
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#E5D5CE] text-xs font-medium text-[#9A422B] hover:bg-[#FCF3F0] cursor-pointer ml-auto"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    </div>

                    {activeDraft.aiNote && (
                      <p className="text-[11px] text-[#8B5A2B] bg-[#FBF3E7] border border-[#EAD5B7] rounded-xl px-3 py-2">
                        {activeDraft.aiNote}
                      </p>
                    )}
                    {activeDraft.errorMsg && (
                      <p className="text-xs text-[#9A422B] bg-[#FCF2EE] border border-[#E9C9BE] rounded-xl px-3 py-2">
                        {activeDraft.errorMsg}
                      </p>
                    )}
                  </div>

                  {/* Right: Editable Taxonomy Form (No Sizes, No Condition Fields) */}
                  <div className="space-y-4">
                    <div>
                      <label className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1">
                        Title
                      </label>
                      <input
                        type="text"
                        aria-label="Garment title"
                        value={activeDraft.name}
                        onChange={(e) => updateDraft(activeDraft.queueId, { name: e.target.value })}
                        className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E5E0D7] text-sm focus:border-[#1F1D1A] focus-visible:ring-2 focus-visible:ring-[#25231E]"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1">
                          Category
                        </label>
                        <select
                          aria-label="Garment category"
                          value={activeDraft.category}
                          onChange={(e) => {
                            const cat = e.target.value as ClothingCategory;
                            const cutOpts = getCutOptionsForCategory(cat);
                            updateDraft(activeDraft.queueId, {
                              category: cat,
                              subcategory: CATEGORY_MAP[cat].subcategories[0],
                              cutLength: cutOpts.length > 0 ? cutOpts[0].id : 'na',
                            });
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
                          value={activeDraft.subcategory}
                          onChange={(e) =>
                            updateDraft(activeDraft.queueId, { subcategory: e.target.value })
                          }
                          className="w-full px-3 py-2 rounded-xl bg-white border border-[#E5E0D7] text-sm"
                        >
                          {(CATEGORY_MAP[activeDraft.category] ?? CATEGORY_MAP.tshirts_tops).subcategories.map((sub) => (
                            <option key={sub} value={sub}>
                              {sub}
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
                          value={activeDraft.volumeFit}
                          onChange={(e) =>
                            updateDraft(activeDraft.queueId, {
                              volumeFit: e.target.value as VolumeFit,
                            })
                          }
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
                          value={activeDraft.cutLength}
                          disabled={getCutOptionsForCategory(activeDraft.category).length === 0}
                          onChange={(e) =>
                            updateDraft(activeDraft.queueId, {
                              cutLength: e.target.value as CutLength,
                            })
                          }
                          className="w-full px-3 py-2 rounded-xl bg-white border border-[#E5E0D7] text-sm disabled:opacity-50"
                        >
                          {getCutOptionsForCategory(activeDraft.category).length === 0 ? (
                            <option value="na">Not applicable</option>
                          ) : (
                            getCutOptionsForCategory(activeDraft.category).map((o) => (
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
                          value={activeDraft.texture}
                          onChange={(e) =>
                            updateDraft(activeDraft.queueId, {
                              texture: e.target.value as FabricTexture,
                            })
                          }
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
                          value={activeDraft.pattern}
                          onChange={(e) =>
                            updateDraft(activeDraft.queueId, {
                              pattern: e.target.value as GarmentPattern,
                            })
                          }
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
                        value={activeDraft.formality}
                        onChange={(e) =>
                          updateDraft(activeDraft.queueId, {
                            formality: e.target.value as Formality,
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl bg-white border border-[#E5E0D7] text-sm"
                      >
                        {FORMALITY_OPTIONS.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {(activeDraft.category === 'pants' ||
                      activeDraft.category === 'shorts_skirts') && (
                      <div>
                        <label className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1">
                          Rise
                        </label>
                        <select
                          aria-label="Garment rise"
                          value={activeDraft.rise ?? ''}
                          onChange={(e) =>
                            updateDraft(activeDraft.queueId, {
                              rise: (e.target.value || undefined) as BottomRise | undefined,
                            })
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
                          const on = activeDraft.seasons.includes(s.id);
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => toggleSeason(activeDraft, s.id)}
                              className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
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

                    {/* Extracted Real-World Colors */}
                    <div>
                      <label className="text-[11px] uppercase tracking-wider text-[#686259] block mb-1.5">
                        Real-World Colors (click swatch to adjust)
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        {activeDraft.colors.map((c, idx) => (
                          <div
                            key={`${c.hex}-${idx}`}
                            className="inline-flex items-center gap-1.5 pl-1.5 pr-2 py-1 rounded-full bg-white border border-[#E5E0D7] text-xs"
                          >
                            <input
                              type="color"
                              value={c.hex}
                              onChange={(e) => {
                                const hex = e.target.value.toUpperCase();
                                const next = activeDraft.colors.map((item, i) =>
                                  i === idx
                                    ? {
                                        hex,
                                        name: nearestColorName(hex),
                                        undertone: inferUndertone(hex),
                                      }
                                    : item,
                                );
                                updateDraft(activeDraft.queueId, { colors: next });
                              }}
                              className="w-5 h-5 rounded-full cursor-pointer border-0 bg-transparent p-0"
                            />
                            <span>{c.name}</span>
                            {activeDraft.colors.length > 1 && (
                              <button
                                onClick={() =>
                                  updateDraft(activeDraft.queueId, {
                                    colors: activeDraft.colors.filter((_, i) => i !== idx),
                                  })
                                }
                                aria-label={`Remove color ${c.name}`}
                                className="min-w-6 min-h-6 w-6 h-6 inline-flex items-center justify-center rounded-full text-[#5E584F] hover:text-[#1F1D1A] hover:bg-[#EFE9DF] cursor-pointer"
                              >
                                ×
                              </button>
                            )}
                          </div>
                        ))}
                        {activeDraft.colors.length < 3 && (
                          <button
                            type="button"
                            onClick={() =>
                              updateDraft(activeDraft.queueId, {
                                colors: [
                                  ...activeDraft.colors,
                                  { hex: '#6E747C', name: 'Slate Gray', undertone: 'cool' },
                                ],
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-dashed border-[#CBBFA8] text-xs text-[#686259] hover:bg-white cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            Color
                          </button>
                        )}
                      </div>
                    </div>

                    {!batchUseAI && drafts.length > 1 && (
                      <p className="text-[11px] text-[#5E584F]">
                        Batch processed in offline mode to protect your API credits.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Save error banner */}
        {saveError && (
          <div
            role="alert"
            className="mx-6 mb-2 px-3.5 py-2 rounded-xl bg-[#FCF2EE] border border-[#E9C9BE] text-xs text-[#9A422B]"
          >
            {saveError}
          </div>
        )}

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#E5E0D7] bg-white flex items-center justify-between gap-3">
          <span className="text-xs text-[#686259]">
            {drafts.length > 0
              ? `${readyCount} of ${drafts.length} ready to save`
              : 'Saved locally in your browser'}
          </span>
          <div className="flex items-center gap-2.5">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-[#DED8CE] text-sm text-[#4F4A43] hover:bg-[#F5F2EC] cursor-pointer"
            >
              Cancel
            </button>
            <button
              onClick={() => void handleSaveAll()}
              disabled={readyCount === 0 || isSaving || isProcessingQueue}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#1F1D1A] text-[#FAF9F6] text-sm font-medium hover:bg-[#34312C] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
            >
              {(isSaving || isProcessingQueue) && <Loader2 className="w-4 h-4 animate-spin" />}
              Save {readyCount > 1 ? `All (${readyCount})` : 'to Wardrobe'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
