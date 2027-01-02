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
} from 'lucide-react';
import {
  ALL_TEXTURE_OPTIONS,
  BOTTOM_RISE_OPTIONS,
  CATEGORY_LIST,
  CATEGORY_MAP,
  FORMALITY_OPTIONS,
  PATTERN_OPTIONS,
  SEASON_OPTIONS,
  VOLUME_FIT_OPTIONS,
  formatLabel,
  getCutOptionsForGarment,
  getTextureOptionsForCategory,
  showFitForCategory,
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
  type SleeveLength,
  type ThermalWeight,
  type VolumeFit,
} from '../../types/wardrobe';
import {
  makeThumbnailBlob,
  processGarmentInstantFrame,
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
import { QuickAddBasicsTab } from './QuickAddBasicsTab';

interface AddGarmentModalProps {
  settings: AISettings;
  colorProfile?: ColorProfile | null;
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
  sleeveLength?: SleeveLength;
  thermalWeight?: ThermalWeight;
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
    imageMode: 'original',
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

export function AddGarmentModal({
  settings,
  colorProfile = null,
  onClose,
  onSaved,
}: AddGarmentModalProps) {
  const [modalTab, setModalTab] = useState<'upload' | 'basics'>('upload');
  const [drafts, setDrafts] = useState<DraftGarment[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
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

  const activeDraft = drafts[activeIndex] ?? null;

  useEffect(() => {
    unmountedRef.current = false;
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

  const processQueue = async (items: DraftGarment[]) => {
    setIsProcessingQueue(true);
    let flatLayQuotaHit = false;
    const total = items.length;

    const processSingle = async (draft: DraftGarment, idx: number) => {
      if (unmountedRef.current) return;
      const stepLabel = total > 1 ? ` (${idx + 1} of ${total})` : '';
      try {
        updateDraft(draft.queueId, {
          status: 'processing',
          progressLabel: `Preparing photo${stepLabel}…`,
          errorMsg: undefined,
        });

        const prepared = await processGarmentInstantFrame(draft.file, (msg) => {
          if (!unmountedRef.current) {
            updateDraft(draft.queueId, { progressLabel: `${msg}${stepLabel}` });
          }
        });

        if (unmountedRef.current) return;

        let nextPatch: Partial<DraftGarment> = {
          originalBlob: prepared.originalBlob,
          thumbnailBlob: prepared.thumbnailBlob,
          colors: prepared.extractedColors,
          imageMode: 'original',
        };
        updateDraft(draft.queueId, nextPatch);

        let detectedCategory: ClothingCategory = draft.category;
        const notes: string[] = [];

        // Always auto-tag when an AI vision provider is configured
        if (activeVision && !unmountedRef.current) {
          try {
            updateDraft(draft.queueId, {
              progressLabel: `Auto-tagging${stepLabel}…`,
            });
            const rawAiMeta = await activeVision.adapter.analyzeGarment(
              prepared.originalBlob,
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
                : prepared.extractedColors;
            nextPatch = {
              ...nextPatch,
              name: aiMeta.name || draft.name,
              category: detectedCategory,
              subcategory: aiMeta.subcategory || CATEGORY_MAP[detectedCategory].subcategories[0],
              volumeFit: aiMeta.volumeFit || 'regular',
              cutLength: aiMeta.cutLength || 'standard',
              sleeveLength: aiMeta.sleeveLength,
              thermalWeight: aiMeta.thermalWeight,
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

        // Always run AI Flat-Lay ("Cleaned") when an image-edit provider is configured
        if (activeImageEdit && !unmountedRef.current) {
          if (flatLayQuotaHit) {
            notes.push('Clean skipped: API quota reached.');
          } else {
            try {
              updateDraft(draft.queueId, {
                progressLabel: `Cleaning photo${stepLabel}…`,
              });
              const flatLayBlob = await generateAIFlatLay(
                prepared.originalBlob,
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
                notes.push('Clean skipped: API quota reached.');
              } else {
                notes.push(`Clean skipped: ${msg}`);
              }
            }
          }
        }

        updateDraft(draft.queueId, {
          status: 'ready',
          progressLabel: 'Ready',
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

    // Process strictly sequentially (1 photo at a time) with a short yield between items
    // so mobile browsers never freeze or run out of memory on multi-photo batches.
    for (let i = 0; i < items.length && !unmountedRef.current; i++) {
      await processSingle(items[i], i);
      if (i < items.length - 1 && !unmountedRef.current) {
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
    }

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
    void processQueue(newDrafts);
  };

  const handleRetryFlatLay = async (draft: DraftGarment) => {
    if (!draft.originalBlob || !activeImageEdit) return;
    updateDraft(draft.queueId, {
      status: 'processing',
      progressLabel: 'Cleaning photo…',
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
        sleeveLength: aiMeta.sleeveLength ?? draft.sleeveLength,
        thermalWeight: aiMeta.thermalWeight ?? draft.thermalWeight,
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
        const thumbBlob = await makeThumbnailBlob(activeBlob);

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
          sleeveLength: d.sleeveLength,
          thermalWeight: d.thermalWeight,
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

  const displayedBlob = activeDraft
    ? activeDraft.imageMode === 'ai_flatlay' && activeDraft.aiFlatlayBlob
      ? activeDraft.aiFlatlayBlob
      : activeDraft.originalBlob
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
        <div className="px-5 py-4 border-b border-[#E5E0D7] flex flex-wrap items-center justify-between gap-3 bg-white">
          <div className="flex items-center gap-4">
            <h2 id={titleId} className="font-editorial text-2xl font-semibold leading-none">
              Add Clothes
            </h2>
            <div className="inline-flex p-1 rounded-full bg-[#F3ECE2] border border-[#DDD4C6]">
              <button
                type="button"
                onClick={() => setModalTab('upload')}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                  modalTab === 'upload'
                    ? 'bg-[#5F6857] text-[#FAF7F2]'
                    : 'text-[#554F47] hover:text-[#25231E]'
                }`}
              >
                Upload Photos
              </button>
              <button
                type="button"
                onClick={() => setModalTab('basics')}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                  modalTab === 'basics'
                    ? 'bg-[#5F6857] text-[#FAF7F2]'
                    : 'text-[#554F47] hover:text-[#25231E]'
                }`}
              >
                Quick Add Basics
              </button>
            </div>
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

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 md:p-6">
          {modalTab === 'basics' ? (
            <QuickAddBasicsTab colorProfile={colorProfile} onSaved={onSaved} />
          ) : drafts.length === 0 ? (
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
                  Add garment photos
                </h3>
              </div>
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
                    activeDraft.aiFlatlayBlob &&
                    activeDraft.status !== 'processing' ? (
                      <BeforeAfterSlider
                        originalBlob={activeDraft.originalBlob}
                        cleanedBlob={activeDraft.aiFlatlayBlob}
                        cleanedLabel="Cleaned"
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

                    {/* 2-Way Image Mode Switcher: Original | Cleaned */}
                    <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#EFECE6] border border-[#E5E0D7]">
                      {(
                        [
                          { id: 'original', label: 'Original', enabled: Boolean(activeDraft.originalBlob) },
                          { id: 'ai_flatlay', label: 'Cleaned', enabled: Boolean(activeDraft.aiFlatlayBlob) },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          disabled={!m.enabled}
                          onClick={() => updateDraft(activeDraft.queueId, { imageMode: m.id })}
                          className={`py-2 px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                            (activeDraft.imageMode === m.id) ||
                            (m.id === 'original' && activeDraft.imageMode !== 'ai_flatlay')
                              ? 'bg-white text-[#1F1D1A] shadow-xs'
                              : 'text-[#686259] hover:text-[#1F1D1A]'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>

                    {/* Actions */}
                    <div className="flex flex-wrap gap-2">
                      {activeVision && activeDraft.status === 'ready' && (
                        <button
                          onClick={() => void handleRetryAutoTag(activeDraft)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#DED8CE] text-xs font-medium text-[#3E3A34] hover:bg-[#F5F2EC] cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-[#8B6F4E]" />
                          Auto-Tag
                        </button>
                      )}
                      {activeImageEdit && activeDraft.status === 'ready' && (
                        <button
                          onClick={() => void handleRetryFlatLay(activeDraft)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#DED8CE] text-xs font-medium text-[#3E3A34] hover:bg-[#F5F2EC] cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-[#8B6F4E]" />
                          Clean Photo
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
                            const nextSub = CATEGORY_MAP[cat].subcategories[0];
                            const cutOpts = getCutOptionsForGarment(cat, nextSub);
                            const nextTexOpts = getTextureOptionsForCategory(cat);
                            const nextTex =
                              cat === 'shoes' && !nextTexOpts.some((t) => t.id === activeDraft.texture)
                                ? nextTexOpts[0].id
                                : activeDraft.texture;
                            updateDraft(activeDraft.queueId, {
                              category: cat,
                              subcategory: nextSub,
                              cutLength: cutOpts.length > 0 ? cutOpts[0].id : 'na',
                              texture: nextTex,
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
                          onChange={(e) => {
                            const nextSub = e.target.value;
                            const cutOpts = getCutOptionsForGarment(activeDraft.category, nextSub);
                            const nextCut =
                              cutOpts.length === 0
                                ? 'na'
                                : cutOpts.some((o) => o.id === activeDraft.cutLength)
                                  ? activeDraft.cutLength
                                  : cutOpts[0].id;
                            updateDraft(activeDraft.queueId, {
                              subcategory: nextSub,
                              cutLength: nextCut,
                            });
                          }}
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

                    {(() => {
                      const showFit = showFitForCategory(activeDraft.category);
                      const cutOptions = getCutOptionsForGarment(
                        activeDraft.category,
                        activeDraft.subcategory,
                      );
                      const baseTex = getTextureOptionsForCategory(activeDraft.category);
                      const textureOptions = baseTex.some((o) => o.id === activeDraft.texture)
                        ? baseTex
                        : [
                            {
                              id: activeDraft.texture,
                              label: formatLabel(activeDraft.texture, ALL_TEXTURE_OPTIONS),
                            },
                            ...baseTex,
                          ];
                      return (
                        <>
                          {(showFit || cutOptions.length > 0) && (
                            <div
                              className={
                                showFit && cutOptions.length > 0
                                  ? 'grid grid-cols-2 gap-3'
                                  : 'grid grid-cols-1 gap-3'
                              }
                            >
                              {showFit && (
                                <div>
                                  <label className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1">
                                    Fit
                                  </label>
                                  <select
                                    aria-label="Garment fit"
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
                              )}
                              {cutOptions.length > 0 && (
                                <div>
                                  <label className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1">
                                    Cut
                                  </label>
                                  <select
                                    aria-label="Garment cut"
                                    value={
                                      cutOptions.some((o) => o.id === activeDraft.cutLength)
                                        ? activeDraft.cutLength
                                        : cutOptions[0].id
                                    }
                                    onChange={(e) =>
                                      updateDraft(activeDraft.queueId, {
                                        cutLength: e.target.value as CutLength,
                                      })
                                    }
                                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#E5E0D7] text-sm"
                                  >
                                    {cutOptions.map((o) => (
                                      <option key={o.id} value={o.id}>
                                        {o.label}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              )}
                            </div>
                          )}

                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1">
                                Texture
                              </label>
                              <select
                                aria-label="Garment texture"
                                value={activeDraft.texture}
                                onChange={(e) =>
                                  updateDraft(activeDraft.queueId, {
                                    texture: e.target.value as FabricTexture,
                                  })
                                }
                                className="w-full px-3 py-2 rounded-xl bg-white border border-[#E5E0D7] text-sm"
                              >
                                {textureOptions.map((o) => (
                                  <option key={o.id} value={o.id}>
                                    {o.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1">
                                Pattern
                              </label>
                              <select
                                aria-label="Garment pattern"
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
                        </>
                      );
                    })()}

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
