import { describe, expect, it } from 'vitest';
import { GuildConfigModel, type GuildConfigDoc } from '../db/models/GuildConfig.js';
import { DEFAULT_TEXTS, translateDefaultTexts } from '../i18n/defaultTexts.js';

const fresh = () => new GuildConfigModel({ _id: '1' }).toObject() as unknown as GuildConfigDoc;
const apply = (config: GuildConfigDoc, language: 'en' | 'ar') =>
  ({ ...config, ...translateDefaultTexts(config, language) }) as GuildConfigDoc;

describe('default messages follow the Bot Language', () => {
  it('translates every default text of a new server, and back again', () => {
    const before = fresh();
    const after = apply(before, 'ar');
    expect(after.suggestions.modalTitle).toBe('إرسال اقتراح');
    expect(after.suggestions.newSuggestionMessage.embed?.footerText).toContain('{suggestion.status}');
    expect(after.roblox.promptButtonLabel).toBe('التوثيق عبر روبلوكس');
    expect(after.banAppeal.appearance.title).toContain('{server.name}');
    expect(apply(after, 'en')).toEqual(before);
  });

  it('never touches what staff wrote themselves', () => {
    const config = fresh();
    config.suggestions.modalTitle = 'Tell us your idea';
    const after = apply(config, 'ar');
    expect(after.suggestions.modalTitle).toBe('Tell us your idea');
    expect(after.suggestions.upvoteButton.label).toBe('تأييد');
  });

  it('changes nothing when the texts already fit', () => {
    expect(translateDefaultTexts(fresh(), 'en')).toEqual({});
  });

  it('every default text has an Arabic version with the same variables', () => {
    const ar = JSON.stringify(translateDefaultTexts(fresh(), 'ar'));
    for (const [english, arabic] of Object.entries(DEFAULT_TEXTS)) {
      const variables = (t: string) => (t.match(/\{[\w.]+\}/g) ?? []).sort();
      expect(variables(arabic), english).toEqual(variables(english));
      expect(ar, english).not.toContain(JSON.stringify(english));
      expect(ar, `${english} is no longer a default text`).toContain(JSON.stringify(arabic));
    }
    // Anything left with English words is a default text nobody translated.
    const words = [...ar.matchAll(/"(?:title|description|label|submitLabel|modalTitle|footerText)":"([^"]*)"/g)]
      .map((m) => m[1]!.replace(/\{[\w.]+\}/g, ''))
      .filter((text) => /[A-Za-z]{3,}/.test(text));
    expect(words).toEqual([]);
  });
});
