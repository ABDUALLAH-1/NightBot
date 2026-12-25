import React, { useEffect, useRef, useState } from 'react';
import { Button, toast } from '@heroui/react';
import { ImageUp, X } from 'lucide-react';
import { useParams } from 'react-router-dom';
import type { ImageCardStyle } from '@nightbot/shared';
import { tx } from '../../i18n/tx.js';
import { apiFetch, type ApiError } from '../../lib/api.js';
import { shrinkToCard } from '../../lib/cardBackground.js';
import { ColorField } from './fields.js';

export const DEFAULT_CARD_STYLE: ImageCardStyle = {
  backgroundColor: '#111827',
  accentColor: '#3b82f6',
  textColor: '#ffffff',
};

/** Waits until someone stops changing things before asking for a new picture. */
const PREVIEW_AFTER_MS = 500;

/** Colors and background of an Image Card, with the real card as NightBot would send it. */
export function CardStyleEditor({
  page,
  style,
  previewBody,
  onChange,
}: {
  page: 'levels' | 'welcome';
  style: ImageCardStyle;
  /** What the preview route needs to draw the card. */
  previewBody: object;
  onChange: (next: ImageCardStyle) => void;
}) {
  const { guildId } = useParams();
  const [image, setImage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const base = `/api/v1/guilds/${guildId}/cards/${page}`;
  const body = JSON.stringify(previewBody);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      apiFetch<{ image: string }>(`${base}/preview`, { method: 'POST', body, silent: true })
        .then((res) => {
          if (!current) return;
          setImage(res.image);
          setProblem(null);
        })
        .catch((err: ApiError) => current && setProblem(err.message));
    }, PREVIEW_AFTER_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [base, body]);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const picture = await shrinkToCard(file).catch(() => null);
      if (!picture) {
        toast.danger(tx('This file is not a picture your browser can open.'));
        return;
      }
      const { id } = await apiFetch<{ id: string }>(`${base}/backgrounds`, {
        method: 'POST',
        body: JSON.stringify({ image: picture }),
      });
      onChange({ ...style, backgroundId: id });
    } catch {
      // apiFetch already showed the reason
    } finally {
      setUploading(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <ColorField
          label={tx('Background')}
          value={style.backgroundColor}
          onChange={(backgroundColor) => onChange({ ...style, backgroundColor })}
        />
        <ColorField
          label={tx('Highlight')}
          value={style.accentColor}
          onChange={(accentColor) => onChange({ ...style, accentColor })}
        />
        <ColorField
          label={tx('Text')}
          value={style.textColor}
          onChange={(textColor) => onChange({ ...style, textColor })}
        />
        <div className="flex items-center gap-2">
          <input
            ref={input}
            type="file"
            accept="image/*"
            className="hidden"
            aria-label={tx('Background picture')}
            onChange={(e) => void upload(e.target.files?.[0])}
          />
          <Button size="sm" variant="outline" isDisabled={uploading} onPress={() => input.current?.click()}>
            <ImageUp className="h-3.5 w-3.5 me-1" />
            {style.backgroundId ? tx('Change Picture') : tx('Upload a Picture')}
          </Button>
          {style.backgroundId && (
            <Button size="sm" variant="ghost" onPress={() => onChange({ ...style, backgroundId: null })}>
              <X className="h-3.5 w-3.5 me-1" /> {tx('Remove Picture')}
            </Button>
          )}
        </div>
      </div>
      {problem ? (
        <p role="alert" className="text-sm text-warning">
          {problem}
        </p>
      ) : (
        <div className="aspect-[934/282] w-full max-w-xl overflow-hidden rounded-xl bg-surface-secondary">
          {image && <img src={image} alt={tx('Preview of the card')} className="h-full w-full" />}
        </div>
      )}
    </div>
  );
}
