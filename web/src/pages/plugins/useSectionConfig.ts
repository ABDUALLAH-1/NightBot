import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { toast } from '@heroui/react';
import { apiFetch } from '../../lib/api.js';
import { buildSectionPatch } from '../../lib/sectionPatch.js';
import { useTranslation } from 'react-i18next';

export function useSectionConfig<T extends object>(section: string) {
  const { guildId } = useParams();
  const { t } = useTranslation();
  const [data, setData] = useState<T | null>(null);
  const [saved, setSaved] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!guildId) return;
    setLoading(true);
    void apiFetch<{ data: T }>(`/api/v1/guilds/${guildId}/config/${section}`)
      .then((res) => {
        setData(res.data);
        setSaved(res.data);
      })
      .catch(() => null) // apiFetch already showed the reason
      .finally(() => setLoading(false));
  }, [guildId, section]);

  const dirty = Boolean(data && saved && JSON.stringify(data) !== JSON.stringify(saved));

  const save = async () => {
    if (!guildId || !data) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ data: T }>(`/api/v1/guilds/${guildId}/config/${section}`, {
        method: 'PATCH',
        body: JSON.stringify(buildSectionPatch(saved ?? data, data)),
      });
      setData(res.data);
      setSaved(res.data);
      toast.success(t('common.savedSuccess'));
    } catch {
      // apiFetch already showed the reason; keep the edits so they can be corrected.
    } finally {
      setSaving(false);
    }
  };

  const reset = () => setData(saved);

  return { guildId, data, setData, loading, saving, dirty, save, reset };
}
