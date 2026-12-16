import React from 'react';
import { Button } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, RotateCcw, Save } from 'lucide-react';

export function UnsavedChangesBar({
  dirty,
  saving = false,
  onSave,
  onDiscard,
}: {
  dirty: boolean;
  saving?: boolean;
  onSave: () => void | Promise<void>;
  onDiscard: () => void;
}) {
  const { t } = useTranslation();
  if (!dirty) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 inset-x-0 z-50 mx-auto w-[min(92vw,42rem)] px-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-overlay px-4 py-3 shadow-[0_16px_40px_-8px_rgb(0_0_0/0.7)]">
        <div className="flex items-center gap-2 text-sm font-medium text-foreground">
          <AlertCircle className="h-4 w-4 text-accent shrink-0" />
          <span>{t('common.unsavedTitle')}</span>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onPress={onDiscard} isDisabled={saving}>
            <RotateCcw className="h-3.5 w-3.5 me-1" />
            {t('common.discard')}
          </Button>
          <Button variant="primary" size="sm" onPress={() => void onSave()} isDisabled={saving}>
            <Save className="h-3.5 w-3.5 me-1" />
            {saving ? t('common.loading') : t('common.save')}
          </Button>
        </div>
      </div>
    </div>
  );
}
