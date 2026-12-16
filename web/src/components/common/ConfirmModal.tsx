import React from 'react';
import { Button, Modal } from '@heroui/react';
import { useTranslation } from 'react-i18next';

export function ConfirmModal({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel,
  danger = true,
  busy = false,
}: {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
}) {
  const { t } = useTranslation();

  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={(open) => !open && onClose()} isDismissable>
      <Modal.Container size="sm">
        <Modal.Dialog>
          <Modal.Header>
            <Modal.Heading>{title}</Modal.Heading>
          </Modal.Header>
          <Modal.Body>
            <p className="text-sm text-muted">{description}</p>
          </Modal.Body>
          <Modal.Footer className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onPress={onClose} isDisabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button
              variant={danger ? 'danger' : 'primary'}
              size="sm"
              onPress={() => void onConfirm()}
              isDisabled={busy}
            >
              {confirmLabel || t('common.confirm')}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
