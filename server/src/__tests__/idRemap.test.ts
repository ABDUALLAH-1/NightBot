import { describe, expect, it } from 'vitest';
import { replaceIds } from '../services/idRemap.js';

const OLD = '333333333333333301';
const NEW = '777777777777777701';
const ids = new Map([
  [OLD, NEW],
  ['444444444444444401', '777777777777777702'],
]);

describe('settings after a restore', () => {
  it('point to the channels and roles that were made again, wherever they are written', () => {
    const settings = {
      logChannelId: OLD,
      alertRoles: ['444444444444444401', '555555555555555555'],
      messages: [{ text: `Read <#${OLD}> and ask <@&444444444444444401>!`, count: 3, off: null }],
    };
    expect(replaceIds(settings, ids)).toEqual({
      logChannelId: NEW,
      alertRoles: ['777777777777777702', '555555555555555555'],
      messages: [{ text: `Read <#${NEW}> and ask <@&777777777777777702>!`, count: 3, off: null }],
    });
  });

  it('leave longer numbers, dates and everything else alone', () => {
    const date = new Date(0);
    const other = { long: `${OLD}9`, date, list: [], id: '555555555555555555' };
    expect(replaceIds(other, ids)).toEqual(other);
    expect(replaceIds({ date }, ids).date).toBe(date);
  });
});
