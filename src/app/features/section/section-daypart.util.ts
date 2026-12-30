import { isValidDBDateStr } from '../../util/get-db-date-str';
import { TODAY_TAG } from '../tag/tag.const';

export const DAYPART_SLOTS = ['morning', 'afternoon', 'evening'] as const;
export type DaypartSlot = (typeof DAYPART_SLOTS)[number];

/** Stable IDs of the Today daypart sections. Titles are editable; these are not. */
export const TODAY_DAYPART_SECTION_IDS: Readonly<Record<DaypartSlot, string>> = {
  morning: 'today-daypart-morning',
  afternoon: 'today-daypart-afternoon',
  evening: 'today-daypart-evening',
};

/**
 * A Tomorrow plan is scoped to one logical day. Sections planned for that day
 * live in a date-keyed section context, so an old plan can never leak into a
 * later Tomorrow view or be migrated on another day.
 */
export const TOMORROW_PLANNING_CONTEXT_PREFIX = 'tomorrow-planning:';
const TOMORROW_PLANNING_SECTION_PREFIX = TOMORROW_PLANNING_CONTEXT_PREFIX;

export const isDaypartSlot = (slotKey: string): slotKey is DaypartSlot =>
  (DAYPART_SLOTS as readonly string[]).includes(slotKey);

export const getTomorrowPlanningContextId = (dayStr: string): string =>
  TOMORROW_PLANNING_CONTEXT_PREFIX + dayStr;

export const isTomorrowPlanningContextId = (contextId: string): boolean => {
  if (!contextId.startsWith(TOMORROW_PLANNING_CONTEXT_PREFIX)) return false;
  return isValidDBDateStr(contextId.slice(TOMORROW_PLANNING_CONTEXT_PREFIX.length));
};

export const getTomorrowPlanningSectionId = (dayStr: string, slotKey: string): string =>
  `tomorrow-planning:${dayStr}:${slotKey}`;

export const parseTomorrowPlanningSectionId = (
  sectionId: string,
): { dayStr: string; slotKey: string } | null => {
  if (!sectionId.startsWith(TOMORROW_PLANNING_SECTION_PREFIX)) return null;
  const rest = sectionId.slice(TOMORROW_PLANNING_SECTION_PREFIX.length);
  const firstColon = rest.indexOf(':');
  if (firstColon < 0) return null;
  const dayStr = rest.slice(0, firstColon);
  const slotKey = rest.slice(firstColon + 1);
  if (!isValidDBDateStr(dayStr) || !slotKey) return null;
  return { dayStr, slotKey };
};

/**
 * Maps a date-scoped Tomorrow section to its stable Today counterpart without
 * looking at the (translated, user-editable) section title. Daypart presets map
 * to the existing Today daypart IDs; other Tomorrow sections get a new,
 * deterministically-named Today section.
 */
export const getTodaySectionIdForTomorrowSectionId = (
  sectionId: string,
): string | null => {
  const parsed = parseTomorrowPlanningSectionId(sectionId);
  if (!parsed) return null;
  return isDaypartSlot(parsed.slotKey)
    ? TODAY_DAYPART_SECTION_IDS[parsed.slotKey]
    : `today-from-tomorrow:${parsed.slotKey}`;
};

/** Kept next to the IDs so a typo cannot silently point at another context. */
export const TODAY_SECTION_CONTEXT_ID = TODAY_TAG.id;
