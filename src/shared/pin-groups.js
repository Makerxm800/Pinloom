/* Pure helpers for pin groups shared by the main process and tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PinloomPinGroups = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createPinloomPinGroups() {
  'use strict';

  function groupNumber(groupId) {
    const match = /^g(\d+)$/.exec(String(groupId || ''));
    return match ? Number(match[1]) : 0;
  }

  function groupLabel(groupId) {
    const number = groupNumber(groupId);
    return number ? `Group ${number}` : '';
  }

  function groupBadge(groupId) {
    const number = groupNumber(groupId);
    return number ? `G${number}` : '';
  }

  /** Return the pin and every other pin in the same group. */
  function groupMembers(pins, pin) {
    const list = Array.from(pins || []);
    if (!pin) return [];
    if (!pin.groupId) return list.includes(pin) ? [pin] : [pin];
    return list.filter((member) => member && member.groupId === pin.groupId);
  }

  /** List non-empty groups with member counts, sorted by group number. */
  function summarizeGroups(pins) {
    const counts = new Map();
    for (const pin of Array.from(pins || [])) {
      if (!pin || !pin.groupId) continue;
      counts.set(pin.groupId, (counts.get(pin.groupId) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([id, count]) => ({ id, label: groupLabel(id) || id, count }))
      .sort((a, b) => groupNumber(a.id) - groupNumber(b.id));
  }

  return {
    groupNumber,
    groupLabel,
    groupBadge,
    groupMembers,
    summarizeGroups
  };
});
